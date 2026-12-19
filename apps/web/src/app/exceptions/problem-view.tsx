import Link from 'next/link';
import type { ProblemGroup } from '@/server/exceptions';
import { applyGroupFixAction, waiveGroupAction } from './actions';

const KIND_LABEL = { apply_fix: 'Fix in bulk', fix_rule: 'Check the rule', ask_client: 'Ask the client' } as const;

/** Held records gathered by the problem they share, each with a recommended next step. */
export function ProblemView({ groups, back }: { groups: ProblemGroup[]; back: string }) {
  if (groups.length === 0) return <p className="notice ok">No open problems on held records.</p>;
  return (
    <div className="space-y-4">
      {groups.map((g) => {
        const r = g.recommendation;
        return (
          <article key={g.key} className="sheet space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="h-sec">
                  {g.ruleName}
                  {g.field && <span className="muted font-normal"> · {g.field}</span>}
                </h2>
                <p className="muted text-sm">
                  {g.ruleCode} · {g.recordCount} record{g.recordCount === 1 ? '' : 's'}
                  {g.issueCount !== g.recordCount ? `, ${g.issueCount} issues` : ''} · in{' '}
                  {g.jobs.map((j, n) => (
                    <span key={j.id}>
                      {n > 0 && ', '}
                      <Link className="linkish" href={`/jobs/${j.id}/summary`}>{j.name}</Link> ({j.records})
                    </span>
                  ))}
                </p>
              </div>
              <span className={`tag ${g.severity}`}>{g.severity}</span>
            </div>

            {g.messages.length > 0 && (
              <ul className="muted list-disc pl-5 text-sm">
                {g.messages.map((m) => <li key={m}>{m}</li>)}
              </ul>
            )}
            <p className="muted text-sm">
              Examples:{' '}
              {g.examples.map((e, n) => (
                <span key={`${e.jobId}-${e.rowNumber}`}>{n > 0 && ', '}row {e.rowNumber}{g.jobs.length > 1 ? ` of ${e.jobName}` : ''}</span>
              ))}
              {g.recordCount > g.examples.length && ` and ${g.recordCount - g.examples.length} more`}
            </p>

            <div className="notice space-y-1">
              <p className="font-semibold">
                <span className="tag info mr-2">{KIND_LABEL[r.kind]}</span>
                {r.title}
              </p>
              <p className="text-sm">{r.detail}</p>
            </div>

            <div className="flex flex-wrap items-start gap-3">
              {g.fixable > 0 && (
                <form action={applyGroupFixAction}>
                  <input type="hidden" name="key" value={g.key} />
                  <input type="hidden" name="back" value={back} />
                  <button className={`btn btn-sm ${r.kind === 'apply_fix' ? 'btn-primary' : 'btn-quiet'}`}>
                    Apply suggested fix to {g.fixable} issue{g.fixable === 1 ? '' : 's'}
                  </button>
                </form>
              )}
              {r.kind === 'fix_rule' && g.rulebookId && (
                <Link href={`/flow-design/${g.rulebookId}`} className="btn btn-primary btn-sm">Open the rule in Template Configuration</Link>
              )}
              {g.checkType !== 'pii' && (
                <form action={waiveGroupAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="key" value={g.key} />
                  <input type="hidden" name="back" value={back} />
                  <input name="reason" required minLength={10} placeholder="Why all of these can be accepted, 10+ characters" className="field !w-80 !py-1 text-sm" />
                  <button className="btn btn-quiet btn-sm">Waive all {g.issueCount}</button>
                </form>
              )}
            </div>

            <details className="disclose">
              <summary>Note for the client</summary>
              <div className="body">
                <textarea readOnly rows={5} className="field text-sm" defaultValue={g.clientNote} />
                <p className="muted mt-1 text-xs">Copy this into an email. It lists counts and the rule, not the records.</p>
              </div>
            </details>
          </article>
        );
      })}
    </div>
  );
}
