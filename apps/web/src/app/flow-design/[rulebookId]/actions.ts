'use server';

import { parseAutoApproval, saveAutoApproval } from '@/server/auto-approval-config';
import { parseAutomation, saveAutomation } from '@/server/automation-settings';
import { parsePdfSettings, readTemplateColumns, savePdfSettings } from '@/server/pdf-settings';
import { db } from '@/server/supabase';
import { guardedRedirect } from '@/server/guarded';
import {
  addTemplateField,
  deleteReferenceList,
  deleteRule,
  discardDraft,
  publishDraft,
  removeTemplateField,
  reviewRule,
  saveReferenceList,
  saveRule,
  startDraft,
  uploadTemplateFile,
} from '@/server/flow-design';
import { convertTextToRules, extractRulesFromPdf } from '@/server/extract-rules';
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

export async function saveAutoApprovalAction(formData: FormData) {
  await run(formData, async (u) => {
    await saveAutoApproval(versionId(formData), parseAutoApproval(formData), u.id);
    return 'Auto-approval setting saved to the draft. It applies once the draft is published.';
  });
}

export async function saveAutomationAction(formData: FormData) {
  await run(formData, async (u) => {
    await saveAutomation(versionId(formData), parseAutomation(formData), u.id);
    return 'Automation settings saved to the draft. They apply once the draft is published.';
  });
}

export async function savePdfSettingsAction(formData: FormData) {
  await run(formData, async (u) => {
    const id = versionId(formData);
    const v = (await db().from('rulebook_versions').select('template_version_id').eq('id', id).maybeSingle()).data as { template_version_id: string | null } | null;
    if (!v?.template_version_id) throw new UserError('This draft has no template CSV, so there are no columns to label.');
    // Columns come from the template itself, never from the form, so a label can only be set for a real column.
    const { columns } = await readTemplateColumns(v.template_version_id);
    const s = parsePdfSettings(formData, columns);
    await savePdfSettings(id, s, u.id);
    return `PDF settings saved to the draft${s.enabled ? '' : ' (PDFs off)'}. They apply once the draft is published.`;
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

export async function extractRulesAction(formData: FormData) {
  await run(formData, async (u) => {
    const file = formData.get('file');
    if (!(file instanceof File)) throw new UserError('Choose a PDF file.');
    const r = await extractRulesFromPdf({ versionId: versionId(formData), file, actorId: u.id });
    const skipped = r.skipped.length
      ? ` ${r.skipped.length} left out: ${r.skipped.slice(0, 3).map((s) => `${s.name} (${s.reason})`).join('; ')}${r.skipped.length > 3 ? '; …' : ''}`
      : '';
    if (r.added.length === 0) return `No usable rules were found in that PDF.${skipped}`;
    return `${r.added.length} rule${r.added.length === 1 ? '' : 's'} added as pending. Review each one below; pending rules do not run.${skipped}`;
  });
}

export async function textRulesAction(formData: FormData) {
  await run(formData, async (u) => {
    const approve = formData.get('approve_now') === 'on';
    const r = await convertTextToRules({ versionId: versionId(formData), text: String(formData.get('text') ?? ''), approve, actorId: u.id });
    const skipped = r.skipped.length
      ? ` ${r.skipped.length} left out: ${r.skipped.slice(0, 3).map((s) => `${s.name} (${s.reason})`).join('; ')}${r.skipped.length > 3 ? '; …' : ''}`
      : '';
    if (r.added.length === 0) return `No rules could be made from that text.${skipped}`;
    const n = `${r.added.length} rule${r.added.length === 1 ? '' : 's'}`;
    return approve
      ? `${n} added and approved. Check them below; they run once this draft is published.${skipped}`
      : `${n} added as pending. Review each one below; pending rules do not run.${skipped}`;
  });
}

export async function reviewRuleAction(formData: FormData) {
  await run(formData, async (u) => {
    const verdict = String(formData.get('verdict'));
    if (verdict !== 'approved' && verdict !== 'rejected') throw new UserError('Choose approve or reject.');
    await reviewRule({ versionId: versionId(formData), ruleId: String(formData.get('rule_id')), verdict, actorId: u.id });
    return verdict === 'approved' ? 'Rule approved. It will run once this draft is published.' : 'Rule rejected. It will not run.';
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
