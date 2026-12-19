import { redirect } from 'next/navigation';
import { AppHeader } from '@/components/app-header';
import { getActingUser } from '@/server/acting-as';
import { listAccountsForAdmin, NEEDS_USER_MIGRATION } from '@/server/auth';
import { createUserAction, resetPasswordAction, setActiveAction } from './actions';

export const dynamic = 'force-dynamic';

type Search = { error?: string; notice?: string };
const ROLES = [['admin', 'Admin'], ['supervisor', 'Supervisor'], ['operator', 'Operator'], ['account_manager', 'Account manager']] as const;

export default async function Users({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const me = await getActingUser();
  if (!me) redirect('/login');
  if (me.role !== 'admin')
    return (
      <>
        <AppHeader />
        <main className="page"><p className="notice warn">Only an admin can manage users.</p></main>
      </>
    );
  const { users, migrated } = await listAccountsForAdmin(me);

  return (
    <>
      <AppHeader />
      <main className="page space-y-6">
        <header>
          <h1 className="h-page">Users</h1>
          <p className="lede mt-1">Everyone signs in with their own email and password. The role decides what they may do, for example only a supervisor or admin can approve.</p>
        </header>

        {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
        {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}
        {!migrated && <p className="notice warn">{NEEDS_USER_MIGRATION}</p>}

        <table className="tbl">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Password</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}{u.id === me.id && <span className="muted"> (you)</span>}</td>
                <td>{u.email ?? <span className="muted">not set</span>}</td>
                <td>{u.role.replace('_', ' ')}</td>
                <td>{u.hasPassword ? <span className="tag ok">Set</span> : <span className="tag warning">Not set</span>}</td>
                <td>{u.active ? <span className="tag ok">Active</span> : <span className="tag">Inactive</span>}</td>
                <td>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <form action={resetPasswordAction} className="flex items-center gap-2">
                      <input type="hidden" name="user_id" value={u.id} />
                      <input type="hidden" name="back" value="/users" />
                      <input name="password" type="password" minLength={10} required placeholder="New password" autoComplete="new-password" className="field !w-40 !py-1 text-sm" />
                      <button className="btn btn-quiet btn-sm">Set password</button>
                    </form>
                    {u.id !== me.id && (
                      <form action={setActiveAction}>
                        <input type="hidden" name="user_id" value={u.id} />
                        <input type="hidden" name="active" value={String(!u.active)} />
                        <input type="hidden" name="back" value="/users" />
                        <button className={`btn btn-sm ${u.active ? 'btn-danger' : 'btn-quiet'}`}>{u.active ? 'Deactivate' : 'Reactivate'}</button>
                      </form>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <section className="sheet">
          <h2 className="h-sec">Add a user</h2>
          <form action={createUserAction} className="mt-3 grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="back" value="/users" />
            <label className="label">
              Name
              <input className="field" name="name" required minLength={2} maxLength={80} />
            </label>
            <label className="label">
              Email
              <input className="field" type="email" name="email" required autoComplete="off" />
            </label>
            <label className="label">
              Role
              <select className="field" name="role" defaultValue="operator">
                {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="label">
              Starting password <span className="muted">(at least 10 characters)</span>
              <input className="field" type="password" name="password" required minLength={10} autoComplete="new-password" />
            </label>
            <div className="sm:col-span-2"><button className="btn btn-primary">Add user</button></div>
          </form>
        </section>
      </main>
    </>
  );
}
