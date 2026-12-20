import 'server-only';
import { db } from './supabase';
import { UserError } from './upload-csv';
import {
  AUTOMATION_DEFAULT,
  FREQUENCIES,
  INCOMING_SOURCES,
  OUTGOING_DESTINATIONS,
  OUTGOING_TRIGGERS,
  type AutomationSettings,
} from '@/lib/automation-options';

/**
 * How a template's files arrive and where its finished files go, set under Template Configuration → Automation.
 * Like the PDF settings: edited in a draft, live once published, carried into each new draft, and read as the
 * defaults until its database column exists. Only stored for now; nothing acts on it yet.
 */

export const AUTOMATION_NEEDS_MIGRATION =
  'Automation settings need a one-time database update. Run supabase/migrations/20261220000200_automation_settings.sql in the Supabase SQL editor, then try again.';

export const isMissingAutomationColumn = (message: string | undefined) => !!message && /automation/.test(message);

const MAX_TEXT = 200;
const pick = <T extends string>(allowed: readonly { value: T }[], v: unknown, fallback: T): T =>
  allowed.some((a) => a.value === v) ? (v as T) : fallback;
const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '');

/** Make a stored value safe to use, whatever is in the column. */
function clean(raw: unknown): AutomationSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { incoming?: Record<string, unknown>; outgoing?: Record<string, unknown> };
  const i = r.incoming ?? {};
  const o = r.outgoing ?? {};
  const d = AUTOMATION_DEFAULT;
  return {
    incoming: {
      source: pick(INCOMING_SOURCES, i.source, d.incoming.source),
      location: text(i.location),
      pattern: text(i.pattern),
      frequency: pick(FREQUENCIES, i.frequency, d.incoming.frequency),
      archive: i.archive === true,
    },
    outgoing: {
      trigger: pick(OUTGOING_TRIGGERS, o.trigger, d.outgoing.trigger),
      destination: pick(OUTGOING_DESTINATIONS, o.destination, d.outgoing.destination),
      location: text(o.location),
      filename: text(o.filename),
      notify: text(o.notify),
      includeExceptions: o.includeExceptions === true,
    },
  };
}

/** What the form sent. Field names start with auto_in_ / auto_out_. */
export function parseAutomation(f: FormData): AutomationSettings {
  const get = (k: string) => String(f.get(k) ?? '').trim();
  for (const k of ['auto_in_location', 'auto_in_pattern', 'auto_out_location', 'auto_out_filename', 'auto_out_notify'])
    if (get(k).length > MAX_TEXT) throw new UserError(`Automation settings can be up to ${MAX_TEXT} characters each.`);
  const notify = get('auto_out_notify');
  if (notify && !notify.split(/[,;\s]+/).filter(Boolean).every((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))
    throw new UserError('"Notify by email" must be one or more email addresses, separated by commas.');
  return clean({
    incoming: {
      source: get('auto_in_source'),
      location: get('auto_in_location'),
      pattern: get('auto_in_pattern'),
      frequency: get('auto_in_frequency'),
      archive: f.get('auto_in_archive') === 'on',
    },
    outgoing: {
      trigger: get('auto_out_trigger'),
      destination: get('auto_out_destination'),
      location: get('auto_out_location'),
      filename: get('auto_out_filename'),
      notify,
      includeExceptions: f.get('auto_out_exceptions') === 'on',
    },
  });
}

/** The setting of one rulebook version. Never throws: before the SQL update it reads as the defaults, with available false. */
export async function readAutomation(versionId: string): Promise<{ settings: AutomationSettings; available: boolean }> {
  const r = await db().from('rulebook_versions').select('automation').eq('id', versionId).maybeSingle();
  if (r.error) return { settings: AUTOMATION_DEFAULT, available: false };
  return { settings: clean((r.data as { automation?: unknown } | null)?.automation), available: true };
}

export async function saveAutomation(versionId: string, settings: AutomationSettings, actorId: string) {
  const sb = db();
  const v = (await sb.from('rulebook_versions').select('status').eq('id', versionId).maybeSingle()).data as { status: string } | null;
  if (!v) throw new UserError('That rulebook version no longer exists.');
  if (v.status !== 'draft') throw new UserError('Only a draft can be changed. Start a new draft first.');
  const r = await sb.from('rulebook_versions').update({ automation: settings }).eq('id', versionId).select('id');
  if (isMissingAutomationColumn(r.error?.message)) throw new UserError(AUTOMATION_NEEDS_MIGRATION);
  if (r.error) throw new Error(r.error.message);
  await sb.from('audit_log').insert({
    actor_id: actorId,
    action: 'rulebook.automation_set',
    entity_type: 'rulebook_version',
    entity_id: versionId,
    before: null,
    after: { incoming: settings.incoming.source, outgoing: settings.outgoing.destination, trigger: settings.outgoing.trigger },
  });
}
