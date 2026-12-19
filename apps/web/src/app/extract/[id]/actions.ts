'use server';

import { rowsToCsv } from '@mailqa/job-logic';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { afterUploadPath } from '@/lib/after-upload';
import { getActingUser } from '@/server/acting-as';
import { applyReview, loadDraft, saveDraft } from '@/server/extract-pdf';
import { db, must } from '@/server/supabase';
import { createJobFromCsv, UserError } from '@/server/upload-csv';

const back = (id: string, key: 'notice' | 'error', msg: string) => `/extract/${id}?${key}=${encodeURIComponent(msg)}`;

/** Save the edits on the review screen. */
export async function saveExtractionAction(formData: FormData) {
  const id = String(formData.get('extraction_id') ?? '');
  const user = await getActingUser();
  if (!user) redirect(back(id, 'error', 'Pick who you are acting as first.'));
  const draft = await loadDraft(id);
  if (!draft) redirect('/dashboard?error=' + encodeURIComponent('That PDF extraction no longer exists.'));
  if (draft.jobId) redirect(back(id, 'error', 'A job has already been made from these rows, so they can no longer be changed.'));
  const updated = applyReview(draft, formData);
  await saveDraft(updated);
  revalidatePath(`/extract/${id}`);
  const removed = draft.rows.length - updated.rows.length;
  redirect(back(id, 'notice', `Changes saved.${removed ? ` ${removed} row${removed === 1 ? '' : 's'} removed.` : ''}`));
}

/** Save the edits, turn the rows into a CSV in the template's format and run it as a job, like a CSV upload. */
export async function createJobFromExtractionAction(formData: FormData) {
  const id = String(formData.get('extraction_id') ?? '');
  const user = await getActingUser();
  if (!user) redirect(back(id, 'error', 'Pick who you are acting as first.'));
  const draft = await loadDraft(id);
  if (!draft) redirect('/dashboard?error=' + encodeURIComponent('That PDF extraction no longer exists.'));
  if (draft.jobId) redirect(`/jobs/${draft.jobId}/summary`);

  let next: string;
  try {
    const updated = applyReview(draft, formData);
    if (updated.rows.length === 0) throw new UserError('There are no rows left to make a job from.');
    await saveDraft(updated);
    const csv = rowsToCsv(updated.rows.map((r) => r.values), updated.columns, updated.delimiter);
    const first = updated.counts[0]?.source.replace(/\.pdf$/i, '') ?? 'pdf';
    const name = `${updated.counts.length > 1 ? `${first}-and-${updated.counts.length - 1}-more` : first}-extracted.csv`.replace(/[^A-Za-z0-9._-]/g, '_');
    const result = await createJobFromCsv({ rulebookId: updated.rulebookId, file: new File([csv], name, { type: 'text/csv' }), actingUserId: user.id });

    await saveDraft({ ...updated, jobId: result.jobId });
    must(
      await db()
        .from('audit_log')
        .insert({ actor_id: user.id, action: 'job.created_from_pdf', entity_type: 'job', entity_id: result.jobId, before: null, after: { extractionId: id, rows: updated.rows.length, pdfs: updated.counts.length } })
        .select('id'),
    );
    next = afterUploadPath(result);
  } catch (e) {
    const msg = e instanceof UserError ? e.message : 'Could not make the job: ' + (e instanceof Error ? e.message : 'unknown error');
    redirect(back(id, 'error', msg));
  }
  revalidatePath('/dashboard');
  redirect(next);
}
