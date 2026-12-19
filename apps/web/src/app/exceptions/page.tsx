import Link from 'next/link';
import { AppHeader } from '@/components/app-header';
import { loadExceptionQueue, loadProblemGroups } from '@/server/exceptions';
import { ProblemView } from './problem-view';
import { dropExceptionAction, releaseExceptionsAction, saveExceptionAction, suggestExceptionAction } from './actions';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Search = { page?: string; view?: string; error?: string; notice?: string };

export default async function Exceptions({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const byProblem = sp.view === 'problem';
  const q = await loadExceptionQueue(byProblem ? 1 : page);
  const problems = byProblem ? await loadProblemGroups() : null;
  const here = byProblem ? '/exceptions?view=problem' : `/exceptions?page=${q.page}`;

  return (
    <>
      <AppHeader />
      <main className="page space-y-6">
        <header>
          <h1 className="h-page">Exceptions</h1>
          <p className="lede mt-1">
            Records a release held back. Fix a record and release it in a later batch, or drop it with a reason so it is never mailed.
          </p>
        </header>

        {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
        {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}

        <dl className="ledger">
          <div><dt>Held records</dt><dd>{q.total}</dd></div>
          <div><dt>Jobs with held records</dt><dd>{q.jobs}</dd></div>
          <div><dt>Late releases made</dt><dd>{q.batches.length}</dd></div>
        </dl>

        <nav className="flex items-center gap-2 text-sm" aria-label="View">
          <Link href="/exceptions" className={`pill ${byProblem ? '' : 'on'}`}>By job</Link>
          <Link href="/exceptions?view=problem" className={`pill ${byProblem ? 'on' : ''}`}>By problem</Link>
        </nav>

        {problems ? (
          <ProblemView groups={problems.groups} back={here} />
        ) : q.groups.length === 0 ? (
          <p className="notice ok">Nothing is held. Every record from released jobs has been mailed or dropped.</p>
        ) : (
          q.groups.map((g) => {
            const formId = `rel-${g.job.id}`;
            const ready = g.records.filter((r) => !r.notReady).length;
            return (
              <section key={g.job.id} className="section !mt-0 space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="h-sec">
                      <Link className="linkish" href={`/jobs/${g.job.id}/summary`}>{g.job.name}</Link>
                    </h2>
                    <p className="muted text-sm">{g.job.client_name} · {g.records.length} on this page, {ready} ready to release</p>
                  </div>
                  <form id={formId} action={releaseExceptionsAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="job_id" value={g.job.id} />
                    <input type="hidden" name="back" value={here} />
                    <input name="comment" required minLength={10} placeholder="Why these are safe to release, 10+ characters" className="field !w-[22rem]" />
                    <button className="btn btn-go" disabled={ready === 0}>Release ticked records</button>
                  </form>
                </div>

                {g.records.map((r) => (
                  <article key={r.id} className="sheet space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 font-semibold">
                        <input type="checkbox" name="record_id" value={r.id} form={formId} disabled={!!r.notReady} />
                        Row {r.row_number}
                      </label>
                      {r.notReady ? <span className="tag warning">Not ready</span> : <span className="tag ok">Ready to release</span>}
                      {r.notReady && <span className="muted text-sm">{r.notReady}</span>}
                    </div>

                    <form action={saveExceptionAction} className="space-y-3">
                      <input type="hidden" name="record_id" value={r.id} />
                      <input type="hidden" name="back" value={`${here}#rec-${r.id}`} />
                      <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
                        {Object.entries(r.data).map(([field, value]) => (
                          <label key={field} className="label">
                            {field}
                            <input
                              name={`f_${field}`}
                              defaultValue={String(value ?? '')}
                              className="field"
                              data-flag={r.issues.some((i) => i.field === field) ? 'open' : undefined}
                            />
                          </label>
                        ))}
                      </div>
                      <button className="btn btn-dark btn-sm">Save and re-check</button>
                    </form>

                    {r.issues.length > 0 && (
                      <ul id={`rec-${r.id}`} className="space-y-3 border-t border-[var(--rule)] pt-4 text-sm">
                        {r.issues.map((i) => (
                          <li key={i.id} className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`tag ${i.severity}`}>{i.severity}</span>
                              <span className="muted text-xs">{i.rule?.rule_code}</span>
                              <span>{i.message}</span>
                            </div>
                            {i.suggested_fix && (
                              <form action={suggestExceptionAction}>
                                <input type="hidden" name="issue_id" value={i.id} />
                                <input type="hidden" name="back" value={`${here}#rec-${r.id}`} />
                                <button className="btn btn-quiet btn-sm">
                                  Apply {Object.entries(i.suggested_fix).map(([f, v]) => `${f}: ${v}`).join(', ')}
                                </button>
                              </form>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}

                    <form action={dropExceptionAction} className="flex flex-wrap items-center gap-2 border-t border-[var(--rule)] pt-4">
                      <input type="hidden" name="record_id" value={r.id} />
                      <input type="hidden" name="back" value={here} />
                      <input name="reason" required minLength={10} placeholder="Reason to drop this record, 10+ characters" className="field !w-80 !py-1 text-sm" />
                      <button className="btn btn-danger btn-sm">Drop, never mail</button>
                    </form>
                  </article>
                ))}
              </section>
            );
          })
        )}

        {!problems && q.pages > 1 && (
          <nav className="flex items-center gap-4 text-sm">
            {q.page > 1 && <Link href={`/exceptions?page=${q.page - 1}`} className="linkish">Previous</Link>}
            <span className="muted">Page {q.page} of {q.pages}</span>
            {q.page < q.pages && <Link href={`/exceptions?page=${q.page + 1}`} className="linkish">Next</Link>}
          </nav>
        )}

        <section className="section space-y-2">
          <h2 className="h-sec">Late releases</h2>
          {q.batches.length === 0 ? (
            <p className="muted text-sm">None yet. When you release held records, the file for the print room is listed here.</p>
          ) : (
            <table className="tbl">
              <thead><tr><th>When</th><th>Job</th><th className="num">Records</th><th /></tr></thead>
              <tbody>
                {q.batches.map((b) => (
                  <tr key={b.after!.path}>
                    <td>{new Date(b.created_at).toLocaleString()}</td>
                    <td>{b.after!.job_name ?? ''}</td>
                    <td className="num">{b.after!.count}</td>
                    <td className="text-right"><a className="linkish" href={`/exceptions/download?path=${encodeURIComponent(b.after!.path)}`}>Download CSV</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </>
  );
}
