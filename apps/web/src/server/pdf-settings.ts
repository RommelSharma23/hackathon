import 'server-only';
import Papa from 'papaparse';
import { db } from './supabase';
import { readHeaders, TemplateCsvError } from './template-csv';
import { UserError } from './upload-csv';

/**
 * How a template's PDFs are read, set per rulebook version under Template Configuration → Reading from PDF.
 * Like auto-approval: edited in a draft, live once published, carried into each new draft, and read as
 * off until its database column exists. Off by default, so no client's PDF goes to the AI until someone opts in.
 */
export interface PdfSettings {
  enabled: boolean;
  /** Template column → how that value is labelled on the client's PDFs. */
  labels: Record<string, string>;
  /** Anything else about this client's PDFs, passed to the AI as notes. */
  instructions: string;
  /** A model id from PDF_MODELS; '' means the app's own model. */
  model: string;
}

export const PDF_OFF: PdfSettings = { enabled: false, labels: {}, instructions: '', model: '' };

/** Models a template can pick for reading its PDFs. Only offered when the AI provider is Anthropic. */
export const PDF_MODELS: { id: string; label: string }[] = [
  { id: '', label: 'App default' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5: fastest, lowest cost' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5: more accurate, good for scans' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5: most accurate, slowest' },
];

export const pdfModelsOffered = () => ((process.env.LLM_PROVIDER ?? '').trim().toLowerCase() === 'anthropic' ? PDF_MODELS : PDF_MODELS.slice(0, 1));
export const modelLabel = (id: string) => PDF_MODELS.find((m) => m.id === id)?.label.split(':')[0] ?? id;

const MAX_LABEL = 80;
const MAX_INSTRUCTIONS = 1000;

export const PDF_NEEDS_MIGRATION =
  'PDF settings need a one-time database update. Run supabase/migrations/20261220000100_pdf_extraction.sql in the Supabase SQL editor, then try again.';

/** True when a database error is only about the PDF settings column not existing yet. */
export const isMissingPdfColumn = (message: string | undefined) => !!message && /pdf_extraction/.test(message);

/** Make a stored value safe to use, whatever is in the column. */
function clean(raw: unknown): PdfSettings {
  if (!raw || typeof raw !== 'object') return PDF_OFF;
  const r = raw as Partial<PdfSettings>;
  const labels: Record<string, string> = {};
  if (r.labels && typeof r.labels === 'object') for (const [k, v] of Object.entries(r.labels)) if (typeof v === 'string' && v.trim()) labels[k] = v.trim();
  return {
    enabled: r.enabled === true,
    labels,
    instructions: typeof r.instructions === 'string' ? r.instructions : '',
    model: typeof r.model === 'string' && PDF_MODELS.some((m) => m.id === r.model) ? r.model : '',
  };
}

/** The setting of one rulebook version. Never throws: before the SQL update it reads as off, with available false. */
export async function readPdfSettings(versionId: string): Promise<{ settings: PdfSettings; available: boolean }> {
  const r = await db().from('rulebook_versions').select('pdf_extraction').eq('id', versionId).maybeSingle();
  if (r.error) return { settings: PDF_OFF, available: false };
  return { settings: clean((r.data as { pdf_extraction?: unknown } | null)?.pdf_extraction), available: true };
}

/** What the form sent. Labels are named pdf_label_<column index>; only real template columns are kept. */
export function parsePdfSettings(formData: FormData, columns: string[]): PdfSettings {
  const labels: Record<string, string> = {};
  for (const key of formData.keys()) {
    const m = /^pdf_label_(\d+)$/.exec(key);
    if (!m) continue;
    const col = columns[Number(m[1])];
    if (col === undefined) throw new UserError('A PDF label was sent for a column the template does not have. Reload the page and try again.');
    const v = String(formData.get(key) ?? '').trim();
    if (v.length > MAX_LABEL) throw new UserError(`The PDF label for ${col} is longer than ${MAX_LABEL} characters.`);
    if (v) labels[col] = v;
  }
  const instructions = String(formData.get('pdf_instructions') ?? '').trim();
  if (instructions.length > MAX_INSTRUCTIONS) throw new UserError(`Extra instructions can be up to ${MAX_INSTRUCTIONS} characters; these are ${instructions.length}.`);
  const model = String(formData.get('pdf_model') ?? '');
  if (!pdfModelsOffered().some((m) => m.id === model)) throw new UserError('Choose one of the listed AI models.');
  return { enabled: formData.get('pdf_enabled') === 'on', labels, instructions, model };
}

export async function savePdfSettings(versionId: string, settings: PdfSettings, actorId: string) {
  const sb = db();
  const v = (await sb.from('rulebook_versions').select('status').eq('id', versionId).maybeSingle()).data as { status: string } | null;
  if (!v) throw new UserError('That rulebook version no longer exists.');
  if (v.status !== 'draft') throw new UserError('Only a draft can be changed. Start a new draft first.');
  const r = await sb.from('rulebook_versions').update({ pdf_extraction: settings }).eq('id', versionId).select('id');
  if (isMissingPdfColumn(r.error?.message)) throw new UserError(PDF_NEEDS_MIGRATION);
  if (r.error) throw new Error(r.error.message);
  await sb.from('audit_log').insert({
    actor_id: actorId,
    action: 'rulebook.pdf_settings_set',
    entity_type: 'rulebook_version',
    entity_id: versionId,
    before: null,
    // Counts and the model only: labels and notes can name client specifics.
    after: { enabled: settings.enabled, labels: Object.keys(settings.labels).length, instructions: settings.instructions.length > 0, model: settings.model || 'default' },
  });
}

/**
 * A template version's CSV columns, its delimiter, and the first sample row as an example per column.
 * Shared by PDF extraction and the Reading from PDF settings.
 */
export async function readTemplateColumns(templateVersionId: string): Promise<{ columns: string[]; delimiter: string; examples: Record<string, string> }> {
  const sb = db();
  const tv = (await sb.from('template_versions').select('*').eq('id', templateVersionId).maybeSingle()).data as { file_path: string; csv_delimiter?: string } | null;
  if (!tv?.file_path) throw new UserError('This template has no template CSV, so there are no columns to read into.');
  const file = await sb.storage.from('templates').download(tv.file_path);
  if (file.error || !file.data) throw new UserError('Could not open the template CSV to find its columns.');
  const delimiter = tv.csv_delimiter || ',';
  const text = await file.data.text();
  let columns: string[];
  try {
    columns = readHeaders(text, delimiter);
  } catch (e) {
    if (e instanceof TemplateCsvError) throw new UserError(`The template CSV could not be read: ${e.message}`);
    throw e;
  }
  const sample = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { delimiter, preview: 2, skipEmptyLines: 'greedy' }).data[1] ?? [];
  return { columns, delimiter, examples: Object.fromEntries(columns.map((c, i) => [c, String(sample[i] ?? '').trim()])) };
}
