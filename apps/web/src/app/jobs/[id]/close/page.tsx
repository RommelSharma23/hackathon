import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JobShell } from '@/components/job-shell';
import { loadCloseOut } from '@/server/closeout';
import { closeAction } from '../actions';

export const dynamic = 'force-dynamic';

const LEVEL = ['suggest only', 'level 1', 'level 2', 'level 3'];

export default async function Close({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const v = await loadCloseOut(id);
  if (!v) notFound();
  const { job, closeOut, autonomy } = v;
  const canClose = ['released', 'held', 'rejected'].includes(job.status);

  return (
    <JobShell jobId={id} name={job.name} clientName={job.clients?.name} status={job.status} current="close">
      <header>
        <h1 className="h-page">Close-out</h1>
        <p className="lede mt-1">Write up what happened, and feed what was learned back into the system.</p>
      </header>

      {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
      {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}

      {!closeOut ? (
        <section className="sheet max-w-2xl space-y-3 text-sm">
          {canClose ? (
            <>
              <p>Closing out produces:</p>
              <ul className="muted list-disc pl-5">
                <li>a memo for the client on what went wrong and how to fix it at source,</li>
                <li>the list of things the client has to fix, shown on the dashboard,</li>
                <li>a handover note for the next shift,</li>
                <li>which suggested fixes people accepted or overruled, so autopilot&apos;s freedom for this client can grow or shrink.</li>
              </ul>
              <p className="muted text-xs">The memo is drafted by AI from rule names and counts only. No record values, client name or job name are sent.</p>
              <form action={closeAction}>
                <input type="hidden" name="job_id" value={id} />
                <input type="hidden" name="back" value={`/jobs/${id}/close`} />
                <button className="btn btn-primary">Close out this job</button>
              </form>
            </>
          ) : (
            <p>
              This job is <strong>{job.status.replace('_', ' ')}</strong>. It can be closed once it has been released, held or rejected.{' '}
              <Link className="linkish" href={`/jobs/${id}/decide`}>Go to Decide</Link>.
            </p>
          )}
        </section>
      ) : (
        <div className="max-w-3xl space-y-8">
          <section className="space-y-2 text-sm">
            <h2 className="h-sec">Memo for the client</h2>
            <div className="sheet"><pre className="whitespace-pre-wrap font-sans">{closeOut.root_cause_memo}</pre></div>
          </section>

          <section className="space-y-2 text-sm">
            <h2 className="h-sec">What the client has to fix</h2>
            {closeOut.client_actions.length === 0 ? (
              <p className="notice ok">Nothing: no data problems needed the client&apos;s action.</p>
            ) : (
              <table className="tbl">
                <thead>
                  <tr><th>Problem</th><th className="num">Cases</th><th className="num">We fixed</th><th className="num">Still open</th></tr>
                </thead>
                <tbody>
                  {closeOut.client_actions.map((a) => (
                    <tr key={a.ruleCode} className="align-top">
                      <td><div className="font-semibold">{a.ruleName}</div><div className="muted text-xs">{a.ask}</div></td>
                      <td className="num">{a.total}</td>
                      <td className="num">{a.fixedByUs}</td>
                      <td className="num">{a.stillOpen}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="space-y-2 text-sm">
            <h2 className="h-sec">Shift handover</h2>
            <div className="sheet"><pre className="whitespace-pre-wrap font-sans">{closeOut.handover_note}</pre></div>
          </section>

          <section className="space-y-2 text-sm">
            <h2 className="h-sec">Earned autonomy for {job.clients?.name}</h2>
            {autonomy.length === 0 ? (
              <p className="muted">No suggested fixes have been accepted or overruled yet.</p>
            ) : (
              <table className="tbl">
                <thead><tr><th>Fix type</th><th className="num">Accepted</th><th className="num">Overruled</th><th>Autopilot</th></tr></thead>
                <tbody>
                  {autonomy.map((a) => (
                    <tr key={a.check_type}>
                      <td>{a.check_type}</td>
                      <td className="num">{a.accepted_count}</td>
                      <td className="num">{a.overridden_count}</td>
                      <td>{LEVEL[a.autonomy_level]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}
    </JobShell>
  );
}
