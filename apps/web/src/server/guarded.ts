import 'server-only';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getActingUser, type ActingUser } from './acting-as';
import { UserError } from './upload-csv';

function withParam(url: string, key: 'error' | 'notice', value: string): string {
  const [path, hash = ''] = url.split('#');
  const u = new URL(path!, 'http://x');
  u.searchParams.delete('error');
  u.searchParams.delete('notice');
  u.searchParams.set(key, value);
  return `${u.pathname}${u.search}${hash ? '#' + hash : ''}`;
}

/**
 * Run a server action as the acting user, then redirect back with a notice or an error.
 * `back` comes from the form but is only honoured if it stays under `base`, so a form
 * can't be used to redirect somewhere else.
 */
export async function guardedRedirect(
  formData: FormData,
  opts: {
    base: string;
    revalidate?: string[];
    /** Returns the notice, or the notice plus a page under `base` to continue to. */
    fn: (user: ActingUser) => Promise<string | { notice: string; next: string }>;
  },
): Promise<never> {
  const raw = String(formData.get('back') ?? '');
  const back = raw.startsWith(opts.base) ? raw : opts.base;
  let target: string;
  try {
    const user = await getActingUser();
    if (!user) throw new UserError('No acting user is set.');
    const res = await opts.fn(user);
    const notice = typeof res === 'string' ? res : res.notice;
    const dest = typeof res !== 'string' && res.next.startsWith(opts.base) ? res.next : back;
    target = withParam(dest, 'notice', notice);
  } catch (e) {
    const msg = e instanceof UserError ? e.message : 'Something went wrong: ' + (e instanceof Error ? e.message : 'unknown error');
    target = withParam(back, 'error', msg);
  }
  for (const p of opts.revalidate ?? [opts.base]) revalidatePath(p);
  redirect(target);
}
