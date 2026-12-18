'use server';

import { guardedRedirect } from '@/server/guarded';
import {
  addTemplateField,
  deleteReferenceList,
  deleteRule,
  discardDraft,
  publishDraft,
  removeTemplateField,
  saveReferenceList,
  saveRule,
  startDraft,
  uploadTemplateFile,
} from '@/server/flow-design';
import { UserError } from '@/server/upload-csv';

const run = (formData: FormData, fn: Parameters<typeof guardedRedirect>[1]['fn']) => {
  const rulebookId = String(formData.get('rulebook_id') ?? '');
  const base = `/flow-design/${rulebookId}`;
  return guardedRedirect(formData, { base, revalidate: [base, '/flow-design'], fn });
};
const versionId = (f: FormData) => String(f.get('version_id') ?? '');

export async function startDraftAction(formData: FormData) {
  await run(formData, async (u) => {
    await startDraft(String(formData.get('rulebook_id')), u.id);
    return 'Draft started. Changes are only saved to the draft until you publish.';
  });
}

export async function discardDraftAction(formData: FormData) {
  await run(formData, async (u) => {
    await discardDraft(versionId(formData), u.id);
    return 'Draft discarded.';
  });
}

export async function publishAction(formData: FormData) {
  await run(formData, async (u) => {
    await publishDraft({ versionId: versionId(formData), actorId: u.id });
    return 'Published. New jobs will use this version; jobs already run keep the version they used.';
  });
}

export async function saveRuleAction(formData: FormData) {
  await run(formData, async (u) => {
    const ruleId = String(formData.get('rule_id') ?? '') || null;
    await saveRule({ versionId: versionId(formData), ruleId, formData, actorId: u.id });
    return ruleId ? 'Rule saved.' : 'Rule added.';
  });
}

export async function deleteRuleAction(formData: FormData) {
  await run(formData, async (u) => {
    await deleteRule({ versionId: versionId(formData), ruleId: String(formData.get('rule_id')), actorId: u.id });
    return 'Rule deleted.';
  });
}

export async function saveListAction(formData: FormData) {
  await run(formData, async (u) => {
    await saveReferenceList({
      versionId: versionId(formData),
      name: String(formData.get('name') ?? ''),
      itemsJson: String(formData.get('items') ?? ''),
      actorId: u.id,
    });
    return 'Reference list saved.';
  });
}

export async function deleteListAction(formData: FormData) {
  await run(formData, async (u) => {
    await deleteReferenceList({ versionId: versionId(formData), name: String(formData.get('name')), actorId: u.id });
    return 'Reference list deleted.';
  });
}

export async function addFieldAction(formData: FormData) {
  await run(formData, async (u) => {
    await addTemplateField({ versionId: versionId(formData), formData, actorId: u.id });
    return 'Template field added.';
  });
}

export async function removeFieldAction(formData: FormData) {
  await run(formData, async (u) => {
    await removeTemplateField({ versionId: versionId(formData), fieldId: String(formData.get('field_id')), actorId: u.id });
    return 'Template field removed.';
  });
}

export async function uploadTemplateAction(formData: FormData) {
  await run(formData, async (u) => {
    const file = formData.get('file');
    if (!(file instanceof File)) throw new UserError('Choose a template file.');
    await uploadTemplateFile({ versionId: versionId(formData), file, actorId: u.id });
    return 'Template file uploaded to the draft.';
  });
}
