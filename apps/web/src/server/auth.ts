import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { authMode, readSession, SESSION_COOKIE, SESSION_DAYS, sessionSecret, signSession } from '@/lib/session-token';
import type { ActingUser } from './acting-as';
import { checkPasswordRules, fakeVerify, hashPassword, verifyPassword } from './passwords';
import { db, must } from './supabase';
import { UserError } from './upload-csv';

export const isAuthOn = () => authMode() === 'on';

export const NEEDS_USER_MIGRATION =
  'Sign-in needs a one-time database update. Run supabase/migrations/20261219000100_user_login.sql in the Supabase SQL editor, then try again.';

const ROLES = ['admin', 'supervisor', 'operator', 'account_manager'] as const;

export interface Account {
  id: string;
  full_name: string;
  role: ActingUser['role'];
  active: boolean;
  email: string | null;
  password_hash: string | null;
}

/**
 * Every user with their credentials. If the sign-in columns do not exist yet (the SQL update has
 * not been run) the users still load, without credentials, and `migrated` is false.
 */
async function loadAccounts(): Promise<{ accounts: Account[]; migrated: boolean }> {
  const sb = db();
  const full = await sb.from('users').select('id, full_name, role, active, email, password_hash').order('full_name');
  if (!full.error) return { accounts: full.data as Account[], migrated: true };
  if (!/email|password_hash/.test(full.error.message)) throw new Error(full.error.message);
  const basic = must(await sb.from('users').select('id, full_name, role, active').order('full_name')) as Omit<Account, 'email' | 'password_hash'>[];
  return { accounts: basic.map((u) => ({ ...u, email: null, password_hash: null })), migrated: false };
}

const fingerprint = (a: Pick<Account, 'password_hash'>) => createHash('sha256').update(a.password_hash ?? 'none').digest('hex').slice(0, 12);

const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

async function startSession(a: Account) {
  (await cookies()).set(SESSION_COOKIE, await signSession(a.id, fingerprint(a), sessionSecret()), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
}

async function audit(actorId: string | null, action: string, entityId: string, after: unknown) {
  must(await db().from('audit_log').insert({ actor_id: actorId, action, entity_type: 'user', entity_id: entityId, before: null, after }).select('id'));
}

// ------------------------------------------------------------------ session

/** The signed-in user, or null. Only meaningful when sign-in is on. */
export async function sessionUser(): Promise<ActingUser | null> {
  const s = await readSession((await cookies()).get(SESSION_COOKIE)?.value, sessionSecret());
  if (!s) return null;
  const { accounts } = await loadAccounts();
  const a = accounts.find((x) => x.id === s.userId);
  // Inactive, or the password changed since the session began: not signed in any more.
  if (!a || !a.active || fingerprint(a) !== s.fingerprint) return null;
  return { id: a.id, full_name: a.full_name, role: a.role };
}

/**
 * Sign in with an email or a name, plus that person's own password. An admin who has not set a
 * password yet can use APP_PASSWORD once (the bootstrap), and is asked to choose their own.
 * A wrong name and a wrong password give the same answer.
 */
export async function signIn(identifier: string, password: string): Promise<{ mustSetPassword: boolean }> {
  if (!isAuthOn()) return { mustSetPassword: false };
  if (!identifier.trim() || !password) throw new UserError('Enter your email or name, and your password.');
  const { accounts } = await loadAccounts();
  const want = identifier.trim().toLowerCase();
  const a = accounts.find((x) => x.active && (x.email?.toLowerCase() === want || x.full_name.trim().toLowerCase() === want));

  let ok = false;
  let mustSetPassword = false;
  if (a?.password_hash) ok = await verifyPassword(password, a.password_hash);
  else if (a && a.role === 'admin' && process.env.APP_PASSWORD && sameText(password, process.env.APP_PASSWORD)) {
    ok = true;
    mustSetPassword = true;
  } else await fakeVerify(password);

  if (!a || !ok) {
    // Visible only in the server log (Vercel: Logs). No names, passwords or values.
    const reason = !a
      ? 'no active user with that name or email'
      : a.password_hash
        ? 'wrong password'
        : a.role !== 'admin'
          ? 'no password set, and the setup password is for admins only'
          : !process.env.APP_PASSWORD
            ? 'APP_PASSWORD is not set in this deployment'
            : 'setup password did not match APP_PASSWORD';
    console.warn(`[sign-in] refused: ${reason}`);
    throw new UserError('Wrong email, name or password.');
  }
  await startSession(a);
  await audit(a.id, mustSetPassword ? 'user.signed_in_bootstrap' : 'user.signed_in', a.id, null);
  return { mustSetPassword };
}

export async function signOut() {
  (await cookies()).delete(SESSION_COOKIE);
}

// ------------------------------------------------------------------ own account

export async function myAccount(userId: string) {
  const { accounts, migrated } = await loadAccounts();
  const a = accounts.find((x) => x.id === userId);
  return a ? { name: a.full_name, role: a.role, email: a.email, hasPassword: !!a.password_hash, migrated } : null;
}

export async function changeOwnPassword(args: { userId: string; current: string; next: string; confirm: string }) {
  const { accounts, migrated } = await loadAccounts();
  if (!migrated) throw new UserError(NEEDS_USER_MIGRATION);
  const a = accounts.find((x) => x.id === args.userId);
  if (!a) throw new UserError('Your account no longer exists.');
  // Someone still on the bootstrap password has no current password to prove.
  if (a.password_hash && !(await verifyPassword(args.current, a.password_hash))) throw new UserError('Your current password is not right.');
  if (args.next !== args.confirm) throw new UserError('The two new passwords do not match.');
  checkPasswordRules(args.next);
  if (a.password_hash && (await verifyPassword(args.next, a.password_hash))) throw new UserError('Choose a password different from the current one.');

  const hash = await hashPassword(args.next);
  must(await db().from('users').update({ password_hash: hash, password_changed_at: new Date().toISOString() }).eq('id', a.id).select('id'));
  await audit(a.id, 'user.password_changed', a.id, null);
  // Every other session ends (the fingerprint changed); this one carries on.
  await startSession({ ...a, password_hash: hash });
}

// ------------------------------------------------------------------ admin: users

function requireAdmin(actor: ActingUser) {
  if (actor.role !== 'admin') throw new UserError('Only an admin can manage users.');
}

export async function listAccountsForAdmin(actor: ActingUser) {
  requireAdmin(actor);
  const { accounts, migrated } = await loadAccounts();
  return {
    migrated,
    users: accounts.map((a) => ({ id: a.id, name: a.full_name, role: a.role, active: a.active, email: a.email, hasPassword: !!a.password_hash })),
  };
}

export async function createUser(args: { actor: ActingUser; fullName: string; email: string; role: string; password: string }) {
  requireAdmin(args.actor);
  const name = args.fullName.trim();
  const email = args.email.trim().toLowerCase();
  if (name.length < 2 || name.length > 80) throw new UserError('Give the person a name of 2 to 80 characters.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError('Enter a valid email address.');
  if (!(ROLES as readonly string[]).includes(args.role)) throw new UserError('Choose a role.');
  checkPasswordRules(args.password);

  const { accounts, migrated } = await loadAccounts();
  if (!migrated) throw new UserError(NEEDS_USER_MIGRATION);
  if (accounts.some((a) => a.full_name.trim().toLowerCase() === name.toLowerCase())) throw new UserError('Someone with that name already exists.');
  if (accounts.some((a) => a.email?.toLowerCase() === email)) throw new UserError('That email is already in use.');

  const row = must(
    await db()
      .from('users')
      .insert({ full_name: name, email, role: args.role, password_hash: await hashPassword(args.password), password_changed_at: new Date().toISOString() })
      .select('id')
      .single(),
  ) as { id: string };
  await audit(args.actor.id, 'user.created', row.id, { name, email, role: args.role });
}

export async function resetPassword(args: { actor: ActingUser; userId: string; password: string }) {
  requireAdmin(args.actor);
  checkPasswordRules(args.password);
  const { accounts, migrated } = await loadAccounts();
  if (!migrated) throw new UserError(NEEDS_USER_MIGRATION);
  const a = accounts.find((x) => x.id === args.userId);
  if (!a) throw new UserError('That user no longer exists.');
  const hash = await hashPassword(args.password);
  must(await db().from('users').update({ password_hash: hash, password_changed_at: new Date().toISOString() }).eq('id', a.id).select('id'));
  await audit(args.actor.id, 'user.password_reset', a.id, { by: 'admin' });
  // The target is signed out everywhere; an admin resetting their own password stays signed in.
  if (a.id === args.actor.id) await startSession({ ...a, password_hash: hash });
}

export async function setUserActive(args: { actor: ActingUser; userId: string; active: boolean }) {
  requireAdmin(args.actor);
  if (args.userId === args.actor.id) throw new UserError('You cannot deactivate your own account.');
  const { accounts } = await loadAccounts();
  const a = accounts.find((x) => x.id === args.userId);
  if (!a) throw new UserError('That user no longer exists.');
  if (!args.active && a.role === 'admin' && accounts.filter((x) => x.active && x.role === 'admin').length <= 1)
    throw new UserError('That is the only active admin, so it cannot be deactivated.');
  must(await db().from('users').update({ active: args.active }).eq('id', a.id).select('id'));
  await audit(args.actor.id, args.active ? 'user.activated' : 'user.deactivated', a.id, null);
}
