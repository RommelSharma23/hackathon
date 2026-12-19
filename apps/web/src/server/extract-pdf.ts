import 'server-only';
import { randomUUID } from 'node:crypto';
import { flagRecordCounts, normalizeExtraction, type ExtractedRow, type PdfCount } from '@mailqa/job-logic';
import { generateJsonFromPdf, llmConfigured } from './llm';
import { PDF_NEEDS_MIGRATION, readPdfSettings, readTemplateColumns, type PdfSettings } from './pdf-settings';
import { db, must } from './supabase';
import { UserError } from './upload-csv';

/**
 * Read client records out of PDFs with the AI, into a template's columns, and keep the result as a
 * draft for a person to review on /extract/<id>. A PDF can hold one record (a bill, a letter) or many
 * (a register); the AI returns however many it finds, and every row keeps the PDF and page it came from.
 *
 * This is the one place record values go to the AI: the PDF itself is sent. It only runs when a person
 * uploads a PDF, and the upload box says so.
 */

const BUCKET = 'job-files';
const MAX_PDFS = 20;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = Number(process.env.MAX_CSV_ROWS ?? 1000);
const AT_ONCE = 3;

export interface ExtractionDraft {
  id: string;
  rulebookId: string;
  templateName: string;
  clientName: string;
  /** The template's CSV columns, in order. */
  columns: string[];
  /** Columns whose template field is required, so a blank one is worth pointing out. */
  requiredColumns: string[];
  delimiter: string;
  rows: ExtractedRow[];
  counts: PdfCount[];
  failures: { source: string; reason: string }[];
  createdBy: string;
  createdAt: string;
  /** Set once a job has been made from this draft. */
  jobId?: string;
}

const draftPath = (id: string) => `extractions/${id}/draft.json`;

/** The published template's columns and settings, for a rulebook (template) id. */
async function templateColumns(rulebookId: string) {
  const sb = db();
  const rb = (await sb.from('rulebooks').select('id, name, clients(name)').eq('id', rulebookId).maybeSingle()).data as unknown as
    | { id: string; name: string; clients: { name: string } | null }
    | null;
  if (!rb) throw new UserError('Choose which template the PDFs are for.');
  const version = (
    await sb.from('rulebook_versions').select('id, template_version_id').eq('rulebook_id', rulebookId).eq('status', 'published').order('published_at', { ascending: false }).limit(1)
  ).data?.[0] as { id: string; template_version_id: string | null } | undefined;
  if (!version?.template_version_id) throw new UserError('This template has no published version yet. Publish it in Template Configuration first.');

  // PDFs are off until the template opts in (Template Configuration → Reading from PDF).
  const pdf = await readPdfSettings(version.id);
  if (!pdf.available) throw new UserError(PDF_NEEDS_MIGRATION);
  if (!pdf.settings.enabled)
    throw new UserError(`PDFs aren't turned on for ${rb.name}. Switch them on under Template Configuration → ${rb.name} → Reading from PDF, then publish.`);
  const { columns, delimiter, examples } = await readTemplateColumns(version.template_version_id);

  // Which columns feed a required field, and what type each field is, to guide the AI and the reviewer.
  const maps = must(
    await sb.from('rules').select('source_column, target_field').eq('rulebook_version_id', version.id).eq('kind', 'mapping').in('review_status', ['approved', 'edited']),
  ) as { source_column: string; target_field: string }[];
  const fields = must(await sb.from('template_fields').select('field_name, data_type, required').eq('template_version_id', version.template_version_id)) as {
    field_name: string; data_type: string; required: boolean;
  }[];
  const fieldFor = (col: string) => fields.find((f) => f.field_name === (maps.find((m) => m.source_column === col)?.target_field ?? col));
  const requiredColumns = columns.filter((c) => fieldFor(c)?.required);
  const types = Object.fromEntries(columns.map((c) => [c, fieldFor(c)?.data_type ?? 'text']));
  // examples: the template CSV's first sample row, the format each column is expected in (e.g. 2026-11).
  return { templateName: rb.name, clientName: rb.clients?.name ?? '', columns, requiredColumns, delimiter, types, examples, pdf: pdf.settings };
}

function buildPrompt(columns: string[], types: Record<string, string>, examples: Record<string, string>, pdf: PdfSettings): string {
  const labelled = (c: string) => (pdf.labels[c] ? `, labelled "${pdf.labels[c]}" on the PDF` : '');
  return [
    'You are reading a PDF sent by a client of a print-and-mail company. Extract the customer records it contains into these columns:',
    '',
    ...columns.map((c) => `- ${c} (${types[c] ?? 'text'}${examples[c] ? `, example: "${examples[c]}"` : ''}${labelled(c)})`),
    '',
    'The PDF may hold ONE record (for example a single bill, form or letter) or MANY (for example a table or register). Return every record you find, in the order they appear.',
    'Rules:',
    '- Copy each value exactly as printed, character for character. Do not correct, reformat, translate or complete it.',
    '- Every value is a JSON string in quotes, numbers included, so nothing is lost: "612.40" not 612.4, "1,020" not 1020, "0042" not 42.',
    '- If the PDF shows the same value in more than one form (for example "Nov 2026 (2026-11)"), give only the form that matches the example. Never convert a value into a form the PDF does not show.',
    '- If a column is not in the PDF for a record, leave it as an empty string. Never guess or invent a value.',
    '- A dash, "N/A" or "nil" that only marks a field as empty is an empty string.',
    '- If you are not sure you read a value correctly (blurry, cut off, handwritten, ambiguous), still give your best reading and list that column in "unsure".',
    '- Do not invent records. Do not repeat a record that appears twice only because it is on two pages; but do return genuinely separate records even if they look similar.',
    '- Headings, totals, page numbers and company letterhead are not records.',
    '',
    ...(pdf.instructions ? ["Notes about this client's PDFs, from the operator:", pdf.instructions, ''] : []),
    'Answer with JSON only, in exactly this shape:',
    `{"records": [{"page": 1, "values": {${columns.map((c) => `"${c}": "..."`).join(', ')}}, "unsure": []}]}`,
    'If the PDF holds no customer records, answer {"records": []}.',
  ].join('\n');
}

/** Run fn over items, a few at a time, keeping the order of the results. */
async function pool<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

export async function extractFromPdfs(args: { rulebookId: string; files: File[]; actorId: string }): Promise<{ id: string }> {
  const { files, actorId } = args;
  if (!llmConfigured()) throw new UserError('Reading PDFs needs the AI to be set up: set LLM_PROVIDER and its API key in .env.');
  if (files.length === 0) throw new UserError('Choose at least one PDF.');
  if (files.length > MAX_PDFS) throw new UserError(`Up to ${MAX_PDFS} PDFs can be read at once. Upload them in smaller batches.`);
  const names = new Set<string>();
  for (const f of files) {
    if (!f.name.toLowerCase().endsWith('.pdf')) throw new UserError(`${f.name} is not a PDF.`);
    if (f.size === 0) throw new UserError(`${f.name} is empty.`);
    if (f.size > MAX_PDF_BYTES) throw new UserError(`${f.name} is larger than 10 MB. Split it, or reduce its size.`);
    if (names.has(f.name)) throw new UserError(`${f.name} was chosen twice.`);
    names.add(f.name);
  }
  const t = await templateColumns(args.rulebookId);

  const pdfs = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: Buffer.from(await f.arrayBuffer()) })));
  for (const p of pdfs) if (p.bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new UserError(`${p.name} is not a real PDF file, even though its name ends in .pdf.`);

  const prompt = buildPrompt(t.columns, t.types, t.examples, t.pdf);
  const results = await pool(pdfs, AT_ONCE, async (p) => {
    const ai = await generateJsonFromPdf({
      prompt,
      pdf: p.bytes,
      timeoutMs: 180_000,
      model: t.pdf.model || undefined,
      maxTokens: 32_000,
      cutOffReason: 'This PDF has too many records to read at once. Split it into smaller PDFs and try again.',
    });
    if (!ai.ok) return { source: p.name, rows: [] as ExtractedRow[], reason: ai.reason };
    let parsed: unknown;
    try {
      parsed = JSON.parse(ai.text);
    } catch {
      return { source: p.name, rows: [] as ExtractedRow[], reason: 'The AI answer could not be read. Try this PDF again.' };
    }
    return { source: p.name, rows: normalizeExtraction(parsed, t.columns, p.name), reason: null as string | null };
  });

  const counts: PdfCount[] = results.map((r) => ({ source: r.source, rows: r.rows.length }));
  const failures = results.filter((r) => r.reason).map((r) => ({ source: r.source, reason: r.reason! }));
  const check = flagRecordCounts(counts);
  for (const source of check.empty) if (!failures.some((f) => f.source === source)) failures.push({ source, reason: 'No record was found in this PDF.' });
  const rows = results.flatMap((r) => {
    const note = check.suspicious.find((s) => s.source === r.source)?.note;
    return r.rows.map((row) => (note ? { ...row, note } : row));
  });
  if (rows.length === 0) throw new UserError(`No records could be read from ${files.length === 1 ? 'the PDF' : 'any of the PDFs'}. ${failures.map((f) => `${f.source}: ${f.reason}`).join(' ')}`.trim());
  if (rows.length > MAX_ROWS) throw new UserError(`The PDFs hold ${rows.length} records; the limit for one job is ${MAX_ROWS}. Upload fewer PDFs at a time.`);

  // Keep the PDFs next to the draft, so what was read can always be traced back to its source.
  const id = randomUUID();
  const sb = db();
  for (const [i, p] of pdfs.entries()) {
    const up = await sb.storage.from(BUCKET).upload(`extractions/${id}/pdf/${i + 1}-${p.name.replace(/[^A-Za-z0-9._-]/g, '_')}`, p.bytes, { contentType: 'application/pdf' });
    if (up.error) throw new Error(up.error.message);
  }
  const draft: ExtractionDraft = {
    id,
    rulebookId: args.rulebookId,
    templateName: t.templateName,
    clientName: t.clientName,
    columns: t.columns,
    requiredColumns: t.requiredColumns,
    delimiter: t.delimiter,
    rows,
    counts,
    failures,
    createdBy: actorId,
    createdAt: new Date().toISOString(),
  };
  await saveDraft(draft);
  must(
    await sb
      .from('audit_log')
      .insert({ actor_id: actorId, action: 'pdf.extracted', entity_type: 'extraction', entity_id: id, before: null, after: { rulebookId: args.rulebookId, files: counts, failed: failures.length } })
      .select('id'),
  );
  return { id };
}

export async function loadDraft(id: string): Promise<ExtractionDraft | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const file = await db().storage.from(BUCKET).download(draftPath(id));
  if (file.error || !file.data) return null;
  return JSON.parse(await file.data.text()) as ExtractionDraft;
}

export async function saveDraft(draft: ExtractionDraft): Promise<void> {
  const up = await db().storage.from(BUCKET).upload(draftPath(draft.id), Buffer.from(JSON.stringify(draft)), { contentType: 'application/json', upsert: true });
  if (up.error) throw new Error(up.error.message);
}

/**
 * Apply the review form to a draft: cell edits and removed rows. Cells are named c_<row>_<col>,
 * removals rm_<row>. A row index that isn't in the draft is ignored.
 */
export function applyReview(draft: ExtractionDraft, form: FormData): ExtractionDraft {
  const rows = draft.rows
    .map((row, r) => {
      if (form.get(`rm_${r}`) === 'on') return null;
      const values = { ...row.values };
      draft.columns.forEach((c, ci) => {
        const v = form.get(`c_${r}_${ci}`);
        if (typeof v === 'string') values[c] = v.trim();
      });
      return { ...row, values };
    })
    .filter((r): r is ExtractedRow => r !== null);
  return { ...draft, rows };
}
