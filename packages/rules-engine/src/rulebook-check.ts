import { validateRuleParams } from './engine';
import type { CheckType, Condition } from './types';

export interface DraftRule {
  ruleCode: string;
  kind: 'mapping' | 'validation';
  reviewStatus: 'pending' | 'approved' | 'edited' | 'rejected';
  // mapping
  sourceColumn?: string | null;
  targetField?: string | null;
  // validation
  fields?: string[];
  checkType?: CheckType | null;
  params?: unknown;
  condition?: Condition | null;
}

export interface RulebookFinding {
  level: 'error' | 'warning' | 'info';
  ruleCode: string | null;
  message: string;
}

export interface TemplateFieldInfo {
  name: string;
  required: boolean;
}

/** Rules that need at least one entry in `fields` to do anything. */
const NEEDS_FIELDS: CheckType[] = ['required', 'not_placeholder', 'format', 'length', 'allowed_values', 'range', 'pii'];

/** Every template field a validation rule reads, wherever it is named. */
function referencedFields(r: DraftRule): string[] {
  const p = (r.params ?? {}) as Record<string, unknown>;
  const out = [...(r.fields ?? [])];
  if (r.condition?.field) out.push(r.condition.field);
  if (r.checkType === 'cross_field') {
    const i = p.if as { field?: string } | undefined;
    const t = p.then as { field?: string } | undefined;
    if (i?.field) out.push(i.field);
    if (t?.field) out.push(t.field);
  }
  if (r.checkType === 'sum_check') {
    if (typeof p.total === 'string') out.push(p.total);
    if (Array.isArray(p.parts)) out.push(...p.parts.filter((x): x is string => typeof x === 'string'));
  }
  if (r.checkType === 'address') {
    if (Array.isArray(p.lines)) out.push(...p.lines.filter((x): x is string => typeof x === 'string'));
    out.push(typeof p.pin_field === 'string' ? p.pin_field : 'PIN', typeof p.state_field === 'string' ? p.state_field : 'State');
  }
  return [...new Set(out)];
}

const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

/**
 * Checks a rulebook version before it is published: every field a rule refers to must
 * exist in the template, params must be valid, and rules must not contradict, overlap
 * or repeat each other. Any `error` should block publishing.
 */
export function checkRulebook(input: {
  rules: DraftRule[];
  templateFields: TemplateFieldInfo[];
  referenceListNames: string[];
}): RulebookFinding[] {
  const { rules, templateFields, referenceListNames } = input;
  const out: RulebookFinding[] = [];
  const fieldSet = new Set(templateFields.map((f) => f.name));
  const lists = new Set(referenceListNames);
  const add = (level: RulebookFinding['level'], ruleCode: string | null, message: string) => out.push({ level, ruleCode, message });

  const active = rules.filter((r) => r.reviewStatus === 'approved' || r.reviewStatus === 'edited');
  const inactive = rules.length - active.length;
  if (inactive > 0)
    add('info', null, `${inactive} rule${inactive === 1 ? ' is' : 's are'} not approved and will not run. Approve or remove ${inactive === 1 ? 'it' : 'them'}.`);

  // --- mapping rules
  const mappings = active.filter((r) => r.kind === 'mapping');
  const byTarget = new Map<string, DraftRule[]>();
  for (const m of mappings) {
    if (!m.targetField || !m.sourceColumn) { add('error', m.ruleCode, 'Mapping needs both a source column and a target field.'); continue; }
    if (!fieldSet.has(m.targetField)) add('error', m.ruleCode, `Maps to "${m.targetField}", which is not a field in the template.`);
    byTarget.set(m.targetField, [...(byTarget.get(m.targetField) ?? []), m]);
  }
  for (const [target, rs] of byTarget)
    if (rs.length > 1) add('error', rs.map((r) => r.ruleCode).join(', '), `More than one mapping fills "${target}"; they conflict.`);
  for (const f of templateFields)
    if (f.required && !byTarget.has(f.name)) add('warning', null, `Required template field "${f.name}" has no mapping rule, so it will always be empty.`);

  // --- validation rules
  const validations = active.filter((r) => r.kind === 'validation');
  const seen = new Map<string, string>();
  const seenLoose = new Map<string, DraftRule>();
  for (const r of validations) {
    if (!r.checkType) { add('error', r.ruleCode, 'Validation rule has no check type.'); continue; }
    const problem = validateRuleParams(r.checkType, r.params);
    if (problem) add('error', r.ruleCode, problem);

    if (NEEDS_FIELDS.includes(r.checkType) && (r.fields ?? []).length === 0)
      add('error', r.ruleCode, `"${r.checkType}" rules must name at least one field.`);

    for (const f of referencedFields(r))
      if (!fieldSet.has(f)) add('error', r.ruleCode, `Refers to "${f}", which is not a field in the template.`);

    const listName = (r.params as { pin_matches_state?: unknown } | null)?.pin_matches_state;
    if (r.checkType === 'address' && typeof listName === 'string' && !lists.has(listName))
      add('error', r.ruleCode, `Address check uses reference list "${listName}", which this rulebook does not have.`);

    const fieldsKey = [...(r.fields ?? [])].sort().join(',');
    const exact = `${r.checkType}|${fieldsKey}|${stable(r.params)}|${stable(r.condition ?? null)}`;
    const prior = seen.get(exact);
    if (prior) add('warning', `${prior}, ${r.ruleCode}`, 'These two rules are identical; one is redundant.');
    else seen.set(exact, r.ruleCode);

    const loose = `${r.checkType}|${fieldsKey}|${stable(r.condition ?? null)}`;
    const other = seenLoose.get(loose);
    if (other && !prior && ['format', 'length', 'range', 'allowed_values'].includes(r.checkType))
      add('warning', `${other.ruleCode}, ${r.ruleCode}`, `Both apply "${r.checkType}" to the same field(s) with different settings; check they don't contradict.`);
    else if (!other) seenLoose.set(loose, r);
  }

  return out;
}

export const hasBlockingFindings = (fs: RulebookFinding[]) => fs.some((f) => f.level === 'error');
