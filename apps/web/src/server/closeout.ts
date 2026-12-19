import 'server-only';
import { autonomyLevel, judgeSuggestion } from '@mailqa/job-logic';
import { generateText } from './llm';
import { db, fetchAll, must } from './supabase';
import { UserError } from './upload-csv';

export interface ClientAction {
  ruleCode: string;
  ruleName: string;
  fields: string[];
  total: number;
  stillOpen: number;
  fixedByUs: number;
  ask: string;
}

interface IssueRow {
  id: number;
  record_id: number | null;
  field: string | null;
  status: 'open' | 'fixed' | 'waived';
  severity: string;
  message: string;
  suggested_fix: unknown;
  rules: { rule_code: string; name: string; message: string | null; check_type: string | null } | null;
}

async function audit(actorId: string, jobId: string, after: unknown) {
  must(await db().from('audit_log').insert({ actor_id: actorId, action: 'job.closed', entity_type: 'job', entity_id: jobId, before: null, after }).select('id'));
}

/** Group a job's issues by rule into "what the client has to fix". No record values are used. */
export function buildClientActions(issues: IssueRow[]): ClientAction[] {
  const byRule = new Map<string, { ruleName: string; ask: string; fields: Set<string>; total: number; stillOpen: number; fixedByUs: number }>();
  for (const i of issues) {
    const key = i.rules?.rule_code ?? 'FILE';
    const g = byRule.get(key) ?? {
      ruleName: i.rules?.name ?? 'File-level problem',
      // A rule's own wording; file-level issues only mention a column name, never a value.
      ask: i.rules?.message ?? i.message,
      fields: new Set<string>(),
      total: 0, stillOpen: 0, fixedByUs: 0,
    };
    g.total++;
    if (i.field) g.fields.add(i.field);
    if (i.status === 'open') g.stillOpen++;
    if (i.status === 'fixed') g.fixedByUs++;
    byRule.set(key, g);
  }
  return [...byRule.entries()]
    // Waived-only rules are accepted by us; the client only needs to hear about what we fixed or couldn't.
    .filter(([, g]) => g.stillOpen > 0 || g.fixedByUs > 0)
    .map(([ruleCode, g]) => ({
      ruleCode,
      ruleName: g.ruleName,
      fields: [...g.fields].sort(),
      total: g.total,
      stillOpen: g.stillOpen,
      fixedByUs: g.fixedByUs,
      ask: g.ask,
    }))
    .sort((a, b) => b.total - a.total);
}

function fallbackMemo(actions: ClientAction[], outcome: string): string {
  if (actions.length === 0) return `${outcome}\n\nNo data problems needed action from the client on this file.`;
  return [
    outcome,
    '',
    'Problems found in the data file, most frequent first:',
    ...actions.map((a) => `- ${a.ruleName} (${a.total} case${a.total === 1 ? '' : 's'}${a.fields.length ? `, fields: ${a.fields.join(', ')}` : ''}): ${a.ask}`),
    '',
    'Please correct these at the source before the next file is sent.',
  ].join('\n');
}

async function writeMemo(actions: ClientAction[], outcome: string): Promise<string> {
  if (actions.length === 0) return fallbackMemo(actions, outcome);
  const facts = actions
    .map((a) => `- Rule "${a.ruleName}": ${a.total} case(s), ${a.fixedByUs} fixed by our team, ${a.stillOpen} still unresolved. Fields: ${a.fields.join(', ') || 'n/a'}. Rule says: ${a.ask}`)
    .join('\n');
  const ai = await generateText(
    [
      'You write short, plain-English memos from a print-and-mail production team to a client about problems in the data file the client sent.',
      'Write: (1) one sentence on what went wrong, (2) the likely upstream cause for each problem group, (3) a concrete fix the client can make at their end.',
      'Be factual and polite. Do not invent numbers or details beyond the facts below. Maximum 180 words. No greeting or sign-off. Plain text, short bullet points allowed.',
      '',
      `Outcome: ${outcome}`,
      'Facts:',
      facts,
    ].join('\n'),
  );
  return ai ? `${ai}\n\n(Draft written by AI from rule statistics only. Review before sending.)` : `${fallbackMemo(actions, outcome)}\n\n(AI was unavailable, so this memo was written from the rules directly.)`;
}

export async function closeJob(args: { jobId: string; actorId: string; auto?: boolean }) {
  const { jobId, actorId, auto } = args;
  const sb = db();

  const job = (
    await sb.from('jobs').select('id, name, status, client_id, record_count, flagged_count, health_score, health_score_after').eq('id', jobId).maybeSingle()
  ).data as { id: string; name: string; status: string; client_id: string; record_count: number | null; flagged_count: number | null; health_score: number | null; health_score_after: number | null } | null;
  if (!job) throw new UserError('That job no longer exists.');
  if (job.status === 'closed') throw new UserError('This job is already closed out.');
  if (!['released', 'held', 'rejected'].includes(job.status)) throw new UserError(`A ${job.status} job can't be closed out yet. Finish its release, hold or rejection first.`);
  const existing = (await sb.from('close_outs').select('id').eq('job_id', jobId).maybeSingle()).data;
  if (existing) throw new UserError('This job is already closed out.');

  const issues = await fetchAll<IssueRow>((from, to) =>
    sb.from('issues').select('id, record_id, field, status, severity, message, suggested_fix, rules(rule_code, name, message, check_type)').eq('job_id', jobId).order('id').range(from, to) as never,
  );
  const edits = await fetchAll<{ issue_id: number | null; source: string; accepted: boolean | null }>((from, to) =>
    sb.from('record_edits').select('issue_id, source, accepted, records!inner(job_id)').eq('records.job_id', jobId).range(from, to) as never,
  );
  const release = (await sb.from('releases').select('released_count, held_count').eq('job_id', jobId).maybeSingle()).data as { released_count: number; held_count: number } | null;

  const actions = buildClientActions(issues);

  // ---- earned autonomy: accepted vs overruled suggestions, per check type
  const appliedIssueIds = new Set(edits.filter((e) => e.source === 'address_suggestion' && e.accepted && e.issue_id !== null).map((e) => e.issue_id as number));
  const tally = new Map<string, { accepted: number; overridden: number }>();
  for (const i of issues) {
    const verdict = judgeSuggestion({ hadSuggestion: i.suggested_fix !== null, status: i.status, applied: appliedIssueIds.has(i.id) });
    const type = i.rules?.check_type;
    if (!verdict || !type) continue;
    const t = tally.get(type) ?? { accepted: 0, overridden: 0 };
    t[verdict === 'accepted' ? 'accepted' : 'overridden']++;
    tally.set(type, t);
  }
  const autonomy: { checkType: string; accepted: number; overridden: number; level: number }[] = [];
  for (const [checkType, t] of tally) {
    const row = (await sb.from('autonomy_stats').select('id, accepted_count, overridden_count').eq('client_id', job.client_id).eq('check_type', checkType).maybeSingle()).data as
      | { id: string; accepted_count: number; overridden_count: number }
      | null;
    const accepted = (row?.accepted_count ?? 0) + t.accepted;
    const overridden = (row?.overridden_count ?? 0) + t.overridden;
    const level = autonomyLevel(accepted, overridden);
    const values = { accepted_count: accepted, overridden_count: overridden, autonomy_level: level, updated_at: new Date().toISOString() };
    if (row) must(await sb.from('autonomy_stats').update(values).eq('id', row.id).select('id'));
    else must(await sb.from('autonomy_stats').insert({ client_id: job.client_id, check_type: checkType, ...values }).select('id'));
    autonomy.push({ checkType, accepted: t.accepted, overridden: t.overridden, level });
  }

  // ---- write-ups
  const openIssues = issues.filter((i) => i.status === 'open').length;
  const outcome =
    job.status === 'released'
      ? `The job was released: ${release?.released_count ?? 0} record(s) went to print and ${release?.held_count ?? 0} were held.`
      : job.status === 'held'
        ? 'The job was held; no mail was sent while the data is corrected.'
        : 'The file was rejected; no mail was sent and a corrected file is needed.';
  const memo = await writeMemo(actions, outcome);

  const handover = [
    `Job ${job.name} is closed. ${outcome}`,
    `Records: ${job.record_count ?? 0}. Health score ${job.health_score ?? 'n/a'}${job.health_score_after !== null ? ` → ${job.health_score_after} after re-check` : ''}.`,
    openIssues > 0 ? `${openIssues} issue${openIssues === 1 ? '' : 's'} remain open.` : 'No issues remain open.',
    job.status === 'released' && (release?.held_count ?? 0) > 0
      ? `${release!.held_count} held record(s) are in the exceptions file and need a corrected record from the client before they can be mailed.`
      : job.status !== 'released'
        ? 'Nothing was mailed. Waiting on the client.'
        : 'Nothing is waiting on the client for this job.',
    actions.length ? `Client to fix: ${actions.map((a) => a.ruleName).join('; ')}.` : '',
  ].filter(Boolean).join('\n');

  must(await sb.from('close_outs').insert({ job_id: jobId, root_cause_memo: memo, handover_note: handover, client_actions: actions }).select('id'));
  must(await sb.from('jobs').update({ status: 'closed', closed_at: new Date().toISOString() }).eq('id', jobId).select('id'));
  await audit(actorId, jobId, { clientActions: actions.length, autonomy, ...(auto ? { auto: true } : {}) });
  return { clientActions: actions.length, autonomy };
}

export async function loadCloseOut(jobId: string) {
  const sb = db();
  const job = (
    await sb.from('jobs').select('id, name, status, client_id, record_count, health_score, health_score_after, closed_at, clients(name)').eq('id', jobId).maybeSingle()
  ).data as unknown as { id: string; name: string; status: string; client_id: string; record_count: number | null; health_score: number | null; health_score_after: number | null; closed_at: string | null; clients: { name: string } | null } | null;
  if (!job) return null;
  const closeOut = (await sb.from('close_outs').select('root_cause_memo, handover_note, client_actions, created_at').eq('job_id', jobId).maybeSingle()).data as
    | { root_cause_memo: string | null; handover_note: string | null; client_actions: ClientAction[]; created_at: string }
    | null;
  const autonomy = must(await sb.from('autonomy_stats').select('check_type, accepted_count, overridden_count, autonomy_level').eq('client_id', job.client_id).order('check_type')) as {
    check_type: string; accepted_count: number; overridden_count: number; autonomy_level: number;
  }[];
  return { job, closeOut, autonomy };
}
