import { rowsToCsv } from '@mailqa/job-logic';
import { loadDraft } from '@/server/extract-pdf';

/** The saved rows of a PDF extraction as a CSV file, in the template's columns and delimiter. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const draft = await loadDraft(id);
  if (!draft) return new Response('Not found', { status: 404 });
  const csv = rowsToCsv(draft.rows.map((r) => r.values), draft.columns, draft.delimiter);
  const base = draft.templateName.replace(/[^A-Za-z0-9._]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'extracted';
  const name = `${base}-from-pdf.csv`;
  return new Response(csv, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' },
  });
}
