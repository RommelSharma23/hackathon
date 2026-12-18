import { describe, expect, it } from 'vitest';
import { checkRulebook, hasBlockingFindings, validateRuleParams, type DraftRule } from '../src';

const fields = [
  { name: 'FirstName', required: true },
  { name: 'PIN', required: true },
  { name: 'State', required: false },
  { name: 'Amt', required: false },
];

const map = (ruleCode: string, targetField: string, extra: Partial<DraftRule> = {}): DraftRule => ({
  ruleCode, kind: 'mapping', reviewStatus: 'approved', sourceColumn: 'col', targetField, ...extra,
});
const val = (ruleCode: string, checkType: DraftRule['checkType'], f: string[], params: unknown = {}, extra: Partial<DraftRule> = {}): DraftRule => ({
  ruleCode, kind: 'validation', reviewStatus: 'approved', checkType, fields: f, params, ...extra,
});

const base = [map('M1', 'FirstName'), map('M2', 'PIN')];
const run = (rules: DraftRule[], lists: string[] = []) =>
  checkRulebook({ rules, templateFields: fields, referenceListNames: lists });
const msgs = (fs: ReturnType<typeof run>, level: string) => fs.filter((f) => f.level === level).map((f) => f.message);

describe('validateRuleParams', () => {
  it('accepts valid params and explains invalid ones', () => {
    expect(validateRuleParams('format', { regex: '^a$' })).toBeNull();
    expect(validateRuleParams('format', {})).toMatch(/regex/);
  });
  it('rejects check types that are not implemented', () => {
    expect(validateRuleParams('unique', {})).toMatch(/not implemented/);
  });
});

describe('checkRulebook', () => {
  it('passes a consistent rulebook', () => {
    const fs = run([...base, val('V1', 'required', ['FirstName'])]);
    expect(hasBlockingFindings(fs)).toBe(false);
  });

  it('flags a mapping to a field the template does not have', () => {
    const fs = run([...base, map('M3', 'Nope')]);
    expect(msgs(fs, 'error').join()).toMatch(/"Nope".*not a field/);
  });

  it('flags two mappings that fill the same field', () => {
    const fs = run([...base, map('M3', 'PIN')]);
    expect(msgs(fs, 'error').join()).toMatch(/More than one mapping fills "PIN"/);
  });

  it('warns about a required field with no mapping', () => {
    const fs = run([map('M1', 'FirstName')]);
    expect(msgs(fs, 'warning').join()).toMatch(/"PIN" has no mapping/);
  });

  it('flags validation rules that read unknown fields, including inside params', () => {
    expect(hasBlockingFindings(run([...base, val('V1', 'required', ['Ghost'])]))).toBe(true);
    const cross = val('V2', 'cross_field', [], { if: { field: 'Country', eq: 'IN' }, then: { field: 'State', required: true } });
    expect(msgs(run([...base, cross]), 'error').join()).toMatch(/"Country"/);
  });

  it('flags invalid params and unimplemented check types', () => {
    expect(msgs(run([...base, val('V1', 'format', ['PIN'], {})]), 'error').join()).toMatch(/regex/);
    expect(msgs(run([...base, val('V2', 'unique', ['PIN'])]), 'error').join()).toMatch(/not implemented/);
  });

  it('requires fields for field-based checks', () => {
    expect(msgs(run([...base, val('V1', 'required', [])]), 'error').join()).toMatch(/at least one field/);
  });

  it('flags an address rule whose reference list is missing', () => {
    const addr = val('A1', 'address', ['PIN', 'State'], { lines: ['PIN', 'State'], pin_matches_state: 'pin_to_state' });
    expect(msgs(run([...base, addr]), 'error').join()).toMatch(/pin_to_state/);
    expect(hasBlockingFindings(run([...base, addr], ['pin_to_state']))).toBe(false);
  });

  it('warns on identical rules and on same-field rules with different settings', () => {
    const a = val('V1', 'length', ['FirstName'], { max: 40 });
    const same = val('V2', 'length', ['FirstName'], { max: 40 });
    const diff = val('V3', 'length', ['FirstName'], { max: 20 });
    expect(msgs(run([...base, a, same]), 'warning').join()).toMatch(/identical/);
    expect(msgs(run([...base, a, diff]), 'warning').join()).toMatch(/different settings/);
  });

  it('ignores rules that are not approved but says how many', () => {
    const bad = val('V1', 'required', ['Ghost'], {}, { reviewStatus: 'pending' });
    const fs = run([...base, bad]);
    expect(hasBlockingFindings(fs)).toBe(false);
    expect(msgs(fs, 'info').join()).toMatch(/1 rule is not approved/);
  });
});
