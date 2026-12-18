import Link from 'next/link';
import { getActingUser } from '@/server/acting-as';
import { TopNav } from './top-nav';

export async function AppHeader() {
  const user = await getActingUser();
  return (
    <header>
      <div className="inkbar" aria-hidden="true">
        <i /><i /><i /><i />
      </div>
      <div className="topbar">
        <div className="topbar-inner">
          <Link href="/dashboard" className="brand">Mail Data QA</Link>
          <TopNav />
          <span className="whoami">{user ? `${user.full_name}, ${user.role.replace('_', ' ')}` : 'No user selected'}</span>
        </div>
      </div>
    </header>
  );
}
