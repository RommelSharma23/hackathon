import 'server-only';
import {
  applyMapping,
  runValidation,
  type CheckContext,
  type MappingRule,
  type RecordData,
  type Severity,
  type ValidationRule,
} from '@mailqa/rules-engine';
import { db, must } from './supabase';

export const SEVERITY_WEIGHT: Record<Severity, number> = { blocker: 1, warning: 0.4, info: 0.1 };

interface RuleRow {
  id: string;
  rule_code: string;
  name: string;
  kind: 'mapping' | 'validation';
  source_column: string | null;
  target_field: string | null;
  transform: MappingRule['transform'];
  fields: string[];
  check_type: ValidationRule['checkType'] | null;
  params: unknown;
  condition: ValidationRule['condition'];
  severity: Severity;
  action: ValidationRule['action'];
  message: string | null;
}

/** 0-100. Each record is penalised by its worst open issue, so one bad record counts once. */
export function healthScore(recordCount: number, worstPerRecord: Severity[]): number {
  if (recordCount === 0) return 100;
  const penalty = worstPerRecord.reduce((sum, s) => sum + SEVERITY_WEIGHT[s], 0);
  return Math.round(Math.max(0, 100 * (1 - penalty / recordCount)) * 100) / 100;
}

const shape = (v: string) => v.replace(/[A-Za-z]/g, 'A').replace(/\d/g, '9');

function profileColumns(headers: string[], rows: Record<string, string>[], jobId: string) {
  return headers.map((h) => {
    const values = rows.map((r) => (r[h] ?? '').trim());
    const filled = values.filter((v) => v !== '');
    const patterns = new Map<string, number>();
    for (const v of filled) patterns.set(shape(v), (patterns.get(shape(v)) ?? 0) + 1);
    const sorted = [...filled].sort();
    return {
      job_id: jobId,
      column_name: h,
      fill_rate: rows.length ? Math.round((filled.length / rows.length) * 10000) / 100 : 0,
      distinct_count: new Set(filled).size,
      top_patterns: [...patterns.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([pattern, count]) => ({ pattern, count })),
      min_value: sorted[0] ?? null,
      max_value: sorted[sorted.length - 1] ?? null,
    };
  });
}

/** The approved rules and reference lists of one rulebook version, ready for the engine. */
export async function loadRuleset(rulebookVersionId: string): Promise<{
  mappingRules: MappingRule[];
  validationRules: ValidationRule[];
  ctx: CheckContext;
}> {
  const sb = db();
  const ruleRows = must(
    // 'edited' means a person changed an extracted rule and it is live, same as the conflict check assumes.
    await sb.from('rules').select('*').eq('rulebook_version_id', rulebookVersionId).in('review_status', ['approved', 'edited']),
  ) as RuleRow[];
  const lists = must(
    await sb.from('reference_lists').select('name, items').eq('rulebook_version_id', rulebookVersionId),
  ) as { name: string; items: Record<string, string> }[];

  return {
    mappingRules: ruleRows
      .filter((r) => r.kind === 'mapping')
      .map((r) => ({
        ruleCode: r.rule_code,
        sourceColumn: r.source_column!,
        targetField: r.target_field!,
        transform: r.transform,
      })),
    validationRules: ruleRows
      .filter((r) => r.kind === 'validation')
      .map((r) => ({
        id: r.id,
        ruleCode: r.rule_code,
        name: r.name,
        fields: r.fields,
        checkType: r.check_type!,
        params: r.params,
        condition: r.condition,
        severity: r.severity,
        action: r.action,
        message: r.message,
      })),
    ctx: { referenceLists: Object.fromEntries(lists.map((l) => [l.name, l.items])) },
  };
}

/**
 * Step 2 (automatic checks): map CSV rows onto template fields, run every approved
 * rule in the job's rulebook version, store records / issues / profiles, set the
 * health score and move the job to `summary`.
 */
export async function runChecks(jobId: string, headers: string[], rows: Record<string, string>[]) {
  const sb = db();
  const job = must(await sb.from('jobs').select('id, rulebook_version_id').eq('id', jobId).single()) as {
    id: string;
    rulebook_version_id: string;
  };

  await sb.from('jobs').update({ status: 'checking' }).eq('id', jobId);

  const { mappingRules, validationRules, ctx } = await loadRuleset(job.rulebook_version_id);

  // Run first: a bad rule throws here, before anything is written for this job.
  const mapped = rows.map((row, i) => ({ rowNumber: i + 1, data: applyMapping(row, mappingRules) as RecordData }));
  const issues = runValidation(mapped, validationRules, ctx);

  // Template mismatch: the rulebook maps a CSV column that isn't in the file.
  const missingColumns = mappingRules.filter((m) => !headers.includes(m.sourceColumn));

  const inserted = must(
    await sb
      .from('records')
      .insert(
        rows.map((row, i) => ({
          job_id: jobId,
          row_number: i + 1,
          data: mapped[i]!.data,
          original_data: row,
          status: 'clean',
        })),
      )
      .select('id, row_number'),
  ) as { id: number; row_number: number }[];
  const idByRow = new Map(inserted.map((r) => [r.row_number, r.id]));

  const issueRows = [
    ...missingColumns.map((m) => ({
      job_id: jobId,
      record_id: null,
      rule_id: null,
      field: m.sourceColumn,
      severity: 'blocker' as const,
      message: `Column "${m.sourceColumn}" (mapped to ${m.targetField} by ${m.ruleCode}) is missing from the file.`,
      suggested_fix: null,
    })),
    ...issues.map((i) => ({
      job_id: jobId,
      record_id: idByRow.get(i.rowNumber)!,
      rule_id: i.ruleId,
      field: i.field,
      severity: i.severity,
      message: i.message,
      suggested_fix: i.suggestedFix ?? null,
    })),
  ];
  for (let i = 0; i < issueRows.length; i += 500)
    must(await sb.from('issues').insert(issueRows.slice(i, i + 500)).select('id'));

  const worst = new Map<number, Severity>();
  for (const i of issues) {
    const cur = worst.get(i.rowNumber);
    if (!cur || SEVERITY_WEIGHT[i.severity] > SEVERITY_WEIGHT[cur]) worst.set(i.rowNumber, i.severity);
  }
  const flaggedIds = [...worst.keys()].map((n) => idByRow.get(n)!);
  for (let i = 0; i < flaggedIds.length; i += 200)
    must(await sb.from('records').update({ status: 'flagged' }).in('id', flaggedIds.slice(i, i + 200)).select('id'));

  must(await sb.from('column_profiles').insert(profileColumns(headers, rows, jobId)).select('id'));

  // A missing column is a file-level blocker, so it caps the score rather than hiding in per-record math.
  const score = healthScore(rows.length, [...worst.values()]);
  must(
    await sb
      .from('jobs')
      .update({
        status: 'summary',
        record_count: rows.length,
        flagged_count: worst.size,
        health_score: missingColumns.length ? Math.min(score, 50) : score,
      })
      .eq('id', jobId)
      .select('id'),
  );
}
