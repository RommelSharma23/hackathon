'use server';

import { redirect } from 'next/navigation';
import { signIn, signOut } from '@/server/auth';
import { UserError } from '@/server/upload-csv';

export async function loginAction(formData: FormData) {
  const next = String(formData.get('next') ?? '');
  // Only same-site paths, so the form can't be used to send someone elsewhere.
  const dest = next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
  try {
    await signIn(String(formData.get('name') ?? ''), String(formData.get('password') ?? ''));
  } catch (e) {
    const msg = e instanceof UserError ? e.message : 'Sign-in failed. Try again.';
    redirect(`/login?error=${encodeURIComponent(msg)}${next ? `&next=${encodeURIComponent(next)}` : ''}`);
  }
  redirect(dest);
}

export async function logoutAction() {
  await signOut();
  redirect('/login');
}
