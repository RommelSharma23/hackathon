export type FieldValues = Record<string, string | null | undefined>;

export interface PreviewRecord {
  id: number;
  rowNumber: number;
  data: FieldValues;
  hasOpenIssue: boolean;
}

export interface TemplateFieldInfo {
  name: string;
  required: boolean;
  isAddress: boolean;
}

const val = (d: FieldValues, f: string) => String(d[f] ?? '');
const isBlank = (s: string) => s.trim() === '';

/** Values that would print literally and look broken: NULL, N/A, test data, [MERGE_TOKENS]. */
const PLACEHOLDER = /^(null|n\/a|na|none|undefined|nan|test|tbd|xxx+|\?+)$/i;
const TOKEN = /\[[^\]]+\]|\{\{[^}]+\}\}|<<[^>]+>>/;

export interface MergeProblem {
  recordId: number;
  rowNumber: number;
  field: string;
  value: string;
  problem: 'blank required field' | 'placeholder value' | 'unfilled merge token';
}

/** "Dear NULL" check across the records that will be mailed. */
export function mergeFieldProblems(records: PreviewRecord[], fields: TemplateFieldInfo[]): MergeProblem[] {
  const required = new Set(fields.filter((f) => f.required).map((f) => f.name));
  const out: MergeProblem[] = [];
  for (const r of records) {
    for (const [field, raw] of Object.entries(r.data)) {
      const v = String(raw ?? '');
      const base = { recordId: r.id, rowNumber: r.rowNumber, field, value: v };
      if (isBlank(v)) {
        if (required.has(field)) out.push({ ...base, problem: 'blank required field' });
      } else if (TOKEN.test(v)) out.push({ ...base, problem: 'unfilled merge token' });
      else if (PLACEHOLDER.test(v.trim())) out.push({ ...base, problem: 'placeholder value' });
    }
  }
  return out;
}

/** Edge-case records worth eyeballing: the ones most likely to break a layout. */
export function pickEdgeCases(records: PreviewRecord[], max = 8): { record: PreviewRecord; reasons: string[] }[] {
  if (records.length === 0) return [];
  const picked = new Map<number, { record: PreviewRecord; reasons: string[] }>();
  const add = (r: PreviewRecord | undefined, reason: string) => {
    if (!r) return;
    const cur = picked.get(r.id);
    if (cur) cur.reasons.push(reason);
    else picked.set(r.id, { record: r, reasons: [reason] });
  };
  const maxBy = (score: (r: PreviewRecord) => number) =>
    records.reduce<PreviewRecord | undefined>((best, r) => (best === undefined || score(r) > score(best) ? r : best), undefined);

  const longest = (r: PreviewRecord) => Math.max(0, ...Object.values(r.data).map((v) => String(v ?? '').length));
  const blanks = (r: PreviewRecord) => Object.values(r.data).filter((v) => isBlank(String(v ?? ''))).length;
  const nameLen = (r: PreviewRecord) =>
    Object.entries(r.data).filter(([k]) => /name/i.test(k)).reduce((n, [, v]) => n + String(v ?? '').length, 0);

  add(maxBy(nameLen), 'longest name');
  add(maxBy(longest), 'longest field value');
  const mostBlank = maxBy(blanks);
  if (mostBlank && blanks(mostBlank) > 0) add(mostBlank, 'most blank fields');
  add(records.find((r) => r.hasOpenIssue), 'still has an open issue');
  add(records[0], 'first record');
  add(records[records.length - 1], 'last record');

  return [...picked.values()].slice(0, max);
}

const ADDRESS_ORDER = ['addr1', 'address1', 'address', 'addr2', 'address2', 'addr3', 'city', 'state', 'pin', 'pincode', 'zip', 'postcode', 'country'];
const rank = (name: string) => {
  const i = ADDRESS_ORDER.indexOf(name.toLowerCase());
  return i === -1 ? ADDRESS_ORDER.length : i;
};

/** A plain-text stand-in for the mail piece: salutation, address block, remaining fields. */
export function renderPiece(data: FieldValues, fields: TemplateFieldInfo[]) {
  const addr = fields.filter((f) => f.isAddress).sort((a, b) => rank(a.name) - rank(b.name));
  const nameFields = fields.filter((f) => !f.isAddress && /name/i.test(f.name));
  const rest = fields.filter((f) => !f.isAddress && !/name/i.test(f.name));
  const nameLine = nameFields.map((f) => val(data, f.name).trim()).filter(Boolean).join(' ');
  const first = fields.find((f) => /^first.?name$/i.test(f.name));
  return {
    salutation: `Dear ${first ? val(data, first.name).trim() || '(blank)' : nameLine || '(blank)'},`,
    addressBlock: [nameLine, ...addr.map((f) => val(data, f.name).trim())].filter((l) => l !== ''),
    details: rest.map((f) => [f.name, val(data, f.name)] as [string, string]),
  };
}
