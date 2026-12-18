import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JobShell } from '@/components/job-shell';
import { db } from '@/server/supabase';
import { cachedExplanation } from '@/server/explain';
import { loadIssues, sourceLinks, type ResolveIssue } from '@/server/resolve';
import { acceptSuggestion, explain, recheck, saveRecord, waive } from './actions';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 20;
const STATUSES = ['open', 'fixed', 'waived', 'all'] as const;
const SEVERITIES = ['all', 'blocker', 'warning', 'info'] as const;

type Search = { status?: string; severity?: string; page?: string; error?: string; notice?: string };

export default async function Resolve({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const status = (STATUSES as readonly string[]).includes(sp.status ?? '') ? sp.status! : 'open';
  const severity = (SEVERITIES as readonly string[]).includes(sp.severity ?? '') ? sp.severity! : 'all';
  const page = Math.max(1, Number(sp.page) || 1);

  const job = (
    await db()
      .from('jobs')
      .select('id, name, status, record_count, health_score, health_score_after, clients(name)')
      .eq('id', id)
      .maybeSingle()
  ).data as {
    id: string; name: string; status: string; record_count: number | null;
    health_score: number | null; health_score_after: number | null; clients: { name: string } | null;
  } | null;
  if (!job) notFound();

  const all = await loadIssues(id);
  const count = (s: string) => all.filter((i) => i.status === s).length;
  const fileLevel = all.filter((i) => i.record_id === null && (status === 'all' || i.status === status));

  const visible = all.filter(
    (i) => i.record_id !== null && (status === 'all' || i.status === status) && (severity === 'all' || i.severity === severity),
  );
  const groups = new Map<number, ResolveIssue[]>();
  for (const i of visible) groups.set(i.record_id!, [...(groups.get(i.record_id!) ?? []), i]);
  const ordered = [...groups.values()].sort((a, b) => a[0]!.records!.row_number - b[0]!.records!.row_number);
  const pages = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
  const shown = ordered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const links = await sourceLinks(
    shown.flatMap((g) => g.map((i) => i.rules?.source_document_id).filter((d): d is string => !!d)),
  );
  const aiOn = (process.env.LLM_PROVIDER ?? '').toLowerCase() === 'gemini' && !!process.env.LLM_API_KEY && !!process.env.LLM_MODEL;

  const qs = (over: Partial<Record<'status' | 'severity' | 'page', string>>) => {
    const p = new URLSearchParams({ status, severity, page: String(page), ...over });
    return `/jobs/${id}/resolve?${p.toString()}`;
  };
  const here = qs({});
  const editable = ['summary', 'resolving', 'rechecking', 'deciding'].includes(job.status);

  return (
    <JobShell jobId={id} name={job.name} clientName={job.clients?.name} status={job.status} current="resolve">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="h-page">Resolve</h1>
          <p className="lede mt-1">
            Health {job.health_score ?? '–'}
            {job.health_score_after !== null && (
              <>
                {' '}
                and <strong className="text-[var(--key)]">{job.health_score_after}</strong> after the last re-check
              </>
            )}
            . Fix a value, apply a suggestion, or waive an issue with a reason.
          </p>
        </div>
        {editable && (
          <form action={recheck}>
            <input type="hidden" name="job_id" value={id} />
            <input type="hidden" name="back" value={here} />
            <button className="btn btn-primary">Re-check edited records</button>
          </form>
        )}
      </header>

      {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
      {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}

      <nav className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm" aria-label="Filters">
        <span className="flex flex-wrap items-center gap-1">
          <span className="muted mr-1">Status</span>
          {STATUSES.map((s) => (
            <Link key={s} href={qs({ status: s, page: '1' })} className={`pill ${s === status ? 'on' : ''}`}>
              {s}
              {s !== 'all' && <span className="muted"> {count(s)}</span>}
            </Link>
          ))}
        </span>
        <span className="flex flex-wrap items-center gap-1">
          <span className="muted mr-1">Severity</span>
          {SEVERITIES.map((s) => (
            <Link key={s} href={qs({ severity: s, page: '1' })} className={`pill ${s === severity ? 'on' : ''}`}>
              {s}
            </Link>
          ))}
        </span>
      </nav>

      {fileLevel.length > 0 && (
        <section className="notice error">
          <h2 className="font-semibold">File-level problems</h2>
          <ul className="mt-1 list-disc pl-5">
            {fileLevel.map((i) => <li key={i.id}>{i.message}</li>)}
          </ul>
          <p className="mt-2">These affect the whole file. Ask the client for a corrected file.</p>
        </section>
      )}

      {shown.length === 0 ? (
        <p className="notice ok">{status === 'open' ? 'No open issues match. Nothing left to resolve.' : 'No issues match this filter.'}</p>
      ) : (
        shown.map((issues) => {
          const rec = issues[0]!.records!;
          const recordId = issues[0]!.record_id!;
          const openFields = new Set(issues.filter((i) => i.status === 'open').map((i) => i.field));
          const back = `${here}#record-${recordId}`;
          return (
            <article key={recordId} id={`record-${recordId}`} className="sheet space-y-4">
              <h2 className="h-sec">Row {rec.row_number}</h2>

              <form action={saveRecord} className="space-y-3">
                <input type="hidden" name="job_id" value={id} />
                <input type="hidden" name="record_id" value={recordId} />
                <input type="hidden" name="back" value={back} />
                <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
                  {Object.entries(rec.data).map(([field, value]) => (
                    <label key={field} className="label">
                      {field}
                      <input
                        name={`f_${field}`}
                        defaultValue={String(value ?? '')}
                        disabled={!editable}
                        className="field"
                        data-flag={openFields.has(field) ? 'open' : undefined}
                      />
                    </label>
                  ))}
                </div>
                {editable && <button className="btn btn-dark btn-sm">Save changes</button>}
              </form>

              <ul className="space-y-4 border-t border-[var(--rule)] pt-4 text-sm">
                {issues.map((i) => {
                  const waiver = Array.isArray(i.waivers) ? i.waivers[0] : i.waivers;
                  return (
                    <li key={i.id} className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`tag ${i.severity}`}>{i.severity}</span>
                        <span className="muted text-xs">{i.rules?.rule_code}</span>
                        <span>{i.message}</span>
                        {i.status !== 'open' && <span className="tag ok">{i.status}</span>}
                        {i.detected_in === 'recheck' && <span className="tag info">new in re-check</span>}
                      </div>
                      {i.rules?.message && <p className="muted text-xs">Why flagged: {i.rules.message}</p>}
                      {i.rules && (i.rules.source_quote || i.rules.source_ref || i.rules.source_page) && (
                        <p className="muted text-xs">
                          From the client&apos;s spec
                          {i.rules.source_ref ? `, clause ${i.rules.source_ref}` : ''}
                          {i.rules.source_page ? `, page ${i.rules.source_page}` : ''}
                          {i.rules.source_quote ? `: “${i.rules.source_quote}”` : ''}{' '}
                          {i.rules.source_document_id && links.get(i.rules.source_document_id) && (
                            <a
                              className="linkish"
                              href={`${links.get(i.rules.source_document_id)}${i.rules.source_page ? `#page=${i.rules.source_page}` : ''}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open the spec{i.rules.source_page ? ` at page ${i.rules.source_page}` : ''}
                            </a>
                          )}
                        </p>
                      )}
                      {i.rules && cachedExplanation(i.rules.id) && (
                        <p className="notice !py-1.5 text-xs">{cachedExplanation(i.rules.id)}</p>
                      )}
                      {i.rules && aiOn && !cachedExplanation(i.rules.id) && (
                        <form action={explain}>
                          <input type="hidden" name="job_id" value={id} />
                          <input type="hidden" name="rule_id" value={i.rules.id} />
                          <input type="hidden" name="back" value={back} />
                          <button className="linkish text-xs">Explain in plain English</button>
                        </form>
                      )}
                      {waiver && <p className="muted text-xs">Waived: {waiver.reason}</p>}
                      {i.status === 'open' && editable && (
                        <div className="flex flex-wrap items-center gap-3">
                          {i.suggested_fix && (
                            <form action={acceptSuggestion}>
                              <input type="hidden" name="job_id" value={id} />
                              <input type="hidden" name="issue_id" value={i.id} />
                              <input type="hidden" name="back" value={back} />
                              <button className="btn btn-quiet btn-sm">
                                Apply {Object.entries(i.suggested_fix).map(([f, v]) => `${f}: ${v}`).join(', ')}
                              </button>
                            </form>
                          )}
                          <form action={waive} className="flex items-center gap-2">
                            <input type="hidden" name="job_id" value={id} />
                            <input type="hidden" name="issue_id" value={i.id} />
                            <input type="hidden" name="back" value={back} />
                            <input name="reason" required minLength={10} placeholder="Reason to waive, 10+ characters" className="field !w-72 !py-1 text-xs" />
                            <button className="btn btn-quiet btn-sm">Waive</button>
                          </form>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })
      )}

      {pages > 1 && (
        <nav className="flex items-center gap-4 text-sm">
          {page > 1 && <Link href={qs({ page: String(page - 1) })} className="linkish">Previous</Link>}
          <span className="muted">Page {page} of {pages}</span>
          {page < pages && <Link href={qs({ page: String(page + 1) })} className="linkish">Next</Link>}
        </nav>
      )}
    </JobShell>
  );
}
