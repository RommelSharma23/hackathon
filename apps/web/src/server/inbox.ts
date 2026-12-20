import 'server-only';
import { listUsers } from './acting-as';
import { db, must } from './supabase';
import { UserError } from './upload-csv';

/** The person imported jobs are recorded against: the first admin, else a supervisor. */
export async function systemUserId(): Promise<string> {
  const users = await listUsers();
  const u = users.find((x) => x.role === 'admin') ?? users.find((x) => x.role === 'supervisor');
  if (!u) throw new UserError('There is no admin or supervisor user to record imported jobs against.');
  return u.id;
}

/** Jobs that arrived through /api/inbox/upload (Google Drive script, Power Automate, ...). */
export async function listRecentImports() {
  return must(
    await db()
      .from('jobs')
      .select('id, name, status, record_count, flagged_count, duplicate_of_job_id, created_at, clients(name), template_versions(version, templates(name)), rulebook_versions(rulebook_id)')
      .eq('source', 'watched_folder')
      .order('created_at', { ascending: false })
      .limit(30),
  ) as unknown as {
    id: string; name: string; status: string; record_count: number | null; flagged_count: number | null;
    duplicate_of_job_id: string | null; created_at: string; clients: { name: string } | null;
    template_versions: { version: number; templates: { name: string } | null } | null;
    rulebook_versions: { rulebook_id: string } | null;
  }[];
}
