import 'server-only';
import { runValidation, type RecordData, type Severity } from '@mailqa/rules-engine';
import { healthScore, loadRuleset } from './run-checks';
import { db, fetchAll, must } from './supabase';
import { UserError } from './upload-csv';

/** Job states in which a person may still change records. */
const EDITABLE = ['summary', 'resolving', 'rechecking', 'deciding'];

const chunks = <T>(xs: T[], n: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));

async function audit(actorId: string, action: string, entityType: string, entityId: string, before: unknown, after: unknown) {
  must(await db().from('audit_log').insert({ actor_id: actorId, action, entity_type: entityType, entity_id: entityId, before, after }).select('id'));
}

async function requireEditableJob(jobId: string) {
  const job = (await db().from('jobs').select('id, status, record_count, rulebook_version_id').eq('id', jobId).maybeSingle()).data as
    | { id: string; status: string; record_count: number | null; rulebook_version_id: string }
    | null;
  if (!job) throw new UserError('That job no longer exists.');
  if (!EDITABLE.includes(job.status)) throw new UserError(`This job is ${job.status}; records can no longer be changed.`);
  return job;
}

// ---------------------------------------------------------------- editing

/** Apply field changes to one record, with a tracked edit (who, when, old -> new) for each. */
export async function editRecord(args: {
  jobId: string;
  recordId: number;
  changes: Record<string, string>;
  actorId: string;
  source?: 'manual' | 'address_suggestion';
  issueId?: number | null;
  accepted?: boolean | null;
  /** The exceptions queue edits held records of jobs that are already released, which is otherwise refused. */
  exception?: boolean;
}): Promise<number> {
  const { jobId, recordId, changes, actorId, source = 'manual', issueId = null, accepted = null } = args;
  const sb = db();
  const job = args.exception
    ? { status: 'released' }
    : await requireEditableJob(jobId);

  const rec = (await sb.from('records').select('id, job_id, data').eq('id', recordId).maybeSingle()).data as
    | { id: number; job_id: string; data: RecordData }
    | null;
  if (!rec || rec.job_id !== jobId) throw new UserError('That record is not part of this job.');

  const actual: Record<string, { old: string; next: string }> = {};
  for (const [field, next] of Object.entries(changes)) {
    if (!(field in rec.data)) throw new UserError(`"${field}" is not a field of this record.`);
    const old = String(rec.data[field] ?? '');
    if (old !== next) actual[field] = { old, next };
  }
  const fields = Object.keys(actual);
  if (fields.length === 0) return 0;

  const newData = { ...rec.data, ...Object.fromEntries(fields.map((f) => [f, actual[f]!.next])) };
  must(await sb.from('records').update({ data: newData }).eq('id', recordId).select('id'));
  must(
    await sb
      .from('record_edits')
      .insert(
        fields.map((f) => ({
          record_id: recordId,
          issue_id: issueId,
          field: f,
          old_value: actual[f]!.old,
          new_value: actual[f]!.next,
          source,
          accepted,
          edited_by: actorId,
        })),
      )
      .select('id'),
  );
  if (job.status === 'summary') await sb.from('jobs').update({ status: 'resolving' }).eq('id', jobId);
  await audit(actorId, 'record.edited', 'record', String(recordId), Object.fromEntries(fields.map((f) => [f, actual[f]!.old])), Object.fromEntries(fields.map((f) => [f, actual[f]!.next])));
  return fields.length;
}

/** Apply the fix an issue suggests (e.g. an address option). */
export async function applySuggestion(args: { jobId: string; issueId: number; actorId: string; exception?: boolean }) {
  const issue = (await db().from('issues').select('id, job_id, record_id, status, suggested_fix').eq('id', args.issueId).maybeSingle()).data as
    | { id: number; job_id: string; record_id: number | null; status: string; suggested_fix: Record<string, string> | null }
    | null;
  if (!issue || issue.job_id !== args.jobId) throw new UserError('That issue is not part of this job.');
  if (!issue.record_id || !issue.suggested_fix) throw new UserError('This issue has no suggested fix.');
  if (issue.status !== 'open') throw new UserError('This issue is already resolved.');
  return editRecord({
    jobId: args.jobId,
    recordId: issue.record_id,
    changes: issue.suggested_fix,
    actorId: args.actorId,
    source: 'address_suggestion',
    issueId: issue.id,
    accepted: true,
    exception: args.exception,
  });
}

// ---------------------------------------------------------------- waiving

export async function waiveIssue(args: { jobId: string; issueId: number; reason: string; actorId: string }) {
  const reason = args.reason.trim();
  if (reason.length < 10) throw new UserError('Give a reason of at least 10 characters to waive an issue.');
  const sb = db();
  await requireEditableJob(args.jobId);

  const issue = (await sb.from('issues').select('id, job_id, status').eq('id', args.issueId).maybeSingle()).data as
    | { id: number; job_id: string; status: string }
    | null;
  if (!issue || issue.job_id !== args.jobId) throw new UserError('That issue is not part of this job.');
  if (issue.status !== 'open') throw new UserError('This issue is already resolved.');

  must(await sb.from('waivers').insert({ issue_id: issue.id, reason, waived_by: args.actorId }).select('id'));
  must(await sb.from('issues').update({ status: 'waived', resolved_at: new Date().toISOString() }).eq('id', issue.id).select('id'));
  await audit(args.actorId, 'issue.waived', 'issue', String(issue.id), { status: 'open' }, { status: 'waived', reason });
}

// ---------------------------------------------------------------- re-check (step 4)

const issueKey = (ruleId: string | null, field: string | null, message: string) => `${ruleId}|${field}|${message}`;

/**
 * Re-run the rules on every record that has been edited, because a manual fix can
 * introduce a new error. Open issues that no longer apply become `fixed`, new ones
 * are added, and the "after" health score is recorded.
 */
export async function recheckJob(args: { jobId: string; actorId: string }) {
  const { jobId, actorId } = args;
  const sb = db();
  const job = await requireEditableJob(jobId);

  const edited = await fetchAll<{ record_id: number }>((from, to) =>
    sb.from('record_edits').select('record_id, records!inner(job_id)').eq('records.job_id', jobId).range(from, to) as never,
  );
  const recordIds = [...new Set(edited.map((e) => e.record_id))];
  if (recordIds.length === 0) throw new UserError('Nothing to re-check yet: no records have been edited.');

  const { validationRules, ctx } = await loadRuleset(job.rulebook_version_id);

  const records: { id: number; row_number: number; data: RecordData }[] = [];
  const existing: { id: number; record_id: number; rule_id: string | null; field: string | null; message: string; status: string }[] = [];
  for (const ids of chunks(recordIds, 200)) {
    records.push(...(must(await sb.from('records').select('id, row_number, data').in('id', ids)) as typeof records));
    existing.push(...(must(await sb.from('issues').select('id, record_id, rule_id, field, message, status').in('record_id', ids)) as typeof existing));
  }

  const found = runValidation(records.map((r) => ({ rowNumber: r.row_number, data: r.data })), validationRules, ctx);
  const idByRow = new Map(records.map((r) => [r.row_number, r.id]));

  const now = new Date().toISOString();
  const toFix: number[] = [];
  const toReopen: number[] = [];
  const toInsert: object[] = [];
  const openAfter = new Map<number, number>(records.map((r) => [r.id, 0]));
  let regressions = 0;

  for (const rec of records) {
    const mine = existing.filter((e) => e.record_id === rec.id);
    const byKey = new Map(mine.map((e) => [issueKey(e.rule_id, e.field, e.message), e]));
    const nowKeys = new Set<string>();

    for (const f of found.filter((x) => idByRow.get(x.rowNumber) === rec.id)) {
      const key = issueKey(f.ruleId, f.field, f.message);
      nowKeys.add(key);
      const prior = byKey.get(key);
      if (!prior) {
        regressions++;
        openAfter.set(rec.id, (openAfter.get(rec.id) ?? 0) + 1);
        toInsert.push({
          job_id: jobId, record_id: rec.id, rule_id: f.ruleId, field: f.field, severity: f.severity,
          message: f.message, suggested_fix: f.suggestedFix ?? null, detected_in: 'recheck',
        });
      } else if (prior.status === 'fixed') {
        toReopen.push(prior.id);
        openAfter.set(rec.id, (openAfter.get(rec.id) ?? 0) + 1);
      } else if (prior.status === 'open') {
        openAfter.set(rec.id, (openAfter.get(rec.id) ?? 0) + 1);
      } // waived stays waived
    }
    for (const e of mine) if (e.status === 'open' && !nowKeys.has(issueKey(e.rule_id, e.field, e.message))) toFix.push(e.id);
  }

  for (const ids of chunks(toFix, 200))
    must(await sb.from('issues').update({ status: 'fixed', resolved_at: now }).in('id', ids).select('id'));
  for (const ids of chunks(toReopen, 200))
    must(await sb.from('issues').update({ status: 'open', resolved_at: null }).in('id', ids).select('id'));
  for (const rows of chunks(toInsert, 500)) must(await sb.from('issues').insert(rows).select('id'));
  for (const [status, ids] of [
    ['flagged', records.filter((r) => (openAfter.get(r.id) ?? 0) > 0).map((r) => r.id)],
    ['fixed', records.filter((r) => (openAfter.get(r.id) ?? 0) === 0).map((r) => r.id)],
  ] as const)
    for (const c of chunks(ids, 200)) must(await sb.from('records').update({ status }).in('id', c).select('id'));

  // Health after: worst open severity per record, across the whole job.
  const open = await fetchAll<{ record_id: number | null; severity: Severity }>((from, to) =>
    sb.from('issues').select('record_id, severity').eq('job_id', jobId).eq('status', 'open').range(from, to) as never,
  );
  const SEV_ORDER: Severity[] = ['info', 'warning', 'blocker'];
  const worst = new Map<number, Severity>();
  let fileLevelOpen = false;
  for (const i of open) {
    if (i.record_id === null) { fileLevelOpen = true; continue; }
    const cur = worst.get(i.record_id);
    if (!cur || SEV_ORDER.indexOf(i.severity) > SEV_ORDER.indexOf(cur)) worst.set(i.record_id, i.severity);
  }
  const after = healthScore(job.record_count ?? 0, [...worst.values()]);
  const healthAfter = fileLevelOpen ? Math.min(after, 50) : after;

  must(
    await sb.from('jobs').update({ status: 'resolving', health_score_after: healthAfter, flagged_count: worst.size }).eq('id', jobId).select('id'),
  );
  const result = { rechecked: records.length, fixed: toFix.length, reopened: toReopen.length, newIssues: regressions, healthAfter };
  await audit(actorId, 'job.rechecked', 'job', jobId, null, result);
  return result;
}

// ---------------------------------------------------------------- reading

export interface ResolveIssue {
  id: number;
  record_id: number | null;
  field: string | null;
  severity: Severity;
  status: 'open' | 'fixed' | 'waived';
  message: string;
  suggested_fix: Record<string, string> | null;
  detected_in: string;
  records: { row_number: number; data: RecordData } | null;
  rules: {
    id: string;
    rule_code: string;
    name: string;
    message: string | null;
    check_type: string | null;
    source_document_id: string | null;
    source_page: number | null;
    source_ref: string | null;
    source_quote: string | null;
  } | null;
  waivers: { reason: string } | { reason: string }[] | null;
}

/** Short-lived links to the spec PDFs the rules came from, keyed by source document id. */
export async function sourceLinks(docIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(docIds)];
  if (ids.length === 0) return out;
  const docs = must(await db().from('source_documents').select('id, file_path').in('id', ids)) as { id: string; file_path: string }[];
  for (const d of docs) {
    const signed = await db().storage.from('rulebooks').createSignedUrl(d.file_path, 3600);
    if (signed.data?.signedUrl) out.set(d.id, signed.data.signedUrl);
  }
  return out;
}

export async function loadIssues(jobId: string): Promise<ResolveIssue[]> {
  return fetchAll<ResolveIssue>((from, to) =>
    db()
      .from('issues')
      .select('id, record_id, field, severity, status, message, suggested_fix, detected_in, records(row_number, data), rules(id, rule_code, name, message, check_type, source_document_id, source_page, source_ref, source_quote), waivers(reason)')
      .eq('job_id', jobId)
      .order('id')
      .range(from, to) as never,
  );
}
