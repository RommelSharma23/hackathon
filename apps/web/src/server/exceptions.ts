import 'server-only';
import Papa from 'papaparse';
import { runValidation, type RecordData, type Severity } from '@mailqa/rules-engine';
import type { ActingUser } from './acting-as';
import { applySuggestion, editRecord } from './resolve';
import { REQUIRE_SECOND_APPROVER } from './policy';
import { loadRuleset } from './run-checks';
import { db, fetchAll, must } from './supabase';
import { UserError } from './upload-csv';
import { outputColumns, templateFields } from './workflow';

/**
 * The exceptions queue: records a partial release held back. A held record of a job that
 * has been released stays here until someone fixes it and releases it in a later batch, or
 * drops it with a reason. No schema change: "dropped" and "released later" live in the
 * audit log, and a late release flips the record to `released` like any other.
 */

const PAGE_SIZE = 25;
const chunks = <T>(xs: T[], n: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));

async function audit(actorId: string, action: string, entityType: string, entityId: string, before: unknown, after: unknown) {
  must(await db().from('audit_log').insert({ actor_id: actorId, action, entity_type: entityType, entity_id: entityId, before, after }).select('id'));
}

export interface ExceptionIssue {
  id: number;
  field: string | null;
  severity: Severity;
  message: string;
  suggested_fix: Record<string, string> | null;
  rule: { rule_code: string; name: string; action: string; check_type: string | null } | null;
}

export interface ExceptionRecord {
  id: number;
  job_id: string;
  row_number: number;
  data: RecordData;
  issues: ExceptionIssue[];
  /** null when the record can be released now, otherwise why not. */
  notReady: string | null;
}

export interface ExceptionGroup {
  job: { id: string; name: string; client_name: string | null };
  records: ExceptionRecord[];
}

interface IssueRow {
  id: number;
  record_id: number;
  field: string | null;
  severity: Severity;
  status: string;
  message: string;
  suggested_fix: Record<string, string> | null;
  rules: { rule_code: string; name: string; action: string; check_type: string | null } | null;
}

/** Record ids that someone has dropped from the queue. */
async function droppedIds(ids: number[]): Promise<Set<number>> {
  const out = new Set<number>();
  for (const c of chunks(ids.map(String), 200)) {
    const rows = must(await db().from('audit_log').select('entity_id').eq('action', 'exception.dropped').eq('entity_type', 'record').in('entity_id', c)) as { entity_id: string }[];
    rows.forEach((r) => out.add(Number(r.entity_id)));
  }
  return out;
}

async function issuesFor(recordIds: number[]): Promise<IssueRow[]> {
  const out: IssueRow[] = [];
  for (const c of chunks(recordIds, 200))
    out.push(
      ...(must(
        await db()
          .from('issues')
          .select('id, record_id, field, severity, status, message, suggested_fix, rules(rule_code, name, action, check_type)')
          .in('record_id', c)
          .order('id'),
      ) as unknown as IssueRow[]),
    );
  return out;
}

/** Why a record can't be released yet. Sensitive-data records need the full approval path, so they never go through here. */
function notReadyReason(rows: IssueRow[]): string | null {
  if (REQUIRE_SECOND_APPROVER && rows.some((i) => i.rules?.check_type === 'pii' && (i.status === 'open' || i.status === 'waived')))
    return 'It had a sensitive-data issue, which needs a second approver, so it cannot be released from here.';
  const open = rows.filter((i) => i.status === 'open' && (i.rules?.action === 'hold_record' || i.rules?.action === 'block_job'));
  if (open.length) return `${open.length} open issue${open.length === 1 ? ' still says' : 's still say'} to hold it.`;
  return null;
}

/** Every held record of a released job that has not been dropped, with the job it belongs to. */
async function loadLiveHeld() {
  const sb = db();
  const releases = must(
    await sb.from('releases').select('job_id, jobs(name, client_id, clients(name))'),
  ) as unknown as { job_id: string; jobs: { name: string; client_id: string; clients: { name: string } | null } | null }[];
  const jobById = new Map(releases.map((r) => [r.job_id, { id: r.job_id, name: r.jobs?.name ?? 'Unknown job', client_name: r.jobs?.clients?.name ?? null }]));
  const jobIds = [...jobById.keys()];

  const held: { id: number; job_id: string; row_number: number; data: RecordData }[] = [];
  for (const c of chunks(jobIds, 100))
    held.push(
      ...(await fetchAll<(typeof held)[number]>((from, to) =>
        sb.from('records').select('id, job_id, row_number, data').eq('status', 'held').in('job_id', c).order('id').range(from, to) as never,
      )),
    );
  const dropped = await droppedIds(held.map((h) => h.id));
  const live = held
    .filter((h) => !dropped.has(h.id))
    .sort((a, b) => (jobById.get(a.job_id)!.name.localeCompare(jobById.get(b.job_id)!.name)) || a.job_id.localeCompare(b.job_id) || a.row_number - b.row_number);
  return { jobById, live };
}

export async function loadExceptionQueue(page: number) {
  const sb = db();
  const { jobById, live } = await loadLiveHeld();

  const pages = Math.max(1, Math.ceil(live.length / PAGE_SIZE));
  const shown = live.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const issueRows = await issuesFor(shown.map((r) => r.id));

  const groups = new Map<string, ExceptionGroup>();
  for (const r of shown) {
    const mine = issueRows.filter((i) => i.record_id === r.id);
    const g = groups.get(r.job_id) ?? { job: jobById.get(r.job_id)!, records: [] };
    g.records.push({
      id: r.id,
      job_id: r.job_id,
      row_number: r.row_number,
      data: r.data,
      issues: mine
        .filter((i) => i.status === 'open')
        .map((i) => ({ id: i.id, field: i.field, severity: i.severity, message: i.message, suggested_fix: i.suggested_fix, rule: i.rules })),
      notReady: notReadyReason(mine),
    });
    groups.set(r.job_id, g);
  }

  const batches = (
    must(await sb.from('audit_log').select('created_at, after').eq('action', 'exceptions.released').order('created_at', { ascending: false }).limit(8)) as unknown as {
      created_at: string;
      after: { path: string; count: number; job_name?: string } | null;
    }[]
  ).filter((b) => b.after?.path);

  return { groups: [...groups.values()], total: live.length, jobs: new Set(live.map((r) => r.job_id)).size, page, pages, batches };
}

// ---------------------------------------------------------------- one record

/** A record that is still in the queue: held, in a released job, not dropped. */
async function queuedRecord(recordId: number) {
  const rec = (await db().from('records').select('id, job_id, row_number, data, status').eq('id', recordId).maybeSingle()).data as
    | { id: number; job_id: string; row_number: number; data: RecordData; status: string }
    | null;
  if (!rec || rec.status !== 'held') throw new UserError('That record is no longer in the exceptions queue.');
  const rel = (await db().from('releases').select('id').eq('job_id', rec.job_id).maybeSingle()).data;
  if (!rel) throw new UserError('That record belongs to a job that was held as a whole, not released.');
  if ((await droppedIds([rec.id])).has(rec.id)) throw new UserError('That record was already dropped.');
  return rec;
}

/** Re-run the job's own rules on one record after an edit, and update its issues to match. */
async function revalidate(rec: { id: number; job_id: string; row_number: number; data: RecordData }) {
  const sb = db();
  const job = (await sb.from('jobs').select('rulebook_version_id').eq('id', rec.job_id).single()).data as { rulebook_version_id: string };
  const { validationRules, ctx } = await loadRuleset(job.rulebook_version_id);
  const data = (must(await sb.from('records').select('data').eq('id', rec.id)) as { data: RecordData }[])[0]!.data;
  const found = runValidation([{ rowNumber: rec.row_number, data }], validationRules, ctx);

  const key = (ruleId: string | null, field: string | null, message: string) => `${ruleId}|${field}|${message}`;
  const existing = must(await sb.from('issues').select('id, rule_id, field, message, status').eq('record_id', rec.id)) as {
    id: number; rule_id: string | null; field: string | null; message: string; status: string;
  }[];
  const byKey = new Map(existing.map((e) => [key(e.rule_id, e.field, e.message), e]));
  const nowKeys = new Set(found.map((f) => key(f.ruleId, f.field, f.message)));
  const now = new Date().toISOString();

  const toFix = existing.filter((e) => e.status === 'open' && !nowKeys.has(key(e.rule_id, e.field, e.message))).map((e) => e.id);
  const toReopen = found.map((f) => byKey.get(key(f.ruleId, f.field, f.message))).filter((e) => e?.status === 'fixed').map((e) => e!.id);
  const toInsert = found
    .filter((f) => !byKey.has(key(f.ruleId, f.field, f.message)))
    .map((f) => ({ job_id: rec.job_id, record_id: rec.id, rule_id: f.ruleId, field: f.field, severity: f.severity, message: f.message, suggested_fix: f.suggestedFix ?? null, detected_in: 'recheck' }));

  if (toFix.length) must(await sb.from('issues').update({ status: 'fixed', resolved_at: now }).in('id', toFix).select('id'));
  if (toReopen.length) must(await sb.from('issues').update({ status: 'open', resolved_at: null }).in('id', toReopen).select('id'));
  if (toInsert.length) must(await sb.from('issues').insert(toInsert).select('id'));
  return { fixed: toFix.length, added: toInsert.length };
}

export async function saveExceptionRecord(args: { recordId: number; changes: Record<string, string>; user: ActingUser }): Promise<string> {
  const rec = await queuedRecord(args.recordId);
  const n = await editRecord({ jobId: rec.job_id, recordId: rec.id, changes: args.changes, actorId: args.user.id, exception: true });
  if (n === 0) return 'No changes to save.';
  const r = await revalidate(rec);
  return `Saved ${n} change${n === 1 ? '' : 's'}. Re-checked: ${r.fixed} issue${r.fixed === 1 ? '' : 's'} cleared${r.added ? `, ${r.added} new` : ''}.`;
}

export async function applyExceptionSuggestion(args: { issueId: number; user: ActingUser }): Promise<string> {
  const issue = (await db().from('issues').select('record_id').eq('id', args.issueId).maybeSingle()).data as { record_id: number | null } | null;
  if (!issue?.record_id) throw new UserError('That issue is not on a record.');
  const rec = await queuedRecord(issue.record_id);
  await applySuggestion({ jobId: rec.job_id, issueId: args.issueId, actorId: args.user.id, exception: true });
  const r = await revalidate(rec);
  return `Suggestion applied. Re-checked: ${r.fixed} issue${r.fixed === 1 ? '' : 's'} cleared${r.added ? `, ${r.added} new` : ''}.`;
}

export async function dropExceptionRecord(args: { recordId: number; reason: string; user: ActingUser }): Promise<string> {
  const reason = args.reason.trim();
  if (reason.length < 10) throw new UserError('Give a reason of at least 10 characters to drop a record.');
  const rec = await queuedRecord(args.recordId);
  await audit(args.user.id, 'exception.dropped', 'record', String(rec.id), null, { reason, job_id: rec.job_id, row_number: rec.row_number });
  return `Row ${rec.row_number} dropped. It will not be mailed.`;
}

// ---------------------------------------------------------------- late release

/** Release fixed records from one job as a late batch and return the file for the print room. */
export async function releaseExceptions(args: { jobId: string; recordIds: number[]; comment: string; user: ActingUser }): Promise<{ count: number; path: string }> {
  const { jobId, recordIds, user } = args;
  const comment = args.comment.trim();
  if (user.role !== 'supervisor' && user.role !== 'admin') throw new UserError('Only a supervisor or admin can release held records.');
  if (recordIds.length === 0) throw new UserError('Tick at least one record to release.');
  if (comment.length < 10) throw new UserError('Add a note of at least 10 characters saying why these are safe to release.');
  const sb = db();

  const job = (await sb.from('jobs').select('id, name, client_id, rulebook_version_id, template_version_id').eq('id', jobId).maybeSingle()).data as
    | { id: string; name: string; client_id: string; rulebook_version_id: string; template_version_id: string }
    | null;
  if (!job) throw new UserError('That job no longer exists.');
  if (!(await sb.from('releases').select('id').eq('job_id', jobId).maybeSingle()).data) throw new UserError('That job was not released, so its records cannot be released late.');

  const recs: { id: number; row_number: number; data: RecordData; status: string }[] = [];
  for (const c of chunks(recordIds, 200))
    recs.push(...(must(await sb.from('records').select('id, row_number, data, status').eq('job_id', jobId).in('id', c)) as typeof recs));
  if (recs.length !== new Set(recordIds).size) throw new UserError('Some of those records are not part of this job.');
  if (recs.some((r) => r.status !== 'held')) throw new UserError('Some of those records are no longer held. Reload the page.');
  const dropped = await droppedIds(recs.map((r) => r.id));
  if (dropped.size) throw new UserError('Some of those records were dropped.');

  const issueRows = await issuesFor(recs.map((r) => r.id));
  const blocked = recs
    .map((r) => ({ r, why: notReadyReason(issueRows.filter((i) => i.record_id === r.id)) }))
    .filter((x) => x.why);
  if (blocked.length)
    throw new UserError(`Not released. Row ${blocked.map((b) => b.r.row_number).join(', ')}: ${blocked[0]!.why}`);

  recs.sort((a, b) => a.row_number - b.row_number);
  const columns = await outputColumns(jobId, job.rulebook_version_id, await templateFields(job.template_version_id), recs[0]!.data);
  const csv = Papa.unparse({ fields: columns, data: recs.map((r) => columns.map((c) => r.data[c] ?? '')) });

  const path = `${job.client_id}/${jobId}/late-release-${Date.now()}.csv`;
  const up = await sb.storage.from('outputs').upload(path, Buffer.from(csv, 'utf8'), { contentType: 'text/csv' });
  if (up.error) throw new Error(up.error.message);

  for (const c of chunks(recs.map((r) => r.id), 200)) must(await sb.from('records').update({ status: 'released' }).in('id', c).select('id'));
  await audit(user.id, 'exceptions.released', 'job', jobId, null, { path, count: recs.length, job_name: job.name, records: recs.map((r) => r.id), comment });
  return { count: recs.length, path };
}

/** A late-release file, but only one this app actually made (it must be in the audit log). */
export async function downloadLateRelease(path: string): Promise<{ bytes: ArrayBuffer; name: string } | null> {
  const known = (await db().from('audit_log').select('id').eq('action', 'exceptions.released').eq('after->>path', path).limit(1)).data ?? [];
  if (known.length === 0) return null;
  const file = await db().storage.from('outputs').download(path);
  if (file.error || !file.data) return null;
  return { bytes: await file.data.arrayBuffer(), name: path.split('/').pop() ?? 'late-release.csv' };
}


// ---------------------------------------------------------------- by problem

export interface ProblemGroup {
  /** rule code + field. Forms send this back and the server rebuilds the group from it. */
  key: string;
  ruleCode: string;
  ruleName: string;
  checkType: string | null;
  field: string | null;
  severity: Severity;
  issueCount: number;
  recordCount: number;
  /** Open issues in the group that carry a suggested fix. */
  fixable: number;
  messages: string[];
  jobs: { id: string; name: string; records: number }[];
  examples: { jobId: string; jobName: string; rowNumber: number }[];
  rulebookId: string | null;
  /** The biggest share of one job's rows that fail this rule, 0-100. */
  worstSharePct: number;
  recommendation: { kind: 'ask_client' | 'fix_rule' | 'apply_fix'; title: string; detail: string };
  clientNote: string;
}

const SEV_ORDER: Record<Severity, number> = { info: 0, warning: 1, blocker: 2 };
const FIX_BATCH = 40;

/** A group is mostly-failing when this share of one job's rows breaks the same rule. */
const SYSTEMIC_SHARE = 50;
const SYSTEMIC_MIN_RECORDS = 5;

const groupKey = (i: { rules: { rule_code: string } | null; field: string | null }) => `${i.rules?.rule_code ?? 'FILE'}|${i.field ?? ''}`;

/** Open issues of held records, gathered into "the same problem" groups with a recommended next step. */
export async function loadProblemGroups(): Promise<{ groups: ProblemGroup[]; total: number }> {
  const sb = db();
  const { jobById, live } = await loadLiveHeld();
  const rowOf = new Map(live.map((r) => [r.id, r]));
  const issues = (await issuesFor(live.map((r) => r.id))).filter((i) => i.status === 'open');

  const jobInfo = new Map<string, { recordCount: number; rulebookId: string | null }>();
  for (const c of chunks([...jobById.keys()], 100)) {
    const rows = must(await sb.from('jobs').select('id, record_count, rulebook_versions(rulebook_id)').in('id', c)) as unknown as {
      id: string; record_count: number | null; rulebook_versions: { rulebook_id: string } | null;
    }[];
    for (const r of rows) jobInfo.set(r.id, { recordCount: r.record_count ?? 0, rulebookId: r.rulebook_versions?.rulebook_id ?? null });
  }

  const acc = new Map<string, { issues: IssueRow[]; records: Set<number> }>();
  for (const i of issues) {
    if (!rowOf.has(i.record_id)) continue;
    const g = acc.get(groupKey(i)) ?? { issues: [], records: new Set<number>() };
    g.issues.push(i);
    g.records.add(i.record_id);
    acc.set(groupKey(i), g);
  }

  const groups: ProblemGroup[] = [];
  for (const [key, g] of acc) {
    const first = g.issues[0]!;
    const perJob = new Map<string, Set<number>>();
    for (const rid of g.records) {
      const jid = rowOf.get(rid)!.job_id;
      perJob.set(jid, (perJob.get(jid) ?? new Set()).add(rid));
    }
    const jobs = [...perJob.entries()].map(([id, set]) => ({ id, name: jobById.get(id)!.name, records: set.size })).sort((a, b) => b.records - a.records);
    const worstSharePct = Math.round(Math.max(0, ...jobs.map((j) => {
      const total = jobInfo.get(j.id)?.recordCount ?? 0;
      return total ? (j.records / total) * 100 : 0;
    })));
    const examples = [...g.records].slice(0, 5).map((rid) => {
      const r = rowOf.get(rid)!;
      return { jobId: r.job_id, jobName: jobById.get(r.job_id)!.name, rowNumber: r.row_number };
    });
    const severity = g.issues.reduce<Severity>((w, i) => (SEV_ORDER[i.severity] > SEV_ORDER[w] ? i.severity : w), 'info');
    const fixable = g.issues.filter((i) => i.suggested_fix).length;
    const ruleName = first.rules?.name ?? 'File-level problem';
    const checkType = first.rules?.check_type ?? null;
    const messages = [...new Set(g.issues.map((i) => i.message))].slice(0, 2);
    const rulebookId = jobInfo.get(jobs[0]!.id)?.rulebookId ?? null;

    let recommendation: ProblemGroup['recommendation'];
    if (checkType === 'pii') {
      recommendation = {
        kind: 'ask_client',
        title: 'Sensitive data: ask the client for a corrected file',
        detail: 'These records hold data that must not be printed. Do not waive them. Drop them from the queue, or ask the client to resend with the data masked.',
      };
    } else if (worstSharePct >= SYSTEMIC_SHARE && g.records.size >= SYSTEMIC_MIN_RECORDS) {
      recommendation = {
        kind: 'fix_rule',
        title: 'Check the rule or the column mapping first',
        detail: `Up to ${worstSharePct}% of one file's rows fail this same check. That usually means the rule is too strict or a column is mapped wrongly, not that every row is bad. Review it in Template Configuration before fixing records.`,
      };
    } else if (fixable > 0) {
      recommendation = {
        kind: 'apply_fix',
        title: fixable === g.issues.length ? `Apply the suggested fix to all ${fixable}` : `Apply the suggested fix to ${fixable} of ${g.issues.length}`,
        detail: fixable === g.issues.length
          ? 'Every issue in this group has a ready correction. Each record is re-checked after it is changed.'
          : 'Some issues have a ready correction. The rest need a manual edit or a corrected file from the client.',
      };
    } else {
      recommendation = {
        kind: 'ask_client',
        title: 'Ask the client to correct it at the source',
        detail: 'No automatic correction exists for this problem. Send the note below, then release the records from a corrected file or fix them by hand.',
      };
    }

    const where = jobs.length === 1 ? `file "${jobs[0]!.name}"` : `${jobs.length} files`;
    const clientNote = [
      `${g.records.size} record${g.records.size === 1 ? '' : 's'} in ${where} could not be mailed because of: ${ruleName}${first.field ? ` (field ${first.field})` : ''}.`,
      messages[0] ? `Detail: ${messages[0]}` : '',
      'Please correct this at the source and send the records again.',
    ].filter(Boolean).join('\n');

    groups.push({
      key, ruleCode: first.rules?.rule_code ?? 'FILE', ruleName, checkType, field: first.field, severity,
      issueCount: g.issues.length, recordCount: g.records.size, fixable, messages, jobs, examples, rulebookId, worstSharePct,
      recommendation, clientNote,
    });
  }
  groups.sort((a, b) => b.recordCount - a.recordCount || SEV_ORDER[b.severity] - SEV_ORDER[a.severity]);
  return { groups, total: live.length };
}

async function requireGroup(key: string): Promise<{ group: ProblemGroup; issues: IssueRow[] }> {
  const { groups } = await loadProblemGroups();
  const group = groups.find((g) => g.key === key);
  if (!group) throw new UserError('That group of problems no longer has any open issues. Reload the page.');
  const { live } = await loadLiveHeld();
  const ids = new Set(live.map((r) => r.id));
  const issues = (await issuesFor([...ids])).filter((i) => i.status === 'open' && groupKey(i) === key);
  return { group, issues };
}

/** Apply the suggested fix to up to FIX_BATCH records of one group, re-checking each. */
export async function applyGroupFix(args: { key: string; user: ActingUser }): Promise<string> {
  const { issues } = await requireGroup(args.key);
  const todo = issues.filter((i) => i.suggested_fix);
  if (todo.length === 0) throw new UserError('None of the issues in this group has a suggested fix.');
  let applied = 0;
  let skipped = 0;
  for (const i of todo.slice(0, FIX_BATCH)) {
    try {
      await applyExceptionSuggestion({ issueId: i.id, user: args.user });
      applied++;
    } catch (e) {
      // Already fixed by an earlier change in this run, or the record left the queue.
      if (e instanceof UserError) skipped++;
      else throw e;
    }
  }
  await audit(args.user.id, 'exceptions.group_fixed', 'exception_group', args.key, null, { applied, skipped, remaining: Math.max(0, todo.length - FIX_BATCH) });
  const left = Math.max(0, todo.length - FIX_BATCH);
  return `Applied the suggested fix to ${applied} record${applied === 1 ? '' : 's'}${skipped ? `, ${skipped} skipped because they were already resolved` : ''}.${left ? ` ${left} more are left; press the button again.` : ''}`;
}

/** Waive every open issue in a group with one reason. Not allowed for sensitive-data checks. */
export async function waiveGroup(args: { key: string; reason: string; user: ActingUser }): Promise<string> {
  const reason = args.reason.trim();
  if (reason.length < 10) throw new UserError('Give a reason of at least 10 characters to waive a group.');
  const { group, issues } = await requireGroup(args.key);
  if (group.checkType === 'pii') throw new UserError('Sensitive-data issues cannot be waived. Drop the records or ask the client for a corrected file.');
  if (issues.length === 0) throw new UserError('There is nothing open in this group.');

  const sb = db();
  const now = new Date().toISOString();
  for (const c of chunks(issues, 200)) {
    must(await sb.from('waivers').insert(c.map((i) => ({ issue_id: i.id, reason, waived_by: args.user.id }))).select('id'));
    must(await sb.from('issues').update({ status: 'waived', resolved_at: now }).in('id', c.map((i) => i.id)).select('id'));
  }
  await audit(args.user.id, 'exceptions.group_waived', 'exception_group', args.key, { status: 'open' }, { status: 'waived', reason, issues: issues.map((i) => i.id) });
  return `Waived ${issues.length} issue${issues.length === 1 ? '' : 's'} on ${group.recordCount} record${group.recordCount === 1 ? '' : 's'}. Records with nothing else open are now ready to release.`;
}
