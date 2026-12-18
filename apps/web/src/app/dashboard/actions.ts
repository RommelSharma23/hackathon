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
  try {
    const file = formData.get('file');
    if (!(file instanceof File)) throw new UserError('Choose a CSV file to upload.');
    ({ jobId } = await createJobFromCsv({
      rulebookId: String(formData.get('rulebook_id') ?? ''),
      file,
      actingUserId: user.id,
    }));
  } catch (e) {
    const msg = e instanceof UserError ? e.message : 'Upload failed: ' + (e instanceof Error ? e.message : 'unknown error');
    redirect('/dashboard?error=' + encodeURIComponent(msg));
  }
  redirect(`/jobs/${jobId}/summary`);
}
