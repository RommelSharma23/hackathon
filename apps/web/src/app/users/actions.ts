'use server';

import { createUser, resetPassword, setUserActive } from '@/server/auth';
import { guardedRedirect } from '@/server/guarded';

const run = (formData: FormData, fn: Parameters<typeof guardedRedirect>[1]['fn']) =>
  guardedRedirect(formData, { base: '/users', revalidate: ['/users'], fn });

export async function createUserAction(formData: FormData) {
  await run(formData, async (actor) => {
    await createUser({
      actor,
      fullName: String(formData.get('name') ?? ''),
      email: String(formData.get('email') ?? ''),
      role: String(formData.get('role') ?? ''),
      password: String(formData.get('password') ?? ''),
    });
    return 'User added. Give them their email and the password you set; they can change it under My account.';
  });
}

export async function resetPasswordAction(formData: FormData) {
  await run(formData, async (actor) => {
    await resetPassword({ actor, userId: String(formData.get('user_id') ?? ''), password: String(formData.get('password') ?? '') });
    return 'Password reset. That person is signed out everywhere and must use the new one.';
  });
}

export async function setActiveAction(formData: FormData) {
  await run(formData, async (actor) => {
    const active = formData.get('active') === 'true';
    await setUserActive({ actor, userId: String(formData.get('user_id') ?? ''), active });
    return active ? 'User reactivated.' : 'User deactivated. They are signed out and cannot sign in.';
  });
}
