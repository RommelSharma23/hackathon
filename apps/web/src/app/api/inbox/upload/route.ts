import { timingSafeEqual } from 'node:crypto';
import { db } from '@/server/supabase';
import { systemUserId } from '@/server/inbox';
import { createJobFromCsv, UserError } from '@/server/upload-csv';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * For Power Automate (or any tool): POST a CSV and it becomes a job, exactly like an upload.
 *
 *   POST /api/inbox/upload?rulebook_id=<template id>&name=<file name>.csv
 *   Authorization: Bearer <INBOX_UPLOAD_SECRET>
 *   Content-Type: text/csv
 *   Body: the raw CSV
 *
 * Disabled (503) until INBOX_UPLOAD_SECRET is set.
 */
export async function POST(req: Request) {
  const secret = process.env.INBOX_UPLOAD_SECRET;
  if (!secret) return Response.json({ error: 'INBOX_UPLOAD_SECRET is not set, so this endpoint is disabled.' }, { status: 503 });
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const url = new URL(req.url);
  const rulebookId = url.searchParams.get('rulebook_id') ?? '';
  const name = (url.searchParams.get('name') ?? req.headers.get('x-file-name') ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(rulebookId)) return Response.json({ error: 'rulebook_id is missing or not valid.' }, { status: 400 });
  if (!/\.csv$/i.test(name)) return Response.json({ error: 'name must be the file name and end in .csv' }, { status: 400 });

  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_BYTES) return Response.json({ error: 'The file is larger than 10 MB.' }, { status: 413 });
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > MAX_BYTES) return Response.json({ error: 'The file is larger than 10 MB.' }, { status: 413 });

  try {
    const userId = await systemUserId();
    const file = new File([bytes], name.replace(/[\\/]/g, '_'), { type: 'text/csv' });
    const r = await createJobFromCsv({ rulebookId, file, actingUserId: userId, source: 'watched_folder' });
    await db().from('audit_log').insert({
      actor_id: userId, action: 'inbox.uploaded', entity_type: 'job', entity_id: r.jobId, before: null,
      after: { file: file.name, autoApproved: r.autoApproved, via: 'api' },
    });
    return Response.json({ jobId: r.jobId, autoApproved: r.autoApproved, autoNote: r.autoNote, duplicateOf: r.duplicateOf });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: 422 });
    return Response.json({ error: 'The file could not be processed.' }, { status: 500 });
  }
}
