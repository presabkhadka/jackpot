import type { Metadata } from 'next';
import { AuthCabinet } from '@/components/auth/AuthCabinet';

export const metadata: Metadata = { title: 'Create player — Fruit Machine' };

export default function RegisterPage() {
  return <AuthCabinet mode="register" />;
}
