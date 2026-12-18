import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JobNav } from '@/components/job-nav';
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
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <JobNav jobId={id} current="preview" status={job.status} />
      <header>
        <h1 className="text-2xl font-semibold">Preview: {job.name}</h1>
        <p className="text-sm text-slate-600">A last look at the mail pieces that are about to go out, starting with the records most likely to break.</p>
      </header>

      {sp.error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{sp.error}</p>}
      {sp.notice && <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">{sp.notice}</p>}

      {!decision || !view ? (
        <p className="rounded border bg-white p-4 text-sm">
          {decision ? 'This decision does not release any mail, so there is nothing to preview.' : 'No decision has been made yet.'}{' '}
          <Link className="text-blue-700 underline" href={`/jobs/${id}/decide`}>Go to Decide</Link>.
        </p>
      ) : (
        <>
          <section className="rounded border bg-white p-4 text-sm">
            <h2 className="mb-2 font-medium">Merge-field check ("Dear NULL")</h2>
            {view.problems.length === 0 ? (
              <p className="text-green-700">No placeholder, blank-required or unfilled merge values among the {view.count} records going out.</p>
            ) : (
              <>
                <p className="mb-2 text-red-800">{view.problems.length} problem{view.problems.length === 1 ? '' : 's'} would print badly:</p>
                <table className="w-full text-left">
                  <thead className="border-b text-slate-600"><tr><th className="p-1">Row</th><th className="p-1">Field</th><th className="p-1">Value</th><th className="p-1">Problem</th></tr></thead>
                  <tbody>
                    {view.problems.slice(0, 50).map((p, i) => (
                      <tr key={i} className="border-b last:border-0">
                        <td className="p-1">{p.rowNumber}</td><td className="p-1">{p.field}</td>
                        <td className="p-1 font-mono text-xs">{p.value === '' ? '(empty)' : p.value}</td><td className="p-1">{p.problem}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {view.problems.length > 50 && <p className="mt-1 text-xs text-slate-500">Showing the first 50.</p>}
              </>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="font-medium">Edge-case pieces ({view.picks.length} of {view.count})</h2>
            <p className="text-xs text-slate-500">A plain-text stand-in built from the template's fields. The real layout depends on the template format.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {view.picks.map(({ record, reasons, piece }) => (
                <article key={record.id} className="space-y-2 rounded border bg-white p-4 text-sm">
                  <p className="text-xs text-slate-500">Row {record.rowNumber} · {reasons.join(', ')}</p>
                  <div className="space-y-0.5 rounded bg-slate-50 p-3 font-mono text-xs">
                    {piece.addressBlock.map((l, i) => <div key={i}>{l}</div>)}
                  </div>
                  <p>{piece.salutation}</p>
                  <dl className="grid grid-cols-2 gap-x-3 text-xs">
                    {piece.details.map(([k, val]) => (<div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd>{val === '' ? <em className="text-red-700">blank</em> : val}</dd></div>))}
                  </dl>
                </article>
              ))}
            </div>
          </section>

          {active && (
            <section className="space-y-4 rounded border bg-white p-4">
              <form action={confirmPreviewAction} className="space-y-3 text-sm">
                <input type="hidden" name="job_id" value={id} />
                <input type="hidden" name="back" value={`/jobs/${id}/preview`} />
                {view.problems.length > 0 && (
                  <label className="block">
                    To continue despite the problems above, say why (10+ characters)
                    <input name="proceed_reason" className="mt-1 w-full rounded border px-2 py-1" />
                  </label>
                )}
                <button className="rounded bg-blue-600 px-4 py-2 text-white">Confirm preview and continue to release</button>
              </form>
              <form action={reopenAction} className="flex flex-wrap items-center gap-2 text-sm">
                <input type="hidden" name="job_id" value={id} />
                <input type="hidden" name="back" value={`/jobs/${id}/preview`} />
                <input name="reason" required minLength={10} placeholder="Something is wrong: why? (10+ characters)" className="w-80 rounded border px-2 py-1" />
                <button className="rounded border px-3 py-1">Send back to Resolve</button>
              </form>
            </section>
          )}
        </>
      )}
    </main>
  );
}
