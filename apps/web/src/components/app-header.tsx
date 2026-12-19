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
        <TopNav />
        <div className="whoami">
          <p>{user ? `${user.full_name}, ${user.role.replace('_', ' ')}` : 'No user selected'}</p>
          {isAuthOn() && (
            <form action={logoutAction}>
              <button className="linkish !text-[var(--key-soft)]">Sign out</button>
            </form>
          )}
        </div>
      </div>
    </header>
  );
}
