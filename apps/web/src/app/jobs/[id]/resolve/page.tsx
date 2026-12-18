import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/server/supabase';
import { loadIssues, type ResolveIssue } from '@/server/resolve';
import { acceptSuggestion, recheck, saveRecord, waive } from './actions';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 20;
const SEV_STYLE = {
  blocker: 'bg-red-100 text-red-800',
  warning: 'bg-amber-100 text-amber-800',
  info: 'bg-sky-100 text-sky-800',
} as const;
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

  const qs = (over: Partial<Record<'status' | 'severity' | 'page', string>>) => {
    const p = new URLSearchParams({ status, severity, page: String(page), ...over });
    return `/jobs/${id}/resolve?${p.toString()}`;
  };
  const here = qs({});
  const editable = ['summary', 'resolving', 'rechecking', 'deciding'].includes(job.status);

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <nav className="flex gap-4 text-sm">
        <Link href="/dashboard" className="text-blue-700 underline">← Dashboard</Link>
        <Link href={`/jobs/${id}/summary`} className="text-blue-700 underline">Summary</Link>
      </nav>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Resolve: {job.name}</h1>
          <p className="text-sm text-slate-600">
            {job.clients?.name} · status: {job.status} · health {job.health_score ?? '–'}
            {job.health_score_after !== null && <> → <strong>{job.health_score_after}</strong> after re-check</>}
          </p>
        </div>
        {editable && (
          <form action={recheck}>
            <input type="hidden" name="job_id" value={id} />
            <input type="hidden" name="back" value={here} />
            <button className="rounded bg-blue-600 px-4 py-2 text-sm text-white">Re-check edited records</button>
          </form>
        )}
      </header>

      {sp.error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{sp.error}</p>}
      {sp.notice && <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">{sp.notice}</p>}

      <section className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span>
          Status:{' '}
          {STATUSES.map((s) => (
            <Link key={s} href={qs({ status: s, page: '1' })} className={`mr-2 ${s === status ? 'font-semibold underline' : 'text-blue-700'}`}>
              {s}{s !== 'all' && ` (${count(s)})`}
            </Link>
          ))}
        </span>
        <span>
          Severity:{' '}
          {SEVERITIES.map((s) => (
            <Link key={s} href={qs({ severity: s, page: '1' })} className={`mr-2 ${s === severity ? 'font-semibold underline' : 'text-blue-700'}`}>
              {s}
            </Link>
          ))}
        </span>
      </section>

      {fileLevel.length > 0 && (
        <section className="rounded border border-red-300 bg-red-50 p-4 text-sm">
          <h2 className="mb-2 font-medium text-red-900">File-level problems</h2>
          <ul className="list-disc pl-5">
            {fileLevel.map((i) => <li key={i.id}>{i.message}</li>)}
          </ul>
          <p className="mt-2 text-red-900">These affect the whole file. Ask the client for a corrected file.</p>
        </section>
      )}

      {shown.length === 0 ? (
        <p className="rounded border bg-white p-4 text-sm text-slate-600">
          {status === 'open' ? 'No open issues match. Nothing left to resolve.' : 'No issues match this filter.'}
        </p>
      ) : (
        shown.map((issues) => {
          const rec = issues[0]!.records!;
          const recordId = issues[0]!.record_id!;
          const openFields = new Set(issues.filter((i) => i.status === 'open').map((i) => i.field));
          const back = `${here}#record-${recordId}`;
          return (
            <article key={recordId} id={`record-${recordId}`} className="space-y-3 rounded border bg-white p-4">
              <h2 className="font-medium">Row {rec.row_number}</h2>

              <form action={saveRecord} className="space-y-2">
                <input type="hidden" name="job_id" value={id} />
                <input type="hidden" name="record_id" value={recordId} />
                <input type="hidden" name="back" value={back} />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {Object.entries(rec.data).map(([field, value]) => (
                    <label key={field} className="flex flex-col gap-0.5 text-xs text-slate-600">
                      {field}
                      <input
                        name={`f_${field}`}
                        defaultValue={String(value ?? '')}
                        disabled={!editable}
                        className={`rounded border px-2 py-1 text-sm text-slate-900 ${openFields.has(field) ? 'border-red-400 bg-red-50' : ''}`}
                      />
                    </label>
                  ))}
                </div>
                {editable && <button className="rounded bg-slate-800 px-3 py-1 text-sm text-white">Save changes</button>}
              </form>

              <ul className="space-y-3 border-t pt-3 text-sm">
                {issues.map((i) => {
                  const waiver = Array.isArray(i.waivers) ? i.waivers[0] : i.waivers;
                  return (
                    <li key={i.id} className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded px-1.5 py-0.5 text-xs ${SEV_STYLE[i.severity]}`}>{i.severity}</span>
                        <span className="text-xs text-slate-500">{i.rules?.rule_code}</span>
                        <span>{i.message}</span>
                        {i.status !== 'open' && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{i.status}</span>}
                        {i.detected_in === 'recheck' && <span className="rounded bg-purple-100 px-1.5 py-0.5 text-xs text-purple-800">new in re-check</span>}
                      </div>
                      {i.rules?.message && <p className="text-xs text-slate-500">Why flagged: {i.rules.message}</p>}
                      {waiver && <p className="text-xs text-slate-500">Waived: {waiver.reason}</p>}
                      {i.status === 'open' && editable && (
                        <div className="flex flex-wrap items-center gap-3">
                          {i.suggested_fix && (
                            <form action={acceptSuggestion}>
                              <input type="hidden" name="job_id" value={id} />
                              <input type="hidden" name="issue_id" value={i.id} />
                              <input type="hidden" name="back" value={back} />
                              <button className="rounded border border-green-600 px-2 py-0.5 text-xs text-green-800">
                                Apply: {Object.entries(i.suggested_fix).map(([f, v]) => `${f} → ${v}`).join(', ')}
                              </button>
                            </form>
                          )}
                          <form action={waive} className="flex items-center gap-1">
                            <input type="hidden" name="job_id" value={id} />
                            <input type="hidden" name="issue_id" value={i.id} />
                            <input type="hidden" name="back" value={back} />
                            <input name="reason" required minLength={10} placeholder="Reason to waive (10+ characters)" className="w-64 rounded border px-2 py-0.5 text-xs" />
                            <button className="rounded border px-2 py-0.5 text-xs">Waive</button>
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
        <nav className="flex items-center gap-3 text-sm">
          {page > 1 && <Link href={qs({ page: String(page - 1) })} className="text-blue-700 underline">← Previous</Link>}
          <span>Page {page} of {pages}</span>
          {page < pages && <Link href={qs({ page: String(page + 1) })} className="text-blue-700 underline">Next →</Link>}
        </nav>
      )}
    </main>
  );
}
