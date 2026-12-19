'use server';

import { closeJob } from '@/server/closeout';
import { guardedRedirect } from '@/server/guarded';
import { confirmPreview, createDecision, decideApproval, parseAssumptions, releaseJob, reopenJob } from '@/server/workflow';
import { UserError } from '@/server/upload-csv';
import type { ReleaseStrategy } from '@mailqa/job-logic';

const run = (formData: FormData, fn: Parameters<typeof guardedRedirect>[1]['fn']) => {
  const jobId = String(formData.get('job_id') ?? '');
  const base = `/jobs/${jobId}`;
  return guardedRedirect(formData, { base, revalidate: [base, '/dashboard'], fn });
};
const jid = (f: FormData) => String(f.get('job_id') ?? '');
const get = (f: FormData) => (k: string) => {
  const v = f.get(k);
  return typeof v === 'string' ? v : undefined;
};

export async function decideAction(formData: FormData) {
  await run(formData, async (u) => {
    await createDecision({
      jobId: jid(formData),
      strategy: String(formData.get('strategy') ?? '') as ReleaseStrategy,
      rationale: String(formData.get('rationale') ?? ''),
      assumptions: parseAssumptions(get(formData)),
      actorId: u.id,
    });
    return { notice: 'Decision recorded. It now needs approval.', next: `/jobs/${jid(formData)}/approve` };
  });
}

export async function reopenAction(formData: FormData) {
  await run(formData, async (u) => {
    await reopenJob({ jobId: jid(formData), actorId: u.id, reason: String(formData.get('reason') ?? '') });
    return { notice: 'Sent back to Resolve. The earlier decision was withdrawn.', next: `/jobs/${jid(formData)}/resolve` };
  });
}

export async function approvalAction(formData: FormData) {
  await run(formData, async (u) => {
    const approve = formData.get('verdict') === 'approve';
    const msg = await decideApproval({
      jobId: jid(formData),
      approvalId: String(formData.get('approval_id') ?? ''),
      approve,
      comment: String(formData.get('comment') ?? ''),
      actorId: u.id,
    });
    const next = !approve ? `/jobs/${jid(formData)}/resolve` : msg.includes('Next: preview') ? `/jobs/${jid(formData)}/release?at=preview#preview` : `/jobs/${jid(formData)}/approve`;
    return { notice: msg, next };
  });
}

export async function confirmPreviewAction(formData: FormData) {
  await run(formData, async (u) => {
    await confirmPreview({ jobId: jid(formData), actorId: u.id, proceedReason: String(formData.get('proceed_reason') ?? '') });
    return { notice: 'Preview confirmed. Ready to release.', next: `/jobs/${jid(formData)}/release?at=release#release` };
  });
}

export async function closeAction(formData: FormData) {
  await run(formData, async (u) => {
    const r = await closeJob({ jobId: jid(formData), actorId: u.id });
    return `Closed. ${r.clientActions} item${r.clientActions === 1 ? '' : 's'} for the client to fix.`;
  });
}

export async function releaseAction(formData: FormData) {
  await run(formData, async (u) => {
    if (formData.get('confirm') !== 'on') throw new UserError('Tick the box to confirm the release.');
    const r = await releaseJob({ jobId: jid(formData), actorId: u.id });
    return `Released ${r.released} record${r.released === 1 ? '' : 's'}; ${r.held} held. The output pack is ready to download.`;
  });
}
