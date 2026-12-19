'use server';

import { redirect } from 'next/navigation';
import { getActingUser, setActingUserId } from '@/server/acting-as';
import { afterUploadPath } from '@/lib/after-upload';
import { extractFromPdfs } from '@/server/extract-pdf';
import { createJobFromCsv, UserError } from '@/server/upload-csv';

export async function actAs(formData: FormData) {
  const id = String(formData.get('user_id') ?? '');
  if (id) await setActingUserId(id);
  redirect('/dashboard');
}

export async function uploadCsv(formData: FormData) {
  const user = await getActingUser();
  if (!user) redirect('/dashboard?error=' + encodeURIComponent('Pick who you are acting as first.'));

  let next: string;
  try {
    const files = formData.getAll('file').filter((f): f is File => f instanceof File && f.size > 0);
    const rulebookId = String(formData.get('rulebook_id') ?? '');
    const isPdf = (f: File) => f.name.toLowerCase().endsWith('.pdf');
    if (files.length === 0) throw new UserError('Choose a CSV file, or one or more PDFs, to upload.');
    if (files.some(isPdf)) {
      // PDFs are read by the AI into the template's columns, then reviewed before they become a job.
      if (!files.every(isPdf)) throw new UserError('Upload either one CSV file or PDFs, not both at once.');
      const { id } = await extractFromPdfs({ rulebookId, files, actorId: user.id });
      next = `/extract/${id}`;
    } else {
      if (files.length > 1) throw new UserError('Upload one CSV file at a time.');
      next = afterUploadPath(await createJobFromCsv({ rulebookId, file: files[0]!, actingUserId: user.id }));
    }
  } catch (e) {
    const msg = e instanceof UserError ? e.message : 'Upload failed: ' + (e instanceof Error ? e.message : 'unknown error');
    redirect('/dashboard?error=' + encodeURIComponent(msg));
  }
  redirect(next);
}
