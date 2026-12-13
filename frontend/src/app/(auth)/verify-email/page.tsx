import { Suspense } from 'react';
import { AuthShell } from '@/components/auth/AuthShell';
import { VerifyEmailForm } from '@/components/auth/VerifyEmailForm';
import { AuthLoading } from '@/components/auth/AuthLoading';

export default function VerifyEmailPage() {
  return <AuthShell title="Verify your email"><Suspense fallback={<AuthLoading />}><VerifyEmailForm /></Suspense></AuthShell>;
}
