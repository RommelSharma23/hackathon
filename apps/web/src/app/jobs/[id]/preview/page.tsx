import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JobShell } from '@/components/job-shell';
import { loadPreviewView } from '@/server/workflow';
import { confirmPreviewAction, reopenAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Preview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const v = await loadPreviewView(id);
  if (!v) notFound();
  const { ctx, decision, view } = v;
  const { job } = ctx;
  const active = job.status === 'previewing';

  return (
    <JobShell jobId={id} name={job.name} clientName={job.clients?.name} status={job.status} current="preview">
      <header>
        <h1 className="h-page">Preview</h1>
        <p className="lede mt-1">A last look at the mail pieces that are about to go out, starting with the records most likely to break.</p>
      </header>

      {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
      {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}

      {!decision || !view ? (
        <p className="notice">
          {decision ? 'This decision does not release any mail, so there is nothing to preview.' : 'No decision has been made yet.'}{' '}
          <Link className="linkish" href={`/jobs/${id}/decide`}>Go to Decide</Link>.
        </p>
      ) : (
        <>
          <section className="sheet text-sm">
            <h2 className="h-sec mb-2">Merge-field check</h2>
            {view.problems.length === 0 ? (
              <p className="notice ok">No placeholder, blank-required or unfilled merge values among the {view.count} records going out.</p>
            ) : (
              <>
                <p className="notice error mb-3">
                  {view.problems.length} problem{view.problems.length === 1 ? '' : 's'} would print badly.
                </p>
                <table className="tbl">
                  <thead><tr><th>Row</th><th>Field</th><th>Value</th><th>Problem</th></tr></thead>
                  <tbody>
                    {view.problems.slice(0, 50).map((p, i) => (
                      <tr key={i}>
                        <td>{p.rowNumber}</td>
                        <td>{p.field}</td>
                        <td className="text-xs">{p.value === '' ? '(empty)' : p.value}</td>
                        <td>{p.problem}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {view.problems.length > 50 && <p className="muted mt-1 text-xs">Showing the first 50.</p>}
              </>
            )}
          </section>

          <section className="section !mt-0 space-y-3">
            <h2 className="h-sec">Edge-case pieces, {view.picks.length} of {view.count}</h2>
            <p className="muted text-sm">A plain-text stand-in built from the template&apos;s fields. The real layout depends on the template format.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {view.picks.map(({ record, reasons, piece }) => (
                <article key={record.id} className="sheet space-y-3 text-sm">
                  <p className="muted text-xs">Row {record.rowNumber}, {reasons.join(', ')}</p>
                  <div className="space-y-0.5 rounded-md border border-[var(--rule)] bg-[var(--stock)] p-3 text-[0.85rem]">
                    {piece.addressBlock.map((l, i) => <div key={i}>{l}</div>)}
                  </div>
                  <p>{piece.salutation}</p>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
                    {piece.details.map(([k, val]) => (
                      <div key={k} className="contents">
                        <dt className="muted">{k}</dt>
                        <dd>{val === '' ? <em style={{ color: 'var(--magenta)' }}>blank</em> : val}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          </section>

          {active && (
            <section className="sheet space-y-4">
              <form action={confirmPreviewAction} className="space-y-3 text-sm">
                <input type="hidden" name="job_id" value={id} />
                <input type="hidden" name="back" value={`/jobs/${id}/preview`} />
                {view.problems.length > 0 && (
                  <label className="label">
                    To continue despite the problems above, say why (10+ characters)
                    <input name="proceed_reason" className="field" />
                  </label>
                )}
                <button className="btn btn-primary">Confirm preview and continue to release</button>
              </form>
              <form action={reopenAction} className="flex flex-wrap items-center gap-2 border-t border-[var(--rule)] pt-4 text-sm">
                <input type="hidden" name="job_id" value={id} />
                <input type="hidden" name="back" value={`/jobs/${id}/preview`} />
                <input name="reason" required minLength={10} placeholder="Something is wrong: why? 10+ characters" className="field !w-96" />
                <button className="btn btn-quiet btn-sm">Send back to Resolve</button>
              </form>
            </section>
          )}
        </>
      )}
    </JobShell>
  );
}
