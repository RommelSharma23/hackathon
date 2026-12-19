import 'server-only';
import { applyMapping, runValidation, type RecordData, type Severity } from '@mailqa/rules-engine';
import { db, must } from './supabase';
import { loadRuleset } from './run-checks';

/** How many past jobs and rows a test reads. Keeps one page load quick. */
const MAX_JOBS = 5;
const MAX_ROWS = 2000;

export interface RuleScore {
  ruleCode: string;
  name: string;
  severity: Severity;
  /** Rows this rule flagged. */
  failing: number;
  /** 0-100: share of rows that pass this rule. */
  passPct: number;
}

export interface VersionScore {
  rows: number;
  /** Rows with no issue at all, 0-100. */
  cleanPct: number;
  /** Rows with no blocker, 0-100. */
  noBlockerPct: number;
  rules: RuleScore[];
  /** Mapped CSV columns that were missing from at least one tested job. */
  missingColumns: string[];
}

export interface RuleTest {
  jobs: { id: string; name: string; rows: number }[];
  totalRows: number;
  tested: VersionScore;
  /** The published version, when the tested one is a different (draft) version. */
  published: (VersionScore & { version: number }) | null;
}

const pct = (n: number, d: number) => (d === 0 ? 100 : Math.round((n / d) * 1000) / 10);

interface TestJob {
  id: string;
  name: string;
  /** The raw CSV rows exactly as uploaded. */
  rows: Record<string, string>[];
}

function scoreVersion(
  ruleset: Awaited<ReturnType<typeof loadRuleset>>,
  jobs: TestJob[],
): VersionScore {
  const { mappingRules, validationRules, ctx } = ruleset;
  const failing = new Map<string, Set<string>>(); // ruleId -> "jobIdx:row"
  const worstRows = new Map<string, Severity>(); // "jobIdx:row" -> worst severity
  const missing = new Set<string>();
  let rows = 0;

  jobs.forEach((job, ji) => {
    const headers = new Set(job.rows.flatMap((r) => Object.keys(r)));
    for (const m of mappingRules) if (!headers.has(m.sourceColumn)) missing.add(m.sourceColumn);
    rows += job.rows.length;

    const mapped = job.rows.map((row, i) => ({ rowNumber: i + 1, data: applyMapping(row, mappingRules) as RecordData }));
    for (const issue of runValidation(mapped, validationRules, ctx)) {
      const key = `${ji}:${issue.rowNumber}`;
      if (!failing.has(issue.ruleId)) failing.set(issue.ruleId, new Set());
      failing.get(issue.ruleId)!.add(key);
      const cur = worstRows.get(key);
      if (!cur || (issue.severity === 'blocker' && cur !== 'blocker')) worstRows.set(key, issue.severity);
    }
  });

  const blockerRows = [...worstRows.values()].filter((s) => s === 'blocker').length;
  return {
    rows,
    cleanPct: pct(rows - worstRows.size, rows),
    noBlockerPct: pct(rows - blockerRows, rows),
    missingColumns: [...missing].sort(),
    rules: validationRules.map((r) => {
      const n = failing.get(r.id)?.size ?? 0;
      return { ruleCode: r.ruleCode, name: r.name, severity: r.severity, failing: n, passPct: pct(rows - n, rows) };
    }),
  };
}

/**
 * Dry run: re-check the raw rows of the most recent jobs for this rulebook against
 * one rulebook version, and report how many rows pass each rule. Read-only: nothing
 * is written, and the jobs themselves are untouched.
 */
export async function testRulebookVersion(rulebookId: string, versionId: string): Promise<RuleTest | null> {
  const sb = db();
  const versions = must(
    await sb.from('rulebook_versions').select('id, version, status').eq('rulebook_id', rulebookId),
  ) as { id: string; version: number; status: string }[];
  if (!versions.some((v) => v.id === versionId)) return null;

  const jobRows = must(
    await sb
      .from('jobs')
      .select('id, name, record_count')
      .in('rulebook_version_id', versions.map((v) => v.id))
      .order('created_at', { ascending: false })
      .limit(MAX_JOBS),
  ) as { id: string; name: string; record_count: number | null }[];

  const jobs: TestJob[] = [];
  let total = 0;
  for (const j of jobRows) {
    if (total >= MAX_ROWS) break;
    const recs = must(
      await sb.from('records').select('row_number, original_data').eq('job_id', j.id).order('row_number').limit(MAX_ROWS - total),
    ) as { row_number: number; original_data: Record<string, string> }[];
    if (recs.length === 0) continue;
    total += recs.length;
    jobs.push({ id: j.id, name: j.name, rows: recs.map((r) => r.original_data) });
  }
  if (jobs.length === 0) return { jobs: [], totalRows: 0, tested: scoreVersion(await loadRuleset(versionId), []), published: null };

  const tested = scoreVersion(await loadRuleset(versionId), jobs);
  const pub = versions.find((v) => v.status === 'published');
  const published =
    pub && pub.id !== versionId ? { ...scoreVersion(await loadRuleset(pub.id), jobs), version: pub.version } : null;

  return {
    jobs: jobs.map((j) => ({ id: j.id, name: j.name, rows: j.rows.length })),
    totalRows: total,
    tested,
    published,
  };
}
