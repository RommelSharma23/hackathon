import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JobNav } from '@/components/job-nav';
import { db, fetchAll, must } from '@/server/supabase';

export const dynamic = 'force-dynamic';

interface IssueRow {
  id: number;
  record_id: number | null;
  rule_id: string | null;
  field: string | null;
  severity: 'blocker' | 'warning' | 'info';
  message: string;
  records: { row_number: number } | null;
  rules: { rule_code: string; name: string } | null;
}

const SEV_STYLE = {
  blocker: 'bg-red-100 text-red-800',
  warning: 'bg-amber-100 text-amber-800',
  info: 'bg-sky-100 text-sky-800',
} as const;

export default async function Summary({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = db();
  const job = (
    await sb
      .from('jobs')
      .select('id, name, status, record_count, flagged_count, health_score, duplicate_of_job_id, clients(name)')
      .eq('id', id)
      .maybeSingle()
  ).data as {
    id: string;
    name: string;
    status: string;
    record_count: number | null;
    flagged_count: number | null;
    health_score: number | null;
    duplicate_of_job_id: string | null;
    clients: { name: string } | null;
  } | null;
  if (!job) notFound();

  const issues = await fetchAll<IssueRow>((from, to) =>
    sb
      .from('issues')
      .select('id, record_id, rule_id, field, severity, message, records(row_number), rules(rule_code, name)')
      .eq('job_id', id)
      .order('id')
      .range(from, to) as unknown as PromiseLike<{ data: IssueRow[] | null; error: { message: string } | null }>,
  );
  const profiles = must(
    await sb.from('column_profiles').select('column_name, fill_rate, distinct_count, top_patterns').eq('job_id', id).order('column_name'),
  ) as { column_name: string; fill_rate: number; distinct_count: number; top_patterns: { pattern: string; count: number }[] }[];

  const bySeverity = { blocker: 0, warning: 0, info: 0 };
  const byRule = new Map<string, { label: string; count: number }>();
  for (const i of issues) {
    bySeverity[i.severity]++;
    const key = i.rules?.rule_code ?? 'FILE';
    const cur = byRule.get(key) ?? { label: i.rules ? `${i.rules.rule_code} · ${i.rules.name}` : 'File-level issue', count: 0 };
    cur.count++;
    byRule.set(key, cur);
  }
  const pareto = [...byRule.values()].sort((a, b) => b.count - a.count);
  const maxCount = pareto[0]?.count ?? 1;
  const score = job.health_score ?? 0;
  const scoreColor = score >= 90 ? 'text-green-700' : score >= 70 ? 'text-amber-700' : 'text-red-700';

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <JobNav jobId={id} current="summary" status={job.status} />
      <header>
        <h1 className="text-2xl font-semibold">{job.name}</h1>
        <p className="text-sm text-slate-600">
          {job.clients?.name} · status: {job.status}
        </p>
      </header>

      {job.duplicate_of_job_id && (
        <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          This file is identical to one already processed for this client.{' '}
          <Link className="underline" href={`/jobs/${job.duplicate_of_job_id}/summary`}>
            View the earlier job
          </Link>{' '}
          before releasing, so the same mail isn't sent twice.
        </p>
      )}

      <Link href={`/jobs/${id}/resolve`} className="inline-block rounded bg-blue-600 px-4 py-2 text-sm text-white">
        Resolve flagged records →
      </Link>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Health score" value={<span className={scoreColor}>{job.health_score ?? '–'}</span>} />
        <Stat label="Records" value={job.record_count ?? '–'} />
        <Stat label="Flagged records" value={job.flagged_count ?? '–'} />
        <Stat label="Blockers" value={bySeverity.blocker} />
        <Stat label="Warnings" value={bySeverity.warning} />
      </section>

      <section className="rounded border bg-white p-4">
        <h2 className="mb-3 font-medium">Errors by rule</h2>
        {pareto.length === 0 ? (
          <p className="text-sm text-green-700">No issues found.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {pareto.map((p) => (
              <li key={p.label} className="flex items-center gap-3">
                <span className="w-64 shrink-0 truncate">{p.label}</span>
                <span className="h-4 rounded bg-blue-500" style={{ width: `${(p.count / maxCount) * 60}%` }} />
                <span>{p.count}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded border bg-white p-4">
        <h2 className="mb-3 font-medium">Issues {issues.length > 100 && <span className="text-sm font-normal text-slate-500">(first 100 of {issues.length})</span>}</h2>
        {issues.length === 0 ? null : (
          <table className="w-full text-left text-sm">
            <thead className="border-b text-slate-600">
              <tr>
                <th className="p-2">Row</th>
                <th className="p-2">Field</th>
                <th className="p-2">Severity</th>
                <th className="p-2">Rule</th>
                <th className="p-2">Why flagged</th>
              </tr>
            </thead>
            <tbody>
              {issues.slice(0, 100).map((i) => (
                <tr key={i.id} className="border-b last:border-0">
                  <td className="p-2">{i.records?.row_number ?? 'file'}</td>
                  <td className="p-2">{i.field ?? '–'}</td>
                  <td className="p-2">
                    <span className={`rounded px-1.5 py-0.5 text-xs ${SEV_STYLE[i.severity]}`}>{i.severity}</span>
                  </td>
                  <td className="p-2">{i.rules?.rule_code ?? '–'}</td>
                  <td className="p-2">{i.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="rounded border bg-white p-4">
        <h2 className="mb-3 font-medium">Column profile</h2>
        <table className="w-full text-left text-sm">
          <thead className="border-b text-slate-600">
            <tr>
              <th className="p-2">Column</th>
              <th className="p-2 text-right">Filled %</th>
              <th className="p-2 text-right">Distinct</th>
              <th className="p-2">Common patterns</th>
            </tr>
          </thead>
          <tbody>
            {profiles.map((p) => (
              <tr key={p.column_name} className="border-b last:border-0">
                <td className="p-2">{p.column_name}</td>
                <td className="p-2 text-right">{p.fill_rate}</td>
                <td className="p-2 text-right">{p.distinct_count}</td>
                <td className="p-2 font-mono text-xs">{p.top_patterns.map((t) => `${t.pattern} (${t.count})`).join('  ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded border bg-white p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-2xl font-semibold">{value}</div>
    </div>
  );
}
