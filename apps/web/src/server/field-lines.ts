/**
 * Template fields typed one per line, so a whole template can be set up without a form per field.
 *
 *   FirstName required max=40 from=first_name
 *   PIN text required max=6 address
 *   AccountNo pii
 *   AmountDue number required
 *
 * First word is the field name. Then, in any order: a type (text, number, date), required,
 * pii, address, max=<length>, from=<column in the client's CSV>. Blank lines and lines
 * starting with # are ignored. Spaces or commas both separate words.
 */

export interface ParsedField {
  name: string;
  data_type: 'text' | 'number' | 'date';
  required: boolean;
  max_length: number | null;
  is_pii: boolean;
  is_address: boolean;
  /** CSV column this field is filled from. Defaults to the field name. */
  from: string;
}

export class FieldLineError extends Error {}

const NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const COLUMN = /^[^\s,]{1,80}$/;
export const MAX_FIELDS = 60;

export function parseFieldLines(text: string): ParsedField[] {
  const out: ParsedField[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const at = `Line ${idx + 1}`;
    const [name, ...rest] = line.split(/[\s,]+/).filter(Boolean) as [string, ...string[]];
    if (!NAME.test(name)) throw new FieldLineError(`${at}: "${name}" is not a valid field name. Start with a letter; letters, digits and "_" only, up to 40 characters.`);
    if (seen.has(name.toLowerCase())) throw new FieldLineError(`${at}: ${name} appears twice.`);
    seen.add(name.toLowerCase());

    const f: ParsedField = { name, data_type: 'text', required: false, max_length: null, is_pii: false, is_address: false, from: name };
    for (const tok of rest) {
      const t = tok.toLowerCase();
      if (t === 'text' || t === 'number' || t === 'date') f.data_type = t;
      else if (t === 'required') f.required = true;
      else if (t === 'pii') f.is_pii = true;
      else if (t === 'address') f.is_address = true;
      else if (t.startsWith('max=')) {
        const n = t.slice(4);
        if (!/^\d{1,4}$/.test(n) || Number(n) < 1) throw new FieldLineError(`${at}: max= needs a whole number, like max=40.`);
        f.max_length = Number(n);
      } else if (t.startsWith('from=')) {
        const col = tok.slice(5);
        if (!COLUMN.test(col)) throw new FieldLineError(`${at}: from= needs a column name without spaces, like from=first_name.`);
        f.from = col;
      } else {
        throw new FieldLineError(`${at}: don't understand "${tok}". Use text, number, date, required, pii, address, max=N or from=column.`);
      }
    }
    out.push(f);
  });
  if (out.length === 0) throw new FieldLineError('Add at least one field.');
  if (out.length > MAX_FIELDS) throw new FieldLineError(`A template can have up to ${MAX_FIELDS} fields here. Add the rest later on the rulebook page.`);
  return out;
}
