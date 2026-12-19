import Papa from 'papaparse';
import { DELIMITER_CHOICES, describeDelimiter } from './csv-delimiter';
import { FieldLineError, MAX_FIELDS, parseFieldLines, type ParsedField } from './field-lines';

export class TemplateCsvError extends Error {}

/** Column names from the first row of a template CSV, read with the chosen delimiter. */
export function readHeaders(text: string, delimiter: string): string[] {
  const clean = text.replace(/^\uFEFF/, '');
  const first = Papa.parse<string[]>(clean, { delimiter, preview: 1, skipEmptyLines: 'greedy' }).data[0] ?? [];
  const headers = first.map((h) => String(h ?? '').trim());
  if (headers.length === 0 || headers.every((h) => !h)) throw new TemplateCsvError('The template CSV is empty. Its first row must list the column names.');

  // One column usually means the wrong delimiter was chosen. Say which one the file seems to use.
  if (headers.length === 1) {
    const line = clean.split(/\r?\n/, 1)[0] ?? '';
    const seen = DELIMITER_CHOICES.find((d) => d.char !== delimiter && line.includes(d.char));
    if (seen) throw new TemplateCsvError(`The first row has only one column with the ${describeDelimiter(delimiter)} delimiter, but it contains ${describeDelimiter(seen.char)}s. Choose ${describeDelimiter(seen.char)} as the delimiter.`);
  }
  if (headers.some((h) => !h)) throw new TemplateCsvError('Every column in the first row needs a name; one is blank.');
  const dupe = headers.find((h, i) => headers.findIndex((x) => x.toLowerCase() === h.toLowerCase()) !== i);
  if (dupe) throw new TemplateCsvError(`The column "${dupe}" appears twice in the first row.`);
  if (headers.length > MAX_FIELDS) throw new TemplateCsvError(`A template can have up to ${MAX_FIELDS} columns here; this file has ${headers.length}.`);
  return headers;
}

/** A column name made into a valid field name: letters, digits and "_", starting with a letter, up to 40 characters. */
function fieldName(col: string, taken: Set<string>): string {
  let n = col.replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!/^[A-Za-z]/.test(n)) n = `F_${n}`.replace(/_+$/, '');
  n = n.slice(0, 40) || 'Field';
  let out = n;
  for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${n.slice(0, 36)}_${i}`;
  taken.add(out.toLowerCase());
  return out;
}

/**
 * One field per CSV column, all optional text to begin with. Each line the person typed under "Field settings"
 * (e.g. `customer_name required max=40`) then changes the field it names, matched by field name or by column.
 */
export function fieldsFromHeaders(headers: string[], settings: string): ParsedField[] {
  const taken = new Set<string>();
  const fields: ParsedField[] = headers.map((col) => ({
    name: fieldName(col, taken), data_type: 'text', required: false, max_length: null, is_pii: false, is_address: false, from: col,
  }));

  const hasLines = settings.split(/\r?\n/).some((l) => l.trim() && !l.trim().startsWith('#'));
  if (!hasLines) return fields;

  let lines: ParsedField[];
  try {
    lines = parseFieldLines(settings);
  } catch (e) {
    if (e instanceof FieldLineError) throw new TemplateCsvError(e.message);
    throw e;
  }
  const lc = (s: string) => s.toLowerCase();
  for (const p of lines) {
    const at = fields.findIndex((f) => lc(f.name) === lc(p.name) || lc(f.from) === lc(p.name) || lc(f.from) === lc(p.from));
    if (at < 0) throw new TemplateCsvError(`Field settings: "${p.name}" is not a column in the template CSV. Its columns are: ${headers.join(', ')}.`);
    fields[at] = { ...p, from: lc(p.from) === lc(p.name) ? fields[at]!.from : p.from };
  }
  const names = new Set<string>();
  for (const f of fields) {
    if (names.has(lc(f.name))) throw new TemplateCsvError(`Field settings: two fields are now named ${f.name}.`);
    names.add(lc(f.name));
  }
  return fields;
}
