import { redirect } from 'next/navigation';
import { authMode } from '@/lib/session-token';
import { sessionUser } from '@/server/auth';
import { loginAction } from './actions';

export const dynamic = 'force-dynamic';

type Search = { error?: string; next?: string; notice?: string };

export default async function Login({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  if (authMode() === 'off') redirect('/dashboard');
  if (await sessionUser()) redirect('/dashboard');

  return (
    <main className="login">
      <div className="login-box">
        <h1 className="h-page">MailPilot</h1>
        <p className="lede mt-1">Sign in to check, fix and release client mail files.</p>

        <form action={loginAction} className="mt-6 space-y-4">
          <input type="hidden" name="next" value={sp.next ?? ''} />
          {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
          {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}
          <label className="label">
            Email or name
            <input className="field" name="identifier" autoComplete="username" required autoFocus />
          </label>
          <label className="label">
            Password
            <input className="field" name="password" type="password" autoComplete="current-password" required />
          </label>
          <button className="btn btn-primary w-full">Sign in</button>
        </form>
        <p className="muted mt-4 text-sm">Forgot your password? Ask an admin to reset it.</p>
      </div>
    </main>
  );
}
