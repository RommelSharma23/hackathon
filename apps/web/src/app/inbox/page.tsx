import Link from 'next/link';
import { AppHeader } from '@/components/app-header';
import { fmtDateTime, statusTone } from '@/lib/format';
import { listRecentImports } from '@/server/inbox';

export const dynamic = 'force-dynamic';

export default async function Inbox() {
  const imports = await listRecentImports();

  return (
    <>
      <AppHeader />
      <main className="page space-y-6">
        <header>
          <h1 className="h-page">Inbox</h1>
          <p className="lede mt-1">
            Files that arrived automatically and became jobs. Each one is checked against the template it was sent to, exactly like an upload.
          </p>
        </header>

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
                  <th>Template</th>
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
                    <td>
                      {j.template_versions?.templates?.name ? (
                        j.rulebook_versions?.rulebook_id ? (
                          <Link href={`/flow-design/${j.rulebook_versions.rulebook_id}`}>{j.template_versions.templates.name}</Link>
                        ) : j.template_versions.templates.name
                      ) : '–'}
                      {j.template_versions && <span className="muted ml-1 text-xs">v{j.template_versions.version}</span>}
                    </td>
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
