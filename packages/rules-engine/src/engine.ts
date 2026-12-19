import { checks } from './checks';
import type { CheckContext, CheckType, Condition, Issue, MappingRule, RecordData, TransformStep, ValidationRule } from './types';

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

/** Rewrite a date from one layout to another, e.g. DD/MM/YYYY to YYYY-MM-DD. A value that does not fit is left as it was. */
export function reformatDate(value: string, from: string, to: string): string {
  const order: string[] = [];
  const pattern = from.replace(/YYYY|YY|MM|DD|[^YMD]+/g, (tok) => {
    if (tok === 'YYYY') return (order.push('Y'), '(\\d{4})');
    if (tok === 'YY') return (order.push('y'), '(\\d{2})');
    if (tok === 'MM') return (order.push('M'), '(\\d{1,2})');
    if (tok === 'DD') return (order.push('D'), '(\\d{1,2})');
    return tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  const m = new RegExp(`^${pattern}$`).exec(value.trim());
  if (!m) return value;
  const part: Record<string, number> = {};
  order.forEach((k, i) => (part[k] = Number(m[i + 1])));
  const year = part.Y ?? (part.y === undefined ? undefined : 2000 + part.y);
  const month = part.M;
  const day = part.D;
  if (month !== undefined && (month < 1 || month > 12)) return value;
  if (day !== undefined && (day < 1 || day > 31)) return value;
  const two = (n: number) => String(n).padStart(2, '0');
  return to.replace(/YYYY|YY|MM|DD/g, (tok) => {
    if (tok === 'YYYY') return year === undefined ? tok : String(year);
    if (tok === 'YY') return year === undefined ? tok : String(year % 100).padStart(2, '0');
    if (tok === 'MM') return month === undefined ? tok : two(month);
    return day === undefined ? tok : two(day);
  });
}

function applyStep(v: string, step: TransformStep): string {
  switch (step.op) {
    case 'trim': return v.trim();
    case 'upper': return v.toUpperCase();
    case 'lower': return v.toLowerCase();
    case 'title': return titleCase(v);
    case 'digits_only': return v.replace(/\D+/g, '');
    case 'collapse_spaces': return v.replace(/\s+/g, ' ').trim();
    case 'replace': return step.from === '' ? v : v.split(step.from).join(step.to);
    case 'pad_left': return v === '' ? v : v.padStart(step.length, step.char);
    case 'prefix': return v === '' ? v : step.value + v;
    case 'suffix': return v === '' ? v : v + step.value;
    case 'default': return v.trim() === '' ? step.value : v;
    case 'date': return reformatDate(v, step.from, step.to);
  }
}

/** Mapping rules: CSV row (by column header) -> template fields. */
export function applyMapping(row: Record<string, string>, rules: MappingRule[]): RecordData {
  const out: RecordData = {};
  for (const r of rules) {
    let v = row[r.sourceColumn] ?? '';
    if (r.transform?.trim) v = v.trim();
    if (r.transform?.case === 'upper') v = v.toUpperCase();
    else if (r.transform?.case === 'lower') v = v.toLowerCase();
    else if (r.transform?.case === 'title') v = titleCase(v);
    for (const step of r.transform?.steps ?? []) v = applyStep(v, step);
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
