import { Suspense } from 'react';
import { AuthShell } from '@/components/auth/AuthShell';
import { ConfirmEmailForm } from '@/components/auth/ConfirmEmailForm';
import { AuthLoading } from '@/components/auth/AuthLoading';

export default function ConfirmEmailPage() {
  return <AuthShell title="Confirm your email"><Suspense fallback={<AuthLoading />}><ConfirmEmailForm /></Suspense></AuthShell>;
}
