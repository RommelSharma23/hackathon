import 'server-only';
import { DEFAULT_ASSUMPTIONS, releaseSet, type ReleaseStrategy } from '@mailqa/job-logic';
import { readAutoApproval } from './auto-approval-config';
import { AUTO_APPROVE_ENABLED } from './policy';
import { db, must } from './supabase';
import { closeJob } from './closeout';
import { confirmPreview, createDecision, loadJobContext, loadPreviewView, releaseJob } from './workflow';

export interface AutoApproveResult {
  approved: boolean;
  /** True when the template has auto-approval on, so a "no" is worth telling the uploader about. */
  tried: boolean;
  /** Why it was or was not approved, and how far the system took it, in plain words. */
  reason: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Run a freshly checked job on the system's behalf when it is clean enough: decide, approve,
 * confirm the preview, release and close out, through the same functions a person's buttons use.
 * Never throws: on any problem the job is left for a person at the step it had reached.
 */
export async function autoApproveJob(jobId: string, uploaderId: string | null): Promise<AutoApproveResult> {
  try {
    return await tryAutoApprove(jobId, uploaderId);
  } catch (e) {
    return { approved: false, tried: true, reason: `Auto-approval skipped: ${e instanceof Error ? e.message : 'unknown error'}` };
  }
}

async function tryAutoApprove(jobId: string, uploaderId: string | null): Promise<AutoApproveResult> {
  let tried = false;
  const no = (reason: string): AutoApproveResult => ({ approved: false, tried, reason });
  if (!AUTO_APPROVE_ENABLED) return no('Auto-approval is switched off for the whole app.');
  if (!uploaderId) return no('No user to record the decision against.');

  const ctx = await loadJobContext(jobId);
  if (!ctx) return no('The job no longer exists.');
  // The rulebook version this job was checked with decides whether, and how strictly.
  const { config } = await readAutoApproval(ctx.job.rulebook_version_id);
  if (!config.enabled) return no('Auto-approval is not turned on for this template.');
  tried = true;
  const threshold = config.minCleanPct;
  const total = ctx.records.length;
  if (ctx.job.status !== 'summary' || total === 0) return no('The job is not ready for a decision.');
  if (ctx.job.duplicate_of_job_id) return no('This file looks like a re-upload, so a person should look at it.');
  if (ctx.jobBlocked) return no('The file has a problem that blocks the whole job.');

  const flagged = ctx.openByRecord.size;
  const cleanPct = round1(((total - flagged) / total) * 100);
  if (cleanPct < threshold) return no(`${cleanPct}% of rows are clean, below the ${threshold}% needed.`);

  const strategy: ReleaseStrategy = flagged === 0 ? 'release_all' : 'partial';
  const going = new Set(releaseSet(strategy, ctx.risks).released);
  const risky = ctx.risks.filter((r) => going.has(r.id) && r.worst === 'blocker').length;
  if (risky > 0) return no(`${risky} row${risky === 1 ? '' : 's'} with a blocker would still be mailed, so a person must decide.`);
  if ([...going].some((id) => ctx.piiRecords.has(id))) return no('A row that would be mailed has a sensitive-data issue.');

  const note = `Auto-approved: ${cleanPct}% of ${total} rows were clean (threshold ${threshold}%)${
    flagged ? `; ${flagged} flagged row${flagged === 1 ? ' is' : 's are'} handled by the rules.` : '.'
  }`;

  // Same path a person takes, so the cost comparison and audit trail are identical.
  await createDecision({ jobId, strategy, rationale: note, assumptions: DEFAULT_ASSUMPTIONS, actorId: uploaderId });

  const sb = db();
  const decision = must(
    await sb.from('decisions').select('id').eq('job_id', jobId).order('created_at', { ascending: false }).limit(1),
  ) as { id: string }[];
  const approvals = must(
    await sb.from('approvals').select('id, approval_order').eq('decision_id', decision[0]!.id),
  ) as { id: string; approval_order: number }[];
  // A second approval is only ever created for sensitive-data rows, which were ruled out above.
  if (approvals.length !== 1) return no('A second approver is needed, so a person must approve.');

  must(
    await sb
      .from('approvals')
      .update({ status: 'approved', approver_id: null, comment: note, decided_at: new Date().toISOString() })
      .eq('id', approvals[0]!.id)
      .select('id'),
  );
  must(await sb.from('jobs').update({ status: 'previewing' }).eq('id', jobId).select('id'));
  must(
    await sb
      .from('audit_log')
      .insert({
        actor_id: null,
        action: 'approval.auto_approved',
        entity_type: 'job',
        entity_id: jobId,
        before: null,
        after: { strategy, cleanPct, threshold, rows: total, flagged },
      })
      .select('id'),
  );
  return { approved: true, tried, reason: `${note} ${await finishAutomatically(jobId, uploaderId)}` };
}

/**
 * After an auto-approval: preview, release and close-out with no person. Stops at the first step that
 * needs a person, and says where, so the job waits there exactly as if someone had pressed the buttons so far.
 */
async function finishAutomatically(jobId: string, actorId: string): Promise<string> {
  let step = 'preview';
  try {
    const pv = await loadPreviewView(jobId);
    const problems = pv?.view?.problems.length ?? 0;
    // Going past merge-field problems needs a person's written reason, which the system can't give.
    if (problems > 0)
      return `Stopped at Preview: ${problems} merge-field problem${problems === 1 ? '' : 's'} would print badly, so a person must look before release.`;
    await confirmPreview({ jobId, actorId, proceedReason: '', auto: true });

    step = 'release';
    const r = await releaseJob({ jobId, actorId, auto: true });

    step = 'close-out';
    await closeJob({ jobId, actorId, auto: true });
    return `Previewed, released (${r.released} to print, ${r.held} held) and closed out automatically.`;
  } catch (e) {
    return `Stopped at ${step}: ${e instanceof Error ? e.message : 'unknown error'} A person can carry on from the Release page.`;
  }
}
