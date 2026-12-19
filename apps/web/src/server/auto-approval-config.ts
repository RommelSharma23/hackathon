import 'server-only';
import { db } from './supabase';
import { UserError } from './upload-csv';

export const DEFAULT_MIN_CLEAN_PCT = 95;

export interface AutoApprovalConfig {
  enabled: boolean;
  /** Share of rows (50-100) that must have no open issue. */
  minCleanPct: number;
}

export const OFF: AutoApprovalConfig = { enabled: false, minCleanPct: DEFAULT_MIN_CLEAN_PCT };

const NEEDS_MIGRATION =
  'Auto-approval settings need a one-time database update. Run supabase/migrations/20261218000200_auto_approval_config.sql in the Supabase SQL editor, then try again.';

/** True when a database error is only about the two auto-approval columns not existing yet. */
export const isMissingColumn = (message: string | undefined) => !!message && /auto_approve/.test(message);

/**
 * What the form sent. `prefix` lets two forms share one page. Off when the box is not ticked.
 * Throws UserError for a threshold outside 50-100.
 */
export function parseAutoApproval(formData: FormData, prefix = ''): AutoApprovalConfig {
  const enabled = formData.get(`${prefix}auto_approve`) === 'on';
  const raw = String(formData.get(`${prefix}auto_approve_pct`) ?? '').trim();
  const pct = raw === '' ? DEFAULT_MIN_CLEAN_PCT : Number(raw);
  if (!Number.isFinite(pct) || pct < 50 || pct > 100)
    throw new UserError('The auto-approval threshold must be a number from 50 to 100.');
  return { enabled, minCleanPct: Math.round(pct * 100) / 100 };
}

/**
 * The setting of one rulebook version. Never throws: if the columns do not exist yet
 * (the SQL update has not been run) it reads as off, so uploads keep working as before.
 */
export async function readAutoApproval(versionId: string): Promise<{ config: AutoApprovalConfig; available: boolean }> {
  const r = await db()
    .from('rulebook_versions')
    .select('auto_approve_enabled, auto_approve_min_clean_pct')
    .eq('id', versionId)
    .maybeSingle();
  if (r.error) return { config: OFF, available: false };
  if (!r.data) return { config: OFF, available: true };
  const d = r.data as { auto_approve_enabled: boolean; auto_approve_min_clean_pct: number | string };
  return { config: { enabled: d.auto_approve_enabled, minCleanPct: Number(d.auto_approve_min_clean_pct) }, available: true };
}

export async function saveAutoApproval(versionId: string, config: AutoApprovalConfig, actorId: string) {
  const sb = db();
  const v = (await sb.from('rulebook_versions').select('status').eq('id', versionId).maybeSingle()).data as { status: string } | null;
  if (!v) throw new UserError('That rulebook version no longer exists.');
  if (v.status !== 'draft') throw new UserError('Only a draft can be changed. Start a new draft first.');
  const r = await sb
    .from('rulebook_versions')
    .update({ auto_approve_enabled: config.enabled, auto_approve_min_clean_pct: config.minCleanPct })
    .eq('id', versionId)
    .select('id');
  if (isMissingColumn(r.error?.message)) throw new UserError(NEEDS_MIGRATION);
  if (r.error) throw new Error(r.error.message);
  await sb.from('audit_log').insert({
    actor_id: actorId,
    action: 'rulebook.auto_approval_set',
    entity_type: 'rulebook_version',
    entity_id: versionId,
    before: null,
    after: { enabled: config.enabled, minCleanPct: config.minCleanPct },
  });
}

export { NEEDS_MIGRATION };
