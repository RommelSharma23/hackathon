import Link from 'next/link';
import { notFound } from 'next/navigation';
import { JobShell } from '@/components/job-shell';
import { scoreClass } from '@/lib/format';
import { db, fetchAll, must } from '@/server/supabase';

export const dynamic = 'force-dynamic';

type Severity = 'blocker' | 'warning' | 'info';

interface IssueRow {
  id: number;
  record_id: number | null;
  rule_id: string | null;
  field: string | null;
  severity: Severity;
  status: string;
  message: string;
  records: { row_number: number } | null;
  rules: { rule_code: string; name: string } | null;
}

const RANK: Record<Severity, number> = { info: 1, warning: 2, blocker: 3 };
const INK: Record<Severity, string> = { blocker: 'var(--magenta)', warning: 'var(--yellow)', info: 'var(--cyan)' };

export default async function Summary({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ auto?: string }> }) {
  const { id } = await params;
  const { auto } = await searchParams;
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
      .select('id, record_id, rule_id, field, severity, status, message, records(row_number), rules(rule_code, name)')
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
    const cur = byRule.get(key) ?? { label: i.rules ? `${i.rules.rule_code}  ${i.rules.name}` : 'File-level issue', count: 0 };
    cur.count++;
    byRule.set(key, cur);
  }
  const pareto = [...byRule.values()].sort((a, b) => b.count - a.count);
  const maxCount = pareto[0]?.count ?? 1;
  const score = job.health_score ?? 0;
  const total = job.record_count ?? 0;

  // Worst open severity per record, for the proof-strip bar.
  const worstByRow = new Map<number, Severity>();
  for (const i of issues) {
    const row = i.records?.row_number;
    if (row == null || i.status !== 'open') continue;
    const cur = worstByRow.get(row);
    if (!cur || RANK[i.severity] > RANK[cur]) worstByRow.set(row, i.severity);
  }
  const tally = { blocker: 0, warning: 0, info: 0 };
  for (const s of worstByRow.values()) tally[s]++;
  const clean = Math.max(0, total - worstByRow.size);

  return (
    <JobShell jobId={id} name={job.name} clientName={job.clients?.name} status={job.status} current="summary">
      <header>
        <h1 className="h-page">Summary</h1>
        <p className="lede mt-1">What the checks found in this file, before anyone changes anything.</p>
      </header>

      {auto && <p role="status" className="notice warn">{auto}</p>}

      {job.duplicate_of_job_id && (
        <p className="notice warn">
          This file is identical to one already processed for this client.{' '}
          <Link className="linkish" href={`/jobs/${job.duplicate_of_job_id}/summary`}>
            View the earlier job
          </Link>{' '}
          before releasing, so the same mail isn&apos;t sent twice.
        </p>
      )}

      <section className="sheet">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="muted text-sm">Health score</p>
            <p className={`text-5xl font-bold leading-none tracking-tight ${scoreClass(score)}`}>{job.health_score ?? '–'}</p>
          </div>
          <Link href={`/jobs/${id}/resolve`} className="btn btn-primary">
            Resolve flagged records
          </Link>
        </div>

        <div className="mt-5" role="img" aria-label={`${clean} clean, ${tally.info} info, ${tally.warning} warning, ${tally.blocker} blocker records`}>
          <div className="colorbar">
            {total > 0 && (
              <>
                <i style={{ width: `${(clean / total) * 100}%`, background: 'var(--green)' }} />
                <i style={{ width: `${(tally.info / total) * 100}%`, background: INK.info }} />
                <i style={{ width: `${(tally.warning / total) * 100}%`, background: INK.warning }} />
                <i style={{ width: `${(tally.blocker / total) * 100}%`, background: INK.blocker }} />
              </>
            )}
          </div>
          <div className="legend mt-2">
            <span style={{ ['--sw' as string]: 'var(--green)' }}>{clean} clean</span>
            <span style={{ ['--sw' as string]: INK.info }}>{tally.info} info only</span>
            <span style={{ ['--sw' as string]: INK.warning }}>{tally.warning} warning</span>
            <span style={{ ['--sw' as string]: INK.blocker }}>{tally.blocker} blocker</span>
          </div>
        </div>

        <dl className="ledger mt-5">
          <div>
            <dt>Records</dt>
            <dd>{job.record_count ?? '–'}</dd>
          </div>
          <div>
            <dt>Flagged records</dt>
            <dd>{job.flagged_count ?? '–'}</dd>
          </div>
          <div>
            <dt>Blockers</dt>
            <dd>{bySeverity.blocker}</dd>
          </div>
          <div>
            <dt>Warnings</dt>
            <dd>{bySeverity.warning}</dd>
          </div>
        </dl>
      </section>

      <section>
        <h2 className="h-sec">Where the problems are</h2>
        <p className="muted mb-3 text-sm">Each row is a record, each column a field. A coloured cell has an issue in that field.</p>
        <Heatmap total={total} fields={profiles.map((p) => p.column_name)} issues={issues} />
      </section>

      <section className="section">
        <h2 className="h-sec mb-3">Errors by rule</h2>
        {pareto.length === 0 ? (
          <p className="notice ok">No issues found.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {pareto.map((p) => (
              <li key={p.label} className="grid grid-cols-[16rem_1fr_2.5rem] items-center gap-3">
                <span className="truncate">{p.label}</span>
                <span className="h-3 rounded-sm" style={{ width: `${(p.count / maxCount) * 100}%`, background: 'var(--key)' }} />
                <span className="text-right tabular-nums">{p.count}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section">
        <h2 className="h-sec mb-3">
          Issues {issues.length > 100 && <span className="muted text-sm font-normal">first 100 of {issues.length}</span>}
        </h2>
        {issues.length > 0 && (
          <table className="tbl">
            <thead>
              <tr>
                <th>Row</th>
                <th>Field</th>
                <th>Severity</th>
                <th>Rule</th>
                <th>Why flagged</th>
              </tr>
            </thead>
            <tbody>
              {issues.slice(0, 100).map((i) => (
                <tr key={i.id}>
                  <td>{i.records?.row_number ?? 'file'}</td>
                  <td>{i.field ?? '–'}</td>
                  <td>
                    <span className={`tag ${i.severity}`}>{i.severity}</span>
                  </td>
                  <td>{i.rules?.rule_code ?? '–'}</td>
                  <td>{i.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <details className="disclose">
        <summary className="font-semibold">Column profile</summary>
        <div className="body">
          <table className="tbl">
            <thead>
              <tr>
                <th>Column</th>
                <th className="num">Filled %</th>
                <th className="num">Distinct</th>
                <th>Common patterns</th>
              </tr>
            </thead>
            <tbody>
              {profiles.map((p) => (
                <tr key={p.column_name}>
                  <td>{p.column_name}</td>
                  <td className="num">{p.fill_rate}</td>
                  <td className="num">{p.distinct_count}</td>
                  <td className="text-xs">{p.top_patterns.map((t) => `${t.pattern} (${t.count})`).join('   ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </JobShell>
  );
}

/** Record x field proof strip. Open issues in full ink, resolved or waived ones faint. */
function Heatmap({ total, fields, issues }: { total: number; fields: string[]; issues: IssueRow[] }) {
  if (total === 0 || fields.length === 0) return <p className="muted text-sm">Nothing to plot.</p>;
  // Issues name template fields (FirstName); profiles name the file's columns (first_name).
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const col = new Map(fields.map((f, i) => [norm(f), i]));
  const cells = new Map<string, { sev: Severity; open: boolean }>();
  for (const i of issues) {
    const row = i.records?.row_number;
    if (row == null || row < 1 || row > total) continue;
    const c = i.field != null ? col.get(norm(i.field)) : undefined;
    if (c == null) continue;
    const key = `${row - 1}:${c}`;
    const open = i.status === 'open';
    const cur = cells.get(key);
    if (!cur || (open && !cur.open) || (open === cur.open && RANK[i.severity] > RANK[cur.sev])) cells.set(key, { sev: i.severity, open });
  }
  const rowH = Math.min(24, Math.max(3, 320 / total));
  const height = Math.round(rowH * total);
  const w = fields.length;
  return (
    <div className="sheet">
      <div className="heat-cols">
        {fields.map((f) => (
          <span key={f} title={f}>
            {f}
          </span>
        ))}
      </div>
      <div className="heat-wrap">
        <div className="heat-axis" style={{ height }} aria-hidden>
          <span>1</span>
          {total > 1 && <span>{total}</span>}
        </div>
        <svg
          viewBox={`0 0 ${w} ${total}`}
          preserveAspectRatio="none"
          width="100%"
          height={height}
          role="img"
          aria-label="Records by field, coloured where an issue was found"
          style={{ background: 'var(--stock)', borderRadius: 3 }}
        >
          {[...cells].map(([key, v]) => {
            const [r, c] = key.split(':').map(Number) as [number, number];
            return <rect key={key} x={c} y={r} width={1} height={1} fill={INK[v.sev]} opacity={v.open ? 1 : 0.25} stroke="var(--sheet)" strokeWidth={0.04} />;
          })}
        </svg>
      </div>
    </div>
  );
}
