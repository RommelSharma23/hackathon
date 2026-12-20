import 'server-only';
import {
  ALL_CHECK_TYPES,
  checkRulebook,
  hasBlockingFindings,
  type CheckType,
  type DraftRule,
  type RulebookFinding,
} from '@mailqa/rules-engine';
import { db, must } from './supabase';
import { UserError } from './upload-csv';

export interface RulebookVersionRow {
  id: string;
  rulebook_id: string;
  version: number;
  status: 'draft' | 'in_review' | 'published' | 'retired';
  template_version_id: string | null;
  notes: string | null;
  published_at: string | null;
}

export interface RuleDbRow {
  id: string;
  rulebook_version_id: string;
  rule_code: string;
  name: string;
  kind: 'mapping' | 'validation';
  source_column: string | null;
  target_field: string | null;
  transform: unknown;
  fields: string[];
  check_type: CheckType | null;
  params: unknown;
  condition: unknown;
  severity: 'blocker' | 'warning' | 'info';
  action: 'block_job' | 'hold_record' | 'warn' | 'auto_fix';
  message: string | null;
  source_page: number | null;
  source_ref: string | null;
  source_quote: string | null;
  review_status: 'pending' | 'approved' | 'edited' | 'rejected';
}

export interface TemplateFieldRow {
  id: string;
  field_name: string;
  data_type: string;
  required: boolean;
  max_length: number | null;
  is_pii: boolean;
  is_address: boolean;
}

const SEVERITIES = ['blocker', 'warning', 'info'] as const;
const ACTIONS = ['block_job', 'hold_record', 'warn', 'auto_fix'] as const;
const REVIEW = ['pending', 'approved', 'edited', 'rejected'] as const;

async function audit(actorId: string, action: string, entityType: string, entityId: string, before: unknown, after: unknown) {
  must(await db().from('audit_log').insert({ actor_id: actorId, action, entity_type: entityType, entity_id: entityId, before, after }).select('id'));
}

// ------------------------------------------------------------------ reading

export async function listRulebooks() {
  const sb = db();
  const rulebooks = must(
    await sb.from('rulebooks').select('id, name, client_id, clients(name)').order('created_at'),
  ) as unknown as { id: string; name: string; client_id: string | null; clients: { name: string } | null }[];
  const versions = must(
    await sb.from('rulebook_versions').select('id, rulebook_id, version, status, published_at'),
  ) as { id: string; rulebook_id: string; version: number; status: string; published_at: string | null }[];
  return rulebooks.map((r) => {
    const vs = versions.filter((v) => v.rulebook_id === r.id).sort((a, b) => b.version - a.version);
    return {
      ...r,
      published: vs.find((v) => v.status === 'published') ?? null,
      draft: vs.find((v) => v.status === 'draft') ?? null,
    };
  });
}

export async function loadRulebookDetail(rulebookId: string, wantedVersionId?: string) {
  const sb = db();
  const rulebook = (
    await sb.from('rulebooks').select('id, name, client_id, clients(name)').eq('id', rulebookId).maybeSingle()
  ).data as unknown as { id: string; name: string; client_id: string | null; clients: { name: string } | null } | null;
  if (!rulebook) return null;

  const versions = (
    must(await sb.from('rulebook_versions').select('*').eq('rulebook_id', rulebookId).order('version', { ascending: false })) as RulebookVersionRow[]
  );
  const draft = versions.find((v) => v.status === 'draft') ?? null;
  const current =
    versions.find((v) => v.id === wantedVersionId) ?? draft ?? versions.find((v) => v.status === 'published') ?? versions[0] ?? null;

  let rules: RuleDbRow[] = [];
  let lists: { id: string; name: string; items: Record<string, unknown> }[] = [];
  let template: { id: string; template_id: string; version: number; status: string; file_path: string; fields: TemplateFieldRow[] } | null = null;
  let findings: RulebookFinding[] = [];

  if (current) {
    rules = must(await sb.from('rules').select('*').eq('rulebook_version_id', current.id).order('rule_code')) as RuleDbRow[];
    lists = must(await sb.from('reference_lists').select('id, name, items').eq('rulebook_version_id', current.id).order('name')) as typeof lists;
    if (current.template_version_id) {
      const tv = (await sb.from('template_versions').select('id, template_id, version, status, file_path').eq('id', current.template_version_id).maybeSingle()).data as
        | { id: string; template_id: string; version: number; status: string; file_path: string }
        | null;
      if (tv) {
        const fields = must(
          await sb.from('template_fields').select('id, field_name, data_type, required, max_length, is_pii, is_address').eq('template_version_id', tv.id).order('field_name'),
        ) as TemplateFieldRow[];
        template = { ...tv, fields };
      }
    }
    findings = checkRulebook({
      rules: rules.map(toDraftRule),
      templateFields: (template?.fields ?? []).map((f) => ({ name: f.field_name, required: f.required })),
      referenceListNames: lists.map((l) => l.name),
    });
  }
  return { rulebook, versions, draft, current, rules, lists, template, findings };
}

const toDraftRule = (r: RuleDbRow): DraftRule => ({
  ruleCode: r.rule_code,
  kind: r.kind,
  reviewStatus: r.review_status,
  sourceColumn: r.source_column,
  targetField: r.target_field,
  fields: r.fields,
  checkType: r.check_type,
  params: r.params,
  condition: r.condition as DraftRule['condition'],
});

// ------------------------------------------------------------------ drafts

async function requireDraft(versionId: string): Promise<RulebookVersionRow> {
  const v = (await db().from('rulebook_versions').select('*').eq('id', versionId).maybeSingle()).data as RulebookVersionRow | null;
  if (!v) throw new UserError('That rulebook version no longer exists.');
  if (v.status !== 'draft') throw new UserError('Only a draft can be changed. Start a new draft first.');
  return v;
}

function autoApprovalOf(source: RulebookVersionRow | undefined): Record<string, unknown> {
  const s = source as (RulebookVersionRow & { auto_approve_enabled?: boolean; auto_approve_min_clean_pct?: number | string }) | undefined;
  if (!s || s.auto_approve_enabled === undefined) return {};
  return { auto_approve_enabled: s.auto_approve_enabled, auto_approve_min_clean_pct: s.auto_approve_min_clean_pct };
}

function pdfSettingsOf(source: RulebookVersionRow | undefined): Record<string, unknown> {
  const s = source as (RulebookVersionRow & { pdf_extraction?: unknown }) | undefined;
  return s && s.pdf_extraction !== undefined ? { pdf_extraction: s.pdf_extraction } : {};
}

function automationOf(source: RulebookVersionRow | undefined): Record<string, unknown> {
  const s = source as (RulebookVersionRow & { automation?: unknown }) | undefined;
  return s && s.automation !== undefined ? { automation: s.automation } : {};
}

/** Create the next draft as a copy of the latest published version (rules, lists, template link). */
export async function startDraft(rulebookId: string, actorId: string): Promise<string> {
  const sb = db();
  const versions = must(await sb.from('rulebook_versions').select('*').eq('rulebook_id', rulebookId).order('version', { ascending: false })) as RulebookVersionRow[];
  const existing = versions.find((v) => v.status === 'draft');
  if (existing) return existing.id;
  const source = versions.find((v) => v.status === 'published') ?? versions[0];

  const draft = must(
    await sb
      .from('rulebook_versions')
      .insert({
        rulebook_id: rulebookId,
        version: (versions[0]?.version ?? 0) + 1,
        status: 'draft',
        template_version_id: source?.template_version_id ?? null,
        notes: source ? `Copied from v${source.version}` : null,
        created_by: actorId,
        // Carry the auto-approval setting forward. Absent (undefined) until the SQL update is run.
        ...autoApprovalOf(source),
        // Same for how its PDFs are read.
        ...pdfSettingsOf(source),
        // And where its files come from and go to.
        ...automationOf(source),
      })
      .select('id')
      .single(),
  ) as { id: string };

  if (source) {
    const rules = must(await sb.from('rules').select('*').eq('rulebook_version_id', source.id)) as Record<string, unknown>[];
    if (rules.length)
      must(await sb.from('rules').insert(rules.map(({ id: _id, created_at: _c, ...rest }) => ({ ...rest, rulebook_version_id: draft.id }))).select('id'));
    const lists = must(await sb.from('reference_lists').select('*').eq('rulebook_version_id', source.id)) as Record<string, unknown>[];
    if (lists.length)
      must(await sb.from('reference_lists').insert(lists.map(({ id: _id, created_at: _c, ...rest }) => ({ ...rest, rulebook_version_id: draft.id }))).select('id'));
  }
  await audit(actorId, 'rulebook.draft_started', 'rulebook_version', draft.id, null, { from: source?.id ?? null });
  return draft.id;
}

export async function discardDraft(versionId: string, actorId: string) {
  const sb = db();
  const v = await requireDraft(versionId);
  must(await sb.from('rulebook_versions').delete().eq('id', versionId).select('id'));
  // A draft template version made only for this draft is no longer needed.
  if (v.template_version_id) {
    const tv = (await sb.from('template_versions').select('id, status').eq('id', v.template_version_id).maybeSingle()).data as { id: string; status: string } | null;
    const used = must(await sb.from('rulebook_versions').select('id').eq('template_version_id', v.template_version_id).limit(1)) as unknown[];
    if (tv?.status === 'draft' && used.length === 0) await sb.from('template_versions').delete().eq('id', tv.id);
  }
  await audit(actorId, 'rulebook.draft_discarded', 'rulebook_version', versionId, null, null);
}

// ------------------------------------------------------------------ rules

function jsonField(formData: FormData, name: string, label: string): unknown {
  const raw = String(formData.get(name) ?? '').trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    throw new UserError(`${label} is not valid JSON.`);
  }
}

export async function saveRule(args: { versionId: string; ruleId: string | null; formData: FormData; actorId: string }) {
  const { versionId, ruleId, formData: f, actorId } = args;
  await requireDraft(versionId);

  const str = (k: string) => String(f.get(k) ?? '').trim();
  const kind = str('kind');
  if (kind !== 'mapping' && kind !== 'validation') throw new UserError('Choose a rule kind.');
  const ruleCode = str('rule_code');
  if (!/^[A-Za-z0-9_-]{2,30}$/.test(ruleCode)) throw new UserError('Rule code must be 2-30 letters, digits, "-" or "_" (e.g. VAL-004).');
  if (!str('name')) throw new UserError('Give the rule a name.');
  const review = str('review_status') || 'pending';
  if (!(REVIEW as readonly string[]).includes(review)) throw new UserError('Invalid review status.');
  const page = str('source_page');
  if (page && !/^\d+$/.test(page)) throw new UserError('Source page must be a number.');

  const row: Record<string, unknown> = {
    rulebook_version_id: versionId,
    rule_code: ruleCode,
    name: str('name'),
    kind,
    message: str('message') || null,
    source_ref: str('source_ref') || null,
    source_page: page ? Number(page) : null,
    source_quote: str('source_quote') || null,
    review_status: review,
    reviewed_by: review === 'pending' ? null : actorId,
    reviewed_at: review === 'pending' ? null : new Date().toISOString(),
  };

  if (kind === 'mapping') {
    if (!str('source_column') || !str('target_field')) throw new UserError('A mapping rule needs a source column and a target field.');
    const transform = jsonField(f, 'transform', 'Transform');
    if (transform !== null && (typeof transform !== 'object' || Array.isArray(transform))) throw new UserError('Transform must be a JSON object, e.g. {"trim":true}.');
    Object.assign(row, {
      source_column: str('source_column'), target_field: str('target_field'), transform,
      fields: [], check_type: null, params: {}, condition: null, severity: 'warning', action: 'warn',
    });
  } else {
    const checkType = str('check_type') as CheckType;
    if (!ALL_CHECK_TYPES.includes(checkType)) throw new UserError('Choose a check type.');
    const params = jsonField(f, 'params', 'Params') ?? {};
    if (typeof params !== 'object' || Array.isArray(params)) throw new UserError('Params must be a JSON object.');
    const condition = jsonField(f, 'condition', 'Condition');
    const severity = str('severity');
    const action = str('action');
    if (!(SEVERITIES as readonly string[]).includes(severity)) throw new UserError('Choose a severity.');
    if (!(ACTIONS as readonly string[]).includes(action)) throw new UserError('Choose an action.');
    Object.assign(row, {
      source_column: null, target_field: null, transform: null,
      fields: str('fields').split(',').map((s) => s.trim()).filter(Boolean),
      check_type: checkType, params, condition, severity, action,
    });
  }

  const sb = db();
  const res = ruleId
    ? await sb.from('rules').update(row).eq('id', ruleId).eq('rulebook_version_id', versionId).select('id').maybeSingle()
    : await sb.from('rules').insert(row).select('id').single();
  if (res.error) {
    if (/duplicate key|unique/i.test(res.error.message)) throw new UserError(`A rule with code ${ruleCode} already exists in this version.`);
    throw new Error(res.error.message);
  }
  if (!res.data) throw new UserError('That rule no longer exists.');
  await audit(actorId, ruleId ? 'rule.updated' : 'rule.created', 'rule', (res.data as { id: string }).id, null, row);
}

export async function deleteRule(args: { versionId: string; ruleId: string; actorId: string }) {
  await requireDraft(args.versionId);
  must(await db().from('rules').delete().eq('id', args.ruleId).eq('rulebook_version_id', args.versionId).select('id'));
  await audit(args.actorId, 'rule.deleted', 'rule', args.ruleId, null, null);
}

/** Quick approve or reject for a rule that came from the PDF reader (or anywhere else). */
export async function reviewRule(args: { versionId: string; ruleId: string; verdict: 'approved' | 'rejected'; actorId: string }) {
  await requireDraft(args.versionId);
  const res = await db()
    .from('rules')
    .update({ review_status: args.verdict, reviewed_by: args.actorId, reviewed_at: new Date().toISOString() })
    .eq('id', args.ruleId)
    .eq('rulebook_version_id', args.versionId)
    .select('id')
    .maybeSingle();
  if (res.error) throw new Error(res.error.message);
  if (!res.data) throw new UserError('That rule no longer exists.');
  await audit(args.actorId, `rule.${args.verdict}`, 'rule', args.ruleId, null, null);
}

export async function saveReferenceList(args: { versionId: string; name: string; itemsJson: string; actorId: string }) {
  await requireDraft(args.versionId);
  const name = args.name.trim();
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(name)) throw new UserError('List name: lowercase letters, digits and "_" (e.g. pin_to_state).');
  let items: unknown;
  try { items = JSON.parse(args.itemsJson); } catch { throw new UserError('List items are not valid JSON.'); }
  if (!items || typeof items !== 'object' || Array.isArray(items)) throw new UserError('List items must be a JSON object, e.g. {"110001":"DL"}.');
  must(await db().from('reference_lists').upsert({ rulebook_version_id: args.versionId, name, items }, { onConflict: 'rulebook_version_id,name' }).select('id'));
  await audit(args.actorId, 'reference_list.saved', 'reference_list', `${args.versionId}:${name}`, null, { name });
}

export async function deleteReferenceList(args: { versionId: string; name: string; actorId: string }) {
  await requireDraft(args.versionId);
  must(await db().from('reference_lists').delete().eq('rulebook_version_id', args.versionId).eq('name', args.name).select('id'));
  await audit(args.actorId, 'reference_list.deleted', 'reference_list', `${args.versionId}:${args.name}`, null, null);
}

// ------------------------------------------------------------------ template

/** The draft rulebook gets its own draft template version the first time its template is touched. */
async function ensureDraftTemplate(version: RulebookVersionRow): Promise<string> {
  const sb = db();
  if (!version.template_version_id) throw new UserError('This rulebook has no template yet.');
  const tv = must(await sb.from('template_versions').select('*').eq('id', version.template_version_id).single()) as {
    id: string; template_id: string; version: number; status: string; file_path: string; csv_delimiter?: string;
  };
  if (tv.status === 'draft') return tv.id;

  const latest = must(await sb.from('template_versions').select('version').eq('template_id', tv.template_id).order('version', { ascending: false }).limit(1)) as { version: number }[];
  const created = must(
    await sb
      .from('template_versions')
      .insert({ template_id: tv.template_id, version: (latest[0]?.version ?? tv.version) + 1, status: 'draft', file_path: tv.file_path, ...(tv.csv_delimiter ? { csv_delimiter: tv.csv_delimiter } : {}) })
      .select('id')
      .single(),
  ) as { id: string };
  const fields = must(await sb.from('template_fields').select('*').eq('template_version_id', tv.id)) as Record<string, unknown>[];
  if (fields.length)
    must(await sb.from('template_fields').insert(fields.map(({ id: _id, ...rest }) => ({ ...rest, template_version_id: created.id }))).select('id'));
  must(await sb.from('rulebook_versions').update({ template_version_id: created.id }).eq('id', version.id).select('id'));
  return created.id;
}

export async function addTemplateField(args: { versionId: string; formData: FormData; actorId: string }) {
  const f = args.formData;
  const version = await requireDraft(args.versionId);
  const name = String(f.get('field_name') ?? '').trim();
  if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name)) throw new UserError('Field name: start with a letter; letters, digits and "_" only.');
  const maxLen = String(f.get('max_length') ?? '').trim();
  if (maxLen && !/^\d+$/.test(maxLen)) throw new UserError('Max length must be a number.');
  const tvId = await ensureDraftTemplate(version);
  const res = await db().from('template_fields').insert({
    template_version_id: tvId,
    field_name: name,
    data_type: String(f.get('data_type') ?? 'text'),
    required: f.get('required') === 'on',
    max_length: maxLen ? Number(maxLen) : null,
    is_pii: f.get('is_pii') === 'on',
    is_address: f.get('is_address') === 'on',
  }).select('id');
  if (res.error) {
    if (/duplicate key|unique/i.test(res.error.message)) throw new UserError(`Field ${name} already exists in the template.`);
    throw new Error(res.error.message);
  }
  await audit(args.actorId, 'template_field.added', 'template_version', tvId, null, { name });
}

export async function removeTemplateField(args: { versionId: string; fieldId: string; actorId: string }) {
  const version = await requireDraft(args.versionId);
  const tvId = await ensureDraftTemplate(version);
  // Fields belong to the version being edited: if it was just cloned, the old field id is not in it.
  const field = (await db().from('template_fields').select('id, field_name, template_version_id').eq('id', args.fieldId).maybeSingle()).data as
    | { id: string; field_name: string; template_version_id: string }
    | null;
  if (!field) throw new UserError('That field no longer exists.');
  const target = field.template_version_id === tvId
    ? field.id
    : ((await db().from('template_fields').select('id').eq('template_version_id', tvId).eq('field_name', field.field_name).maybeSingle()).data as { id: string } | null)?.id;
  if (!target) throw new UserError('That field is not in the draft template.');
  must(await db().from('template_fields').delete().eq('id', target).select('id'));
  await audit(args.actorId, 'template_field.removed', 'template_version', tvId, { name: field.field_name }, null);
}

export async function uploadTemplateFile(args: { versionId: string; file: File; actorId: string }) {
  const version = await requireDraft(args.versionId);
  if (!args.file || args.file.size === 0) throw new UserError('Choose a template file.');
  if (args.file.size > 20 * 1024 * 1024) throw new UserError('Template files can be up to 20 MB.');
  const tvId = await ensureDraftTemplate(version);
  const tv = must(await db().from('template_versions').select('version, templates(client_id, id)').eq('id', tvId).single()) as unknown as {
    version: number; templates: { client_id: string; id: string };
  };
  const safe = args.file.name.replace(/[^A-Za-z0-9._-]/g, '_');
  const path = `${tv.templates.client_id}/${tv.templates.id}/v${tv.version}/${safe}`;
  const up = await db().storage.from('templates').upload(path, Buffer.from(await args.file.arrayBuffer()), { upsert: true, contentType: args.file.type || 'application/octet-stream' });
  if (up.error) throw new Error(up.error.message);
  must(await db().from('template_versions').update({ file_path: path }).eq('id', tvId).select('id'));
  await audit(args.actorId, 'template_file.uploaded', 'template_version', tvId, null, { path });
}

// ------------------------------------------------------------------ publish

export async function checkVersion(versionId: string): Promise<RulebookFinding[]> {
  const v = (await db().from('rulebook_versions').select('rulebook_id').eq('id', versionId).maybeSingle()).data as { rulebook_id: string } | null;
  if (!v) throw new UserError('That rulebook version no longer exists.');
  const d = await loadRulebookDetail(v.rulebook_id, versionId);
  return d?.findings ?? [];
}

/** Publish a draft: block on errors, then make it the live version and retire the old one. */
export async function publishDraft(args: { versionId: string; actorId: string }) {
  const sb = db();
  const version = await requireDraft(args.versionId);
  const findings = await checkVersion(args.versionId);
  const errors = findings.filter((f) => f.level === 'error');
  if (errors.length)
    throw new UserError(`Fix ${errors.length} error${errors.length === 1 ? '' : 's'} before publishing: ${errors.slice(0, 3).map((e) => e.message).join(' | ')}${errors.length > 3 ? ' …' : ''}`);
  if (hasBlockingFindings(findings)) throw new UserError('This rulebook has blocking problems.');

  const now = new Date().toISOString();
  must(await sb.from('rulebook_versions').update({ status: 'published', published_at: now, published_by: args.actorId }).eq('id', version.id).select('id'));
  must(await sb.from('rulebook_versions').update({ status: 'retired' }).eq('rulebook_id', version.rulebook_id).eq('status', 'published').neq('id', version.id).select('id'));

  if (version.template_version_id) {
    const tv = (await sb.from('template_versions').select('id, template_id, status').eq('id', version.template_version_id).maybeSingle()).data as
      | { id: string; template_id: string; status: string }
      | null;
    if (tv && tv.status === 'draft') {
      must(await sb.from('template_versions').update({ status: 'published', published_at: now }).eq('id', tv.id).select('id'));
      must(await sb.from('template_versions').update({ status: 'retired' }).eq('template_id', tv.template_id).eq('status', 'published').neq('id', tv.id).select('id'));
    }
  }
  await audit(args.actorId, 'rulebook.published', 'rulebook_version', version.id, null, { version: version.version });
}
