'use server';

import { guardedRedirect } from '@/server/guarded';
import { createTemplate } from '@/server/new-template';

export async function createTemplateAction(formData: FormData) {
  await guardedRedirect(formData, {
    base: '/flow-design',
    revalidate: ['/flow-design', '/dashboard'],
    fn: async (user) => {
      const r = await createTemplate({ formData, actorId: user.id });
      const transformed = r.transformed ? ` Data transformations were set on ${r.transformed} column${r.transformed === 1 ? '' : 's'}.` : '';
      const br = r.businessRules;
      const business = !br
        ? ''
        : br.error
          ? ` Your business rules were not added: ${br.error} You can paste them again under "Write rules in plain English" on the rulebook page.`
          : ` ${br.added} business rule${br.added === 1 ? '' : 's'} added${br.approved ? '' : ' for review'}.${br.skipped.length ? ` ${br.skipped.length} line${br.skipped.length === 1 ? '' : 's'} could not be turned into a rule: ${br.skipped.slice(0, 3).map((x) => `"${x.name}" (${x.reason})`).join('; ')}${br.skipped.length > 3 ? `; and ${br.skipped.length - 3} more` : ''}` : ''}`;
      const rules = r.rules && formData.get('starter_rules') === 'on' ? ` ${r.rules} starter rules were added from the field settings.` : '';
      return {
        notice: `Template created with ${r.fields} fields${r.newClient ? ' for a new client' : ''}.${rules}${transformed}${business} Check the rules and the CSV column mappings, then publish. Files can only be uploaded once it is published.${r.autoApprovalSaved ? '' : ' Auto-approval was not turned on yet: it needs a one-time database update, after which you can switch it on in a draft.'}${r.pdfSaved ? '' : ' PDFs were not turned on yet: run supabase/migrations/20261220000100_pdf_extraction.sql, then switch them on under Reading from PDF in a draft.'}`,
        next: `/flow-design/${r.rulebookId}`,
      };
    },
  });
}
