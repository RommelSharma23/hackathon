import { redirect } from 'next/navigation';
import { AppHeader } from '@/components/app-header';
import { getActingUser } from '@/server/acting-as';
import { myAccount, NEEDS_USER_MIGRATION } from '@/server/auth';
import { changePasswordAction } from './actions';

export const dynamic = 'force-dynamic';

type Search = { error?: string; notice?: string };

export default async function Account({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const user = await getActingUser();
  if (!user) redirect('/login');
  const me = await myAccount(user.id);

  return (
    <>
      <AppHeader />
      <main className="page max-w-xl space-y-6">
        <header>
          <h1 className="h-page">My account</h1>
          <p className="lede mt-1">{me?.name}, {me?.role.replace('_', ' ')}{me?.email ? `, ${me.email}` : ''}</p>
        </header>

        {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
        {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}
        {me && !me.migrated && <p className="notice warn">{NEEDS_USER_MIGRATION}</p>}

        <section className="sheet space-y-4">
          <h2 className="h-sec">Change password</h2>
          <form action={changePasswordAction} className="space-y-3">
            <input type="hidden" name="back" value="/account" />
            {me?.hasPassword && (
              <label className="label">
                Current password
                <input className="field" type="password" name="current" autoComplete="current-password" required />
              </label>
            )}
            <label className="label">
              New password <span className="muted">(at least 10 characters)</span>
              <input className="field" type="password" name="next" autoComplete="new-password" required minLength={10} />
            </label>
            <label className="label">
              New password again
              <input className="field" type="password" name="confirm" autoComplete="new-password" required minLength={10} />
            </label>
            <button className="btn btn-primary">Change password</button>
          </form>
        </section>
      </main>
    </>
  );
}
