import { describe, expect, it } from 'vitest';
import {
  compareStrategies,
  mergeFieldProblems,
  pickEdgeCases,
  releaseSet,
  renderPiece,
  type CostRates,
  type PreviewRecord,
  type RecordRisk,
  type TemplateFieldInfo,
} from '../src';

const rates: CostRates = { currency: 'INR', printPerPiece: 2, postagePerPiece: 8, returnMailCost: 30, slaPenaltyPerDay: 1000 };

// 10 records: 6 clean, 2 warn-only (released even in partial), 2 holdable blockers
const risks: RecordRisk[] = [
  ...Array.from({ length: 6 }, (_, i) => ({ id: i + 1, holdable: false, worst: null })),
  { id: 7, holdable: false, worst: 'warning' as const },
  { id: 8, holdable: false, worst: 'warning' as const },
  { id: 9, holdable: true, worst: 'blocker' as const },
  { id: 10, holdable: true, worst: 'blocker' as const },
];

describe('releaseSet', () => {
  it('release_all sends everything', () => {
    expect(releaseSet('release_all', risks).released).toHaveLength(10);
  });
  it('partial holds only holdable records; warning-only records still go out', () => {
    const s = releaseSet('partial', risks);
    expect(s.held).toEqual([9, 10]);
    expect(s.released).toHaveLength(8);
  });
  it('hold_all and reject send nothing', () => {
    expect(releaseSet('hold_all', risks).released).toHaveLength(0);
    expect(releaseSet('reject', risks).held).toHaveLength(10);
  });
});

describe('compareStrategies', () => {
  const c = compareStrategies(risks, rates);

  it('release_all: mails all, pays for the two bad blockers and 20% of two warnings', () => {
    expect(c.release_all.mailingCost).toBe(100); // 10 * 10
    expect(c.release_all.expectedBadPieces).toBe(2.4); // 2*1 + 2*0.2
    expect(c.release_all.badMailCost).toBe(96); // 2.4 * (10 + 30)
    expect(c.release_all.slaPenalty).toBe(0);
    expect(c.release_all.total).toBe(196);
  });

  it('partial: mails 8, holds 2, pays the SLA penalty and only the warning-level bad-mail risk', () => {
    expect(c.partial.mailCount).toBe(8);
    expect(c.partial.heldCount).toBe(2);
    expect(c.partial.mailingCost).toBe(80);
    expect(c.partial.badMailCost).toBe(16); // 0.4 * 40
    expect(c.partial.slaPenalty).toBe(1000);
    expect(c.partial.total).toBe(1096);
  });

  it('hold_all and reject cost only the SLA penalty, reject being later', () => {
    expect(c.hold_all.total).toBe(1000);
    expect(c.reject.total).toBe(3000);
    expect(c.hold_all.mailCount).toBe(0);
  });

  it('partial with nothing to hold has no SLA penalty', () => {
    const clean = compareStrategies(risks.slice(0, 6), rates);
    expect(clean.partial.slaPenalty).toBe(0);
    expect(clean.partial.heldCount).toBe(0);
  });

  it('honours custom assumptions', () => {
    const c2 = compareStrategies(risks, rates, { holdDays: 2, rejectDays: 5, badMailRate: { blocker: 0.5, warning: 0, info: 0 } });
    expect(c2.hold_all.slaPenalty).toBe(2000);
    expect(c2.reject.slaPenalty).toBe(5000);
    expect(c2.release_all.expectedBadPieces).toBe(1);
  });
});

const fields: TemplateFieldInfo[] = [
  { name: 'FirstName', required: true, isAddress: false },
  { name: 'LastName', required: true, isAddress: false },
  { name: 'PIN', required: true, isAddress: true },
  { name: 'Addr1', required: true, isAddress: true },
  { name: 'City', required: true, isAddress: true },
  { name: 'State', required: false, isAddress: true },
  { name: 'AmountDue', required: true, isAddress: false },
];
const rec = (id: number, data: PreviewRecord['data'], hasOpenIssue = false): PreviewRecord => ({ id, rowNumber: id, data, hasOpenIssue });

describe('mergeFieldProblems (Dear NULL)', () => {
  it('finds placeholders, tokens and blank required fields; ignores blank optional fields', () => {
    const rs = [
      rec(1, { FirstName: 'NULL', LastName: 'Rao', State: '' }),
      rec(2, { FirstName: '[FIRST_NAME]', LastName: 'Singh' }),
      rec(3, { FirstName: 'Asha', LastName: '' }),
      rec(4, { FirstName: 'Meera', LastName: 'Iyer', State: '' }),
    ];
    const p = mergeFieldProblems(rs, fields);
    expect(p.map((x) => `${x.rowNumber}:${x.field}:${x.problem}`)).toEqual([
      '1:FirstName:placeholder value',
      '2:FirstName:unfilled merge token',
      '3:LastName:blank required field',
    ]);
  });
  it('does not flag a real name that merely contains "na"', () => {
    expect(mergeFieldProblems([rec(1, { FirstName: 'Nathan', LastName: 'Nash' })], fields)).toHaveLength(0);
  });
});

describe('pickEdgeCases', () => {
  it('picks the longest name and the record with the most blanks, merging reasons', () => {
    const rs = [
      rec(1, { FirstName: 'Al', LastName: 'Li', Addr1: '1 A St' }),
      rec(2, { FirstName: 'Bartholomew', LastName: 'Featherstonehaugh', Addr1: '2 B St' }),
      rec(3, { FirstName: 'Cy', LastName: '', Addr1: '' }, true),
    ];
    const picks = pickEdgeCases(rs);
    const reasonsFor = (id: number) => picks.find((p) => p.record.id === id)?.reasons ?? [];
    expect(reasonsFor(2)).toContain('longest name');
    expect(reasonsFor(3)).toContain('most blank fields');
    expect(reasonsFor(3)).toContain('still has an open issue');
    expect(new Set(picks.map((p) => p.record.id)).size).toBe(picks.length);
  });
  it('returns nothing for no records', () => expect(pickEdgeCases([])).toEqual([]));
});

describe('renderPiece', () => {
  it('builds a salutation, an ordered address block and the remaining fields', () => {
    const p = renderPiece({ FirstName: 'Asha', LastName: 'Rao', Addr1: '12 Main Road', City: 'Delhi', State: 'DL', PIN: '110001', AmountDue: '1500.00' }, fields);
    expect(p.salutation).toBe('Dear Asha,');
    expect(p.addressBlock).toEqual(['Asha Rao', '12 Main Road', 'Delhi', 'DL', '110001']);
    expect(p.details).toEqual([['AmountDue', '1500.00']]);
  });
  it('shows (blank) rather than a broken salutation', () => {
    expect(renderPiece({ FirstName: '' }, fields).salutation).toBe('Dear (blank),');
  });
});
