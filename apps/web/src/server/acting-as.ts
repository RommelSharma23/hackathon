import 'server-only';
import { cookies } from 'next/headers';
import { authMode } from '@/lib/session-token';
import { db, must } from './supabase';

export interface ActingUser {
  id: string;
  full_name: string;
  role: 'admin' | 'supervisor' | 'operator' | 'account_manager';
}

const COOKIE = 'acting_as';

export async function listUsers(): Promise<ActingUser[]> {
  return must(
    await db().from('users').select('id, full_name, role').eq('active', true).order('full_name'),
  ) as ActingUser[];
}

/**
 * TEMPORARY: everyone acts as the first active admin until the "Acting as" list is
 * wanted again. Set to null to go back to the cookie-based choice below.
 */
const LOCKED_ROLE: ActingUser['role'] | null = 'admin';

/** The person acting right now (no login yet). Null if nobody is chosen / no matching user. */
export async function getActingUser(): Promise<ActingUser | null> {
  // With sign-in on, the signed-in user is the acting user. Imported lazily: auth.ts imports this file.
  if (authMode() === 'on') return (await import('./auth')).sessionUser();
  const users = await listUsers();
  if (LOCKED_ROLE) return users.find((u) => u.role === LOCKED_ROLE) ?? null;
  const id = (await cookies()).get(COOKIE)?.value;
  return id ? (users.find((u) => u.id === id) ?? null) : null;
}

export const isActingLocked = LOCKED_ROLE !== null || authMode() === 'on';

export async function setActingUserId(id: string) {
  (await cookies()).set(COOKIE, id, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 30 });
}
