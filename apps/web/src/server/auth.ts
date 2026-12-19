import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { authMode, readSession, SESSION_COOKIE, SESSION_DAYS, sessionSecret, signSession } from '@/lib/session-token';
import { listUsers, type ActingUser } from './acting-as';
import { UserError } from './upload-csv';

export const isAuthOn = () => authMode() === 'on';

/** The signed-in user, or null. Only meaningful when authentication is on. */
export async function sessionUser(): Promise<ActingUser | null> {
  const id = await readSession((await cookies()).get(SESSION_COOKIE)?.value, sessionSecret());
  if (!id) return null;
  return (await listUsers()).find((u) => u.id === id) ?? null;
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Check the shared password and the user's name, then start a session. Same answer for either mistake. */
export async function signIn(name: string, password: string) {
  const mode = authMode();
  if (mode === 'broken') throw new UserError('Sign-in is not set up. Set APP_PASSWORD in the environment and redeploy.');
  if (mode === 'off') return;
  // A short pause on every attempt makes guessing slow without any extra storage.
  await new Promise((r) => setTimeout(r, 400));
  const wanted = name.trim().toLowerCase();
  const user = (await listUsers()).find((u) => u.full_name.trim().toLowerCase() === wanted);
  if (!user || !same(password, process.env.APP_PASSWORD ?? '')) throw new UserError('Wrong name or password.');
  (await cookies()).set(SESSION_COOKIE, await signSession(user.id, sessionSecret()), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function signOut() {
  (await cookies()).delete(SESSION_COOKIE);
}
