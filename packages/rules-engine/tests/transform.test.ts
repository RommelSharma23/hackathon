import { describe, expect, it } from 'vitest';
import { applyMapping, reformatDate } from '../src';
import type { TransformStep } from '../src';

const run = (value: string, steps: TransformStep[]) =>
  applyMapping({ c: value }, [{ ruleCode: 'M', sourceColumn: 'c', targetField: 'F', transform: { steps } }]).F;

describe('transform steps', () => {
  it('runs in order', () => {
    expect(run('  asha   RAO ', [{ op: 'collapse_spaces' }, { op: 'title' }])).toBe('Asha Rao');
    expect(run(' ab ', [{ op: 'trim' }, { op: 'upper' }, { op: 'prefix', value: 'X-' }])).toBe('X-AB');
  });
  it('strips, replaces, pads and defaults', () => {
    expect(run('+91 98-765 43210', [{ op: 'digits_only' }])).toBe('919876543210');
    expect(run('a-b-c', [{ op: 'replace', from: '-', to: '' }])).toBe('abc');
    expect(run('42', [{ op: 'pad_left', length: 6, char: '0' }])).toBe('000042');
    expect(run('', [{ op: 'default', value: 'N/A' }])).toBe('N/A');
    expect(run('  ', [{ op: 'default', value: 'N/A' }])).toBe('N/A');
    expect(run('x', [{ op: 'default', value: 'N/A' }])).toBe('x');
  });
  it('leaves blanks alone for pad, prefix and suffix', () => {
    expect(run('', [{ op: 'pad_left', length: 4, char: '0' }])).toBe('');
    expect(run('', [{ op: 'prefix', value: 'EB' }])).toBe('');
  });
  it('still honours the older trim and case options', () => {
    expect(applyMapping({ c: ' hi ' }, [{ ruleCode: 'M', sourceColumn: 'c', targetField: 'F', transform: { trim: true, case: 'upper' } }]).F).toBe('HI');
  });
});

describe('reformatDate', () => {
  it('rewrites layouts', () => {
    expect(reformatDate('31/12/2026', 'DD/MM/YYYY', 'YYYY-MM-DD')).toBe('2026-12-31');
    expect(reformatDate('3/4/26', 'DD/MM/YY', 'YYYY-MM-DD')).toBe('2026-04-03');
    expect(reformatDate('2026-12-31', 'YYYY-MM-DD', 'DD.MM.YYYY')).toBe('31.12.2026');
  });
  it('leaves what does not fit untouched', () => {
    expect(reformatDate('2026-12-31', 'DD/MM/YYYY', 'YYYY-MM-DD')).toBe('2026-12-31');
    expect(reformatDate('31/13/2026', 'DD/MM/YYYY', 'YYYY-MM-DD')).toBe('31/13/2026');
    expect(reformatDate('', 'DD/MM/YYYY', 'YYYY-MM-DD')).toBe('');
  });
});
