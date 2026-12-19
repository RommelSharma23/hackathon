import Link from 'next/link';
import { AppHeader } from '@/components/app-header';
import { currentStepIndex, JOB_STEPS, NEXT_BUCKETS, nextAction, scoreClass, statusTone, type NextBucket } from '@/lib/format';
import { getActingUser, isActingLocked, listUsers } from '@/server/acting-as';
import { llmConfigured } from '@/server/llm';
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

type View = 'action' | 'done' | 'all';
const VIEWS: { key: View; label: string }[] = [
  { key: 'action', label: 'Needs action' },
  { key: 'done', label: 'Done' },
  { key: 'all', label: 'All' },
];

const ago = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

/**
 * The floor's home page, ordered by what a person needs next: bring in a file, see what is waiting on
 * them, work the job list, and only then the performance numbers.
 */
export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string; view?: string; step?: string }> }) {
  const sp = await searchParams;
  const view: View = VIEWS.some((v) => v.key === sp.view) ? (sp.view as View) : 'action';
  const step = NEXT_BUCKETS.find((b) => b.key === sp.step)?.key ?? null;

  const [user, users] = await Promise.all([getActingUser(), listUsers()]);
  const pdfReady = llmConfigured();
  const sb = db();
  // One choice per published template: that is what decides which rules a file is checked against.
  const published = must(
    await sb.from('rulebook_versions').select('rulebook_id, rulebooks(id, name, clients(name))').eq('status', 'published'),
  ) as unknown as { rulebook_id: string; rulebooks: { id: string; name: string; clients: { name: string } | null } | null }[];
  // Which templates accept PDFs (their latest published version opted in). Before the SQL update, none do.
  const pdfOn = new Set(
    ((await sb.from('rulebook_versions').select('rulebook_id, pdf_extraction').eq('status', 'published')).data ?? [])
      .filter((r) => (r as { pdf_extraction?: { enabled?: boolean } }).pdf_extraction?.enabled === true)
      .map((r) => (r as { rulebook_id: string }).rulebook_id),
  );
  const templates = [
    ...new Map(
      published
        .filter((p) => p.rulebooks?.clients)
        .map((p) => [p.rulebook_id, { id: p.rulebook_id, label: `${p.rulebooks!.clients!.name}: ${p.rulebooks!.name}${pdfOn.has(p.rulebook_id) ? ' · PDF' : ''}` }]),
    ).values(),
  ].sort((a, b) => a.label.localeCompare(b.label));
  const jobs = must(
    await sb
      .from('jobs')
      .select('id, name, status, record_count, flagged_count, health_score, health_score_after, duplicate_of_job_id, created_at, clients(name)')
      .order('created_at', { ascending: false })
      .limit(100),
  ) as unknown as JobRow[];
  const [metrics, clientActions, pdfDrafts] = await Promise.all([loadDashboardMetrics(), loadOpenClientActions(), loadPendingPdfReviews()]);
  const t = metrics.totals;
  const fmt = (n: number | null, suffix = '') => (n === null ? '–' : `${n}${suffix}`);
  const templateLabel = (id: string) => templates.find((x) => x.id === id)?.label ?? 'a template';

  const withNext = jobs.map((j) => ({ ...j, next: nextAction(j.id, j.status) }));
  const counts = Object.fromEntries(NEXT_BUCKETS.map((b) => [b.key, withNext.filter((j) => j.next.bucket === b.key).length])) as Record<NextBucket, number>;
  const waiting = withNext.filter((j) => j.next.bucket).length;
  const checking = withNext.filter((j) => !j.next.bucket && j.status !== 'closed').length;
  const done = withNext.filter((j) => j.status === 'closed').length;
  const shown = withNext.filter((j) =>
    step ? j.next.bucket === step : view === 'action' ? j.status !== 'closed' : view === 'done' ? j.status === 'closed' : true,
  );
  const tabCount: Record<View, number> = { action: waiting + checking, done, all: withNext.length };

  return (
    <>
      <AppHeader />
      <main className="page space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="h-page">Data files</h1>
            <p className="lede mt-1">Check a client&apos;s file before it goes to print, fix what&apos;s wrong, and release what&apos;s ready.</p>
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

        {sp.error && <p role="alert" className="notice error">{sp.error}</p>}

        {/* ---------------------------------------------------------------- bring in a file + what's waiting */}
        <div className="dash-top">
          <section className="sheet space-y-4">
            <h2 className="h-sec">Check a new file</h2>
            {templates.length === 0 ? (
              <p className="muted text-sm">
                There is no published template yet. <Link className="linkish" href="/flow-design/new">Set one up in Template Configuration</Link> first.
              </p>
            ) : (
              <form action={uploadCsv} className="space-y-4">
                <label className="label">
                  <span><span className="dash-n">1</span> Which client and template is it for?</span>
                  <select name="rulebook_id" required className="field">
                    {templates.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                  </select>
                </label>
                <label className="label">
                  <span><span className="dash-n">2</span> Choose the file</span>
                  <input type="file" name="file" accept=".csv,text/csv,.pdf,application/pdf" multiple required className="field !py-[0.3rem]" />
                </label>
                <div className="dash-kinds">
                  <div><strong>A CSV file</strong> (one, up to 1,000 rows) is checked straight away.</div>
                  <div>
                    <strong>PDFs</strong> (up to 20, one or many records each){' '}
                    {pdfReady
                      ? <>are read by the AI into the template’s columns, and you review the rows before a job is made. Only for templates marked <strong>· PDF</strong>: switch PDFs on under Template Configuration → Reading from PDF.</>
                      : 'need the AI to be set up (LLM_PROVIDER and its key in .env).'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button className="btn btn-primary" disabled={!user}>Upload and check</button>
                  {!user && <span className="muted text-sm">Pick who you&apos;re acting as first.</span>}
                </div>
                {pdfReady && <p className="muted text-xs">Each PDF is sent to the AI provider to be read. Use PDFs only where the client has agreed.</p>}
              </form>
            )}
          </section>

          <section className="sheet space-y-3" aria-labelledby="needs-h">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="needs-h" className="h-sec">Needs you</h2>
              <span className="muted text-sm">{waiting === 0 ? 'Nothing waiting' : `${waiting} job${waiting === 1 ? '' : 's'} waiting`}</span>
            </div>
            <ul className="dash-queue">
              {NEXT_BUCKETS.map((b) => (
                <li key={b.key}>
                  <Link href={`/dashboard?step=${b.key}#jobs`} data-empty={counts[b.key] === 0 || undefined} aria-current={step === b.key ? 'true' : undefined}>
                    <span className="dash-count">{counts[b.key]}</span>
                    <span>
                      <span className="block font-medium">{b.label}</span>
                      <span className="muted block text-xs">{b.hint}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {checking > 0 && <p className="muted text-xs">{checking} file{checking === 1 ? ' is' : 's are'} still being checked.</p>}
          </section>
        </div>

        {/* ---------------------------------------------------------------- PDF reads not yet made into a job */}
        {pdfDrafts.length > 0 && (
          <section className="space-y-2">
            <h2 className="h-sec">PDF reviews waiting</h2>
            <p className="muted text-sm">Rows read from PDFs that haven&apos;t been made into a job yet.</p>
            <ul className="sheet divide-y divide-[var(--rule)] !p-0 text-sm">
              {pdfDrafts.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                  <span>
                    <span className="font-medium">{d.rows} row{d.rows === 1 ? '' : 's'} from {d.pdfs} PDF{d.pdfs === 1 ? '' : 's'}</span>
                    <span className="muted"> for {templateLabel(d.rulebookId)}, {ago(d.at)}</span>
                  </span>
                  <Link href={`/extract/${d.id}`} className="btn btn-quiet btn-sm">Review rows →</Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* ---------------------------------------------------------------- the job list */}
        <section id="jobs" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="h-sec">Jobs</h2>
            <nav className="dash-tabs" aria-label="Which jobs">
              {VIEWS.map((v) => (
                <Link key={v.key} href={`/dashboard?view=${v.key}#jobs`} aria-current={!step && view === v.key ? 'page' : undefined}>
                  {v.label} <span className="muted">{tabCount[v.key]}</span>
                </Link>
              ))}
            </nav>
          </div>
          {step && (
            <p className="text-sm">
              Showing jobs at <strong>{NEXT_BUCKETS.find((b) => b.key === step)!.label}</strong>.{' '}
              <Link className="linkish" href="/dashboard#jobs">Show all that need action</Link>
            </p>
          )}

          {shown.length === 0 ? (
            <p className="sheet muted">
              {jobs.length === 0
                ? 'No files yet. Upload a client’s CSV or PDFs above and the checks start on their own.'
                : step || view === 'action'
                  ? 'Nothing here: every job is done or waiting on no one.'
                  : 'No jobs in this list yet.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Progress</th>
                    <th className="num">Records</th>
                    <th className="num">Flagged</th>
                    <th className="num">Health</th>
                    <th><span className="sr-only">Next step</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((j) => {
                    const score = j.health_score_after ?? j.health_score;
                    const at = currentStepIndex(j.status);
                    return (
                      <tr key={j.id}>
                        <td>
                          <Link href={j.next.href} className="font-medium">{j.name}</Link>
                          {j.duplicate_of_job_id && <span className="tag warning ml-2">repeat file</span>}
                          <div className="muted text-xs">{j.clients?.name} · {ago(j.created_at)}</div>
                        </td>
                        <td>
                          <div className="dash-progress" role="img" aria-label={`Step ${Math.min(at + 1, JOB_STEPS.length)} of ${JOB_STEPS.length}, ${j.status.replace('_', ' ')}`}>
                            {JOB_STEPS.map(([key], i) => (
                              <i key={key} data-state={i < at ? 'done' : i === at ? 'now' : 'todo'} />
                            ))}
                          </div>
                          <span className={`tag ${statusTone(j.status)} mt-1`}>{j.status.replace('_', ' ')}</span>
                        </td>
                        <td className="num">{j.record_count ?? '–'}</td>
                        <td className="num">{j.flagged_count ?? '–'}</td>
                        <td className={`num font-semibold ${score === null ? '' : scoreClass(score)}`}>{score ?? '–'}</td>
                        <td className="text-right">
                          {j.next.bucket ? (
                            <Link href={j.next.href} className="btn btn-primary btn-sm whitespace-nowrap">{j.next.label} →</Link>
                          ) : (
                            <Link href={j.next.href} className="linkish text-sm">{j.status === 'closed' ? 'View' : j.next.label}</Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* ---------------------------------------------------------------- what clients must fix */}
        {clientActions.length > 0 && (
          <section className="space-y-2">
            <h2 className="h-sec">Waiting on clients</h2>
            <p className="muted text-sm">Problems found in closed jobs that the client has to fix at source.</p>
            <ul className="grid gap-3 sm:grid-cols-2">
              {clientActions.map((c) => (
                <li key={c.jobId} className="sheet !p-3 text-sm">
                  <Link href={`/jobs/${c.jobId}/release#close`} className="font-medium">{c.jobName}</Link>
                  <span className="muted"> for {c.client}</span>
                  <ul className="muted mt-1 list-disc pl-5">
                    {c.actions.slice(0, 3).map((a) => (
                      <li key={a.ruleCode}>{a.ruleName}: {a.stillOpen > 0 ? `${a.stillOpen} still open` : `${a.fixedByUs} fixed by us`}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* ---------------------------------------------------------------- how it's going */}
        <section className="space-y-3">
          <h2 className="h-sec">How the floor is doing</h2>
          <dl className="ledger">
            <div><dt>Jobs in progress</dt><dd>{t.inProgress} <span className="muted text-base font-normal">of {t.jobs}</span></dd></div>
            <div title="Finished jobs with no edits or waivers"><dt>First time right</dt><dd>{fmt(t.firstTimeRightPct, '%')}</dd></div>
            <div><dt>Average health</dt><dd>{fmt(t.avgHealth)}</dd></div>
            <div title="Waived issues out of all issues"><dt>Waiver rate</dt><dd>{fmt(t.waiverRatePct, '%')}</dd></div>
            <div><dt>Hours to release</dt><dd>{fmt(t.avgHoursToRelease)}</dd></div>
            <div><dt>Released this week</dt><dd>{t.releasedLast7Days}</dd></div>
          </dl>

          {metrics.clients.length > 0 && (
            <details className="pt-2">
              <summary className="linkish cursor-pointer text-sm">Client scorecard ({metrics.clients.length} client{metrics.clients.length === 1 ? '' : 's'})</summary>
              <table className="tbl mt-3">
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
            </details>
          )}
        </section>
      </main>
    </>
  );
}

/** PDF extractions from the last 30 days that no job has been made from yet. Read from the audit log, so no extra table is needed. */
async function loadPendingPdfReviews(): Promise<{ id: string; rulebookId: string; pdfs: number; rows: number; at: string }[]> {
  const sb = db();
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const [extracted, used] = await Promise.all([
    sb.from('audit_log').select('entity_id, after, created_at').eq('action', 'pdf.extracted').gte('created_at', since).order('created_at', { ascending: false }).limit(50),
    sb.from('audit_log').select('after').eq('action', 'job.created_from_pdf').gte('created_at', since).limit(500),
  ]);
  const usedIds = new Set(((used.data ?? []) as { after: { extractionId?: string } | null }[]).map((u) => u.after?.extractionId));
  return ((extracted.data ?? []) as { entity_id: string; after: { rulebookId?: string; files?: { rows: number }[] } | null; created_at: string }[])
    .filter((e) => !usedIds.has(e.entity_id))
    .slice(0, 8)
    .map((e) => ({
      id: e.entity_id,
      rulebookId: e.after?.rulebookId ?? '',
      pdfs: e.after?.files?.length ?? 0,
      rows: (e.after?.files ?? []).reduce((n, f) => n + (f.rows ?? 0), 0),
      at: e.created_at,
    }));
}
