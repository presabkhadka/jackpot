import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ResetPassword } from '@/components/auth/PasswordReset';

export const metadata: Metadata = { title: 'New password — Fruit Machine' };

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPassword />
    </Suspense>
  );
}
