import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppHeader } from '@/components/app-header';
import { loadDraft } from '@/server/extract-pdf';
import { createJobFromExtractionAction, saveExtractionAction } from './actions';

export const dynamic = 'force-dynamic';

/**
 * Review what the AI read out of the PDFs before it becomes a job. Every cell can be edited; cells the AI
 * was unsure of are outlined in yellow, blank cells the template requires in magenta.
 */
export default async function ExtractionReview({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const draft = await loadDraft(id);
  if (!draft) notFound();

  const done = !!draft.jobId;
  const required = new Set(draft.requiredColumns);
  const unsureCount = draft.rows.reduce((n, r) => n + r.unsure.length, 0);
  const blankRequired = draft.rows.reduce((n, r) => n + draft.requiredColumns.filter((c) => !r.values[c]).length, 0);
  const notes = [...new Set(draft.rows.map((r) => r.note).filter((n): n is string => !!n))];
  const pdfCount = draft.counts.length;

  return (
    <>
      <AppHeader />
      <main className="page space-y-6">
        <nav className="text-sm"><Link href="/dashboard" className="linkish">Dashboard</Link></nav>
        <header>
          <h1 className="h-page">Review rows read from PDF</h1>
          <p className="lede mt-1">
            {draft.clientName ? `${draft.clientName}: ` : ''}{draft.templateName}. {draft.rows.length} row{draft.rows.length === 1 ? '' : 's'} from {pdfCount} PDF{pdfCount === 1 ? '' : 's'}.
            Check the values against the PDFs, fix anything misread, then make a job. It is checked like any uploaded file.
          </p>
        </header>

        {sp.error && <p role="alert" className="notice error">{sp.error}</p>}
        {sp.notice && <p role="status" className="notice ok">{sp.notice}</p>}
        {done && (
          <p className="notice ok">
            A job has been made from these rows. <Link className="linkish" href={`/jobs/${draft.jobId}/summary`}>Open the job</Link>.
          </p>
        )}

        <section className="sheet space-y-2 text-sm">
          <h2 className="h-sec">What was read</h2>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {draft.counts.map((c) => (
              <li key={c.source}>
                <span className="font-medium">{c.source}</span>: {c.rows} row{c.rows === 1 ? '' : 's'}
              </li>
            ))}
          </ul>
          {draft.failures.length > 0 && (
            <div className="notice error">
              {draft.failures.length} PDF{draft.failures.length === 1 ? '' : 's'} gave no rows:
              <ul className="mt-1 list-disc pl-5">
                {draft.failures.map((f) => <li key={f.source}><strong>{f.source}</strong>: {f.reason}</li>)}
              </ul>
            </div>
          )}
          {notes.map((n) => <p key={n} className="notice warn">{n}</p>)}
          <p className="muted text-xs">
            {unsureCount > 0 ? `${unsureCount} value${unsureCount === 1 ? '' : 's'} the AI was unsure of (yellow). ` : 'The AI was sure of every value it read. '}
            {blankRequired > 0 ? `${blankRequired} required value${blankRequired === 1 ? ' is' : 's are'} blank (magenta). ` : ''}
            The PDFs were sent to the AI provider to be read.
          </p>
        </section>

        <form className="space-y-4">
          <input type="hidden" name="extraction_id" value={id} />
          <div className="sheet !p-0 overflow-x-auto">
            <table className="tbl extract-tbl">
              <thead>
                <tr>
                  <th>#</th>
                  <th>From</th>
                  {draft.columns.map((c) => <th key={c}>{c}{required.has(c) ? ' *' : ''}</th>)}
                  <th>Remove</th>
                </tr>
              </thead>
              <tbody>
                {draft.rows.map((row, r) => (
                  <tr key={r} className={row.note ? 'extract-noted' : undefined}>
                    <td className="muted">{r + 1}</td>
                    <td className="muted whitespace-nowrap text-xs" title={row.note}>
                      {row.source}{row.page ? `, p.${row.page}` : ''}
                    </td>
                    {draft.columns.map((c, ci) => {
                      const v = row.values[c] ?? '';
                      const state = row.unsure.includes(c) ? 'unsure' : required.has(c) && !v ? 'blank' : undefined;
                      return (
                        <td key={c}>
                          <input
                            name={`c_${r}_${ci}`}
                            defaultValue={v}
                            disabled={done}
                            data-state={state}
                            aria-label={`Row ${r + 1}, ${c}`}
                            title={state === 'unsure' ? 'The AI was unsure of this value' : state === 'blank' ? 'Required, but blank' : undefined}
                            className="extract-cell"
                            size={Math.min(Math.max(v.length, c.length, 6), 28)}
                          />
                        </td>
                      );
                    })}
                    <td className="text-center"><input type="checkbox" name={`rm_${r}`} disabled={done} aria-label={`Remove row ${r + 1}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!done && (
            <div className="flex flex-wrap items-center gap-3">
              <button formAction={createJobFromExtractionAction} className="btn btn-primary">Create job</button>
              <button formAction={saveExtractionAction} className="btn btn-quiet">Save changes</button>
              <a href={`/extract/${id}/csv`} className="linkish text-sm">Download CSV</a>
              <span className="muted text-xs">Download gives the saved rows: save first if you changed anything.</span>
            </div>
          )}
          {done && <a href={`/extract/${id}/csv`} className="linkish text-sm">Download CSV</a>}
        </form>
      </main>
    </>
  );
}
