'use server';

import { guardedRedirect } from '@/server/guarded';
import { changeOwnPassword } from '@/server/auth';

export async function changePasswordAction(formData: FormData) {
  await guardedRedirect(formData, {
    base: '/account',
    revalidate: ['/account'],
    fn: async (user) => {
      await changeOwnPassword({
        userId: user.id,
        current: String(formData.get('current') ?? ''),
        next: String(formData.get('next') ?? ''),
        confirm: String(formData.get('confirm') ?? ''),
      });
      return { notice: 'Password changed. Other devices have been signed out.', next: '/dashboard' };
    },
  });
}
