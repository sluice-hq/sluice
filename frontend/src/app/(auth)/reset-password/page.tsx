import { Suspense } from 'react';
import { AuthShell } from '@/components/auth/AuthShell';
import { ResetPasswordForm } from '@/components/auth/ResetPasswordForm';
import { AuthLoading } from '@/components/auth/AuthLoading';

export default function ResetPasswordPage() {
  return <AuthShell title="Choose a new password"><Suspense fallback={<AuthLoading />}><ResetPasswordForm /></Suspense></AuthShell>;
}
