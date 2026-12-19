'use server';

import { guardedRedirect } from '@/server/guarded';
import { createTemplate } from '@/server/new-template';

export async function createTemplateAction(formData: FormData) {
  await guardedRedirect(formData, {
    base: '/flow-design',
    revalidate: ['/flow-design', '/dashboard'],
    fn: async (user) => {
      const r = await createTemplate({ formData, actorId: user.id });
      const rules = r.rules ? ` ${r.rules} starter rules were added from the field settings.` : '';
      return {
        notice: `Template created with ${r.fields} fields${r.newClient ? ' for a new client' : ''}.${rules} Check the rules and the CSV column mappings, then publish. Files can only be uploaded once it is published.${r.autoApprovalSaved ? '' : ' Auto-approval was not turned on yet: it needs a one-time database update, after which you can switch it on in a draft.'}`,
        next: `/flow-design/${r.rulebookId}`,
      };
    },
  });
}
