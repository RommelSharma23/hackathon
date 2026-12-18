import Link from 'next/link';
import { nextStepPath } from '@/lib/format';
import { getActingUser, isActingLocked, listUsers } from '@/server/acting-as';
import { db, must } from '@/server/supabase';
import { actAs, uploadCsv } from './actions';

export const dynamic = 'force-dynamic';

interface JobRow {
  id: string;
  name: string;
  status: string;
  record_count: number | null;
  flagged_count: number | null;
  health_score: number | null;
  duplicate_of_job_id: string | null;
  created_at: string;
  clients: { name: string } | null;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const [user, users] = await Promise.all([getActingUser(), listUsers()]);
  const clients = must(await db().from('clients').select('id, name').order('name')) as { id: string; name: string }[];
  const jobs = must(
    await db()
      .from('jobs')
      .select('id, name, status, record_count, flagged_count, health_score, duplicate_of_job_id, created_at, clients(name)')
      .order('created_at', { ascending: false })
      .limit(50),
  ) as unknown as JobRow[];

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-6">
      <header className="flex items-center justify-between">
        <div className="flex items-baseline gap-6">
          <h1 className="text-2xl font-semibold">Mail Data QA</h1>
          <Link href="/flow-design" className="text-sm text-blue-700 underline">Flow design</Link>
        </div>
        {isActingLocked ? (
          <p className="text-sm text-slate-600">
            Acting as <strong>{user ? `${user.full_name} (${user.role})` : 'no admin user found'}</strong>
          </p>
        ) : (
          <form action={actAs} className="flex items-center gap-2 text-sm">
            <label htmlFor="user_id">Acting as</label>
            <select id="user_id" name="user_id" defaultValue={user?.id ?? ''} className="rounded border bg-white px-2 py-1">
              <option value="" disabled>
                Choose…
              </option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} ({u.role})
                </option>
              ))}
            </select>
            <button className="rounded bg-slate-800 px-3 py-1 text-white">Switch</button>
          </form>
        )}
      </header>

      {error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      <section className="rounded border bg-white p-4">
        <h2 className="mb-3 font-medium">Upload a data file</h2>
        <form action={uploadCsv} className="flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            Client
            <select name="client_id" required className="rounded border bg-white px-2 py-1">
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            CSV file (up to 1,000 rows)
            <input type="file" name="file" accept=".csv,text/csv" required />
          </label>
          <button className="rounded bg-blue-600 px-4 py-1.5 text-white disabled:opacity-50" disabled={!user}>
            Upload and check
          </button>
          {!user && <span className="text-slate-500">Pick who you are acting as first.</span>}
        </form>
      </section>

      <section>
        <h2 className="mb-3 font-medium">Jobs</h2>
        {jobs.length === 0 ? (
          <p className="text-sm text-slate-500">No jobs yet.</p>
        ) : (
          <table className="w-full rounded border bg-white text-left text-sm">
            <thead className="border-b bg-slate-100 text-slate-600">
              <tr>
                <th className="p-2">Job</th>
                <th className="p-2">Client</th>
                <th className="p-2">Status</th>
                <th className="p-2 text-right">Records</th>
                <th className="p-2 text-right">Flagged</th>
                <th className="p-2 text-right">Health</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} className="border-b last:border-0">
                  <td className="p-2">
                    <Link className="text-blue-700 underline" href={`/jobs/${j.id}/summary`}>
                      {j.name}
                    </Link>
                    {j.duplicate_of_job_id && (
                      <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">repeat file</span>
                    )}
                  </td>
                  <td className="p-2">{j.clients?.name}</td>
                  <td className="p-2">
                    <Link className="text-blue-700 underline" href={nextStepPath(j.id, j.status)}>{j.status}</Link>
                  </td>
                  <td className="p-2 text-right">{j.record_count ?? '–'}</td>
                  <td className="p-2 text-right">{j.flagged_count ?? '–'}</td>
                  <td className="p-2 text-right">{j.health_score ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
