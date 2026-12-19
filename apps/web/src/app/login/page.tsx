import { redirect } from 'next/navigation';
import { authMode } from '@/lib/session-token';
import { sessionUser } from '@/server/auth';
import { loginAction } from './actions';

export const dynamic = 'force-dynamic';

type Search = { error?: string; next?: string };

export default async function Login({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const mode = authMode();
  if (mode === 'off') redirect('/dashboard');
  if (mode === 'on' && (await sessionUser())) redirect('/dashboard');

  return (
    <main className="login">
      <div className="login-box">
        <h1 className="h-page">MailPilot</h1>
        <p className="lede mt-1">Sign in to check, fix and release client mail files.</p>

        {mode === 'broken' ? (
          <p role="alert" className="notice error mt-6">Sign-in is not set up. Set <code>APP_PASSWORD</code> in the environment and redeploy.</p>
        ) : (
          <form action={loginAction} className="mt-6 space-y-4">
            <input type="hidden" name="next" value={sp.next ?? ''} />
            {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
            <label className="label">
              Name
              <input className="field" name="name" autoComplete="username" required autoFocus placeholder="For example Admin" />
            </label>
            <label className="label">
              Password
              <input className="field" name="password" type="password" autoComplete="current-password" required />
            </label>
            <button className="btn btn-primary w-full">Sign in</button>
          </form>
        )}
      </div>
    </main>
  );
}
