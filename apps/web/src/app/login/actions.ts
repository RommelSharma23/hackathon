'use server';

import { redirect } from 'next/navigation';
import { signIn, signOut } from '@/server/auth';
import { UserError } from '@/server/upload-csv';

export async function loginAction(formData: FormData) {
  const next = String(formData.get('next') ?? '');
  // Only same-site paths, so the form can't be used to send someone elsewhere.
  const dest = next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
  let first = false;
  try {
    first = (await signIn(String(formData.get('identifier') ?? ''), String(formData.get('password') ?? ''))).mustSetPassword;
  } catch (e) {
    const msg = e instanceof UserError ? e.message : 'Sign-in failed. Try again.';
    redirect(`/login?error=${encodeURIComponent(msg)}${next ? `&next=${encodeURIComponent(next)}` : ''}`);
  }
  // First sign-in with the setup password: choose a personal one before anything else.
  if (first) redirect('/account?notice=' + encodeURIComponent('Welcome. Choose your own password now. The setup password will stop working for you.'));
  redirect(dest);
}

export async function logoutAction() {
  await signOut();
  redirect('/login');
}
