import Link from 'next/link';
import { listRulebooks } from '@/server/flow-design';

export const dynamic = 'force-dynamic';

export default async function FlowDesign() {
  const rulebooks = await listRulebooks();
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <Link href="/dashboard" className="text-sm text-blue-700 underline">← Dashboard</Link>
      <header>
        <h1 className="text-2xl font-semibold">Flow design</h1>
        <p className="text-sm text-slate-600">
          Set up the template and rules for each client once. Every job runs against one fixed, published version.
        </p>
      </header>
      {rulebooks.length === 0 ? (
        <p className="text-sm text-slate-500">No rulebooks yet.</p>
      ) : (
        <table className="w-full rounded border bg-white text-left text-sm">
          <thead className="border-b bg-slate-100 text-slate-600">
            <tr>
              <th className="p-2">Rulebook</th>
              <th className="p-2">Client</th>
              <th className="p-2">Published</th>
              <th className="p-2">Draft</th>
            </tr>
          </thead>
          <tbody>
            {rulebooks.map((r) => (
              <tr key={r.id} className="border-b last:border-0">
                <td className="p-2">
                  <Link className="text-blue-700 underline" href={`/flow-design/${r.id}`}>{r.name}</Link>
                </td>
                <td className="p-2">{r.clients?.name ?? 'Global base'}</td>
                <td className="p-2">{r.published ? `v${r.published.version}` : '–'}</td>
                <td className="p-2">{r.draft ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">v{r.draft.version} in progress</span> : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
