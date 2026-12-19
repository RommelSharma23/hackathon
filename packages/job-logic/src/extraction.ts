/**
 * Records read out of PDFs by the AI, before they become a CSV. Pure functions only: the AI call,
 * storage and the review screen live in the web app.
 */

/** One record as read from a PDF, already limited to the template's columns. */
export interface ExtractedRow {
  values: Record<string, string>;
  /** Columns the AI said it was unsure about. */
  unsure: string[];
  /** Page the record was on, when the AI said. */
  page: number | null;
  /** The PDF the record came from. */
  source: string;
  /** A note for the reviewer about this row, e.g. that its PDF gave more records than expected. */
  note?: string;
}

const MAX_ROWS_PER_PDF = 1000;

/**
 * Turn the AI's answer for one PDF into rows. Keeps only the template's columns, makes every value a
 * trimmed string, and ignores anything that isn't a record. Never throws on odd input: a shape it can't
 * use gives no rows, which the caller reports as "no record found".
 */
export function normalizeExtraction(ai: unknown, columns: string[], source: string, maxRows = MAX_ROWS_PER_PDF): ExtractedRow[] {
  const list = Array.isArray(ai) ? ai : ai && typeof ai === 'object' && Array.isArray((ai as { records?: unknown }).records) ? (ai as { records: unknown[] }).records : [];
  const known = new Set(columns);
  const rows: ExtractedRow[] = [];
  for (const item of list) {
    if (rows.length >= maxRows) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as { values?: unknown; unsure?: unknown; page?: unknown };
    // Accept { values: {...} } and also a bare { col: value } object.
    const raw = rec.values && typeof rec.values === 'object' ? (rec.values as Record<string, unknown>) : (item as Record<string, unknown>);
    const values: Record<string, string> = {};
    for (const c of columns) values[c] = text(raw[c]);
    if (columns.every((c) => values[c] === '')) continue; // an empty record is not a record
    const unsure = Array.isArray(rec.unsure) ? [...new Set(rec.unsure.filter((u): u is string => typeof u === 'string' && known.has(u)))] : [];
    const page = typeof rec.page === 'number' && Number.isInteger(rec.page) && rec.page > 0 ? rec.page : null;
    rows.push({ values, unsure, page, source });
  }
  return rows;
}

function text(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

export interface PdfCount {
  source: string;
  rows: number;
}

export interface RecordCountCheck {
  /** PDFs where no record was found. */
  empty: string[];
  /** PDFs that gave more than one record in an upload of mostly single-record PDFs, with the note to show. */
  suspicious: { source: string; note: string }[];
}

/**
 * Look at how many records each PDF gave. A PDF with none is a failure to report. When most PDFs in
 * an upload are one record each (bills, letters), one that gave several may be one record read twice,
 * so flag it for the reviewer. A lone PDF with many records (a register) is normal and not flagged.
 */
export function flagRecordCounts(counts: PdfCount[]): RecordCountCheck {
  const empty = counts.filter((c) => c.rows === 0).map((c) => c.source);
  const found = counts.filter((c) => c.rows > 0);
  const singles = found.filter((c) => c.rows === 1).length;
  const mostlySingles = found.length >= 2 && singles / found.length > 0.5;
  const suspicious = mostlySingles
    ? found
        .filter((c) => c.rows > 1)
        .map((c) => ({ source: c.source, note: `${c.source} gave ${c.rows} records while the other PDFs gave one each: check it isn't one record read twice.` }))
    : [];
  return { empty, suspicious };
}

/** Rows as CSV text: a header row of the columns, then one line per row, quoted where needed. */
export function rowsToCsv(rows: Record<string, string>[], columns: string[], delimiter = ','): string {
  const cell = (v: string) => (v.includes(delimiter) || /["\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [columns, ...rows.map((r) => columns.map((c) => r[c] ?? ''))].map((line) => line.map(cell).join(delimiter)).join('\r\n') + '\r\n';
}
