import Link from 'next/link';
import { AppHeader } from '@/components/app-header';
import { nextStepPath, scoreClass, statusTone } from '@/lib/format';
import { getActingUser, isActingLocked, listUsers } from '@/server/acting-as';
import { loadDashboardMetrics, loadOpenClientActions } from '@/server/metrics';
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
  health_score_after: number | null;
  duplicate_of_job_id: string | null;
  created_at: string;
  clients: { name: string } | null;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const [user, users] = await Promise.all([getActingUser(), listUsers()]);
  // One choice per published template: that is what decides which rules a file is checked against.
  const published = must(
    await db().from('rulebook_versions').select('rulebook_id, rulebooks(id, name, clients(name))').eq('status', 'published'),
  ) as unknown as { rulebook_id: string; rulebooks: { id: string; name: string; clients: { name: string } | null } | null }[];
  const templates = published
    .filter((p) => p.rulebooks?.clients)
    .map((p) => ({ id: p.rulebook_id, label: `${p.rulebooks!.clients!.name}: ${p.rulebooks!.name}` }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const jobs = must(
    await db()
      .from('jobs')
      .select('id, name, status, record_count, flagged_count, health_score, health_score_after, duplicate_of_job_id, created_at, clients(name)')
      .order('created_at', { ascending: false })
      .limit(50),
  ) as unknown as JobRow[];
  const [metrics, clientActions] = await Promise.all([loadDashboardMetrics(), loadOpenClientActions()]);
  const t = metrics.totals;
  const fmt = (n: number | null, suffix = '') => (n === null ? '–' : `${n}${suffix}`);

  return (
    <>
      <AppHeader />
      <main className="page space-y-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="h-page">Data files</h1>
            <p className="lede mt-1">Check a client's file before it goes to print, fix what's wrong, and release what's ready.</p>
          </div>
          {!isActingLocked && (
            <form action={actAs} className="flex items-center gap-2 text-sm">
              <label htmlFor="user_id" className="muted">Acting as</label>
              <select id="user_id" name="user_id" defaultValue={user?.id ?? ''} className="field !w-auto">
                <option value="" disabled>Choose a person</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.full_name} ({u.role.replace('_', ' ')})</option>
                ))}
              </select>
              <button className="btn btn-dark">Switch</button>
            </form>
          )}
        </div>

        {error && <p role="alert" className="notice error">{error}</p>}

        <section className="sheet">
          <h2 className="h-sec">Check a new file</h2>
          <form action={uploadCsv} className="mt-3 flex flex-wrap items-end gap-4">
            <label className="label w-96 max-w-full">
              Client and template
              <select name="rulebook_id" required className="field">
                {templates.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
            <label className="label min-w-64 flex-1">
              CSV file, up to 1,000 rows
              <input type="file" name="file" accept=".csv,text/csv" required className="field !py-[0.3rem]" />
            </label>
            <button className="btn btn-primary" disabled={!user}>Upload and check</button>
          </form>
          {!user && <p className="muted mt-2 text-sm">Pick who you're acting as before uploading.</p>}
        </section>

        <section>
          <h2 className="h-sec mb-3">How the floor is doing</h2>
          <dl className="ledger">
            <div><dt>Jobs in progress</dt><dd>{t.inProgress} <span className="muted text-base font-normal">of {t.jobs}</span></dd></div>
            <div title="Finished jobs with no edits or waivers"><dt>First time right</dt><dd>{fmt(t.firstTimeRightPct, '%')}</dd></div>
            <div><dt>Average health</dt><dd>{fmt(t.avgHealth)}</dd></div>
            <div title="Waived issues out of all issues"><dt>Waiver rate</dt><dd>{fmt(t.waiverRatePct, '%')}</dd></div>
            <div><dt>Hours to release</dt><dd>{fmt(t.avgHoursToRelease)}</dd></div>
            <div><dt>Released this week</dt><dd>{t.releasedLast7Days}</dd></div>
          </dl>
        </section>

        {metrics.clients.length > 0 && (
          <section>
            <h2 className="h-sec mb-2">Client scorecard</h2>
            <table className="tbl">
              <thead>
                <tr><th>Client</th><th className="num">Jobs</th><th className="num">Average health</th><th className="num">First time right</th><th>Latest scores</th></tr>
              </thead>
              <tbody>
                {metrics.clients.map((c) => (
                  <tr key={c.id}>
                    <td className="font-medium">{c.name}</td>
                    <td className="num">{c.jobs}</td>
                    <td className={`num font-semibold ${c.avgHealth === null ? '' : scoreClass(c.avgHealth)}`}>{fmt(c.avgHealth)}</td>
                    <td className="num">{fmt(c.firstTimeRightPct, '%')}</td>
                    <td className="muted">{c.trend.length ? c.trend.join(', ') : 'No finished jobs yet'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {clientActions.length > 0 && (
          <section>
            <h2 className="h-sec mb-2">Waiting on clients</h2>
            <ul className="space-y-3">
              {clientActions.map((c) => (
                <li key={c.jobId}>
                  <Link href={`/jobs/${c.jobId}/close`} className="font-medium">{c.jobName}</Link>
                  <span className="muted"> for {c.client}</span>
                  <ul className="muted mt-0.5 list-disc pl-5 text-sm">
                    {c.actions.slice(0, 3).map((a) => (
                      <li key={a.ruleCode}>{a.ruleName}: {a.stillOpen > 0 ? `${a.stillOpen} still open` : `${a.fixedByUs} fixed by us`}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2 className="h-sec mb-2">Jobs</h2>
          {jobs.length === 0 ? (
            <p className="sheet muted">No files yet. Upload a client's CSV above and the checks start on their own.</p>
          ) : (
            <table className="tbl">
              <thead>
                <tr><th>File</th><th>Client</th><th>Where it is</th><th className="num">Records</th><th className="num">Flagged</th><th className="num">Health</th></tr>
              </thead>
              <tbody>
                {jobs.map((j) => {
                  const score = j.health_score_after ?? j.health_score;
                  return (
                    <tr key={j.id}>
                      <td>
                        <Link href={nextStepPath(j.id, j.status)} className="font-medium">{j.name}</Link>
                        {j.duplicate_of_job_id && <span className="tag warning ml-2">repeat file</span>}
                      </td>
                      <td>{j.clients?.name}</td>
                      <td><span className={`tag ${statusTone(j.status)}`}>{j.status.replace('_', ' ')}</span></td>
                      <td className="num">{j.record_count ?? '–'}</td>
                      <td className="num">{j.flagged_count ?? '–'}</td>
                      <td className={`num font-semibold ${score === null ? '' : scoreClass(score)}`}>{score ?? '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </>
  );
}
