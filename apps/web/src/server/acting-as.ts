import 'server-only';
import { cookies } from 'next/headers';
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

/** The person chosen in the "Acting as" list (no login yet). Null until one is picked. */
export async function getActingUser(): Promise<ActingUser | null> {
  const id = (await cookies()).get(COOKIE)?.value;
  if (!id) return null;
  const users = await listUsers();
  return users.find((u) => u.id === id) ?? null;
}

export async function setActingUserId(id: string) {
  (await cookies()).set(COOKIE, id, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 30 });
}
