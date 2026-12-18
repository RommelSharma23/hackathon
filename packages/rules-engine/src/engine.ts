import { checks } from './checks';
import type { CheckContext, CheckType, Condition, Issue, MappingRule, RecordData, ValidationRule } from './types';

export class UnsupportedCheckError extends Error {
  constructor(public ruleCode: string, public checkType: string) {
    super(`Rule ${ruleCode}: check type "${checkType}" is not implemented yet.`);
  }
}

export class InvalidRuleParamsError extends Error {
  constructor(public ruleCode: string, detail: string) {
    super(`Rule ${ruleCode}: invalid params: ${detail}`);
  }
}

/** Check types that can actually run today (the rest are in the schema but not built). */
export const IMPLEMENTED_CHECK_TYPES = Object.keys(checks) as CheckType[];

/** null when the params are valid for this check type, otherwise a readable reason. */
export function validateRuleParams(checkType: CheckType, params: unknown): string | null {
  const check = checks[checkType];
  if (!check) return `Check type "${checkType}" is not implemented yet, so a job using this rule would fail.`;
  const r = check.schema.safeParse(params ?? {});
  return r.success ? null : r.error.issues.map((i) => `${i.path.join('.') || 'params'}: ${i.message}`).join('; ');
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** Mapping rules: CSV row (by column header) -> template fields. */
export function applyMapping(row: Record<string, string>, rules: MappingRule[]): RecordData {
  const out: RecordData = {};
  for (const r of rules) {
    let v = row[r.sourceColumn] ?? '';
    if (r.transform?.trim) v = v.trim();
    if (r.transform?.case === 'upper') v = v.toUpperCase();
    else if (r.transform?.case === 'lower') v = v.toLowerCase();
    else if (r.transform?.case === 'title') v = titleCase(v);
    out[r.targetField] = v;
  }
  return out;
}

export function evaluateCondition(cond: Condition | null | undefined, record: RecordData): boolean {
  if (!cond) return true;
  const v = String(record[cond.field] ?? '');
  if (cond.eq !== undefined && v !== cond.eq) return false;
  if (cond.neq !== undefined && v === cond.neq) return false;
  if (cond.in !== undefined && !cond.in.includes(v)) return false;
  return true;
}

/**
 * Runs validation rules over records. Rule params are parsed once up front, so a
 * bad rule fails loudly (before any record is checked) instead of silently passing.
 */
export function runValidation(
  records: { rowNumber: number; data: RecordData }[],
  rules: ValidationRule[],
  ctx: CheckContext,
): Issue[] {
  const prepared = rules.map((rule) => {
    const check = checks[rule.checkType];
    if (!check) throw new UnsupportedCheckError(rule.ruleCode, rule.checkType);
    const parsed = check.schema.safeParse(rule.params ?? {});
    if (!parsed.success) throw new InvalidRuleParamsError(rule.ruleCode, parsed.error.message);
    return { rule, check, params: parsed.data as unknown };
  });

  const issues: Issue[] = [];
  for (const { rowNumber, data } of records) {
    for (const { rule, check, params } of prepared) {
      if (!evaluateCondition(rule.condition, data)) continue;
      for (const f of check.run({ fields: rule.fields, params, record: data, ctx })) {
        issues.push({
          ...f,
          rowNumber,
          ruleId: rule.id,
          ruleCode: rule.ruleCode,
          severity: rule.severity,
          action: rule.action,
          ruleMessage: rule.message ?? null,
        });
      }
    }
  }
  return issues;
}
