import { describe, expect, it } from 'vitest';
import {
  applyMapping,
  InvalidRuleParamsError,
  runValidation,
  UnsupportedCheckError,
  type CheckContext,
  type CheckType,
  type RecordData,
  type ValidationRule,
} from '../src';

const ctx: CheckContext = { referenceLists: { pin_to_state: { '110001': 'DL', '560001': 'KA' } } };

function rule(checkType: CheckType, fields: string[], params: unknown, extra: Partial<ValidationRule> = {}): ValidationRule {
  return { id: 'r1', ruleCode: 'T-1', name: 't', fields, checkType, params, severity: 'blocker', action: 'hold_record', ...extra };
}

const run = (data: RecordData, r: ValidationRule) => runValidation([{ rowNumber: 1, data }], [r], ctx);

describe('applyMapping', () => {
  it('maps columns, trims and title-cases', () => {
    const out = applyMapping({ first_name: '  aSHA ', state: 'dl' }, [
      { ruleCode: 'M1', sourceColumn: 'first_name', targetField: 'FirstName', transform: { trim: true, case: 'title' } },
      { ruleCode: 'M2', sourceColumn: 'state', targetField: 'State', transform: { case: 'upper' } },
    ]);
    expect(out).toEqual({ FirstName: 'Asha', State: 'DL' });
  });
});

describe('not_placeholder (Dear NULL)', () => {
  const r = rule('not_placeholder', ['FirstName'], { blocked: ['NULL', 'N/A', 'TEST', '[*]'] });
  it.each(['NULL', 'null', ' N/A ', 'test', '[FIRST_NAME]'])('flags %s', (v) => {
    expect(run({ FirstName: v }, r)).toHaveLength(1);
  });
  it('passes a real name and ignores blanks', () => {
    expect(run({ FirstName: 'Nullah' }, r)).toHaveLength(0);
    expect(run({ FirstName: '' }, r)).toHaveLength(0);
  });
});

describe('required / format / length / allowed_values / range', () => {
  it('required flags blanks', () => {
    expect(run({ A: '  ' }, rule('required', ['A'], {}))).toHaveLength(1);
  });
  it('format checks a 6-digit PIN', () => {
    const r = rule('format', ['PIN'], { regex: '^[1-9][0-9]{5}$' });
    expect(run({ PIN: '110001' }, r)).toHaveLength(0);
    expect(run({ PIN: '011001' }, r)).toHaveLength(1);
  });
  it('length enforces max', () => {
    expect(run({ A: 'x'.repeat(41) }, rule('length', ['A'], { max: 40 }))).toHaveLength(1);
  });
  it('allowed_values', () => {
    const r = rule('allowed_values', ['L'], { values: ['EN', 'HI'] });
    expect(run({ L: 'EN' }, r)).toHaveLength(0);
    expect(run({ L: 'FR' }, r)).toHaveLength(1);
  });
  it('range handles commas and non-numbers', () => {
    const r = rule('range', ['Amt'], { min: 0, max: 1000 });
    expect(run({ Amt: '1,000' }, r)).toHaveLength(0);
    expect(run({ Amt: '1001' }, r)).toHaveLength(1);
    expect(run({ Amt: 'abc' }, r)).toHaveLength(1);
  });
});

describe('cross_field and sum_check', () => {
  it('requires State when Country is IN', () => {
    const r = rule('cross_field', [], { if: { field: 'Country', eq: 'IN' }, then: { field: 'State', required: true } });
    expect(run({ Country: 'IN', State: '' }, r)).toHaveLength(1);
    expect(run({ Country: 'US', State: '' }, r)).toHaveLength(0);
  });
  it('sum_check compares items to total within tolerance', () => {
    const r = rule('sum_check', [], { total: 'T', parts: ['A', 'B'] });
    expect(run({ T: '30.00', A: '10', B: '20' }, r)).toHaveLength(0);
    expect(run({ T: '31.00', A: '10', B: '20' }, r)).toHaveLength(1);
  });
});

describe('pii (Sensitive data)', () => {
  const r = rule('pii', ['AccountNo'], { patterns: ['card', 'aadhaar', 'pan', 'ssn'] });
  it('flags a Luhn-valid card number', () => {
    expect(run({ AccountNo: '4111 1111 1111 1111' }, r)).toHaveLength(1);
  });
  it('flags Aadhaar, PAN and SSN shapes', () => {
    expect(run({ AccountNo: '2345 6789 0123' }, r)).toHaveLength(1);
    expect(run({ AccountNo: 'ABCDE1234F' }, r)).toHaveLength(1);
    expect(run({ AccountNo: '123-45-6789' }, r)).toHaveLength(1);
  });
  it('lets masked values and ordinary account numbers through', () => {
    expect(run({ AccountNo: '************1111' }, r)).toHaveLength(0);
    expect(run({ AccountNo: '1234567890' }, r)).toHaveLength(0);
  });
});

describe('address', () => {
  const params = {
    lines: ['Addr1', 'Addr2', 'City', 'State', 'PIN'],
    required: ['Addr1', 'City', 'PIN'],
    pin_regex: '^[1-9][0-9]{5}$',
    pin_matches_state: 'pin_to_state',
    max_line_length: 40,
    normalise: { Rd: 'Road' },
  };
  const r = rule('address', params.lines, params, { severity: 'warning', action: 'warn' });
  const good = { Addr1: '1 Main Road', Addr2: '', City: 'Delhi', State: 'DL', PIN: '110001' };

  it('passes a clean address', () => expect(run(good, r)).toHaveLength(0));
  it('flags missing required lines', () => {
    expect(run({ ...good, Addr1: '' }, r).map((i) => i.field)).toContain('Addr1');
  });
  it('flags a PIN/state mismatch and suggests the state', () => {
    const [issue] = run({ ...good, State: 'KA' }, r);
    expect(issue?.suggestedFix).toEqual({ State: 'DL' });
  });
  it('suggests expanding abbreviations', () => {
    const [issue] = run({ ...good, Addr1: '1 Main Rd.' }, r);
    expect(issue?.suggestedFix).toEqual({ Addr1: '1 Main Road' });
  });
});

describe('engine behaviour', () => {
  it('skips a rule when its condition is false', () => {
    const r = rule('required', ['A'], {}, { condition: { field: 'Kind', eq: 'X' } });
    expect(run({ Kind: 'Y', A: '' }, r)).toHaveLength(0);
    expect(run({ Kind: 'X', A: '' }, r)).toHaveLength(1);
  });
  it('carries rule metadata onto issues', () => {
    const [i] = run({ A: '' }, rule('required', ['A'], {}, { message: 'Needed.' }));
    expect(i).toMatchObject({ rowNumber: 1, ruleCode: 'T-1', severity: 'blocker', ruleMessage: 'Needed.' });
  });
  it('fails loudly on bad params and unimplemented check types', () => {
    expect(() => run({}, rule('format', ['A'], {}))).toThrow(InvalidRuleParamsError);
    expect(() => run({}, rule('unique', ['A'], {}))).toThrow(UnsupportedCheckError);
  });
});
