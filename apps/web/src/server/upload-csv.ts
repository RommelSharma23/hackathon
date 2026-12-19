import 'server-only';
import { createHash } from 'node:crypto';
import Papa from 'papaparse';
import { autoApproveJob } from './autopilot';
import { runChecks } from './run-checks';
import { db, must } from './supabase';

/** An error whose message is safe to show to the operator. */
export class UserError extends Error {}

const MAX_ROWS = Number(process.env.MAX_CSV_ROWS ?? 1000);

/** Give a rulebook id (a template) or a client id; a client with several templates must say which. */
export async function createJobFromCsv(args: {
  clientId?: string;
  rulebookId?: string;
  file: File;
  actingUserId: string | null;
  /** Where the file came from. Defaults to a manual upload. */
  source?: 'manual' | 'watched_folder';
}) {
  const { file, actingUserId } = args;
  const sb = db();

  let clientId = args.clientId ?? '';
  if (args.rulebookId) {
    const rb = (await sb.from('rulebooks').select('id, client_id').eq('id', args.rulebookId).maybeSingle()).data as { id: string; client_id: string | null } | null;
    if (!rb?.client_id) throw new UserError('Choose which template this file is for.');
    clientId = rb.client_id;
  }
  if (!clientId) throw new UserError('Choose which template this file is for.');

  if (!file || file.size === 0) throw new UserError('Choose a CSV file to upload.');
  if (!file.name.toLowerCase().endsWith('.csv')) throw new UserError('Only .csv files are accepted.');

  const bytes = Buffer.from(await file.arrayBuffer());
  const text = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
  // Which rules apply: the client's latest published rulebook version.
  const rulebooks = must(
    await sb.from('rulebooks').select('id').eq('client_id', clientId).match(args.rulebookId ? { id: args.rulebookId } : {}),
  ) as { id: string }[];
  if (rulebooks.length === 0) throw new UserError('This client has no rulebook yet. Set one up in Template Configuration first.');
  const published = must(
    await sb
      .from('rulebook_versions')
      .select('id, rulebook_id, template_version_id, version')
      .in('rulebook_id', rulebooks.map((r) => r.id))
      .eq('status', 'published')
      .order('published_at', { ascending: false }),
  ) as { id: string; rulebook_id: string; template_version_id: string | null }[];
  // Two templates for one client: guessing would check the file against the wrong rules.
  if (!args.rulebookId && new Set(published.map((p) => p.rulebook_id)).size > 1)
    throw new UserError('This client has more than one template. Choose which one the file is for.');
  const rulebookVersion = published[0];
  if (!rulebookVersion?.template_version_id)
    throw new UserError('This template has no published rulebook yet. Publish it in Template Configuration first.');

  // The template says which delimiter its files use. If that column does not exist yet, the delimiter is detected.
  const tvRow = (await sb.from('template_versions').select('csv_delimiter').eq('id', rulebookVersion.template_version_id).maybeSingle()).data as { csv_delimiter?: string } | null;
  const delimiter = tvRow?.csv_delimiter || undefined;

  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: 'greedy',
    ...(delimiter ? { delimiter } : {}),
    transformHeader: (h) => h.trim(),
  });
  const headers = parsed.meta.fields ?? [];
  if (headers.length === 0) throw new UserError('The file has no header row.');
  // A one-column file has no delimiter to detect; that's not a read failure.
  const fatal = parsed.errors.find(
    (e) => e.type === 'Quotes' || (e.type === 'Delimiter' && e.code !== 'UndetectableDelimiter'),
  );
  if (fatal) throw new UserError(`The file could not be read as CSV: ${fatal.message}`);
  const rows = parsed.data;
  if (rows.length === 0) throw new UserError('The file has a header but no data rows.');
  if (rows.length > MAX_ROWS) throw new UserError(`The file has ${rows.length} rows; the limit is ${MAX_ROWS}.`);

  // Repeat job check: same bytes already processed for this client?
  const hash = createHash('sha256').update(bytes).digest('hex');
  const prior = must(
    await sb
      .from('job_files')
      .select('job_id, jobs!inner(client_id)')
      .eq('file_hash', hash)
      .eq('jobs.client_id', clientId)
      .limit(1),
  ) as { job_id: string }[];

  const job = must(
    await sb
      .from('jobs')
      .insert({
        client_id: clientId,
        rulebook_version_id: rulebookVersion.id,
        template_version_id: rulebookVersion.template_version_id,
        name: file.name.replace(/\.csv$/i, ''),
        source: args.source ?? 'manual',
        status: 'uploaded',
        duplicate_of_job_id: prior[0]?.job_id ?? null,
        created_by: actingUserId,
      })
      .select('id')
      .single(),
  ) as { id: string };

  try {
    const path = `${clientId}/${job.id}/${file.name}`;
    const up = await sb.storage.from('job-files').upload(path, bytes, { contentType: 'text/csv' });
    if (up.error) throw new Error(up.error.message);
    must(
      await sb
        .from('job_files')
        .insert({
          job_id: job.id,
          file_path: path,
          file_name: file.name,
          file_hash: hash,
          size_bytes: file.size,
          row_count: rows.length,
          column_headers: headers,
        })
        .select('id'),
    );
    await runChecks(job.id, headers, rows);
  } catch (e) {
    // Don't leave a half-built job behind.
    await sb.from('jobs').delete().eq('id', job.id);
    throw e;
  }

  // Outside the try above: a refusal here must never delete a job that was checked fine.
  const auto = await autoApproveJob(job.id, args.actingUserId);

  return { jobId: job.id, duplicateOf: prior[0]?.job_id ?? null, autoApproved: auto.approved, autoTried: auto.tried, autoNote: auto.reason };
}
