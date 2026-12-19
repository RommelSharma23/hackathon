'use server';

import { redirect } from 'next/navigation';
import { getActingUser, setActingUserId } from '@/server/acting-as';
import { createJobFromCsv, UserError } from '@/server/upload-csv';

export async function actAs(formData: FormData) {
  const id = String(formData.get('user_id') ?? '');
  if (id) await setActingUserId(id);
  redirect('/dashboard');
}

export async function uploadCsv(formData: FormData) {
  const user = await getActingUser();
  if (!user) redirect('/dashboard?error=' + encodeURIComponent('Pick who you are acting as first.'));

  let jobId: string;
  let autoApproved = false;
  try {
    const file = formData.get('file');
    if (!(file instanceof File)) throw new UserError('Choose a CSV file to upload.');
    ({ jobId, autoApproved } = await createJobFromCsv({
      rulebookId: String(formData.get('rulebook_id') ?? ''),
      file,
      actingUserId: user.id,
    }));
  } catch (e) {
    const msg = e instanceof UserError ? e.message : 'Upload failed: ' + (e instanceof Error ? e.message : 'unknown error');
    redirect('/dashboard?error=' + encodeURIComponent(msg));
  }
  // An auto-approved job is already past Decide, so show where that happened.
  redirect(autoApproved ? `/jobs/${jobId}/approve` : `/jobs/${jobId}/summary`);
}
