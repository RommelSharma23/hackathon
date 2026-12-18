import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JobNav } from '@/components/job-nav';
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
    <main className="mx-auto max-w-2xl space-y-5 p-6">
      <JobNav jobId={id} current="release" status={job.status} />
      <header>
        <h1 className="text-2xl font-semibold">Release: {job.name}</h1>
        <p className="text-sm text-slate-600">{job.clients?.name}</p>
      </header>

      {sp.error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{sp.error}</p>}
      {sp.notice && <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">{sp.notice}</p>}

      {release ? (
        <section className="space-y-3 rounded border bg-white p-4 text-sm">
          <h2 className="text-lg font-medium text-green-800">Released</h2>
          <p>{release.released_count} record{release.released_count === 1 ? '' : 's'} sent to print; {release.held_count} held in the exceptions file.</p>
          <p className="text-slate-600">Released {new Date(release.released_at).toLocaleString()}.</p>
          <a href={`/jobs/${id}/release/download`} className="inline-block rounded bg-blue-600 px-4 py-2 text-white">Download output pack (.zip)</a>
          <p className="text-xs text-slate-500">Contains clean.csv (mail these), exceptions.csv (held records and why) and audit-report.txt.</p>
        </section>
      ) : job.status === 'releasing' && plan && decision ? (
        <section className="space-y-4 rounded border bg-white p-4 text-sm">
          <p>
            Ready to release. <strong>{plan.released.length}</strong> record{plan.released.length === 1 ? '' : 's'} go to print and{' '}
            <strong>{plan.held.length}</strong> {plan.held.length === 1 ? 'is' : 'are'} held in the exceptions file.
          </p>
          <form action={releaseAction} className="space-y-3">
            <input type="hidden" name="job_id" value={id} />
            <input type="hidden" name="back" value={`/jobs/${id}/release`} />
            <label className="flex items-center gap-2"><input type="checkbox" name="confirm" /> I have reviewed the preview and want to release this job.</label>
            <button className="rounded bg-green-700 px-4 py-2 text-white">Release now</button>
          </form>
          <form action={reopenAction} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="job_id" value={id} />
            <input type="hidden" name="back" value={`/jobs/${id}/release`} />
            <input name="reason" required minLength={10} placeholder="Stop and send back: why? (10+ characters)" className="w-72 rounded border px-2 py-1" />
            <button className="rounded border px-3 py-1">Send back to Resolve</button>
          </form>
        </section>
      ) : (
        <p className="rounded border bg-white p-4 text-sm">
          This job is <strong>{job.status}</strong> and isn't at the release step.{' '}
          <Link className="text-blue-700 underline" href={`/jobs/${id}/${job.status === 'awaiting_approval' ? 'approve' : job.status === 'previewing' ? 'preview' : 'decide'}`}>Go to the current step</Link>.
        </p>
      )}
    </main>
  );
}
