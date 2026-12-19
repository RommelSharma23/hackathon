import 'server-only';
import { isMissingColumn, parseAutoApproval } from './auto-approval-config';
import { DelimiterError, resolveDelimiter } from './csv-delimiter';
import type { ParsedField } from './field-lines';
import { fieldsFromHeaders, readHeaders, TemplateCsvError } from './template-csv';
import { db, must } from './supabase';
import { UserError } from './upload-csv';

async function audit(actorId: string, action: string, entityType: string, entityId: string, after: unknown) {
  must(await db().from('audit_log').insert({ actor_id: actorId, action, entity_type: entityType, entity_id: entityId, before: null, after }).select('id'));
}

/**
 * Cost rates are no longer asked for when a template is made. A client that has none gets these, so the
 * Decide step can still price its options. They are placeholders, not the client's real rates.
 */
const DEFAULT_RATES = { currency: 'INR', print: 2.5, postage: 12, ret: 30, sla: 50000 };

/** A short unique client code from the name, e.g. "Acme Bank" -> ACMEBA. */
async function uniqueCode(name: string): Promise<string> {
  const base = name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'CLIENT';
  const taken = new Set((must(await db().from('clients').select('code').like('code', `${base}%`)) as { code: string }[]).map((c) => c.code));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 100; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
  throw new UserError('Could not make a unique client code. Use a different name.');
}

/** Starter rules that follow directly from the field settings the person just typed. */
function starterRules(fields: ParsedField[], versionId: string, actorId: string) {
  const now = new Date().toISOString();
  const base = { rulebook_version_id: versionId, review_status: 'approved', reviewed_by: actorId, reviewed_at: now };
  const rows: Record<string, unknown>[] = [];

  fields.forEach((f, i) =>
    rows.push({
      ...base,
      rule_code: `MAP-${String(i + 1).padStart(3, '0')}`,
      name: `${f.name} from ${f.from}`,
      kind: 'mapping',
      source_column: f.from,
      target_field: f.name,
      transform: { trim: true },
      fields: [],
      params: {},
      severity: 'warning',
      action: 'warn',
    }),
  );

  const validation = (code: string, name: string, checkType: string, on: string[], params: object, severity: string, action: string, message: string) =>
    rows.push({ ...base, rule_code: code, name, kind: 'validation', fields: on, check_type: checkType, params, severity, action, message });

  let v = 0;
  const code = () => `VAL-${String(++v).padStart(3, '0')}`;
  const required = fields.filter((f) => f.required).map((f) => f.name);
  if (required.length) validation(code(), 'Required fields filled', 'required', required, {}, 'blocker', 'hold_record', 'A field the template needs is empty, so the letter would print with a gap.');
  const requiredText = fields.filter((f) => f.required && f.data_type === 'text').map((f) => f.name);
  if (requiredText.length)
    validation(code(), 'No placeholder values', 'not_placeholder', requiredText, { blocked: ['NULL', 'N/A', 'NA', 'TEST', '[*]'], trim: true }, 'blocker', 'hold_record', 'A placeholder such as NULL or an unfilled [MERGE_TAG] would print as it is.');
  const byMax = new Map<number, string[]>();
  for (const f of fields) if (f.max_length) byMax.set(f.max_length, [...(byMax.get(f.max_length) ?? []), f.name]);
  for (const [max, names] of [...byMax].sort((a, b) => a[0] - b[0]))
    validation(code(), `Length up to ${max}`, 'length', names, { max }, 'warning', 'warn', `The value is longer than the ${max} characters the template has room for.`);
  const pii = fields.filter((f) => f.is_pii).map((f) => f.name);
  if (pii.length) validation(code(), 'No full sensitive numbers', 'pii', pii, { patterns: ['card', 'aadhaar', 'pan', 'ssn'], allowed_masked: true }, 'blocker', 'hold_record', 'This field holds what looks like a full card, ID or tax number. Only masked values may be printed.');
  return rows;
}

export interface NewTemplateResult {
  rulebookId: string;
  fields: number;
  rules: number;
  newClient: boolean;
  /** false when auto-approval was asked for but the database update for it has not been run. */
  autoApprovalSaved: boolean;
}

/** Create a template with its fields and an empty draft rulebook, for an existing or a new client. */
export async function createTemplate(args: { formData: FormData; actorId: string }): Promise<NewTemplateResult> {
  const { formData: f, actorId } = args;
  const sb = db();
  const str = (k: string) => String(f.get(k) ?? '').trim();

  const templateName = str('template_name');
  if (templateName.length < 2 || templateName.length > 80) throw new UserError('Give the template a name of 2 to 80 characters, like "Monthly statement".');
  const file = f.get('file');
  if (!(file instanceof File) || file.size === 0) throw new UserError('Choose the template file.');
  if (!file.name.toLowerCase().endsWith('.csv')) throw new UserError('The template file must be a .csv file. Its first row lists the columns the client sends.');
  if (file.size > 20 * 1024 * 1024) throw new UserError('Template files can be up to 20 MB.');

  // The template CSV's first row defines the fields; the delimiter says how to split it.
  let delimiter: string;
  let fields: ParsedField[];
  try {
    delimiter = resolveDelimiter(str('delimiter'), str('delimiter_custom'));
    const headers = readHeaders(new TextDecoder('utf-8').decode(await file.arrayBuffer()), delimiter);
    fields = fieldsFromHeaders(headers, str('fields'));
  } catch (e) {
    if (e instanceof TemplateCsvError || e instanceof DelimiterError) throw new UserError(e.message);
    throw e;
  }

  // Client: an existing one, or a new one. One without cost rates gets the defaults.
  let clientId = str('client_id');
  let clientName: string;
  let newClient = false;
  let rates: typeof DEFAULT_RATES | null = null;

  if (clientId) {
    const c = (await sb.from('clients').select('id, name').eq('id', clientId).maybeSingle()).data as { id: string; name: string } | null;
    if (!c) throw new UserError('That client no longer exists.');
    clientName = c.name;
    const has = (await sb.from('cost_rates').select('id').eq('client_id', clientId).maybeSingle()).data;
    if (!has) rates = DEFAULT_RATES;
  } else {
    clientName = str('new_client_name');
    if (clientName.length < 2 || clientName.length > 80) throw new UserError('Choose an existing client or give the new client a name.');
    rates = DEFAULT_RATES;
    newClient = true;
  }

  // Everything below creates rows. Remember what was made so a failure partway leaves nothing behind.
  const made: { table: string; id: string }[] = [];
  const stored: string[] = [];
  const insert = async <T extends { id: string }>(table: string, row: object): Promise<T> => {
    const r = must(await sb.from(table).insert(row).select('id').single()) as T;
    made.push({ table, id: r.id });
    return r;
  };
  try {
    if (newClient) clientId = (await insert<{ id: string }>('clients', { name: clientName, code: await uniqueCode(clientName) })).id;
    if (rates)
      must(await sb.from('cost_rates').insert({ client_id: clientId, currency: rates.currency, print_per_piece: rates.print, postage_per_piece: rates.postage, return_mail_cost: rates.ret, sla_penalty_per_day: rates.sla }).select('id'));

    const template = await insert<{ id: string }>('templates', { client_id: clientId, name: templateName });
    const safe = file.name.replace(/[^A-Za-z0-9._-]/g, '_');
    const path = `${clientId}/${template.id}/v1/${safe}`;
    const up = await sb.storage.from('templates').upload(path, Buffer.from(await file.arrayBuffer()), { upsert: true, contentType: 'text/csv' });
    if (up.error) throw new Error(up.error.message);
    stored.push(path);
    const tvRow = { template_id: template.id, version: 1, status: 'draft', file_path: path, created_by: actorId };
    let tv: { id: string };
    try {
      // A comma is the column default, so only another delimiter needs the column to exist.
      tv = await insert<{ id: string }>('template_versions', delimiter === ',' ? tvRow : { ...tvRow, csv_delimiter: delimiter });
    } catch (e) {
      if (delimiter !== ',' && isMissingColumn(e instanceof Error ? e.message : undefined))
        throw new UserError('Saving a delimiter other than a comma needs a one-time database update. Run supabase/migrations/20261219000200_template_csv_delimiter.sql in the Supabase SQL Editor, then try again.');
      throw e;
    }
    must(
      await sb
        .from('template_fields')
        .insert(fields.map((x) => ({ template_version_id: tv.id, field_name: x.name, data_type: x.data_type, required: x.required, max_length: x.max_length, is_pii: x.is_pii, is_address: x.is_address })))
        .select('id'),
    );

    const rulebook = await insert<{ id: string }>('rulebooks', { client_id: clientId, name: templateName });
    // Only sent when switched on, so a template without auto-approval never depends on the extra columns.
    const auto = parseAutoApproval(f);
    const baseVersion = { rulebook_id: rulebook.id, version: 1, status: 'draft', template_version_id: tv.id, notes: 'Created with the template', created_by: actorId };
    let version: { id: string };
    let autoApprovalSaved = true;
    try {
      version = await insert<{ id: string }>('rulebook_versions', {
        ...baseVersion,
        ...(auto.enabled ? { auto_approve_enabled: true, auto_approve_min_clean_pct: auto.minCleanPct } : {}),
      });
    } catch (e) {
      if (!auto.enabled || !isMissingColumn(e instanceof Error ? e.message : undefined)) throw e;
      // The auto-approval columns do not exist yet. Make the template anyway, without that setting.
      version = await insert<{ id: string }>('rulebook_versions', baseVersion);
      autoApprovalSaved = false;
    }

    const rules = str('starter_rules') === 'on' ? starterRules(fields, version.id, actorId) : [];
    if (rules.length) must(await sb.from('rules').insert(rules).select('id'));

    await audit(actorId, 'template.created', 'rulebook', rulebook.id, { template: templateName, client: clientName, newClient, fields: fields.length, rules: rules.length, autoApproval: auto.enabled ? auto.minCleanPct : null });
    return { rulebookId: rulebook.id, fields: fields.length, rules: rules.length, newClient, autoApprovalSaved };
  } catch (e) {
    // Deleting the client or template cascades to everything made under it.
    const roots = made.filter((m) => m.table === 'clients').concat(made.filter((m) => m.table === 'templates'), made.filter((m) => m.table === 'rulebooks'));
    for (const m of roots) await sb.from(m.table).delete().eq('id', m.id);
    if (rates && !newClient) await sb.from('cost_rates').delete().eq('client_id', clientId);
    if (stored.length) await sb.storage.from('templates').remove(stored);
    throw e;
  }
}
