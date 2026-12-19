import Link from 'next/link';
import { AppHeader } from '@/components/app-header';
import { listRulebooks } from '@/server/flow-design';

export const dynamic = 'force-dynamic';

export default async function FlowDesign() {
  const rulebooks = await listRulebooks();
  return (
    <>
      <AppHeader />
      <main className="page space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="h-page">Template Configuration</h1>
            <p className="lede mt-1">Set up the template and rules for each client once. Every job runs against one fixed, published version.</p>
          </div>
          <Link href="/flow-design/new" className="btn btn-primary">New template</Link>
        </header>
        {rulebooks.length === 0 ? (
          <p className="muted">No rulebooks yet.</p>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Rulebook</th>
                <th>Client</th>
                <th>Published</th>
                <th>Draft</th>
              </tr>
            </thead>
            <tbody>
              {rulebooks.map((r) => (
                <tr key={r.id}>
                  <td><Link className="linkish" href={`/flow-design/${r.id}`}>{r.name}</Link></td>
                  <td>{r.clients?.name ?? 'Global base'}</td>
                  <td>{r.published ? `v${r.published.version}` : '–'}</td>
                  <td>{r.draft ? <span className="tag warning">v{r.draft.version} in progress</span> : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </main>
    </>
  );
}
