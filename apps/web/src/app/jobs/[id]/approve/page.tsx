import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JobNav } from '@/components/job-nav';
import { money } from '@/lib/format';
import { getActingUser } from '@/server/acting-as';
import { loadApprovalView } from '@/server/workflow';
import { approvalAction } from '../actions';

export const dynamic = 'force-dynamic';

const TITLE: Record<string, string> = {
  release_all: 'Release all records',
  partial: 'Release clean records, hold the rest',
  hold_all: 'Hold the whole job',
  reject: 'Reject the file',
};
const STATUS_STYLE: Record<string, string> = {
  approved: 'bg-green-100 text-green-800',
  rejected: 'bg-red-100 text-red-800',
  pending: 'bg-amber-100 text-amber-800',
};

export default async function Approve({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const [v, user] = await Promise.all([loadApprovalView(id), getActingUser()]);
  if (!v) notFound();
  const { ctx, decision, approvals, decider } = v;
  const { job } = ctx;
  const est = decision?.cost_estimate as { total: number; currency: string; mailCount: number; heldCount: number; slaEffect: string; expectedBadPieces: number } | null | undefined;
  const awaiting = job.status === 'awaiting_approval';
  const canAct = !!user && (user.role === 'supervisor' || user.role === 'admin');

  return (
    <main className="mx-auto max-w-2xl space-y-5 p-4 sm:p-6">
      <JobNav jobId={id} current="approve" status={job.status} />
      <header>
        <h1 className="text-2xl font-semibold">Approve: {job.name}</h1>
        <p className="text-sm text-slate-600">{job.clients?.name} · {job.record_count} records</p>
      </header>

      {sp.error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{sp.error}</p>}
      {sp.notice && <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">{sp.notice}</p>}

      {!decision ? (
        <p className="rounded border bg-white p-4 text-sm">
          No decision has been made yet. <Link className="text-blue-700 underline" href={`/jobs/${id}/decide`}>Go to Decide</Link>.
        </p>
      ) : (
        <>
          <section className="space-y-2 rounded border bg-white p-4 text-sm">
            <h2 className="text-lg font-medium">{TITLE[decision.strategy]}</h2>
            <p className="text-slate-600">Proposed by {decider ?? 'unknown'}.</p>
            {decision.rationale && <p>Reason: {decision.rationale}</p>}
            {est && (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                <dt className="text-slate-500">Mails now</dt><dd>{est.mailCount}</dd>
                <dt className="text-slate-500">Held</dt><dd>{est.heldCount}</dd>
                <dt className="text-slate-500">Expected bad pieces</dt><dd>≈ {est.expectedBadPieces}</dd>
                <dt className="text-slate-500">Total cost</dt><dd className="font-semibold">{money(est.currency, est.total)}</dd>
                <dt className="text-slate-500">SLA effect</dt><dd>{est.slaEffect}</dd>
              </dl>
            )}
            <p className="text-xs text-slate-500">
              <Link className="text-blue-700 underline" href={`/jobs/${id}/resolve?status=all`}>See the records and waivers</Link>
            </p>
          </section>

          <section className="space-y-3">
            {approvals.map((a) => {
              const first = approvals.find((x) => x.approval_order === 1);
              const waitingForFirst = a.approval_order === 2 && first?.status !== 'approved';
              const samePerson = a.approval_order === 2 && !!user && first?.approver_id === user.id;
              const mine = awaiting && a.status === 'pending' && canAct && !waitingForFirst && !samePerson;
              return (
                <div key={a.id} className="space-y-3 rounded border bg-white p-4 text-sm">
                  <div className="flex items-center justify-between">
                    <h3 className="font-medium">{a.approval_order === 1 ? 'Supervisor approval' : 'Second approver (sensitive data)'}</h3>
                    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLE[a.status]}`}>{a.status}</span>
                  </div>
                  {a.status !== 'pending' && (
                    <p className="text-slate-600">{a.approver ?? 'unknown'}{a.decided_at ? ` · ${new Date(a.decided_at).toLocaleString()}` : ''}{a.comment ? ` · “${a.comment}”` : ''}</p>
                  )}
                  {a.approval_order === 2 && a.status === 'pending' && (
                    <p className="text-xs text-slate-500">Records going out carry sensitive data (e.g. a card number), so a different person from the first approver must also sign off.</p>
                  )}
                  {awaiting && a.status === 'pending' && waitingForFirst && <p className="text-slate-500">Waiting for the first approval.</p>}
                  {awaiting && a.status === 'pending' && samePerson && (
                    <p className="text-amber-800">You gave the first approval. A different supervisor or admin must give this one.</p>
                  )}
                  {awaiting && a.status === 'pending' && !canAct && <p className="text-amber-800">Only a supervisor or admin can approve.</p>}
                  {mine && (
                    <form action={approvalAction} className="space-y-3">
                      <input type="hidden" name="job_id" value={id} />
                      <input type="hidden" name="approval_id" value={a.id} />
                      <input type="hidden" name="back" value={`/jobs/${id}/approve`} />
                      <textarea name="comment" rows={2} placeholder="Comment (10+ characters, required to reject)" className="w-full rounded border px-2 py-1" />
                      <div className="flex gap-3">
                        <button name="verdict" value="approve" className="flex-1 rounded bg-green-700 px-4 py-3 text-base text-white">Approve</button>
                        <button name="verdict" value="reject" className="flex-1 rounded border border-red-600 px-4 py-3 text-base text-red-700">Reject</button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </section>
        </>
      )}
    </main>
  );
}
