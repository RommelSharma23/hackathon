import 'server-only';
import { checkRulebook, IMPLEMENTED_CHECK_TYPES, type CheckType } from '@mailqa/rules-engine';
import { generateJsonFromPdf } from './llm';
import { db, must } from './supabase';
import { UserError } from './upload-csv';

const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_RULES = 40;
const SEVERITIES = ['blocker', 'warning', 'info'] as const;

/** What each check type expects in `params`. This is the contract the model has to meet. */
const PARAM_GUIDE: Record<string, string> = {
  required: '{} (fields lists the fields that must not be empty)',
  not_placeholder: '{"blocked": ["NULL","N/A","TEST","[*]"], "trim": true}  ("[*]" means any [BRACKETED] merge placeholder)',
  format: '{"regex": "^[1-9][0-9]{5}$"}  (a JavaScript regular expression the value must match)',
  length: '{"min": 2, "max": 40}  (either may be omitted)',
  allowed_values: '{"values": ["M","F"], "case_insensitive": false}',
  range: '{"min": 0, "max": 100000}  (either may be omitted)',
  cross_field: '{"if": {"field": "Country", "eq": "IN"}, "then": {"field": "PIN", "required": true}}',
  sum_check: '{"total": "Total", "parts": ["Item1","Item2"], "tolerance": 0.01}',
  pii: '{"patterns": ["card","aadhaar","pan","ssn"], "allowed_masked": true}',
  address: '{"lines": ["Addr1","Addr2"], "required": ["Addr1"], "pin_field": "PIN", "state_field": "State", "pin_regex": "^[1-9][0-9]{5}$", "max_line_length": 40, "normalise": {"Rd": "Road"}}',
};

export interface ExtractResult {
  added: { code: string; name: string }[];
  skipped: { name: string; reason: string }[];
}

interface Raw {
  name?: unknown;
  check_type?: unknown;
  fields?: unknown;
  params?: unknown;
  severity?: unknown;
  action?: unknown;
  message?: unknown;
  page?: unknown;
  section?: unknown;
  quote?: unknown;
  confidence?: unknown;
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

function buildPrompt(fields: { field_name: string; data_type: string; required: boolean; max_length: number | null; is_pii: boolean; is_address: boolean }[], lists: string[]): string {
  const fieldLines = fields
    .map((f) => `- ${f.field_name} (${f.data_type}${f.required ? ', required' : ''}${f.max_length ? `, max ${f.max_length} chars` : ''}${f.is_pii ? ', sensitive' : ''}${f.is_address ? ', address' : ''})`)
    .join('\n');
  const checkLines = IMPLEMENTED_CHECK_TYPES.map((t) => `- ${t}: params ${PARAM_GUIDE[t] ?? '{}'}`).join('\n');
  return `You read a client's data specification (the attached PDF) and turn its data-quality requirements into validation rules for a mail-merge file checker.

The checker runs on records whose fields are exactly these (use these names exactly, with this spelling and case):
${fieldLines}

Reference lists available to rules: ${lists.length ? lists.join(', ') : 'none'}.

Check types you may use, with the shape of "params" each one needs:
${checkLines}

Return ONLY a JSON array (at most ${MAX_RULES} items). Each item:
{
  "name": short rule name,
  "check_type": one of the check types above,
  "fields": [template field names the rule applies to],
  "params": object shaped as above,
  "severity": "blocker" | "warning" | "info",
  "action": "hold_record" | "warn",
  "message": one plain sentence an operator will read to understand why a record was flagged,
  "page": the PDF page number where the requirement is stated (integer),
  "section": the clause or section label, e.g. "4.2",
  "quote": the exact words from the PDF that state the requirement, copied verbatim, under 300 characters,
  "confidence": number from 0 to 1
}

Rules for you:
- Only include requirements the document actually states. Do not invent rules or add generic best practice.
- Only use field names from the list above. If a requirement concerns a field that is not in the list, leave it out.
- Only use a reference list that appears in the list above.
- Use "hold_record" for requirements that make a single record unmailable, and "warn" for the rest. Never use "block_job".
- One rule per requirement. When one requirement applies the same check with the same params to several fields, list those fields in a single rule instead of repeating it.
- If the document states no usable requirements, return [].`;
}

/** Read a spec PDF with Gemini and add what it finds to the draft as pending rules for review. */
export async function extractRulesFromPdf(args: { versionId: string; file: File; actorId: string }): Promise<ExtractResult> {
  const sb = db();
  const { file } = args;
  if (!file || file.size === 0) throw new UserError('Choose a PDF file.');
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new UserError('Only PDF files can be read for rules.');
  if (file.size > MAX_PDF_BYTES) throw new UserError('The PDF is larger than 15 MB. Split it or send only the data-requirements pages.');

  const version = (await sb.from('rulebook_versions').select('id, rulebook_id, status, template_version_id').eq('id', args.versionId).maybeSingle()).data as
    | { id: string; rulebook_id: string; status: string; template_version_id: string | null }
    | null;
  if (!version) throw new UserError('That rulebook version no longer exists.');
  if (version.status !== 'draft') throw new UserError('Rules can only be added to a draft. Start a new draft first.');
  if (!version.template_version_id) throw new UserError('This rulebook has no template yet, so there are no fields for rules to refer to.');

  const fields = must(
    await sb.from('template_fields').select('field_name, data_type, required, max_length, is_pii, is_address').eq('template_version_id', version.template_version_id).order('field_name'),
  ) as { field_name: string; data_type: string; required: boolean; max_length: number | null; is_pii: boolean; is_address: boolean }[];
  if (fields.length === 0) throw new UserError('The template has no fields yet. Add the template fields first.');
  const lists = (must(await sb.from('reference_lists').select('name').eq('rulebook_version_id', version.id)) as { name: string }[]).map((l) => l.name);

  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new UserError('That file is not a valid PDF.');

  const ai = await generateJsonFromPdf({ prompt: buildPrompt(fields, lists), pdf: buf });
  if (!ai.ok) throw new UserError(`Could not read the PDF. ${ai.reason}`);

  let raw: unknown;
  try {
    raw = JSON.parse(ai.text);
  } catch {
    throw new UserError('The AI answered, but not in a form that could be read. Try again.');
  }
  if (!Array.isArray(raw)) throw new UserError('The AI answered, but not with a list of rules. Try again.');

  // Keep the spec with the rulebook so each rule can point back to it.
  const safe = file.name.replace(/[^A-Za-z0-9._-]/g, '_');
  const path = `${version.rulebook_id}/${version.id}/${Date.now()}-${safe}`;
  const up = await sb.storage.from('rulebooks').upload(path, buf, { contentType: 'application/pdf' });
  if (up.error) throw new Error(up.error.message);
  const doc = must(
    await sb.from('source_documents').insert({ rulebook_version_id: version.id, file_path: path, file_type: 'pdf', uploaded_by: args.actorId }).select('id').single(),
  ) as { id: string };

  const existing = (must(await sb.from('rules').select('rule_code').eq('rulebook_version_id', version.id)) as { rule_code: string }[]).map((r) => r.rule_code);
  let n = existing.reduce((max, c) => Math.max(max, Number(/^EXT-(\d+)$/.exec(c)?.[1] ?? 0)), 0);

  const byLower = new Map(fields.map((f) => [f.field_name.toLowerCase(), f.field_name]));
  const result: ExtractResult = { added: [], skipped: [] };
  const rows: Record<string, unknown>[] = [];
  const candidates: { code: string; row: Record<string, unknown>; fields: string[]; checkType: CheckType; params: unknown }[] = [];

  for (const item of (raw as Raw[]).slice(0, MAX_RULES)) {
    const name = str(item?.name, 120) ?? 'Unnamed requirement';
    const checkType = typeof item?.check_type === 'string' ? (item.check_type as CheckType) : null;
    if (!checkType || !IMPLEMENTED_CHECK_TYPES.includes(checkType)) {
      result.skipped.push({ name, reason: `Check type "${String(item?.check_type)}" is not supported yet.` });
      continue;
    }
    const wanted = Array.isArray(item.fields) ? item.fields.filter((f): f is string => typeof f === 'string') : [];
    const resolved = wanted.map((f) => byLower.get(f.trim().toLowerCase()));
    if (resolved.some((f) => !f)) {
      result.skipped.push({ name, reason: `It refers to a field that is not in the template (${wanted.filter((_, i) => !resolved[i]).join(', ')}).` });
      continue;
    }
    const params = item.params && typeof item.params === 'object' && !Array.isArray(item.params) ? item.params : {};
    const severity = (SEVERITIES as readonly string[]).includes(String(item.severity)) ? String(item.severity) : 'warning';
    // The model never gets to reject a whole file on its own say-so. A reviewer can raise it to block_job.
    const action = String(item.action) === 'hold_record' ? 'hold_record' : 'warn';
    const page = typeof item.page === 'number' && Number.isInteger(item.page) && item.page > 0 ? item.page : null;
    const conf = typeof item.confidence === 'number' && item.confidence >= 0 && item.confidence <= 1 ? Math.round(item.confidence * 1000) / 1000 : null;

    n++;
    const code = `EXT-${String(n).padStart(3, '0')}`;
    const row = {
      rulebook_version_id: version.id,
      rule_code: code,
      name,
      kind: 'validation',
      fields: resolved as string[],
      check_type: checkType,
      params,
      severity,
      action,
      message: str(item.message, 300),
      source_document_id: doc.id,
      source_page: page,
      source_ref: str(item.section, 60),
      source_quote: str(item.quote, 400),
      extraction_confidence: conf,
      review_status: 'pending',
    };
    candidates.push({ code, row, fields: resolved as string[], checkType, params });
  }

  // Run the same conflict check the publish step uses, on each candidate as if approved, so
  // rules with bad params or fields never reach the draft.
  const bad = new Map<string, string>();
  const findings = checkRulebook({
    rules: candidates.map((c) => ({ ruleCode: c.code, kind: 'validation', reviewStatus: 'approved', fields: c.fields, checkType: c.checkType, params: c.params })),
    templateFields: fields.map((f) => ({ name: f.field_name, required: false })),
    referenceListNames: lists,
  });
  for (const f of findings) if (f.level === 'error' && f.ruleCode && !bad.has(f.ruleCode)) bad.set(f.ruleCode, f.message);

  for (const c of candidates) {
    const problem = bad.get(c.code);
    if (problem) result.skipped.push({ name: String(c.row.name), reason: problem });
    else {
      rows.push(c.row);
      result.added.push({ code: c.code, name: String(c.row.name) });
    }
  }

  if (rows.length) must(await sb.from('rules').insert(rows).select('id'));
  must(
    await sb
      .from('audit_log')
      .insert({ actor_id: args.actorId, action: 'rules.extracted_from_pdf', entity_type: 'rulebook_version', entity_id: version.id, before: null, after: { document: doc.id, added: result.added.length, skipped: result.skipped.length } })
      .select('id'),
  );
  return result;
}
