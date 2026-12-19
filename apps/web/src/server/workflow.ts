import 'server-only';
import {
  compareStrategies,
  DEFAULT_ASSUMPTIONS,
  mergeFieldProblems,
  pickEdgeCases,
  releaseSet,
  renderPiece,
  type CostAssumptions,
  type CostRates,
  type PreviewRecord,
  type RecordRisk,
  type ReleaseStrategy,
  type Severity,
  type TemplateFieldInfo,
} from '@mailqa/job-logic';
import { strToU8, zipSync } from 'fflate';
import Papa from 'papaparse';
import { REQUIRE_SECOND_APPROVER } from './policy';
import { db, fetchAll, must } from './supabase';
import { UserError } from './upload-csv';

const chunks = <T>(xs: T[], n: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));
const SEV_RANK: Record<Severity, number> = { info: 0, warning: 1, blocker: 2 };

async function audit(actorId: string, action: string, entityType: string, entityId: string, before: unknown, after: unknown) {
  must(await db().from('audit_log').insert({ actor_id: actorId, action, entity_type: entityType, entity_id: entityId, before, after }).select('id'));
}

// ------------------------------------------------------------ job context

interface JobRow {
  id: string;
  name: string;
  status: string;
  record_count: number | null;
  health_score: number | null;
  health_score_after: number | null;
  client_id: string;
  template_version_id: string;
  rulebook_version_id: string;
  duplicate_of_job_id: string | null;
  clients: { name: string } | null;
}

interface IssueRow {
  id: number;
  record_id: number | null;
  status: 'open' | 'fixed' | 'waived';
  severity: Severity;
  rules: { action: string; check_type: string | null; rule_code: string } | null;
}

export interface RecordRow {
  id: number;
  row_number: number;
  data: Record<string, string | null>;
  status: string;
}

/** Everything the Decide / Preview / Release steps need to know about a job. */
export async function loadJobContext(jobId: string) {
  const sb = db();
  const job = (
    await sb
      .from('jobs')
      .select('id, name, status, record_count, health_score, health_score_after, client_id, template_version_id, rulebook_version_id, duplicate_of_job_id, clients(name)')
      .eq('id', jobId)
      .maybeSingle()
  ).data as unknown as JobRow | null;
  if (!job) return null;

  const records = await fetchAll<RecordRow>((from, to) =>
    sb.from('records').select('id, row_number, data, status').eq('job_id', jobId).order('row_number').range(from, to) as never,
  );
  const issues = await fetchAll<IssueRow>((from, to) =>
    sb.from('issues').select('id, record_id, status, severity, rules(action, check_type, rule_code)').eq('job_id', jobId).order('id').range(from, to) as never,
  );

  const risk = new Map<number, RecordRisk>(records.map((r) => [r.id, { id: r.id, holdable: false, worst: null }]));
  const openByRecord = new Map<number, number>();
  const piiRecords = new Set<number>();
  let fileLevelOpen = 0;
  let blockJobOpen = 0;
  let openBlockers = 0;

  for (const i of issues) {
    if (i.record_id === null) {
      if (i.status === 'open') fileLevelOpen++;
      continue;
    }
    const r = risk.get(i.record_id);
    if (!r) continue;
    if (i.rules?.check_type === 'pii' && (i.status === 'open' || i.status === 'waived')) piiRecords.add(i.record_id);
    if (i.status !== 'open') continue;
    openByRecord.set(i.record_id, (openByRecord.get(i.record_id) ?? 0) + 1);
    if (!r.worst || SEV_RANK[i.severity] > SEV_RANK[r.worst]) r.worst = i.severity;
    if (i.severity === 'blocker') openBlockers++;
    if (i.rules?.action === 'hold_record' || i.rules?.action === 'block_job') r.holdable = true;
    if (i.rules?.action === 'block_job') blockJobOpen++;
  }

  return {
    job,
    records,
    issues,
    risks: [...risk.values()],
    openByRecord,
    piiRecords,
    /** A file-level problem or a block_job rule: the job cannot be mailed, even in part. */
    jobBlocked: fileLevelOpen > 0 || blockJobOpen > 0,
    fileLevelOpen,
    openBlockers,
  };
}

async function staleEdits(jobId: string): Promise<boolean> {
  const sb = db();
  const edits = must(
    await sb.from('record_edits').select('created_at, records!inner(job_id)').eq('records.job_id', jobId).order('created_at', { ascending: false }).limit(1),
  ) as { created_at: string }[];
  if (edits.length === 0) return false;
  const rechecks = must(
    await sb.from('audit_log').select('created_at').eq('entity_type', 'job').eq('entity_id', jobId).eq('action', 'job.rechecked').order('created_at', { ascending: false }).limit(1),
  ) as { created_at: string }[];
  return !rechecks[0] || new Date(edits[0]!.created_at) > new Date(rechecks[0].created_at);
}

async function loadRates(clientId: string): Promise<CostRates | null> {
  const r = (await db().from('cost_rates').select('*').eq('client_id', clientId).maybeSingle()).data as Record<string, unknown> | null;
  if (!r) return null;
  const n = (v: unknown) => Number(v ?? 0);
  return {
    currency: String(r.currency),
    printPerPiece: n(r.print_per_piece),
    postagePerPiece: n(r.postage_per_piece),
    returnMailCost: n(r.return_mail_cost),
    slaPenaltyPerDay: n(r.sla_penalty_per_day),
  };
}

const needsSecondApproval = (strategy: ReleaseStrategy, ctx: NonNullable<Awaited<ReturnType<typeof loadJobContext>>>) =>
  REQUIRE_SECOND_APPROVER &&
  (strategy === 'release_all' || strategy === 'partial') &&
  releaseSet(strategy, ctx.risks).released.some((id) => ctx.piiRecords.has(id));

// ------------------------------------------------------------ step 5: decide

export function parseAssumptions(get: (k: string) => string | undefined): CostAssumptions {
  const num = (k: string, d: number) => {
    const v = get(k);
    const n = v === undefined || v.trim() === '' ? d : Number(v);
    if (!Number.isFinite(n) || n < 0) throw new UserError('Assumptions must be numbers of 0 or more.');
    return n;
  };
  const rate = (k: string, d: number) => {
    const n = num(k, d);
    if (n > 1) throw new UserError('Bad-mail chances must be between 0 and 1.');
    return n;
  };
  return {
    holdDays: num('hold_days', DEFAULT_ASSUMPTIONS.holdDays),
    rejectDays: num('reject_days', DEFAULT_ASSUMPTIONS.rejectDays),
    badMailRate: {
      blocker: rate('rate_blocker', DEFAULT_ASSUMPTIONS.badMailRate.blocker),
      warning: rate('rate_warning', DEFAULT_ASSUMPTIONS.badMailRate.warning),
      info: rate('rate_info', DEFAULT_ASSUMPTIONS.badMailRate.info),
    },
  };
}

export async function loadDecideView(jobId: string, assumptions: CostAssumptions) {
  const ctx = await loadJobContext(jobId);
  if (!ctx) return null;
  const rates = await loadRates(ctx.job.client_id);
  const outcomes = rates ? compareStrategies(ctx.risks, rates, assumptions) : null;
  const stale = await staleEdits(jobId);
  const second = {
    release_all: needsSecondApproval('release_all', ctx),
    partial: needsSecondApproval('partial', ctx),
    hold_all: false,
    reject: false,
  } satisfies Record<ReleaseStrategy, boolean>;
  const latest = await latestDecision(jobId);
  return { ctx, rates, outcomes, stale, second, latest };
}

export async function latestDecision(jobId: string) {
  const rows = must(
    await db().from('decisions').select('*').eq('job_id', jobId).order('created_at', { ascending: false }).limit(1),
  ) as { id: string; strategy: ReleaseStrategy; rationale: string | null; cost_estimate: unknown; compared_strategies: unknown; decided_by: string; created_at: string }[];
  return rows[0] ?? null;
}

export async function createDecision(args: {
  jobId: string;
  strategy: ReleaseStrategy;
  rationale: string;
  assumptions: CostAssumptions;
  actorId: string;
}) {
  const { jobId, strategy, assumptions, actorId } = args;
  const rationale = args.rationale.trim();
  const ctx = await loadJobContext(jobId);
  if (!ctx) throw new UserError('That job no longer exists.');
  if (!['summary', 'resolving', 'deciding'].includes(ctx.job.status))
    throw new UserError(`This job is ${ctx.job.status}; a decision can't be made now.`);
  if (!['release_all', 'partial', 'hold_all', 'reject'].includes(strategy)) throw new UserError('Choose one of the four options.');
  if (await staleEdits(jobId)) throw new UserError('Records were edited after the last re-check. Re-check on the Resolve page before deciding.');
  if (ctx.jobBlocked && (strategy === 'release_all' || strategy === 'partial'))
    throw new UserError('This job has a file-level problem or a rule that blocks the whole job, so it can only be held or rejected.');
  if (strategy === 'release_all' && ctx.openBlockers > 0 && rationale.length < 10)
    throw new UserError(`Releasing everything with ${ctx.openBlockers} open blocker issue${ctx.openBlockers === 1 ? '' : 's'} needs a reason of at least 10 characters.`);

  const rates = await loadRates(ctx.job.client_id);
  if (!rates) throw new UserError('This client has no cost rates, so the options cannot be costed. Add them first.');
  const outcomes = compareStrategies(ctx.risks, rates, assumptions);
  const second = needsSecondApproval(strategy, ctx);

  const sb = db();
  const decision = must(
    await sb
      .from('decisions')
      .insert({
        job_id: jobId,
        strategy,
        cost_estimate: { ...outcomes[strategy], currency: rates.currency, assumptions },
        compared_strategies: outcomes,
        rationale: rationale || null,
        decided_by: actorId,
      })
      .select('id')
      .single(),
  ) as { id: string };
  must(
    await sb
      .from('approvals')
      .insert([1, ...(second ? [2] : [])].map((order) => ({ job_id: jobId, decision_id: decision.id, approval_order: order })))
      .select('id'),
  );
  must(await sb.from('jobs').update({ status: 'awaiting_approval' }).eq('id', jobId).select('id'));
  await audit(actorId, 'job.decided', 'job', jobId, null, { strategy, secondApprover: second, total: outcomes[strategy].total });
}

/** Take a pending decision back (or send a job in a later step back to Resolve). */
export async function reopenJob(args: { jobId: string; actorId: string; reason: string }) {
  const reason = args.reason.trim();
  const job = (await db().from('jobs').select('status').eq('id', args.jobId).maybeSingle()).data as { status: string } | null;
  if (!job) throw new UserError('That job no longer exists.');
  if (!['awaiting_approval', 'previewing', 'releasing'].includes(job.status))
    throw new UserError(`A ${job.status} job can't be sent back.`);
  if (reason.length < 10) throw new UserError('Give a reason of at least 10 characters.');
  const sb = db();
  // The decision (and its approvals) no longer stands.
  const d = await latestDecision(args.jobId);
  if (d) must(await sb.from('decisions').delete().eq('id', d.id).select('id'));
  must(await sb.from('jobs').update({ status: 'resolving' }).eq('id', args.jobId).select('id'));
  await audit(args.actorId, 'job.reopened', 'job', args.jobId, { status: job.status }, { status: 'resolving', reason });
}

// ------------------------------------------------------------ step 6: approve

export async function loadApprovalView(jobId: string) {
  const ctx = await loadJobContext(jobId);
  if (!ctx) return null;
  const decision = await latestDecision(jobId);
  if (!decision) return { ctx, decision: null, approvals: [], decider: null };
  const approvals = must(
    await db().from('approvals').select('id, approval_order, approver_id, status, comment, decided_at').eq('decision_id', decision.id).order('approval_order'),
  ) as { id: string; approval_order: number; approver_id: string | null; status: 'pending' | 'approved' | 'rejected'; comment: string | null; decided_at: string | null }[];
  const ids = [decision.decided_by, ...approvals.map((a) => a.approver_id).filter((x): x is string => !!x)];
  const users = must(await db().from('users').select('id, full_name, role').in('id', ids)) as { id: string; full_name: string; role: string }[];
  const name = (id: string | null) => users.find((u) => u.id === id)?.full_name ?? null;
  return {
    ctx,
    decision,
    decider: name(decision.decided_by),
    approvals: approvals.map((a) => ({ ...a, approver: name(a.approver_id) })),
  };
}

export async function decideApproval(args: { jobId: string; approvalId: string; approve: boolean; comment: string; actorId: string }) {
  const { jobId, approvalId, approve, actorId } = args;
  const comment = args.comment.trim();
  const sb = db();

  const actor = (await sb.from('users').select('id, role, full_name').eq('id', actorId).maybeSingle()).data as { id: string; role: string; full_name: string } | null;
  if (!actor || (actor.role !== 'supervisor' && actor.role !== 'admin')) throw new UserError('Only a supervisor or admin can approve.');

  const job = (await sb.from('jobs').select('status').eq('id', jobId).maybeSingle()).data as { status: string } | null;
  if (!job || job.status !== 'awaiting_approval') throw new UserError('This job is not waiting for approval.');

  const decision = await latestDecision(jobId);
  if (!decision) throw new UserError('There is no decision to approve.');
  const approvals = must(await sb.from('approvals').select('id, approval_order, approver_id, status').eq('decision_id', decision.id).order('approval_order')) as {
    id: string; approval_order: number; approver_id: string | null; status: string;
  }[];
  const mine = approvals.find((a) => a.id === approvalId);
  if (!mine) throw new UserError('That approval is not part of the current decision.');
  if (mine.status !== 'pending') throw new UserError('That approval has already been given.');
  if (!approve && comment.length < 10) throw new UserError('Give a reason of at least 10 characters when rejecting.');
  if (mine.approval_order === 2) {
    const first = approvals.find((a) => a.approval_order === 1);
    if (first?.status !== 'approved') throw new UserError('The first approval is needed before the second.');
    if (first.approver_id === actorId) throw new UserError('The second approver must be a different person from the first.');
  }

  must(
    await sb
      .from('approvals')
      .update({ status: approve ? 'approved' : 'rejected', approver_id: actorId, comment: comment || null, decided_at: new Date().toISOString() })
      .eq('id', approvalId)
      .select('id'),
  );
  await audit(actorId, approve ? 'approval.approved' : 'approval.rejected', 'job', jobId, null, { order: mine.approval_order, comment: comment || null });

  if (!approve) {
    must(await sb.from('jobs').update({ status: 'resolving' }).eq('id', jobId).select('id'));
    return 'Rejected. The job is back in Resolve.';
  }
  const remaining = approvals.filter((a) => a.id !== approvalId && a.status !== 'approved');
  if (remaining.length > 0) return `Approved. A second, different approver is still needed.`;

  if (decision.strategy === 'hold_all') {
    const recs = await fetchAll<{ id: number }>((from, to) => sb.from('records').select('id').eq('job_id', jobId).range(from, to) as never);
    for (const c of chunks(recs.map((r) => r.id), 200)) must(await sb.from('records').update({ status: 'held' }).in('id', c).select('id'));
    must(await sb.from('jobs').update({ status: 'held' }).eq('id', jobId).select('id'));
    return 'Approved. The whole job is on hold.';
  }
  if (decision.strategy === 'reject') {
    must(await sb.from('jobs').update({ status: 'rejected' }).eq('id', jobId).select('id'));
    return 'Approved. The file is rejected; ask the client for a new one.';
  }
  must(await sb.from('jobs').update({ status: 'previewing' }).eq('id', jobId).select('id'));
  return 'Approved. Next: preview the mail pieces.';
}

// ------------------------------------------------------------ step 7: preview

export async function templateFields(templateVersionId: string): Promise<TemplateFieldInfo[]> {
  const rows = must(
    await db().from('template_fields').select('field_name, required, is_address').eq('template_version_id', templateVersionId).order('field_name'),
  ) as { field_name: string; required: boolean; is_address: boolean }[];
  return rows.map((r) => ({ name: r.field_name, required: r.required, isAddress: r.is_address }));
}

export async function loadPreviewView(jobId: string) {
  const ctx = await loadJobContext(jobId);
  if (!ctx) return null;
  const decision = await latestDecision(jobId);
  if (!decision || (decision.strategy !== 'release_all' && decision.strategy !== 'partial')) return { ctx, decision, view: null };

  const fields = await templateFields(ctx.job.template_version_id);
  const { released } = releaseSet(decision.strategy, ctx.risks);
  const releasedSet = new Set(released);
  const recs: PreviewRecord[] = ctx.records
    .filter((r) => releasedSet.has(r.id))
    .map((r) => ({ id: r.id, rowNumber: r.row_number, data: r.data, hasOpenIssue: (ctx.openByRecord.get(r.id) ?? 0) > 0 }));

  const problems = mergeFieldProblems(recs, fields);
  const picks = pickEdgeCases(recs).map((p) => ({ ...p, piece: renderPiece(p.record.data, fields) }));
  return { ctx, decision, view: { fields, count: recs.length, problems, picks } };
}

/** `auto` marks a step the system took under auto-approval, so the audit log does not credit a person with it. */
export async function confirmPreview(args: { jobId: string; actorId: string; proceedReason: string; auto?: boolean }) {
  const view = await loadPreviewView(args.jobId);
  if (!view) throw new UserError('That job no longer exists.');
  if (view.ctx.job.status !== 'previewing') throw new UserError('This job is not at the preview step.');
  const reason = args.proceedReason.trim();
  const problems = view.view?.problems.length ?? 0;
  if (problems > 0 && reason.length < 10)
    throw new UserError(`${problems} merge-field problem${problems === 1 ? '' : 's'} found. To continue anyway, give a reason of at least 10 characters, or send the job back to fix them.`);
  must(await db().from('jobs').update({ status: 'releasing' }).eq('id', args.jobId).select('id'));
  await audit(args.actorId, 'preview.confirmed', 'job', args.jobId, null, { mergeProblems: problems, proceedReason: reason || null, ...(args.auto ? { auto: true } : {}) });
}

// ------------------------------------------------------------ step 8: release

/**
 * Column order for the print files: the order of the client's original file (via the
 * mapping rules), then any template fields that no mapping fills. Template fields are
 * stored alphabetically, which is not an order anyone wants in a print file.
 */
export async function outputColumns(jobId: string, rulebookVersionId: string, fields: TemplateFieldInfo[], sample: Record<string, unknown>): Promise<string[]> {
  const sb = db();
  const file = (await sb.from('job_files').select('column_headers').eq('job_id', jobId).maybeSingle()).data as { column_headers: string[] | null } | null;
  const maps = must(
    await sb.from('rules').select('source_column, target_field').eq('rulebook_version_id', rulebookVersionId).eq('kind', 'mapping').in('review_status', ['approved', 'edited']),
  ) as { source_column: string; target_field: string }[];
  const headers = file?.column_headers ?? [];
  const pos = (h: string) => { const i = headers.indexOf(h); return i === -1 ? Number.MAX_SAFE_INTEGER : i; };
  const ordered = [...maps].sort((a, b) => pos(a.source_column) - pos(b.source_column)).map((m) => m.target_field);
  const all = [...ordered, ...fields.map((f) => f.name), ...Object.keys(sample)];
  return [...new Set(all)];
}

const csv = (rows: Record<string, unknown>[], columns: string[]) => Papa.unparse({ fields: columns, data: rows.map((r) => columns.map((c) => r[c] ?? '')) });

export async function loadReleaseView(jobId: string) {
  const ctx = await loadJobContext(jobId);
  if (!ctx) return null;
  const decision = await latestDecision(jobId);
  const release = (await db().from('releases').select('*').eq('job_id', jobId).maybeSingle()).data as
    | { released_count: number; held_count: number; output_pack_path: string | null; released_at: string }
    | null;
  const plan = decision && (decision.strategy === 'release_all' || decision.strategy === 'partial') ? releaseSet(decision.strategy, ctx.risks) : null;
  return { ctx, decision, release, plan };
}

export async function releaseJob(args: { jobId: string; actorId: string; auto?: boolean }) {
  const { jobId, actorId, auto } = args;
  const sb = db();
  const view = await loadReleaseView(jobId);
  if (!view) throw new UserError('That job no longer exists.');
  const { ctx, decision, release } = view;
  if (release) throw new UserError('This job has already been released.');
  if (ctx.job.status !== 'releasing') throw new UserError('This job is not ready to release.');
  if (!decision || (decision.strategy !== 'release_all' && decision.strategy !== 'partial')) throw new UserError('There is no release decision.');
  if (!view.plan) throw new UserError('Nothing to release.');

  const approvals = must(await sb.from('approvals').select('id, approval_order, approver_id, status, comment, decided_at').eq('decision_id', decision.id).order('approval_order')) as {
    id: string; approval_order: number; approver_id: string | null; status: string; comment: string | null; decided_at: string | null;
  }[];
  if (approvals.length === 0 || approvals.some((a) => a.status !== 'approved')) throw new UserError('Every required approval must be given before release.');

  const releasedIds = new Set(view.plan.released);
  const heldIds = new Set(view.plan.held);
  const released = ctx.records.filter((r) => releasedIds.has(r.id));
  const held = ctx.records.filter((r) => heldIds.has(r.id));

  // ---- output pack
  const fields = await templateFields(ctx.job.template_version_id);
  const columns = await outputColumns(ctx.job.id, ctx.job.rulebook_version_id, fields, ctx.records[0]?.data ?? {});
  const cleanCsv = csv(released.map((r) => r.data), columns);

  const issuesByRecord = new Map<number, string[]>();
  for (const i of ctx.issues) {
    if (i.record_id === null || i.status !== 'open') continue;
    issuesByRecord.set(i.record_id, [...(issuesByRecord.get(i.record_id) ?? []), `${i.rules?.rule_code ?? 'RULE'} (${i.severity})`]);
  }
  const issueText = must(await sb.from('issues').select('record_id, message').eq('job_id', jobId).eq('status', 'open').not('record_id', 'is', null)) as { record_id: number; message: string }[];
  const msgs = new Map<number, string[]>();
  for (const i of issueText) msgs.set(i.record_id, [...(msgs.get(i.record_id) ?? []), i.message]);
  const exceptionsCsv = csv(
    held.map((r) => ({ row_number: r.row_number, ...r.data, issues: (msgs.get(r.id) ?? []).join(' | ') })),
    ['row_number', ...columns, 'issues'],
  );

  const waivers = must(
    await sb.from('waivers').select('reason, created_at, waived_by, issues!inner(job_id, field, message, records(row_number), rules(rule_code))').eq('issues.job_id', jobId),
  ) as unknown as { reason: string; created_at: string; waived_by: string; issues: { field: string | null; message: string; records: { row_number: number } | null; rules: { rule_code: string } | null } }[];
  const edits = must(await sb.from('record_edits').select('source, accepted, records!inner(job_id)').eq('records.job_id', jobId)) as { source: string; accepted: boolean | null }[];
  const people = must(
    await sb.from('users').select('id, full_name').in('id', [...new Set([actorId, decision.decided_by, ...approvals.map((a) => a.approver_id).filter((x): x is string => !!x), ...waivers.map((w) => w.waived_by)])]),
  ) as { id: string; full_name: string }[];
  const who = (id: string | null) => people.find((p) => p.id === id)?.full_name ?? 'unknown';
  const now = new Date().toISOString();
  const est = decision.cost_estimate as { total?: number; currency?: string } | null;

  const report = [
    `AUDIT REPORT: ${ctx.job.name}`,
    `Client: ${ctx.job.clients?.name ?? ''}`,
    `Job id: ${jobId}`,
    `Rulebook version id: ${ctx.job.rulebook_version_id}`,
    `Generated: ${now}`,
    '',
    `Records in file: ${ctx.job.record_count}`,
    `Released: ${released.length}   Held (exceptions): ${held.length}`,
    `Health score: ${ctx.job.health_score ?? 'n/a'} -> ${ctx.job.health_score_after ?? 'n/a'} after re-check`,
    ctx.job.duplicate_of_job_id ? `NOTE: this file matched an earlier job (${ctx.job.duplicate_of_job_id}).` : '',
    '',
    `DECISION: ${decision.strategy} by ${who(decision.decided_by)} at ${decision.created_at}`,
    `Rationale: ${decision.rationale ?? '(none)'}`,
    est?.total !== undefined ? `Estimated total cost of this choice: ${est.currency ?? ''} ${est.total}` : '',
    '',
    'APPROVALS',
    ...approvals.map((a) => `  #${a.approval_order}: ${a.status} by ${who(a.approver_id)} at ${a.decided_at ?? ''}${a.comment ? ` — ${a.comment}` : ''}`),
    '',
    `WAIVED ISSUES (${waivers.length})`,
    ...waivers.map((w) => `  row ${w.issues.records?.row_number ?? 'file'} ${w.issues.rules?.rule_code ?? ''} ${w.issues.field ?? ''}: ${w.issues.message} | waived by ${who(w.waived_by)}: ${w.reason}`),
    '',
    `EDITS (${edits.length}): ${edits.filter((e) => e.source === 'manual').length} manual, ${edits.filter((e) => e.source === 'address_suggestion').length} from address suggestions`,
    '',
    auto ? `Released automatically by the system (auto-approval) at ${now}, after an upload by ${who(actorId)}` : `Released by ${who(actorId)} at ${now}`,
  ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');

  const zip = zipSync({
    'clean.csv': strToU8(cleanCsv),
    'exceptions.csv': strToU8(exceptionsCsv),
    'audit-report.txt': strToU8(report),
  });
  const path = `${ctx.job.client_id}/${jobId}/output-pack.zip`;
  const up = await sb.storage.from('outputs').upload(path, zip, { contentType: 'application/zip', upsert: true });
  if (up.error) throw new Error(up.error.message);

  // ---- record the release
  must(
    await sb
      .from('releases')
      .insert({ job_id: jobId, decision_id: decision.id, released_count: released.length, held_count: held.length, output_pack_path: path, released_by: actorId })
      .select('id'),
  );
  for (const c of chunks([...releasedIds], 200)) must(await sb.from('records').update({ status: 'released' }).in('id', c).select('id'));
  for (const c of chunks([...heldIds], 200)) must(await sb.from('records').update({ status: 'held' }).in('id', c).select('id'));
  must(await sb.from('jobs').update({ status: 'released', released_at: now }).eq('id', jobId).select('id'));
  await audit(actorId, 'job.released', 'job', jobId, null, { released: released.length, held: held.length, path, ...(auto ? { auto: true } : {}) });
  return { released: released.length, held: held.length };
}

export async function downloadPack(jobId: string): Promise<{ bytes: ArrayBuffer; name: string } | null> {
  const rel = (await db().from('releases').select('output_pack_path').eq('job_id', jobId).maybeSingle()).data as { output_pack_path: string | null } | null;
  if (!rel?.output_pack_path) return null;
  const file = await db().storage.from('outputs').download(rel.output_pack_path);
  if (file.error || !file.data) return null;
  const job = (await db().from('jobs').select('name').eq('id', jobId).maybeSingle()).data as { name: string } | null;
  return { bytes: await file.data.arrayBuffer(), name: `${(job?.name ?? 'job').replace(/[^A-Za-z0-9._-]/g, '_')}-output-pack.zip` };
}
