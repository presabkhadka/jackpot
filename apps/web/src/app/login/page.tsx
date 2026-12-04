import type { Metadata } from 'next';
import { AuthCabinet } from '@/components/auth/AuthCabinet';

export const metadata: Metadata = { title: 'Log in — Fruit Machine' };

export default function LoginPage() {
  return <AuthCabinet mode="login" />;
}
