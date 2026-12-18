import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DEFAULT_ASSUMPTIONS, STRATEGIES, type CostAssumptions, type ReleaseStrategy } from '@mailqa/job-logic';
import { JobShell } from '@/components/job-shell';
import { money } from '@/lib/format';
import { loadDecideView, parseAssumptions } from '@/server/workflow';
import { UserError } from '@/server/upload-csv';
import { decideAction, reopenAction } from '../actions';

export const dynamic = 'force-dynamic';

const LABEL: Record<ReleaseStrategy, { title: string; blurb: string }> = {
  release_all: { title: 'Release all records', blurb: 'Mail everything, including records that still have issues.' },
  partial: { title: 'Release clean records, hold the rest', blurb: 'Mail records that are fine; hold those a rule says to hold.' },
  hold_all: { title: 'Hold the whole job', blurb: 'Mail nothing while the records are fixed and the job is re-run.' },
  reject: { title: 'Reject the file', blurb: 'Mail nothing and ask the client for a new file.' },
};

type Search = Record<string, string | undefined>;

export default async function Decide({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;

  let assumptions: CostAssumptions = DEFAULT_ASSUMPTIONS;
  let assumptionError: string | null = null;
  try {
    assumptions = parseAssumptions((k) => sp[k]);
  } catch (e) {
    if (e instanceof UserError) assumptionError = e.message;
    else throw e;
  }

  const v = await loadDecideView(id, assumptions);
  if (!v) notFound();
  const { ctx, rates, outcomes, stale, second, latest } = v;
  const { job } = ctx;
  const decidable = ['summary', 'resolving', 'deciding'].includes(job.status);
  const canRelease = !ctx.jobBlocked;
  const allowed = (s: ReleaseStrategy) => (s === 'release_all' || s === 'partial' ? canRelease : true);
  const cheapest = outcomes ? STRATEGIES.filter(allowed).reduce((a, b) => (outcomes[b].total < outcomes[a].total ? b : a)) : null;
  const holdable = ctx.risks.filter((r) => r.holdable).length;
  const cur = rates?.currency ?? 'INR';

  return (
    <JobShell jobId={id} name={job.name} clientName={job.clients?.name} status={job.status} current="decide">
      <header>
        <h1 className="h-page">Decide</h1>
        <p className="lede mt-1">
          {job.record_count} records, health {job.health_score ?? '–'}
          {job.health_score_after !== null && (
            <>
              {' '}
              and <strong className="text-[var(--key)]">{job.health_score_after}</strong> after re-check
            </>
          )}
          . Pick what happens to this job. Each option is costed from the client&apos;s rates.
        </p>
      </header>

      {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
      {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}
      {assumptionError && <p role="alert" className="notice error">{assumptionError} Showing the default assumptions.</p>}

      <dl className="ledger">
        <div><dt>Open blockers</dt><dd>{ctx.openBlockers}</dd></div>
        <div><dt>Records a rule says to hold</dt><dd>{holdable}</dd></div>
        <div><dt>Records with any open issue</dt><dd>{ctx.openByRecord.size}</dd></div>
        <div><dt>File-level problems</dt><dd>{ctx.fileLevelOpen}</dd></div>
      </dl>

      {job.duplicate_of_job_id && (
        <p className="notice warn">
          This file matches an earlier job.{' '}
          <Link className="linkish" href={`/jobs/${job.duplicate_of_job_id}/summary`}>Check it</Link> so the same mail isn&apos;t sent twice.
        </p>
      )}
      {stale && decidable && (
        <p className="notice warn">
          Records were edited after the last re-check, so the numbers below may be out of date.{' '}
          <Link className="linkish" href={`/jobs/${id}/resolve`}>Re-check on the Resolve page</Link> before deciding.
        </p>
      )}
      {ctx.jobBlocked && (
        <p className="notice error">This job has a file-level problem or a rule that blocks the whole job. It can only be held or rejected.</p>
      )}
      {!rates && <p className="notice error">This client has no cost rates, so the options can&apos;t be costed yet.</p>}

      {!decidable ? (
        <section className="sheet space-y-3 text-sm">
          <p>
            This job is <strong>{job.status.replace('_', ' ')}</strong>.
            {latest && <> The current decision is <strong>{LABEL[latest.strategy].title}</strong>.</>}
          </p>
          <Link
            href={`/jobs/${id}/${job.status === 'awaiting_approval' ? 'approve' : job.status === 'previewing' ? 'preview' : 'release'}`}
            className="btn btn-primary"
          >
            Go to the current step
          </Link>
        </section>
      ) : (
        outcomes && rates && (
          <form action={decideAction} className="space-y-4">
            <input type="hidden" name="job_id" value={id} />
            <input type="hidden" name="back" value={`/jobs/${id}/decide`} />
            <input type="hidden" name="hold_days" value={assumptions.holdDays} />
            <input type="hidden" name="reject_days" value={assumptions.rejectDays} />
            <input type="hidden" name="rate_blocker" value={assumptions.badMailRate.blocker} />
            <input type="hidden" name="rate_warning" value={assumptions.badMailRate.warning} />
            <input type="hidden" name="rate_info" value={assumptions.badMailRate.info} />

            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th />
                    <th className="min-w-[13rem]">Option</th>
                    <th className="num">Mails now</th>
                    <th className="num">Held</th>
                    <th className="num">Print and postage</th>
                    <th className="num">Bad-mail risk</th>
                    <th className="num">SLA penalty</th>
                    <th className="num">Total cost</th>
                  </tr>
                </thead>
                <tbody>
                  {STRATEGIES.map((s) => {
                    const o = outcomes[s];
                    const ok = allowed(s);
                    return (
                      <tr key={s} className={`align-top ${ok ? '' : 'opacity-50'}`}>
                        <td><input type="radio" name="strategy" value={s} disabled={!ok} required aria-label={LABEL[s].title} /></td>
                        <td>
                          <div className="font-semibold">
                            {LABEL[s].title} {s === cheapest && <span className="tag ok ml-1">lowest cost</span>}
                          </div>
                          <div className="muted text-xs">{LABEL[s].blurb}</div>
                          <div className="muted text-xs">{o.slaEffect}</div>
                          {second[s] && <div className="text-xs" style={{ color: 'var(--yellow-ink)' }}>Needs a second approver, because sensitive data goes out.</div>}
                          {!ok && <div className="muted text-xs">Not available: the job is blocked.</div>}
                        </td>
                        <td className="num">{o.mailCount}</td>
                        <td className="num">{o.heldCount}</td>
                        <td className="num">{money(cur, o.mailingCost)}</td>
                        <td className="num">
                          {money(cur, o.badMailCost)}
                          <div className="muted text-xs">about {o.expectedBadPieces} pieces</div>
                        </td>
                        <td className="num">{money(cur, o.slaPenalty)}</td>
                        <td className="num font-bold">{money(cur, o.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <label className="label">
              Reason{' '}
              {ctx.openBlockers > 0 && <span>(required to release everything while blockers are open, 10+ characters)</span>}
              <textarea name="rationale" rows={2} className="field" placeholder="Why this option?" />
            </label>
            <button disabled={!!assumptionError} className="btn btn-primary">Send for approval</button>
          </form>
        )
      )}

      {outcomes && decidable && (
        <details className="disclose">
          <summary className="font-semibold">What these costs assume</summary>
          <div className="body text-sm">
            <p className="muted mb-3">
              Costs use {job.clients?.name}&apos;s rates: print {money(cur, rates!.printPerPiece)} and postage {money(cur, rates!.postagePerPiece)} per piece,
              return mail {money(cur, rates!.returnMailCost)}, SLA penalty {money(cur, rates!.slaPenaltyPerDay)} per day. A bad piece wastes its print and
              postage (reprinting costs the same again) and comes back as return mail. The figures below are assumptions, not measurements. Change them and recalculate.
            </p>
            <form method="get" className="grid gap-3 sm:grid-cols-5">
              <label className="label">Days late if held<input name="hold_days" defaultValue={assumptions.holdDays} className="field" /></label>
              <label className="label">Days late if rejected<input name="reject_days" defaultValue={assumptions.rejectDays} className="field" /></label>
              <label className="label">Bad-mail chance, blocker<input name="rate_blocker" defaultValue={assumptions.badMailRate.blocker} className="field" /></label>
              <label className="label">Bad-mail chance, warning<input name="rate_warning" defaultValue={assumptions.badMailRate.warning} className="field" /></label>
              <label className="label">Bad-mail chance, info<input name="rate_info" defaultValue={assumptions.badMailRate.info} className="field" /></label>
              <div className="sm:col-span-5"><button className="btn btn-quiet btn-sm">Recalculate</button></div>
            </form>
          </div>
        </details>
      )}

      {['awaiting_approval', 'previewing', 'releasing'].includes(job.status) && (
        <form action={reopenAction} className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="job_id" value={id} />
          <input type="hidden" name="back" value={`/jobs/${id}/decide`} />
          <input name="reason" required minLength={10} placeholder="Reason to withdraw the decision, 10+ characters" className="field !w-96" />
          <button className="btn btn-quiet btn-sm">Withdraw and go back to Resolve</button>
        </form>
      )}
    </JobShell>
  );
}
