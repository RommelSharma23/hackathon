import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadRulebookDetail } from '@/server/flow-design';
import {
  addFieldAction,
  deleteListAction,
  deleteRuleAction,
  discardDraftAction,
  publishAction,
  removeFieldAction,
  saveListAction,
  startDraftAction,
  uploadTemplateAction,
} from './actions';
import { RuleForm } from './rule-form';

export const dynamic = 'force-dynamic';

const LEVEL_STYLE = {
  error: 'border-red-300 bg-red-50 text-red-900',
  warning: 'border-amber-300 bg-amber-50 text-amber-900',
  info: 'border-sky-300 bg-sky-50 text-sky-900',
} as const;
const STATUS_STYLE: Record<string, string> = {
  published: 'bg-green-100 text-green-800',
  draft: 'bg-amber-100 text-amber-800',
  retired: 'bg-slate-100 text-slate-600',
  in_review: 'bg-sky-100 text-sky-800',
};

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
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <nav className="flex gap-4 text-sm">
        <Link href="/dashboard" className="text-blue-700 underline">← Dashboard</Link>
        <Link href="/flow-design" className="text-blue-700 underline">All rulebooks</Link>
      </nav>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{rulebook.name}</h1>
          <p className="text-sm text-slate-600">{rulebook.clients?.name ?? 'Global base'}</p>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            Versions:
            {versions.map((v) => (
              <Link key={v.id} href={`${base}?v=${v.id}`} className={`rounded px-2 py-0.5 ${STATUS_STYLE[v.status]} ${v.id === current?.id ? 'ring-2 ring-slate-400' : ''}`}>
                v{v.version} {v.status}
              </Link>
            ))}
          </p>
        </div>
        <div className="flex gap-2">
          {!draft && (
            <form action={startDraftAction}>
              {hidden()}
              <button className="rounded bg-blue-600 px-4 py-2 text-sm text-white">Start new draft</button>
            </form>
          )}
          {editing && (
            <>
              <form action={discardDraftAction}>
                {hidden()}
                <button className="rounded border px-4 py-2 text-sm">Discard draft</button>
              </form>
              <form action={publishAction}>
                {hidden()}
                <button disabled={errors.length > 0} className="rounded bg-green-700 px-4 py-2 text-sm text-white disabled:opacity-40">
                  Publish v{current!.version}
                </button>
              </form>
            </>
          )}
        </div>
      </header>

      {sp.error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{sp.error}</p>}
      {sp.notice && <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">{sp.notice}</p>}

      {!editing && current && (
        <p className="rounded border bg-white p-3 text-sm text-slate-600">
          Viewing v{current.version} ({current.status}), read-only.{' '}
          {draft ? <Link className="text-blue-700 underline" href={base}>Open the draft (v{draft.version})</Link> : 'Start a new draft to change it.'}
        </p>
      )}

      <section className="space-y-2 rounded border bg-white p-4">
        <h2 className="font-medium">Conflict check</h2>
        {findings.length === 0 ? (
          <p className="text-sm text-green-700">No problems found. Every rule refers to real template fields and none conflict.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {findings.map((f, i) => (
              <li key={i} className={`rounded border px-3 py-1.5 ${LEVEL_STYLE[f.level]}`}>
                <strong className="uppercase">{f.level}</strong>
                {f.ruleCode && <span className="ml-2 font-mono text-xs">{f.ruleCode}</span>}
                <span className="ml-2">{f.message}</span>
              </li>
            ))}
          </ul>
        )}
        {editing && errors.length > 0 && <p className="text-sm text-red-800">Publishing is blocked until the errors are fixed.</p>}
      </section>

      <section className="space-y-3 rounded border bg-white p-4">
        <h2 className="font-medium">Template{template && ` · v${template.version} (${template.status})`}</h2>
        {!template ? (
          <p className="text-sm text-slate-500">No template is linked to this version.</p>
        ) : (
          <>
            <p className="text-sm text-slate-600">File: <span className="font-mono text-xs">{template.file_path}</span></p>
            {editing && (
              <form action={uploadTemplateAction} className="flex flex-wrap items-center gap-2 text-sm">
                {hidden()}
                <input type="file" name="file" required />
                <button className="rounded border px-3 py-1">Replace template file</button>
              </form>
            )}
            <table className="w-full text-left text-sm">
              <thead className="border-b text-slate-600">
                <tr>
                  <th className="p-2">Field</th><th className="p-2">Type</th><th className="p-2">Required</th>
                  <th className="p-2">Max length</th><th className="p-2">Flags</th><th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {template.fields.map((f) => (
                  <tr key={f.id} className="border-b last:border-0">
                    <td className="p-2 font-mono">{f.field_name}</td>
                    <td className="p-2">{f.data_type}</td>
                    <td className="p-2">{f.required ? 'yes' : ''}</td>
                    <td className="p-2">{f.max_length ?? ''}</td>
                    <td className="p-2 text-xs">{[f.is_pii && 'PII', f.is_address && 'address'].filter(Boolean).join(', ')}</td>
                    <td className="p-2 text-right">
                      {editing && (
                        <form action={removeFieldAction}>
                          {hidden({ field_id: f.id })}
                          <button className="text-xs text-red-700 underline">Remove</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {editing && (
              <form action={addFieldAction} className="flex flex-wrap items-end gap-2 text-xs text-slate-600">
                {hidden()}
                <label>Field name<input name="field_name" required className="block rounded border px-2 py-1 text-sm" /></label>
                <label>Type
                  <select name="data_type" className="block rounded border px-2 py-1 text-sm">
                    <option>text</option><option>number</option><option>date</option>
                  </select>
                </label>
                <label>Max length<input name="max_length" className="block w-20 rounded border px-2 py-1 text-sm" /></label>
                <label className="flex items-center gap-1"><input type="checkbox" name="required" /> required</label>
                <label className="flex items-center gap-1"><input type="checkbox" name="is_pii" /> PII</label>
                <label className="flex items-center gap-1"><input type="checkbox" name="is_address" /> address</label>
                <button className="rounded border px-3 py-1 text-sm">Add field</button>
              </form>
            )}
          </>
        )}
      </section>

      <section className="space-y-3 rounded border bg-white p-4">
        <h2 className="font-medium">Rules ({rules.length})</h2>
        {rules.map((r) => (
          <details key={r.id} className="rounded border">
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-2 text-sm">
              <span className="font-mono text-xs">{r.rule_code}</span>
              <span>{r.name}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{r.kind === 'mapping' ? `${r.source_column} → ${r.target_field}` : `${r.check_type} on ${r.fields.join(', ') || '–'}`}</span>
              {r.kind === 'validation' && <span className="text-xs text-slate-500">{r.severity}</span>}
              {r.review_status !== 'approved' && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">{r.review_status}</span>}
              {r.source_ref && <span className="text-xs text-slate-500">p.{r.source_page ?? '?'} {r.source_ref}</span>}
            </summary>
            <div className="space-y-3 border-t p-3">
              {editing ? (
                <>
                  <RuleForm rulebookId={rulebookId} versionId={current!.id} back={back} rule={r} />
                  <form action={deleteRuleAction}>
                    {hidden({ rule_id: r.id })}
                    <button className="text-xs text-red-700 underline">Delete rule</button>
                  </form>
                </>
              ) : (
                <dl className="grid grid-cols-[10rem_1fr] gap-1 text-xs">
                  {r.kind === 'validation' && (<><dt className="text-slate-500">Params</dt><dd className="font-mono">{JSON.stringify(r.params)}</dd></>)}
                  {r.message && (<><dt className="text-slate-500">Why flagged</dt><dd>{r.message}</dd></>)}
                  {r.source_quote && (<><dt className="text-slate-500">Source quote</dt><dd>{r.source_quote}</dd></>)}
                </dl>
              )}
            </div>
          </details>
        ))}
        {editing && (
          <details className="rounded border border-dashed">
            <summary className="cursor-pointer p-2 text-sm font-medium">+ Add a rule</summary>
            <div className="border-t p-3"><RuleForm rulebookId={rulebookId} versionId={current!.id} back={back} /></div>
          </details>
        )}
      </section>

      <section className="space-y-3 rounded border bg-white p-4">
        <h2 className="font-medium">Reference lists</h2>
        {lists.length === 0 && <p className="text-sm text-slate-500">None.</p>}
        {lists.map((l) => (
          <details key={l.id} className="rounded border">
            <summary className="cursor-pointer p-2 text-sm"><span className="font-mono">{l.name}</span> <span className="text-xs text-slate-500">{Object.keys(l.items).length} items</span></summary>
            <div className="space-y-2 border-t p-3">
              {editing ? (
                <form action={saveListAction} className="space-y-2">
                  {hidden({ name: l.name })}
                  <textarea name="items" rows={4} defaultValue={JSON.stringify(l.items)} className="w-full rounded border px-2 py-1 font-mono text-xs" />
                  <button className="rounded bg-slate-800 px-3 py-1 text-sm text-white">Save list</button>
                </form>
              ) : (
                <pre className="overflow-x-auto text-xs">{JSON.stringify(l.items, null, 1)}</pre>
              )}
              {editing && (
                <form action={deleteListAction}>
                  {hidden({ name: l.name })}
                  <button className="text-xs text-red-700 underline">Delete list</button>
                </form>
              )}
            </div>
          </details>
        ))}
        {editing && (
          <details className="rounded border border-dashed">
            <summary className="cursor-pointer p-2 text-sm font-medium">+ Add a list</summary>
            <form action={saveListAction} className="space-y-2 border-t p-3 text-xs text-slate-600">
              {hidden()}
              <label className="block">Name<input name="name" required placeholder="pin_to_state" className="block w-full rounded border px-2 py-1 text-sm" /></label>
              <label className="block">Items (JSON object)<textarea name="items" rows={3} required defaultValue="{}" className="block w-full rounded border px-2 py-1 font-mono text-xs" /></label>
              <button className="rounded bg-slate-800 px-3 py-1 text-sm text-white">Add list</button>
            </form>
          </details>
        )}
      </section>
    </main>
  );
}
