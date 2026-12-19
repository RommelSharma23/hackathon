import { describe, expect, it } from 'vitest';
import { flagRecordCounts, normalizeExtraction, rowsToCsv } from '../src';

const cols = ['account_no', 'customer_name', 'pin'];

describe('normalizeExtraction', () => {
  it('keeps only template columns, trims and stringifies values', () => {
    const rows = normalizeExtraction(
      { records: [{ values: { account_no: 4521, customer_name: '  Anil Kumar ', pin: '411001', extra: 'x' }, unsure: ['pin', 'nope'], page: 2 }] },
      cols,
      'a.pdf',
    );
    expect(rows).toEqual([{ values: { account_no: '4521', customer_name: 'Anil Kumar', pin: '411001' }, unsure: ['pin'], page: 2, source: 'a.pdf' }]);
  });

  it('fills missing columns with blanks and accepts bare objects and a bare array', () => {
    const rows = normalizeExtraction([{ account_no: '1' }], cols, 'b.pdf');
    expect(rows[0]!.values).toEqual({ account_no: '1', customer_name: '', pin: '' });
    expect(rows[0]!.page).toBeNull();
  });

  it('drops empty records and junk, and caps rows', () => {
    expect(normalizeExtraction({ records: [{ values: {} }, null, 'x', 3] }, cols, 'c.pdf')).toEqual([]);
    expect(normalizeExtraction('nonsense', cols, 'c.pdf')).toEqual([]);
    const many = { records: Array.from({ length: 5 }, (_, i) => ({ values: { account_no: String(i) } })) };
    expect(normalizeExtraction(many, cols, 'd.pdf', 3)).toHaveLength(3);
  });
});

describe('flagRecordCounts', () => {
  it('reports PDFs with no record', () => {
    expect(flagRecordCounts([{ source: 'a.pdf', rows: 1 }, { source: 'b.pdf', rows: 0 }]).empty).toEqual(['b.pdf']);
  });

  it('flags a multi-record PDF among single-record ones', () => {
    const r = flagRecordCounts([
      { source: 'a.pdf', rows: 1 },
      { source: 'b.pdf', rows: 1 },
      { source: 'c.pdf', rows: 1 },
      { source: 'd.pdf', rows: 2 },
    ]);
    expect(r.suspicious.map((s) => s.source)).toEqual(['d.pdf']);
    expect(r.suspicious[0]!.note).toContain('gave 2 records');
  });

  it('does not flag a lone register, or a register with a few bills', () => {
    expect(flagRecordCounts([{ source: 'reg.pdf', rows: 10 }]).suspicious).toEqual([]);
    expect(flagRecordCounts([{ source: 'reg.pdf', rows: 10 }, { source: 'b.pdf', rows: 1 }]).suspicious).toEqual([]);
  });
});

describe('rowsToCsv', () => {
  const rows = [{ account_no: '1', customer_name: 'Shree Traders, Pune', pin: '411|037' }, { account_no: '2', customer_name: 'He said "hi"', pin: '' }];

  it('quotes values holding the delimiter or quotes (comma)', () => {
    expect(rowsToCsv(rows, cols)).toBe('account_no,customer_name,pin\r\n1,"Shree Traders, Pune",411|037\r\n2,"He said ""hi""",\r\n');
  });

  it('uses the given delimiter (pipe, semicolon)', () => {
    expect(rowsToCsv(rows, cols, '|').split('\r\n')[1]).toBe('1|Shree Traders, Pune|"411|037"');
    expect(rowsToCsv([{ account_no: 'a;b' }], cols, ';').split('\r\n')[1]).toBe('"a;b";;');
  });

  it('quotes line breaks', () => {
    expect(rowsToCsv([{ account_no: 'x\ny' }], ['account_no'])).toBe('account_no\r\n"x\ny"\r\n');
  });
});
