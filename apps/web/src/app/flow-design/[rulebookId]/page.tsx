import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppHeader } from '@/components/app-header';
import { loadRulebookDetail } from '@/server/flow-design';
import { readAutoApproval } from '@/server/auto-approval-config';
import { readAutomation } from '@/server/automation-settings';
import { AutomationFields } from '@/components/automation-fields';
import { FREQUENCIES, INCOMING_SOURCES, labelOf, OUTGOING_DESTINATIONS, OUTGOING_TRIGGERS } from '@/lib/automation-options';
import { modelLabel, pdfModelsOffered, readPdfSettings, readTemplateColumns } from '@/server/pdf-settings';
import { testRulebookVersion } from '@/server/rule-score';
import {
  addFieldAction,
  deleteListAction,
  deleteRuleAction,
  discardDraftAction,
  extractRulesAction,
  publishAction,
  removeFieldAction,
  reviewRuleAction,
  saveAutoApprovalAction,
  saveAutomationAction,
  savePdfSettingsAction,
  saveListAction,
  startDraftAction,
  textRulesAction,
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
  searchParams: Promise<{ v?: string; test?: string; error?: string; notice?: string }>;
}) {
  const { rulebookId } = await params;
  const sp = await searchParams;
  const d = await loadRulebookDetail(rulebookId, sp.v);
  if (!d) notFound();
  const { rulebook, versions, draft, current, rules, lists, template, findings } = d;

  const base = `/flow-design/${rulebookId}`;
  const back = current && sp.v ? `${base}?v=${current.id}` : base;

  // Dry run, only when asked: re-checks past jobs' raw rows, writes nothing.
  let test: Awaited<ReturnType<typeof testRulebookVersion>> = null;
  let testError: string | null = null;
  if (sp.test && current) {
    try {
      test = await testRulebookVersion(rulebookId, current.id);
    } catch (e) {
      testError = e instanceof Error ? e.message : 'The test could not run.';
    }
  }
  const auto = current ? await readAutoApproval(current.id) : null;
  const pdf = current ? await readPdfSettings(current.id) : null;
  const automation = current ? await readAutomation(current.id) : null;
  // The template's columns, to label; only needed when the draft is open for editing.
  let pdfColumns: Awaited<ReturnType<typeof readTemplateColumns>> | null = null;
  if (current?.status === 'draft' && current.template_version_id && pdf?.available) {
    try {
      pdfColumns = await readTemplateColumns(current.template_version_id);
    } catch {
      pdfColumns = null;
    }
  }
  const models = pdfModelsOffered();
  const testHref =`${base}?${current && sp.v ? `v=${current.id}&` : ''}test=1`;
  const published = test?.published ?? null;
  const publishedByCode = new Map((published?.rules ?? []).map((r) => [r.ruleCode, r]));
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
          <h2 className="h-sec">Auto-approval</h2>
          {auto && !auto.available ? (
            <p className="notice warn">
              This needs a one-time database update. Run <code>supabase/migrations/20261218000200_auto_approval_config.sql</code> in the Supabase SQL editor, then reload.
            </p>
          ) : editing && auto ? (
            <form action={saveAutoApprovalAction} className="space-y-3 text-sm">
              {hidden()}
              <label className="flex items-start gap-2">
                <input type="checkbox" name="auto_approve" defaultChecked={auto.config.enabled} className="mt-1" />
                <span>Run a file all the way to release and close-out automatically, with no person, when enough of its rows are clean. It stops at Preview for a person if values would print badly.</span>
              </label>
              <label className="label max-w-xs">
                Clean rows needed (%)
                <input name="auto_approve_pct" inputMode="decimal" defaultValue={auto.config.minCleanPct} className="field" />
              </label>
              <button className="btn btn-dark btn-sm">Save</button>
            </form>
          ) : (
            <p className="text-sm">
              {auto?.config.enabled
                ? <>On. A file is approved automatically when <b>{auto.config.minCleanPct}%</b> or more of its rows are clean.</>
                : 'Off. Every file waits for a person to decide and approve it.'}
            </p>
          )}
          <p className="muted text-xs">
            Never applies to a file with a problem that blocks the whole job, a re-upload, or one that would mail a row with a blocker or sensitive-data issue.
          </p>
        </section>

        <section className="section space-y-3">
          <h2 className="h-sec">Reading from PDF</h2>
          {pdf && !pdf.available ? (
            <p className="notice warn">
              This needs a one-time database update. Run <code>supabase/migrations/20261220000100_pdf_extraction.sql</code> in the Supabase SQL editor, then reload.
            </p>
          ) : editing && pdf ? (
            <form action={savePdfSettingsAction} className="space-y-4 text-sm">
              {hidden()}
              <label className="flex items-start gap-2">
                <input type="checkbox" name="pdf_enabled" defaultChecked={pdf.settings.enabled} className="mt-1" />
                <span>
                  Allow PDFs for this template. Its PDFs are then read by the AI into the columns below, for a person to review before a job is made.
                  Each PDF is sent to the AI provider: switch this on only where the client has agreed.
                </span>
              </label>

              {pdfColumns ? (
                <div className="space-y-1">
                  <p className="font-medium">Label on the PDF <span className="muted font-normal">(optional: how each value is labelled on this client&apos;s PDFs, if it isn&apos;t obvious)</span></p>
                  <table className="tbl max-w-2xl">
                    <thead><tr><th>Column</th><th>Labelled on the PDF as</th></tr></thead>
                    <tbody>
                      {pdfColumns.columns.map((c, i) => (
                        <tr key={c}>
                          <td className="font-mono text-xs">{c}</td>
                          <td>
                            <input
                              name={`pdf_label_${i}`}
                              defaultValue={pdf.settings.labels[c] ?? ''}
                              maxLength={80}
                              placeholder={pdfColumns!.examples[c] ? `e.g. the label next to “${pdfColumns!.examples[c]}”` : ''}
                              className="field !py-1"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted">Upload a template CSV to this draft to label its columns.</p>
              )}

              <label className="label max-w-2xl">
                Extra instructions <span>(optional, up to 1,000 characters)</span>
                <textarea
                  name="pdf_instructions"
                  rows={3}
                  maxLength={1000}
                  defaultValue={pdf.settings.instructions}
                  placeholder="e.g. Ignore the summary page at the end. Amounts are in the right-hand column."
                  className="field"
                />
              </label>

              <label className="label max-w-md">
                AI model for this template&apos;s PDFs
                <select name="pdf_model" defaultValue={models.some((m) => m.id === pdf.settings.model) ? pdf.settings.model : ''} className="field">
                  {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </label>
              {models.length === 1 && <p className="muted text-xs">Choosing a model needs LLM_PROVIDER=anthropic.</p>}

              <button className="btn btn-dark btn-sm">Save</button>
            </form>
          ) : (
            <p className="text-sm">
              {pdf?.settings.enabled ? (
                <>
                  On.{' '}
                  {[
                    `${Object.keys(pdf.settings.labels).length} column label${Object.keys(pdf.settings.labels).length === 1 ? '' : 's'}`,
                    pdf.settings.instructions ? 'extra instructions' : 'no extra instructions',
                    `model: ${pdf.settings.model ? modelLabel(pdf.settings.model) : 'app default'}`,
                  ].join(', ')}
                  .
                </>
              ) : (
                "Off. PDFs can't be uploaded for this template."
              )}
            </p>
          )}
          <p className="muted text-xs">
            Like every setting here, a change is made in a draft and applies once it is published.
          </p>
        </section>

        <section className="section space-y-3">
          <h2 className="h-sec">Automation</h2>
          {editing && automation ? (
            <form action={saveAutomationAction} className="max-w-3xl space-y-4">
              {hidden()}
              <AutomationFields value={automation.settings} />
              <button className="btn btn-dark btn-sm">Save</button>
            </form>
          ) : automation ? (
            <dl className="grid max-w-3xl gap-x-6 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="muted">Incoming files</dt>
              <dd>
                {labelOf(INCOMING_SOURCES, automation.settings.incoming.source)}
                {automation.settings.incoming.source !== 'manual' && (
                  <>
                    {automation.settings.incoming.location && <>, from <code>{automation.settings.incoming.location}</code></>}
                    {automation.settings.incoming.pattern && <>, matching <code>{automation.settings.incoming.pattern}</code></>}
                    , checked every {labelOf(FREQUENCIES, automation.settings.incoming.frequency).toLowerCase()}
                    {automation.settings.incoming.archive && ', then archived'}
                  </>
                )}
              </dd>
              <dt className="muted">Outgoing files</dt>
              <dd>
                {labelOf(OUTGOING_DESTINATIONS, automation.settings.outgoing.destination)}, {labelOf(OUTGOING_TRIGGERS, automation.settings.outgoing.trigger).toLowerCase()}
                {automation.settings.outgoing.location && <>, to <code>{automation.settings.outgoing.location}</code></>}
                {automation.settings.outgoing.filename && <>, named <code>{automation.settings.outgoing.filename}</code></>}
                {automation.settings.outgoing.includeExceptions && ', with the exceptions report'}
                {automation.settings.outgoing.notify && <>; notify {automation.settings.outgoing.notify}</>}
              </dd>
            </dl>
          ) : null}
          <p className="muted text-xs">How the client&apos;s files arrive and where the finished files are sent. Changed in a draft, applies once published.</p>
        </section>

        <section className="section space-y-3">
          <h2 className="h-sec">Rule score</h2>
          <p className="muted text-sm">
            Re-checks the original rows of the last few jobs on this rulebook with v{current?.version ?? '?'} and shows what share of rows pass each rule.
            Nothing is saved and no job changes.
          </p>
          {!test && !testError && <Link href={testHref} className="btn btn-quiet btn-sm">Test rules on past jobs</Link>}
          {testError && <p role="alert" className="notice error">{testError}</p>}
          {test && test.totalRows === 0 && <p className="notice">No past jobs with records yet, so there is nothing to test against.</p>}
          {test && test.totalRows > 0 && (
            <div className="space-y-3">
              <p className="text-sm">
                Tested on <b>{test.totalRows}</b> rows from {test.jobs.length} job{test.jobs.length === 1 ? '' : 's'}:{' '}
                <span className="muted">{test.jobs.map((j) => `${j.name} (${j.rows})`).join(', ')}</span>
              </p>
              <div className="flex flex-wrap gap-6 text-sm">
                <p>Rows with no issue: <b>{test.tested.cleanPct}%</b>{published && <span className="muted"> (v{published.version}: {published.cleanPct}%)</span>}</p>
                <p>Rows with no blocker: <b>{test.tested.noBlockerPct}%</b>{published && <span className="muted"> (v{published.version}: {published.noBlockerPct}%)</span>}</p>
              </div>
              {test.tested.missingColumns.length > 0 && (
                <p className="notice warn">
                  These mapped columns were missing from at least one tested file: {test.tested.missingColumns.join(', ')}.
                </p>
              )}
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Rule</th><th>Severity</th><th>Rows flagged</th><th>Rows passing</th>
                    {published && <th>v{published.version} passing</th>}
                  </tr>
                </thead>
                <tbody>
                  {test.tested.rules.map((r) => {
                    const old = publishedByCode.get(r.ruleCode);
                    return (
                      <tr key={r.ruleCode}>
                        <td><span className="muted mr-2 text-xs">{r.ruleCode}</span>{r.name}</td>
                        <td><span className={`tag ${r.severity}`}>{r.severity}</span></td>
                        <td>{r.failing}</td>
                        <td className="font-semibold">{r.passPct}%</td>
                        {published && <td className="muted">{old ? `${old.passPct}%` : 'new rule'}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {test.tested.rules.length === 0 && <p className="muted text-sm">This version has no approved validation rules to score.</p>}
            </div>
          )}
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
              <summary className="font-semibold">Write rules in plain English</summary>
              <form action={textRulesAction} className="body space-y-3 text-sm">
                {hidden()}
                <p className="muted">
                  Type one requirement per line and Gemini turns them into rules using the template&apos;s field names. Your text and the field names are sent to Google, nothing else.
                  Each rule is checked the same way as at publish, so one that refers to a field the template does not have is left out and listed.
                </p>
                <textarea
                  name="text"
                  rows={6}
                  required
                  className="field"
                  placeholder={'PIN must be exactly 6 digits\nState must be one of DL, MH, KA, TN, WB\nPremium must be between 1 and 500000\nCustomer name must not be NULL'}
                />
                <label className="flex items-start gap-2">
                  <input type="checkbox" name="approve_now" className="mt-1" />
                  <span>Approve them straight away. Left unticked, they wait as pending until you approve each one.</span>
                </label>
                <div><button className="btn btn-primary">Turn into rules</button></div>
                <p className="muted text-xs">Takes a few seconds. Up to 6,000 characters. Always read the result: the AI can misread a sentence.</p>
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
