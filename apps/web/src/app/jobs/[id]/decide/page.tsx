import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DEFAULT_ASSUMPTIONS, STRATEGIES, type CostAssumptions, type ReleaseStrategy } from '@mailqa/job-logic';
import { JobNav } from '@/components/job-nav';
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
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <JobNav jobId={id} current="decide" status={job.status} />
      <header>
        <h1 className="text-2xl font-semibold">Decide: {job.name}</h1>
        <p className="text-sm text-slate-600">
          {job.clients?.name} · {job.record_count} records · health {job.health_score ?? '–'}
          {job.health_score_after !== null && <> → <strong>{job.health_score_after}</strong></>}
        </p>
      </header>

      {sp.error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{sp.error}</p>}
      {sp.notice && <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">{sp.notice}</p>}
      {assumptionError && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{assumptionError} Showing the default assumptions.</p>}

      <section className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <Fact label="Open blockers" value={ctx.openBlockers} />
        <Fact label="Records a rule says to hold" value={holdable} />
        <Fact label="Records with any open issue" value={ctx.openByRecord.size} />
        <Fact label="File-level problems" value={ctx.fileLevelOpen} />
      </section>

      {job.duplicate_of_job_id && (
        <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          This file matches an earlier job.{' '}
          <Link className="underline" href={`/jobs/${job.duplicate_of_job_id}/summary`}>Check it</Link> so the same mail isn't sent twice.
        </p>
      )}
      {stale && decidable && (
        <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Records were edited after the last re-check, so the numbers below may be out of date.{' '}
          <Link className="underline" href={`/jobs/${id}/resolve`}>Re-check on the Resolve page</Link> before deciding.
        </p>
      )}
      {ctx.jobBlocked && (
        <p className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          This job has a file-level problem or a rule that blocks the whole job. It can only be held or rejected.
        </p>
      )}
      {!rates && (
        <p className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          This client has no cost rates, so the options can't be costed yet.
        </p>
      )}

      {!decidable ? (
        <section className="space-y-3 rounded border bg-white p-4 text-sm">
          <p>
            This job is <strong>{job.status}</strong>.
            {latest && <> The current decision is <strong>{LABEL[latest.strategy].title}</strong>.</>}
          </p>
          <Link href={`/jobs/${id}/${job.status === 'awaiting_approval' ? 'approve' : job.status === 'previewing' ? 'preview' : 'release'}`} className="text-blue-700 underline">
            Go to the current step →
          </Link>
        </section>
      ) : (
        outcomes && rates && (
          <form action={decideAction} className="space-y-4">
            <input type="hidden" name="job_id" value={id} />
            <input type="hidden" name="back" value={`/jobs/${id}/decide`} />
            {(['hold_days', 'reject_days'] as const).map((k) => (
              <input key={k} type="hidden" name={k} value={k === 'hold_days' ? assumptions.holdDays : assumptions.rejectDays} />
            ))}
            <input type="hidden" name="rate_blocker" value={assumptions.badMailRate.blocker} />
            <input type="hidden" name="rate_warning" value={assumptions.badMailRate.warning} />
            <input type="hidden" name="rate_info" value={assumptions.badMailRate.info} />

            <div className="overflow-x-auto rounded border bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-slate-100 text-slate-600">
                  <tr>
                    <th className="p-2" />
                    <th className="p-2">Option</th>
                    <th className="p-2 text-right">Mails now</th>
                    <th className="p-2 text-right">Held</th>
                    <th className="p-2 text-right">Print + postage</th>
                    <th className="p-2 text-right">Bad-mail risk</th>
                    <th className="p-2 text-right">SLA penalty</th>
                    <th className="p-2 text-right">Total cost</th>
                  </tr>
                </thead>
                <tbody>
                  {STRATEGIES.map((s) => {
                    const o = outcomes[s];
                    const ok = allowed(s);
                    return (
                      <tr key={s} className={`border-b last:border-0 align-top ${ok ? '' : 'bg-slate-50 text-slate-400'}`}>
                        <td className="p-2"><input type="radio" name="strategy" value={s} disabled={!ok} required /></td>
                        <td className="p-2">
                          <div className="font-medium">{LABEL[s].title} {s === cheapest && <span className="ml-1 rounded bg-green-100 px-1.5 py-0.5 text-xs font-normal text-green-800">lowest cost</span>}</div>
                          <div className="text-xs">{LABEL[s].blurb}</div>
                          <div className="text-xs">{o.slaEffect}</div>
                          {second[s] && <div className="text-xs text-amber-800">Needs a second approver (sensitive data goes out).</div>}
                          {!ok && <div className="text-xs">Not available: the job is blocked.</div>}
                        </td>
                        <td className="p-2 text-right">{o.mailCount}</td>
                        <td className="p-2 text-right">{o.heldCount}</td>
                        <td className="p-2 text-right">{money(cur, o.mailingCost)}</td>
                        <td className="p-2 text-right">{money(cur, o.badMailCost)}<div className="text-xs text-slate-500">≈ {o.expectedBadPieces} pieces</div></td>
                        <td className="p-2 text-right">{money(cur, o.slaPenalty)}</td>
                        <td className="p-2 text-right font-semibold">{money(cur, o.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <label className="block text-sm">
              Reason {ctx.openBlockers > 0 && <span className="text-slate-500">(required to release everything while blockers are open; 10+ characters)</span>}
              <textarea name="rationale" rows={2} className="mt-1 w-full rounded border px-2 py-1" placeholder="Why this option?" />
            </label>
            <button disabled={!!assumptionError} className="rounded bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-40">Send for approval</button>
          </form>
        )
      )}

      {outcomes && decidable && (
        <details className="rounded border bg-white p-4 text-sm">
          <summary className="cursor-pointer font-medium">What these costs assume (change and recalculate)</summary>
          <p className="my-2 text-slate-600">
            Costs use {job.clients?.name}'s rates: print {money(cur, rates!.printPerPiece)} and postage {money(cur, rates!.postagePerPiece)} per piece,
            return mail {money(cur, rates!.returnMailCost)}, SLA penalty {money(cur, rates!.slaPenaltyPerDay)} per day. A bad piece wastes its print and
            postage (reprinting costs the same again) and comes back as return mail. The numbers below are assumptions, not measurements.
          </p>
          <form method="get" className="grid gap-3 sm:grid-cols-5">
            <label className="text-xs text-slate-600">Days late if held<input name="hold_days" defaultValue={assumptions.holdDays} className="mt-1 block w-full rounded border px-2 py-1 text-sm" /></label>
            <label className="text-xs text-slate-600">Days late if rejected<input name="reject_days" defaultValue={assumptions.rejectDays} className="mt-1 block w-full rounded border px-2 py-1 text-sm" /></label>
            <label className="text-xs text-slate-600">Bad-mail chance, blocker<input name="rate_blocker" defaultValue={assumptions.badMailRate.blocker} className="mt-1 block w-full rounded border px-2 py-1 text-sm" /></label>
            <label className="text-xs text-slate-600">… warning<input name="rate_warning" defaultValue={assumptions.badMailRate.warning} className="mt-1 block w-full rounded border px-2 py-1 text-sm" /></label>
            <label className="text-xs text-slate-600">… info<input name="rate_info" defaultValue={assumptions.badMailRate.info} className="mt-1 block w-full rounded border px-2 py-1 text-sm" /></label>
            <div className="sm:col-span-5"><button className="rounded border px-3 py-1">Recalculate</button></div>
          </form>
        </details>
      )}

      {['awaiting_approval', 'previewing', 'releasing'].includes(job.status) && (
        <form action={reopenAction} className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="job_id" value={id} />
          <input type="hidden" name="back" value={`/jobs/${id}/decide`} />
          <input name="reason" required minLength={10} placeholder="Reason to withdraw the decision (10+ characters)" className="w-80 rounded border px-2 py-1" />
          <button className="rounded border px-3 py-1">Withdraw and go back to Resolve</button>
        </form>
      )}
    </main>
  );
}

function Fact({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded border bg-white p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-xl font-semibold">{value}</div>
    </div>
  );
}
