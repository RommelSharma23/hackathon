import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppHeader } from '@/components/app-header';
import { loadRulebookDetail } from '@/server/flow-design';
import {
  addFieldAction,
  deleteListAction,
  deleteRuleAction,
  discardDraftAction,
  extractRulesAction,
  publishAction,
  removeFieldAction,
  reviewRuleAction,
  saveListAction,
  startDraftAction,
  uploadTemplateAction,
} from './actions';
import { RuleForm } from './rule-form';

export const dynamic = 'force-dynamic';

const LEVEL_TAG = { error: 'blocker', warning: 'warning', info: 'info' } as const;
const STATUS_TAG: Record<string, string> = { published: 'ok', draft: 'warning', retired: '', in_review: 'info' };

export default async function RulebookPage({
  params,
  searchParams,
}: {
  params: Promise<{ rulebookId: string }>;
  searchParams: Promise<{ v?: string; error?: string; notice?: string }>;
}) {
  const { rulebookId } = await params;
  const sp = await searchParams;
  const d = await loadRulebookDetail(rulebookId, sp.v);
  if (!d) notFound();
  const { rulebook, versions, draft, current, rules, lists, template, findings } = d;

  const base = `/flow-design/${rulebookId}`;
  const back = current && sp.v ? `${base}?v=${current.id}` : base;
  const editing = !!current && current.status === 'draft';
  const errors = findings.filter((f) => f.level === 'error');
  const hidden = (extra: Record<string, string> = {}) => (
    <>
      <input type="hidden" name="rulebook_id" value={rulebookId} />
      <input type="hidden" name="back" value={back} />
      {current && <input type="hidden" name="version_id" value={current.id} />}
      {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
    </>
  );

  return (
    <>
      <AppHeader />
      <main className="page space-y-8">
        <nav className="flex gap-4 text-sm">
          <Link href="/flow-design" className="linkish">All rulebooks</Link>
        </nav>

        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="h-page">{rulebook.name}</h1>
            <p className="lede mt-1">{rulebook.clients?.name ?? 'Global base'}</p>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="muted">Versions</span>
              {versions.map((v) => (
                <Link
                  key={v.id}
                  href={`${base}?v=${v.id}`}
                  className={`tag ${STATUS_TAG[v.status] ?? ''}`}
                  style={v.id === current?.id ? { outline: '2px solid var(--key)', outlineOffset: 2 } : undefined}
                >
                  v{v.version} {v.status}
                </Link>
              ))}
            </p>
          </div>
          <div className="flex gap-2">
            {!draft && (
              <form action={startDraftAction}>
                {hidden()}
                <button className="btn btn-primary">Start new draft</button>
              </form>
            )}
            {editing && (
              <>
                <form action={discardDraftAction}>
                  {hidden()}
                  <button className="btn btn-quiet">Discard draft</button>
                </form>
                <form action={publishAction}>
                  {hidden()}
                  <button disabled={errors.length > 0} className="btn btn-go">Publish v{current!.version}</button>
                </form>
              </>
            )}
          </div>
        </header>

        {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
        {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}

        {!editing && current && (
          <p className="notice">
            Viewing v{current.version} ({current.status}), read-only.{' '}
            {draft ? <Link className="linkish" href={base}>Open the draft (v{draft.version})</Link> : 'Start a new draft to change it.'}
          </p>
        )}

        <section className="space-y-3">
          <h2 className="h-sec">Conflict check</h2>
          {findings.length === 0 ? (
            <p className="notice ok">No problems found. Every rule refers to real template fields and none conflict.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {findings.map((f, i) => (
                <li key={i} className="sheet flex flex-wrap items-center gap-2 !py-2">
                  <span className={`tag ${LEVEL_TAG[f.level]}`}>{f.level}</span>
                  {f.ruleCode && <span className="muted text-xs">{f.ruleCode}</span>}
                  <span>{f.message}</span>
                </li>
              ))}
            </ul>
          )}
          {editing && errors.length > 0 && <p className="text-sm" style={{ color: 'var(--magenta)' }}>Publishing is blocked until the errors are fixed.</p>}
        </section>

        <section className="section space-y-3">
          <h2 className="h-sec">Template{template && <span className="muted font-normal"> v{template.version}, {template.status}</span>}</h2>
          {!template ? (
            <p className="muted text-sm">No template is linked to this version.</p>
          ) : (
            <>
              <p className="muted text-sm">File: {template.file_path}</p>
              {editing && (
                <form action={uploadTemplateAction} className="flex flex-wrap items-center gap-2 text-sm">
                  {hidden()}
                  <input type="file" name="file" required />
                  <button className="btn btn-quiet btn-sm">Replace template file</button>
                </form>
              )}
              <table className="tbl">
                <thead>
                  <tr><th>Field</th><th>Type</th><th>Required</th><th>Max length</th><th>Flags</th><th /></tr>
                </thead>
                <tbody>
                  {template.fields.map((f) => (
                    <tr key={f.id}>
                      <td className="font-semibold">{f.field_name}</td>
                      <td>{f.data_type}</td>
                      <td>{f.required ? 'yes' : ''}</td>
                      <td>{f.max_length ?? ''}</td>
                      <td className="text-xs">{[f.is_pii && 'PII', f.is_address && 'address'].filter(Boolean).join(', ')}</td>
                      <td className="text-right">
                        {editing && (
                          <form action={removeFieldAction}>
                            {hidden({ field_id: f.id })}
                            <button className="linkish text-xs">Remove</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {editing && (
                <form action={addFieldAction} className="flex flex-wrap items-end gap-3">
                  {hidden()}
                  <label className="label">Field name<input name="field_name" required className="field" /></label>
                  <label className="label">Type
                    <select name="data_type" className="field">
                      <option>text</option><option>number</option><option>date</option>
                    </select>
                  </label>
                  <label className="label w-24">Max length<input name="max_length" className="field" /></label>
                  <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="required" /> required</label>
                  <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="is_pii" /> PII</label>
                  <label className="flex items-center gap-1 pb-2 text-sm"><input type="checkbox" name="is_address" /> address</label>
                  <button className="btn btn-quiet">Add field</button>
                </form>
              )}
            </>
          )}
        </section>

        <section className="section space-y-3">
          <h2 className="h-sec">Rules <span className="muted font-normal">{rules.length}</span></h2>
          {rules.map((r) => (
            <details key={r.id} className="disclose">
              <summary className="text-sm">
                <span className="muted mr-2 text-xs">{r.rule_code}</span>
                <span className="font-semibold">{r.name}</span>
                <span className="muted ml-3 text-xs">
                  {r.kind === 'mapping' ? `${r.source_column} to ${r.target_field}` : `${r.check_type} on ${r.fields.join(', ') || '–'}`}
                </span>
                {r.kind === 'validation' && <span className={`tag ml-3 ${r.severity}`}>{r.severity}</span>}
                {r.review_status !== 'approved' && <span className="tag warning ml-2">{r.review_status}</span>}
                {r.source_ref && <span className="muted ml-3 text-xs">p.{r.source_page ?? '?'} {r.source_ref}</span>}
              </summary>
              <div className="body space-y-3">
                {editing ? (
                  <>
                    {r.review_status === 'pending' && (
                      <div className="notice warn space-y-2">
                        <p className="font-semibold">Waiting for your review. It does not run until approved.</p>
                        {r.source_quote && (
                          <p>
                            The document says{r.source_page ? ` (page ${r.source_page}${r.source_ref ? `, ${r.source_ref}` : ''})` : ''}: “{r.source_quote}”
                          </p>
                        )}
                        <form action={reviewRuleAction} className="flex gap-2">
                          {hidden({ rule_id: r.id })}
                          <button name="verdict" value="approved" className="btn btn-go btn-sm">Approve</button>
                          <button name="verdict" value="rejected" className="btn btn-danger btn-sm">Reject</button>
                        </form>
                      </div>
                    )}
                    <RuleForm rulebookId={rulebookId} versionId={current!.id} back={back} rule={r} />
                    <form action={deleteRuleAction}>
                      {hidden({ rule_id: r.id })}
                      <button className="linkish text-xs">Delete rule</button>
                    </form>
                  </>
                ) : (
                  <dl className="grid grid-cols-[10rem_1fr] gap-1 text-sm">
                    {r.kind === 'validation' && (<><dt className="muted">Params</dt><dd>{JSON.stringify(r.params)}</dd></>)}
                    {r.message && (<><dt className="muted">Why flagged</dt><dd>{r.message}</dd></>)}
                    {r.source_quote && (<><dt className="muted">Source quote</dt><dd>{r.source_quote}</dd></>)}
                  </dl>
                )}
              </div>
            </details>
          ))}
          {editing && (
            <details className="disclose">
              <summary className="font-semibold">Read rules from a client&apos;s PDF</summary>
              <form action={extractRulesAction} className="body space-y-3 text-sm">
                {hidden()}
                <p className="muted">
                  The PDF is sent to Gemini, which proposes rules with the page and the exact words they came from. They are added as pending, so nothing runs until you approve it.
                  Only requirements the checker can run are kept. Check each quote against the document.
                </p>
                <input type="file" name="file" accept="application/pdf,.pdf" required />
                <div><button className="btn btn-primary">Read the PDF</button></div>
                <p className="muted text-xs">Takes up to a minute or two. Up to 15 MB.</p>
              </form>
            </details>
          )}
          {editing && (
            <details className="disclose">
              <summary className="font-semibold">Add a rule</summary>
              <div className="body"><RuleForm rulebookId={rulebookId} versionId={current!.id} back={back} /></div>
            </details>
          )}
        </section>

        <section className="section space-y-3">
          <h2 className="h-sec">Reference lists</h2>
          {lists.length === 0 && <p className="muted text-sm">None.</p>}
          {lists.map((l) => (
            <details key={l.id} className="disclose">
              <summary className="text-sm"><span className="font-semibold">{l.name}</span> <span className="muted ml-2 text-xs">{Object.keys(l.items).length} items</span></summary>
              <div className="body space-y-3">
                {editing ? (
                  <form action={saveListAction} className="space-y-2">
                    {hidden({ name: l.name })}
                    <textarea name="items" rows={4} defaultValue={JSON.stringify(l.items)} className="field" />
                    <button className="btn btn-dark btn-sm">Save list</button>
                  </form>
                ) : (
                  <pre className="overflow-x-auto text-xs">{JSON.stringify(l.items, null, 1)}</pre>
                )}
                {editing && (
                  <form action={deleteListAction}>
                    {hidden({ name: l.name })}
                    <button className="linkish text-xs">Delete list</button>
                  </form>
                )}
              </div>
            </details>
          ))}
          {editing && (
            <details className="disclose">
              <summary className="font-semibold">Add a list</summary>
              <form action={saveListAction} className="body space-y-3">
                {hidden()}
                <label className="label">Name<input name="name" required placeholder="pin_to_state" className="field" /></label>
                <label className="label">Items (JSON object)<textarea name="items" rows={3} required defaultValue="{}" className="field" /></label>
                <button className="btn btn-dark btn-sm">Add list</button>
              </form>
            </details>
          )}
        </section>
      </main>
    </>
  );
}
