import 'server-only';
import { isMissingColumn, NEEDS_MIGRATION, parseAutoApproval } from './auto-approval-config';
import { FieldLineError, parseFieldLines, type ParsedField } from './field-lines';
import { db, must } from './supabase';
import { UserError } from './upload-csv';

async function audit(actorId: string, action: string, entityType: string, entityId: string, after: unknown) {
  must(await db().from('audit_log').insert({ actor_id: actorId, action, entity_type: entityType, entity_id: entityId, before: null, after }).select('id'));
}

const money = (label: string, raw: FormDataEntryValue | null) => {
  const s = String(raw ?? '').trim();
  if (!/^\d{1,8}(\.\d{1,4})?$/.test(s)) throw new UserError(`${label} must be a number like 2.50.`);
  return Number(s);
};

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
  if (file.size > 20 * 1024 * 1024) throw new UserError('Template files can be up to 20 MB.');

  let fields: ParsedField[];
  try {
    fields = parseFieldLines(str('fields'));
  } catch (e) {
    if (e instanceof FieldLineError) throw new UserError(e.message);
    throw e;
  }

  // Client: an existing one, or a new one that needs cost rates so Decide can price its options.
  let clientId = str('client_id');
  let clientName: string;
  let newClient = false;
  let rates: { currency: string; print: number; postage: number; ret: number; sla: number } | null = null;
  const readRates = () => {
    const currency = str('currency').toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new UserError('Currency is a three-letter code like INR.');
    return { currency, print: money('Print cost per piece', f.get('print')), postage: money('Postage per piece', f.get('postage')), ret: money('Return mail cost', f.get('return_mail')), sla: money('SLA penalty per day', f.get('sla')) };
  };

  if (clientId) {
    const c = (await sb.from('clients').select('id, name').eq('id', clientId).maybeSingle()).data as { id: string; name: string } | null;
    if (!c) throw new UserError('That client no longer exists.');
    clientName = c.name;
    const has = (await sb.from('cost_rates').select('id').eq('client_id', clientId).maybeSingle()).data;
    if (!has && str('print')) rates = readRates();
  } else {
    clientName = str('new_client_name');
    if (clientName.length < 2 || clientName.length > 80) throw new UserError('Choose an existing client or give the new client a name.');
    rates = readRates();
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
    const up = await sb.storage.from('templates').upload(path, Buffer.from(await file.arrayBuffer()), { upsert: true, contentType: file.type || 'application/octet-stream' });
    if (up.error) throw new Error(up.error.message);
    stored.push(path);
    const tv = await insert<{ id: string }>('template_versions', { template_id: template.id, version: 1, status: 'draft', file_path: path, created_by: actorId });
    must(
      await sb
        .from('template_fields')
        .insert(fields.map((x) => ({ template_version_id: tv.id, field_name: x.name, data_type: x.data_type, required: x.required, max_length: x.max_length, is_pii: x.is_pii, is_address: x.is_address })))
        .select('id'),
    );

    const rulebook = await insert<{ id: string }>('rulebooks', { client_id: clientId, name: templateName });
    // Only sent when switched on, so a template without auto-approval never depends on the extra columns.
    const auto = parseAutoApproval(f);
    let version: { id: string };
    try {
      version = await insert<{ id: string }>('rulebook_versions', {
        rulebook_id: rulebook.id, version: 1, status: 'draft', template_version_id: tv.id, notes: 'Created with the template', created_by: actorId,
        ...(auto.enabled ? { auto_approve_enabled: true, auto_approve_min_clean_pct: auto.minCleanPct } : {}),
      });
    } catch (e) {
      if (isMissingColumn(e instanceof Error ? e.message : undefined)) throw new UserError(NEEDS_MIGRATION);
      throw e;
    }

    const rules = str('starter_rules') === 'on' ? starterRules(fields, version.id, actorId) : [];
    if (rules.length) must(await sb.from('rules').insert(rules).select('id'));

    await audit(actorId, 'template.created', 'rulebook', rulebook.id, { template: templateName, client: clientName, newClient, fields: fields.length, rules: rules.length, autoApproval: auto.enabled ? auto.minCleanPct : null });
    return { rulebookId: rulebook.id, fields: fields.length, rules: rules.length, newClient };
  } catch (e) {
    // Deleting the client or template cascades to everything made under it.
    const roots = made.filter((m) => m.table === 'clients').concat(made.filter((m) => m.table === 'templates'), made.filter((m) => m.table === 'rulebooks'));
    for (const m of roots) await sb.from(m.table).delete().eq('id', m.id);
    if (rates && !newClient) await sb.from('cost_rates').delete().eq('client_id', clientId);
    if (stored.length) await sb.storage.from('templates').remove(stored);
    throw e;
  }
}
