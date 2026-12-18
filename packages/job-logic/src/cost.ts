export type Severity = 'blocker' | 'warning' | 'info';
export type ReleaseStrategy = 'release_all' | 'partial' | 'hold_all' | 'reject';
export const STRATEGIES: ReleaseStrategy[] = ['release_all', 'partial', 'hold_all', 'reject'];

export interface CostRates {
  currency: string;
  printPerPiece: number;
  postagePerPiece: number;
  returnMailCost: number;
  slaPenaltyPerDay: number;
}

/** What the cost model needs to know about one record. */
export interface RecordRisk {
  id: number;
  /** Has an open issue whose rule says to hold the record (or block the job). */
  holdable: boolean;
  /** Worst severity among the record's open issues, or null if none. */
  worst: Severity | null;
}

/**
 * The cost model's assumptions. They are inputs, not facts: the UI shows them next to
 * the numbers so a person can see what a figure rests on and change it.
 */
export interface CostAssumptions {
  /** Days late if mail is held while the records are fixed and the job is re-run. */
  holdDays: number;
  /** Days late if the file is rejected and the client must send a new one. */
  rejectDays: number;
  /** Chance that a piece with an open issue of this severity goes out wrong. */
  badMailRate: Record<Severity, number>;
}

export const DEFAULT_ASSUMPTIONS: CostAssumptions = {
  holdDays: 1,
  rejectDays: 3,
  badMailRate: { blocker: 1, warning: 0.2, info: 0 },
};

export interface StrategyOutcome {
  strategy: ReleaseStrategy;
  mailCount: number;
  heldCount: number;
  /** Print and postage for the pieces that go out now. */
  mailingCost: number;
  /** Expected cost of pieces that go out wrong: wasted piece, reprint and return mail. */
  badMailCost: number;
  expectedBadPieces: number;
  /** SLA penalty for mail that is held or not sent on time. */
  slaPenalty: number;
  total: number;
  /** Plain-language SLA effect. */
  slaEffect: string;
}

const money = (n: number) => Math.round(n * 100) / 100;

/** Which records go out now and which are held, for a strategy. */
export function releaseSet(strategy: ReleaseStrategy, records: RecordRisk[]): { released: number[]; held: number[] } {
  if (strategy === 'release_all') return { released: records.map((r) => r.id), held: [] };
  if (strategy === 'partial')
    return { released: records.filter((r) => !r.holdable).map((r) => r.id), held: records.filter((r) => r.holdable).map((r) => r.id) };
  return { released: [], held: records.map((r) => r.id) };
}

export function compareStrategies(
  records: RecordRisk[],
  rates: CostRates,
  assumptions: CostAssumptions = DEFAULT_ASSUMPTIONS,
): Record<ReleaseStrategy, StrategyOutcome> {
  const unit = rates.printPerPiece + rates.postagePerPiece;
  const byId = new Map(records.map((r) => [r.id, r]));

  const out = {} as Record<ReleaseStrategy, StrategyOutcome>;
  for (const strategy of STRATEGIES) {
    const { released, held } = releaseSet(strategy, records);

    let expectedBad = 0;
    for (const id of released) {
      const w = byId.get(id)?.worst;
      if (w) expectedBad += assumptions.badMailRate[w];
    }
    const mailingCost = released.length * unit;
    // A bad piece wastes its print and postage (a reprint costs the same again) and comes back as return mail.
    const badMailCost = expectedBad * (unit + rates.returnMailCost);

    let days = 0;
    let slaEffect = 'All mail goes out on time.';
    if (strategy === 'partial' && held.length > 0) {
      days = assumptions.holdDays;
      slaEffect = `${held.length} held record${held.length === 1 ? '' : 's'} miss the drop by about ${days} day${days === 1 ? '' : 's'}.`;
    } else if (strategy === 'hold_all' && records.length > 0) {
      days = assumptions.holdDays;
      slaEffect = `The whole job is about ${days} day${days === 1 ? '' : 's'} late while records are fixed and re-run.`;
    } else if (strategy === 'reject' && records.length > 0) {
      days = assumptions.rejectDays;
      slaEffect = `No mail until the client sends a new file, about ${days} day${days === 1 ? '' : 's'}.`;
    }
    const slaPenalty = days * rates.slaPenaltyPerDay;

    out[strategy] = {
      strategy,
      mailCount: released.length,
      heldCount: held.length,
      mailingCost: money(mailingCost),
      badMailCost: money(badMailCost),
      expectedBadPieces: Math.round(expectedBad * 100) / 100,
      slaPenalty: money(slaPenalty),
      total: money(mailingCost + badMailCost + slaPenalty),
      slaEffect,
    };
  }
  return out;
}
