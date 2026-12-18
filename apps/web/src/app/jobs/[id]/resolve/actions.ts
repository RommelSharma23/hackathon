'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getActingUser, type ActingUser } from '@/server/acting-as';
import { explainRule } from '@/server/explain';
import { applySuggestion, editRecord, recheckJob, waiveIssue } from '@/server/resolve';
import { UserError } from '@/server/upload-csv';

/** Back-link from the form, restricted to this job's Resolve page so it can't redirect elsewhere. */
function backTo(jobId: string, formData: FormData): string {
  const raw = String(formData.get('back') ?? '');
  return raw.startsWith(`/jobs/${jobId}/resolve`) ? raw : `/jobs/${jobId}/resolve`;
}

function withParam(url: string, key: 'error' | 'notice', value: string): string {
  const [path, hash = ''] = url.split('#');
  const u = new URL(path!, 'http://x');
  u.searchParams.delete('error');
  u.searchParams.delete('notice');
  u.searchParams.set(key, value);
  return `${u.pathname}${u.search}${hash ? '#' + hash : ''}`;
}

/** Run an action as the acting user, then come back to the page with a notice or an error. */
async function guarded(formData: FormData, fn: (user: ActingUser, jobId: string) => Promise<string>) {
  const jobId = String(formData.get('job_id') ?? '');
  const back = backTo(jobId, formData);
  let target: string;
  try {
    const user = await getActingUser();
    if (!user) throw new UserError('No acting user is set.');
    target = withParam(back, 'notice', await fn(user, jobId));
  } catch (e) {
    const msg = e instanceof UserError ? e.message : 'Something went wrong: ' + (e instanceof Error ? e.message : 'unknown error');
    target = withParam(back, 'error', msg);
  }
  revalidatePath(`/jobs/${jobId}/resolve`);
  revalidatePath(`/jobs/${jobId}/summary`);
  redirect(target);
}

export async function saveRecord(formData: FormData) {
  await guarded(formData, async (user, jobId) => {
    const changes: Record<string, string> = {};
    for (const [k, v] of formData.entries()) if (k.startsWith('f_') && typeof v === 'string') changes[k.slice(2)] = v;
    const n = await editRecord({ jobId, recordId: Number(formData.get('record_id')), changes, actorId: user.id });
    return n === 0 ? 'No changes to save.' : `Saved ${n} change${n === 1 ? '' : 's'}. Re-check to update the issues.`;
  });
}

export async function acceptSuggestion(formData: FormData) {
  await guarded(formData, async (user, jobId) => {
    await applySuggestion({ jobId, issueId: Number(formData.get('issue_id')), actorId: user.id });
    return 'Suggestion applied. Re-check to confirm it clears the issue.';
  });
}

export async function waive(formData: FormData) {
  await guarded(formData, async (user, jobId) => {
    await waiveIssue({ jobId, issueId: Number(formData.get('issue_id')), reason: String(formData.get('reason') ?? ''), actorId: user.id });
    return 'Issue waived.';
  });
}

export async function explain(formData: FormData) {
  await guarded(formData, async () => {
    await explainRule(String(formData.get('rule_id') ?? ''));
    return 'Explanation added under the issue.';
  });
}

export async function recheck(formData: FormData) {
  await guarded(formData, async (user, jobId) => {
    const r = await recheckJob({ jobId, actorId: user.id });
    return `Re-checked ${r.rechecked} records: ${r.fixed} issues cleared, ${r.newIssues} new, ${r.reopened} reopened. Health score is now ${r.healthAfter}.`;
  });
}
