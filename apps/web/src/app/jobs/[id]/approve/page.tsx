import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JobShell } from '@/components/job-shell';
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
const STATUS_TAG: Record<string, string> = { approved: 'ok', rejected: 'blocker', pending: 'warning' };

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
    <JobShell jobId={id} name={job.name} clientName={job.clients?.name} status={job.status} current="approve">
      <header>
        <h1 className="h-page">Approve</h1>
        <p className="lede mt-1">A supervisor signs off on the decision before anything is mailed.</p>
      </header>

      {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
      {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}

      {!decision ? (
        <p className="notice">
          No decision has been made yet. <Link className="linkish" href={`/jobs/${id}/decide`}>Go to Decide</Link>.
        </p>
      ) : (
        <div className="max-w-2xl space-y-6">
          <section className="sheet space-y-3 text-sm">
            <h2 className="h-sec">{TITLE[decision.strategy]}</h2>
            {decision.rationale?.startsWith('Auto-approved') ? (
              <p className="notice ok">Approved automatically. No person reviewed this decision. You can still send it back to Resolve from Preview.</p>
            ) : (
              <p className="muted">Proposed by {decider ?? 'unknown'}.</p>
            )}
            {decision.rationale && <p>Reason: {decision.rationale}</p>}
            {est && (
              <dl className="ledger">
                <div><dt>Mails now</dt><dd>{est.mailCount}</dd></div>
                <div><dt>Held</dt><dd>{est.heldCount}</dd></div>
                <div><dt>Expected bad pieces</dt><dd>{est.expectedBadPieces}</dd></div>
                <div><dt>Total cost</dt><dd>{money(est.currency, est.total)}</dd></div>
              </dl>
            )}
            {est && <p className="muted">SLA effect: {est.slaEffect}</p>}
            <p>
              <Link className="linkish" href={`/jobs/${id}/resolve?status=all`}>See the records and waivers</Link>
            </p>
          </section>

          <section className="space-y-4">
            {approvals.map((a) => {
              const first = approvals.find((x) => x.approval_order === 1);
              const waitingForFirst = a.approval_order === 2 && first?.status !== 'approved';
              const samePerson = a.approval_order === 2 && !!user && first?.approver_id === user.id;
              const mine = awaiting && a.status === 'pending' && canAct && !waitingForFirst && !samePerson;
              return (
                <div key={a.id} className="sheet space-y-3 text-sm">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold">{a.approval_order === 1 ? 'Supervisor approval' : 'Second approver, sensitive data'}</h3>
                    <span className={`tag ${STATUS_TAG[a.status] ?? ''}`}>{a.status}</span>
                  </div>
                  {a.status !== 'pending' && (
                    <p className="muted">
                      {a.approver ?? (a.status === 'approved' && a.comment?.startsWith('Auto-approved') ? 'System (auto-approval)' : 'unknown')}
                      {a.decided_at ? `, ${new Date(a.decided_at).toLocaleString()}` : ''}
                      {a.comment ? `. “${a.comment}”` : ''}
                    </p>
                  )}
                  {a.approval_order === 2 && a.status === 'pending' && (
                    <p className="muted text-xs">Records going out carry sensitive data (for example a card number), so a different person from the first approver must also sign off.</p>
                  )}
                  {awaiting && a.status === 'pending' && waitingForFirst && <p className="muted">Waiting for the first approval.</p>}
                  {awaiting && a.status === 'pending' && samePerson && (
                    <p className="notice warn">You gave the first approval. A different supervisor or admin must give this one.</p>
                  )}
                  {awaiting && a.status === 'pending' && !canAct && <p className="notice warn">Only a supervisor or admin can approve.</p>}
                  {mine && (
                    <form action={approvalAction} className="space-y-3">
                      <input type="hidden" name="job_id" value={id} />
                      <input type="hidden" name="approval_id" value={a.id} />
                      <input type="hidden" name="back" value={`/jobs/${id}/approve`} />
                      <textarea name="comment" rows={2} placeholder="Comment, 10+ characters (required to reject)" className="field" />
                      <div className="flex gap-3">
                        <button name="verdict" value="approve" className="btn btn-go flex-1">Approve</button>
                        <button name="verdict" value="reject" className="btn btn-danger flex-1">Reject</button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </section>
        </div>
      )}
    </JobShell>
  );
}
