import Link from 'next/link';
import { AppHeader } from '@/components/app-header';
import { fmtDateTime, statusTone } from '@/lib/format';
import { listRulebooks } from '@/server/flow-design';
import { listRecentImports } from '@/server/inbox';

export const dynamic = 'force-dynamic';

export default async function Inbox() {
  const [imports, rulebooks] = await Promise.all([listRecentImports(), listRulebooks()]);
  const on = !!process.env.INBOX_UPLOAD_SECRET;

  return (
    <>
      <AppHeader />
      <main className="page space-y-6">
        <header>
          <h1 className="h-page">Inbox</h1>
          <p className="lede mt-1">
            CSV files that arrive automatically, for example from a Google Drive folder, become jobs here. Each one is checked against the template it was sent to, exactly like an upload.
          </p>
        </header>

        <section className="sheet space-y-2">
          <h2 className="h-sec">How files arrive</h2>
          {on ? (
            <p className="muted">
              A script or flow sends each new CSV to <code>POST /api/inbox/upload?rulebook_id=&lt;template id&gt;&amp;name=&lt;file&gt;.csv</code> with the header{' '}
              <code>Authorization: Bearer &lt;INBOX_UPLOAD_SECRET&gt;</code> and the CSV as the body.
            </p>
          ) : (
            <p className="notice warn">Automatic intake is off. Set <code>INBOX_UPLOAD_SECRET</code> in .env and restart the app.</p>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="h-sec">Template ids</h2>
          <p className="muted">Use the id of the template a folder is for as <code>rulebook_id</code>. Only templates with a published rulebook accept files.</p>
          <table className="tbl">
            <thead>
              <tr>
                <th>Client</th>
                <th>Template</th>
                <th>Published</th>
                <th>Id</th>
              </tr>
            </thead>
            <tbody>
              {rulebooks.filter((r) => r.client_id).map((r) => (
                <tr key={r.id}>
                  <td>{r.clients?.name}</td>
                  <td>{r.name}</td>
                  <td>{r.published ? `v${r.published.version}` : <span className="tag warning">Not published</span>}</td>
                  <td><code>{r.id}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="space-y-3">
          <h2 className="h-sec">Recent automatic imports</h2>
          {imports.length === 0 ? (
            <p className="muted">Nothing has arrived yet.</p>
          ) : (
            <table className="tbl">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Client</th>
                  <th>Received</th>
                  <th className="num">Rows</th>
                  <th className="num">Flagged</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {imports.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <Link href={`/jobs/${j.id}/summary`}>{j.name}</Link>
                      {j.duplicate_of_job_id && <span className="tag warning ml-2">Re-upload</span>}
                    </td>
                    <td>{j.clients?.name}</td>
                    <td>{fmtDateTime(j.created_at)}</td>
                    <td className="num">{j.record_count ?? '–'}</td>
                    <td className="num">{j.flagged_count ?? '–'}</td>
                    <td><span className={`tag ${statusTone(j.status)}`}>{j.status.replace('_', ' ')}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </main>
    </>
  );
}
