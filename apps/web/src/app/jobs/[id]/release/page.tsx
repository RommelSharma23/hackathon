import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JobShell } from '@/components/job-shell';
import { loadReleaseView } from '@/server/workflow';
import { releaseAction, reopenAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Release({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const v = await loadReleaseView(id);
  if (!v) notFound();
  const { ctx, decision, release, plan } = v;
  const { job } = ctx;

  return (
    <JobShell jobId={id} name={job.name} clientName={job.clients?.name} status={job.status} current="release">
      <header>
        <h1 className="h-page">Release</h1>
        <p className="lede mt-1">Send the approved records to print and keep the rest in the exceptions file.</p>
      </header>

      {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
      {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}

      <div className="max-w-2xl">
        {release ? (
          <section className="sheet space-y-4 text-sm">
            <h2 className="h-sec" style={{ color: 'var(--green)' }}>Released</h2>
            <dl className="ledger">
              <div><dt>Sent to print</dt><dd>{release.released_count}</dd></div>
              <div><dt>Held</dt><dd>{release.held_count}</dd></div>
            </dl>
            <p className="muted">Released {new Date(release.released_at).toLocaleString()}.</p>
            <a href={`/jobs/${id}/release/download`} className="btn btn-primary">Download output pack (.zip)</a>
            <p className="muted text-xs">Contains clean.csv (mail these), exceptions.csv (held records and why) and audit-report.txt.</p>
          </section>
        ) : job.status === 'releasing' && plan && decision ? (
          <section className="sheet space-y-5 text-sm">
            <p>
              Ready to release. <strong>{plan.released.length}</strong> record{plan.released.length === 1 ? '' : 's'} go to print and{' '}
              <strong>{plan.held.length}</strong> {plan.held.length === 1 ? 'is' : 'are'} held in the exceptions file.
            </p>
            <form action={releaseAction} className="space-y-3">
              <input type="hidden" name="job_id" value={id} />
              <input type="hidden" name="back" value={`/jobs/${id}/release`} />
              <label className="flex items-center gap-2"><input type="checkbox" name="confirm" /> I have reviewed the preview and want to release this job.</label>
              <button className="btn btn-go">Release now</button>
            </form>
            <form action={reopenAction} className="flex flex-wrap items-center gap-2 border-t border-[var(--rule)] pt-4">
              <input type="hidden" name="job_id" value={id} />
              <input type="hidden" name="back" value={`/jobs/${id}/release`} />
              <input name="reason" required minLength={10} placeholder="Stop and send back: why? 10+ characters" className="field !w-80" />
              <button className="btn btn-quiet btn-sm">Send back to Resolve</button>
            </form>
          </section>
        ) : (
          <p className="notice">
            This job is <strong>{job.status.replace('_', ' ')}</strong> and isn&apos;t at the release step.{' '}
            <Link className="linkish" href={`/jobs/${id}/${job.status === 'awaiting_approval' ? 'approve' : job.status === 'previewing' ? 'preview' : 'decide'}`}>Go to the current step</Link>.
          </p>
        )}
      </div>
    </JobShell>
  );
}
