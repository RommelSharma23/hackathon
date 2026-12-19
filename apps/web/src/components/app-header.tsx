import Link from 'next/link';
import { logoutAction } from '@/app/login/actions';
import { getActingUser } from '@/server/acting-as';
import { isAuthOn } from '@/server/auth';
import { TopNav } from './top-nav';

export async function AppHeader() {
  const user = await getActingUser();
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/dashboard" className="brand">MailPilot</Link>
        <TopNav isAdmin={user?.role === 'admin' && isAuthOn()} />
        <div className="whoami">
          <p>{user ? `${user.full_name}, ${user.role.replace('_', ' ')}` : 'No user selected'}</p>
          {isAuthOn() && user && (
            <div className="mt-1 flex gap-3">
              <Link href="/account" className="muted">My account</Link>
              <form action={logoutAction}>
                <button className="linkish !text-[var(--key-soft)]">Sign out</button>
              </form>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
