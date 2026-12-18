import 'server-only';
import { db, fetchAll } from './supabase';

interface JobMetricRow {
  id: string;
  client_id: string;
  status: string;
  health_score: number | null;
  health_score_after: number | null;
  created_at: string;
  released_at: string | null;
  clients: { name: string } | null;
}

const FINISHED = ['released', 'closed', 'held', 'rejected'];
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
const pct = (n: number, d: number) => (d === 0 ? null : Math.round((n / d) * 1000) / 10);

/** Counts per job_id from rows that carry one. */
function countBy<T>(rows: T[], key: (r: T) => string | null | undefined): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = key(r);
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

export async function loadDashboardMetrics() {
  const sb = db();
  const jobs = await fetchAll<JobMetricRow>((from, to) =>
    sb.from('jobs').select('id, client_id, status, health_score, health_score_after, created_at, released_at, clients(name)').order('created_at').range(from, to) as never,
  );
  const edits = await fetchAll<{ records: { job_id: string } }>((from, to) =>
    sb.from('record_edits').select('records!inner(job_id)').range(from, to) as never,
  );
  const waivers = await fetchAll<{ issues: { job_id: string } }>((from, to) =>
    sb.from('waivers').select('issues!inner(job_id)').range(from, to) as never,
  );
  const issues = await fetchAll<{ job_id: string }>((from, to) => sb.from('issues').select('job_id').range(from, to) as never);

  const editsByJob = countBy(edits, (e) => e.records.job_id);
  const waiversByJob = countBy(waivers, (w) => w.issues.job_id);
  const issuesByJob = countBy(issues, (i) => i.job_id);

  const finished = jobs.filter((j) => FINISHED.includes(j.status));
  const finalScore = (j: JobMetricRow) => j.health_score_after ?? j.health_score;
  /** First time right: finished with no manual rework (no edits, no waivers). */
  const firstTimeRight = (j: JobMetricRow) => !editsByJob.get(j.id) && !waiversByJob.get(j.id);

  const released = jobs.filter((j) => j.released_at);
  const hoursToRelease = released.map((j) => (new Date(j.released_at!).getTime() - new Date(j.created_at).getTime()) / 3_600_000);
  const weekAgo = Date.now() - 7 * 24 * 3_600_000;

  const finishedIssues = finished.reduce((n, j) => n + (issuesByJob.get(j.id) ?? 0), 0);
  const finishedWaivers = finished.reduce((n, j) => n + (waiversByJob.get(j.id) ?? 0), 0);

  const clients = new Map<string, { name: string; jobs: JobMetricRow[] }>();
  for (const j of jobs) {
    const c = clients.get(j.client_id) ?? { name: j.clients?.name ?? 'Unknown', jobs: [] };
    c.jobs.push(j);
    clients.set(j.client_id, c);
  }

  return {
    totals: {
      jobs: jobs.length,
      finished: finished.length,
      inProgress: jobs.length - finished.length,
      firstTimeRightPct: pct(finished.filter(firstTimeRight).length, finished.length),
      avgHealth: avg(finished.map(finalScore).filter((s): s is number => s !== null)),
      waiverRatePct: pct(finishedWaivers, finishedIssues),
      avgHoursToRelease: avg(hoursToRelease),
      releasedLast7Days: released.filter((j) => new Date(j.released_at!).getTime() >= weekAgo).length,
    },
    clients: [...clients.entries()].map(([id, c]) => {
      const done = c.jobs.filter((j) => FINISHED.includes(j.status));
      const scores = done.map(finalScore).filter((s): s is number => s !== null);
      return {
        id,
        name: c.name,
        jobs: c.jobs.length,
        finished: done.length,
        avgHealth: avg(scores),
        firstTimeRightPct: pct(done.filter(firstTimeRight).length, done.length),
        trend: scores.slice(-6),
      };
    }).sort((a, b) => (a.avgHealth ?? 101) - (b.avgHealth ?? 101)),
  };
}

export async function loadOpenClientActions() {
  const rows = (await db()
    .from('close_outs')
    .select('created_at, client_actions, jobs!inner(id, name, clients(name))')
    .order('created_at', { ascending: false })
    .limit(30)).data as unknown as {
    created_at: string;
    client_actions: { ruleCode: string; ruleName: string; total: number; stillOpen: number; fixedByUs: number; ask: string }[];
    jobs: { id: string; name: string; clients: { name: string } | null };
  }[] | null;
  return (rows ?? [])
    .filter((r) => r.client_actions.length > 0)
    .slice(0, 8)
    .map((r) => ({ jobId: r.jobs.id, jobName: r.jobs.name, client: r.jobs.clients?.name ?? '', actions: r.client_actions }));
}
