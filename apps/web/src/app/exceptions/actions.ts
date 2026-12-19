'use server';

import { guardedRedirect } from '@/server/guarded';
import {
  applyExceptionSuggestion,
  applyGroupFix,
  waiveGroup,
  dropExceptionRecord,
  releaseExceptions,
  saveExceptionRecord,
} from '@/server/exceptions';

const run = (formData: FormData, fn: Parameters<typeof guardedRedirect>[1]['fn']) =>
  guardedRedirect(formData, { base: '/exceptions', revalidate: ['/exceptions', '/dashboard'], fn });

export async function saveExceptionAction(formData: FormData) {
  await run(formData, async (user) => {
    const changes: Record<string, string> = {};
    for (const [k, v] of formData.entries()) if (k.startsWith('f_') && typeof v === 'string') changes[k.slice(2)] = v;
    return saveExceptionRecord({ recordId: Number(formData.get('record_id')), changes, user });
  });
}

export async function suggestExceptionAction(formData: FormData) {
  await run(formData, (user) => applyExceptionSuggestion({ issueId: Number(formData.get('issue_id')), user }));
}

export async function dropExceptionAction(formData: FormData) {
  await run(formData, (user) => dropExceptionRecord({ recordId: Number(formData.get('record_id')), reason: String(formData.get('reason') ?? ''), user }));
}

export async function releaseExceptionsAction(formData: FormData) {
  await run(formData, async (user) => {
    const ids = formData.getAll('record_id').map(Number).filter((n) => Number.isInteger(n));
    const r = await releaseExceptions({ jobId: String(formData.get('job_id') ?? ''), recordIds: ids, comment: String(formData.get('comment') ?? ''), user });
    return `${r.count} record${r.count === 1 ? '' : 's'} released. The file for the print room is listed under Late releases below.`;
  });
}

export async function applyGroupFixAction(formData: FormData) {
  await run(formData, (user) => applyGroupFix({ key: String(formData.get('key') ?? ''), user }));
}

export async function waiveGroupAction(formData: FormData) {
  await run(formData, (user) => waiveGroup({ key: String(formData.get('key') ?? ''), reason: String(formData.get('reason') ?? ''), user }));
}
