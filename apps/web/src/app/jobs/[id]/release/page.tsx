import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { JobShell } from '@/components/job-shell';
import { nextStepPath } from '@/lib/format';
import { loadCloseOut } from '@/server/closeout';
import { loadPreviewView, loadReleaseView } from '@/server/workflow';
import { closeAction, confirmPreviewAction, releaseAction, reopenAction } from '../actions';

export const dynamic = 'force-dynamic';

const LEVEL = ['suggest only', 'level 1', 'level 2', 'level 3'];

type Stage = 'preview' | 'release' | 'close';
type StageState = 'done' | 'now' | 'todo' | 'skipped';

/**
 * The last step of a job, on one page: preview the mail pieces, release them, then close out.
 * Each part keeps its own action and audit entry, and unlocks when the one above is done.
 * Forms come back here with ?at=<part>#<part>, so their message shows in the part that was used.
 */
export default async function Release({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string; at?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const [pv, rv, co] = await Promise.all([loadPreviewView(id), loadReleaseView(id), loadCloseOut(id)]);
  if (!pv || !rv || !co) notFound();

  const { job } = rv.ctx;
  const { decision, release, plan } = rv;
  const view = pv.view;
  const { closeOut, autonomy } = co;
  const status = job.status;
  const mails = !!decision && (decision.strategy === 'release_all' || decision.strategy === 'partial');
  const noMail = !!decision && !mails && ['held', 'rejected', 'closed'].includes(status);

  const states: Record<Stage, StageState> = {
    preview: noMail ? 'skipped' : status === 'previewing' ? 'now' : release || ['releasing', 'released', 'closed'].includes(status) ? 'done' : 'todo',
    release: noMail ? 'skipped' : release ? 'done' : status === 'releasing' ? 'now' : 'todo',
    close: closeOut ? 'done' : ['released', 'held', 'rejected'].includes(status) ? 'now' : 'todo',
  };

  // A message from a form goes in the part it came from; anything else goes at the top.
  const at = (['preview', 'release', 'close'] as const).find((s) => s === sp.at);
  const messages = (
    <>
      {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
      {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}
    </>
  );
  const back = (s: Stage) => `/jobs/${id}/release?at=${s}#${s}`;
  const current = (
    <Link className="linkish" href={nextStepPath(id, status)}>
      Go to the current step
    </Link>
  );

  return (
    <JobShell jobId={id} name={job.name} clientName={job.clients?.name} status={status} current="release">
      <header>
        <h1 className="h-page">Release</h1>
        <p className="lede mt-1">Take a last look at the mail pieces, send the approved records to print, then close the job out.</p>
      </header>

      {!at && messages}

      {!decision && (
        <p className="notice">
          No decision has been made yet. <Link className="linkish" href={`/jobs/${id}/decide`}>Go to Decide</Link>.
        </p>
      )}

      {/* ------------------------------------------------------------ 1. Preview */}
      <StageBox stage="preview" n={1} title="Preview" state={states.preview}>
        {at === 'preview' && messages}
        {states.preview === 'skipped' ? (
          <p className="muted text-sm">This decision does not release any mail, so there is nothing to preview.</p>
        ) : !view ? (
          <p className="muted text-sm">Unlocks once a release decision has been approved. {decision && current}</p>
        ) : (
          <Collapsible open={states.preview !== 'done'} summary={`Preview confirmed: ${view.count} records, ${view.problems.length} merge problem${view.problems.length === 1 ? '' : 's'}.`}>
            <section className="sheet text-sm">
              <h3 className="h-sec mb-2">Merge-field check</h3>
              {view.problems.length === 0 ? (
                <p className="notice ok">No placeholder, blank-required or unfilled merge values among the {view.count} records going out.</p>
              ) : (
                <>
                  <p className="notice error mb-3">
                    {view.problems.length} problem{view.problems.length === 1 ? '' : 's'} would print badly.
                  </p>
                  <div className="max-h-80 overflow-y-auto">
                  <table className="tbl">
                    <thead className="sticky top-0 bg-[var(--sheet)]"><tr><th>Row</th><th>Field</th><th>Value</th><th>Problem</th></tr></thead>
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
                  </div>
                  {view.problems.length > 50 && <p className="muted mt-1 text-xs">Showing the first 50.</p>}
                </>
              )}
            </section>

            <section className="space-y-3">
              <h3 className="h-sec">Edge-case pieces, {view.picks.length} of {view.count}</h3>
              <p className="muted text-sm">A plain-text stand-in built from the template&apos;s fields. The real layout depends on the template format.</p>
              <div className="piece-grid">
                {view.picks.map(({ record, reasons, piece }) => {
                  // Blanks always show: they are what a preview is for. Other fields show up to a few, the rest fold.
                  const shown = piece.details.filter(([, v], i) => v === '' || i < PIECE_FIELDS);
                  const folded = piece.details.filter(([, v], i) => v !== '' && i >= PIECE_FIELDS);
                  return (
                    <article key={record.id} className="sheet space-y-2 !p-3 text-sm">
                      <p className="muted text-xs">Row {record.rowNumber}, {reasons.join(', ')}</p>
                      <div className="space-y-0.5 rounded-md border border-[var(--rule)] bg-[var(--stock)] p-2 text-[0.82rem] leading-snug">
                        {piece.addressBlock.map((l, i) => <div key={i} className="break-words">{l}</div>)}
                      </div>
                      <p className="text-[0.82rem]">{piece.salutation}</p>
                      <PieceFields rows={shown} />
                      {folded.length > 0 && (
                        <details className="text-xs">
                          <summary className="linkish cursor-pointer">+{folded.length} more field{folded.length === 1 ? '' : 's'}</summary>
                          <div className="mt-1"><PieceFields rows={folded} /></div>
                        </details>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>

            {states.preview === 'now' && (
              <section className="sheet space-y-4">
                <form action={confirmPreviewAction} className="space-y-3 text-sm">
                  <input type="hidden" name="job_id" value={id} />
                  <input type="hidden" name="back" value={back('preview')} />
                  {view.problems.length > 0 && (
                    <label className="label">
                      To continue despite the problems above, say why (10+ characters)
                      <input name="proceed_reason" className="field" />
                    </label>
                  )}
                  <button className="btn btn-primary">Confirm preview</button>
                </form>
                <SendBack id={id} back={back('preview')} placeholder="Something is wrong: why? 10+ characters" />
              </section>
            )}
          </Collapsible>
        )}
      </StageBox>

      {/* ------------------------------------------------------------ 2. Release */}
      <StageBox stage="release" n={2} title="Release" state={states.release}>
        {at === 'release' && messages}
        {states.release === 'skipped' ? (
          <p className="muted text-sm">Nothing is released: the decision was to {status === 'rejected' ? 'reject the job' : 'hold every record'}.</p>
        ) : release ? (
          <section className="sheet max-w-2xl space-y-4 text-sm">
            <dl className="ledger">
              <div><dt>Sent to print</dt><dd>{release.released_count}</dd></div>
              <div><dt>Held</dt><dd>{release.held_count}</dd></div>
            </dl>
            <p className="muted">Released {new Date(release.released_at).toLocaleString()}.</p>
            <a href={`/jobs/${id}/release/download`} className="btn btn-primary">Download output pack (.zip)</a>
            <p className="muted text-xs">Contains clean.csv (mail these), exceptions.csv (held records and why) and audit-report.txt.</p>
          </section>
        ) : states.release === 'now' && plan ? (
          <section className="sheet max-w-2xl space-y-5 text-sm">
            <p>
              Ready to release. <strong>{plan.released.length}</strong> record{plan.released.length === 1 ? '' : 's'} go to print and{' '}
              <strong>{plan.held.length}</strong> {plan.held.length === 1 ? 'is' : 'are'} held in the exceptions file.
            </p>
            <form action={releaseAction} className="space-y-3">
              <input type="hidden" name="job_id" value={id} />
              <input type="hidden" name="back" value={back('release')} />
              <label className="flex items-center gap-2"><input type="checkbox" name="confirm" /> I have reviewed the preview and want to release this job.</label>
              <button className="btn btn-go">Release now</button>
            </form>
            <SendBack id={id} back={back('release')} placeholder="Stop and send back: why? 10+ characters" />
          </section>
        ) : (
          <p className="muted text-sm">Unlocks once the preview is confirmed.</p>
        )}
      </StageBox>

      {/* ------------------------------------------------------------ 3. Close-out */}
      <StageBox stage="close" n={3} title="Close-out" state={states.close}>
        {at === 'close' && messages}
        {!closeOut ? (
          states.close === 'now' ? (
            <section className="sheet max-w-2xl space-y-3 text-sm">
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
                <input type="hidden" name="back" value={back('close')} />
                <button className="btn btn-primary">Close out this job</button>
              </form>
            </section>
          ) : (
            <p className="muted text-sm">Unlocks once the job has been released, held or rejected.</p>
          )
        ) : (
          <div className="max-w-3xl space-y-8">
            <section className="space-y-2 text-sm">
              <h3 className="h-sec">Memo for the client</h3>
              <div className="sheet"><pre className="whitespace-pre-wrap font-sans">{closeOut.root_cause_memo}</pre></div>
            </section>

            <section className="space-y-2 text-sm">
              <h3 className="h-sec">What the client has to fix</h3>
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
              <h3 className="h-sec">Shift handover</h3>
              <div className="sheet"><pre className="whitespace-pre-wrap font-sans">{closeOut.handover_note}</pre></div>
            </section>

            <section className="space-y-2 text-sm">
              <h3 className="h-sec">Earned autonomy for {job.clients?.name}</h3>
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
      </StageBox>
    </JobShell>
  );
}

/** How many of a preview piece's fields show before the rest fold away. */
const PIECE_FIELDS = 6;

function PieceFields({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
      {rows.map(([k, val]) => (
        <div key={k} className="contents">
          <dt className="muted">{k}</dt>
          <dd className="truncate" title={val}>{val === '' ? <em style={{ color: 'var(--magenta)' }}>blank</em> : val}</dd>
        </div>
      ))}
    </dl>
  );
}

const STATE_TEXT:Record<StageState, string> = { done: 'Done', now: 'Current', todo: 'Not yet', skipped: 'Not needed' };

function StageBox(props: { stage: Stage; n: number; title: string; state: StageState; children: ReactNode }) {
  return (
    <section id={props.stage} className="stage section !mt-0 space-y-3" data-state={props.state} aria-labelledby={`${props.stage}-h`}>
      <div className="stage-head">
        <span className="stage-n">{props.state === 'done' ? '✓' : props.n}</span>
        <h2 id={`${props.stage}-h`} className="h-sec">{props.title}</h2>
        <span className="muted text-xs">{STATE_TEXT[props.state]}</span>
      </div>
      <div className="stage-body space-y-4">{props.children}</div>
    </section>
  );
}

/** Open while it is the part to work on; a finished part folds to one line that can be opened again. */
function Collapsible(props: { open: boolean; summary: string; children: ReactNode }) {
  if (props.open) return <>{props.children}</>;
  return (
    <details className="space-y-4">
      <summary className="linkish cursor-pointer text-sm">{props.summary} Show it again</summary>
      <div className="mt-4 space-y-6">{props.children}</div>
    </details>
  );
}

function SendBack(props: { id: string; back: string; placeholder: string }) {
  return (
    <form action={reopenAction} className="flex flex-wrap items-center gap-2 border-t border-[var(--rule)] pt-4 text-sm">
      <input type="hidden" name="job_id" value={props.id} />
      <input type="hidden" name="back" value={props.back} />
      <input name="reason" required minLength={10} placeholder={props.placeholder} className="field !w-96" />
      <button className="btn btn-quiet btn-sm">Send back to Resolve</button>
    </form>
  );
}
