'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PasswordInput } from '@/components/auth/PasswordInput';
import { errorBoxClass, labelClass, linkClass, primaryButtonClass, statusBoxClass } from '@/components/auth/auth-ui';

export function ResetPasswordForm() {
  const token = useSearchParams().get('token') ?? '';
  const [error, setError] = useState(token ? '' : 'This reset link is incomplete. Request a new reset link to continue.');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || busy) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') ?? '');
    const confirmation = String(data.get('passwordConfirmation') ?? '');
    if (password.length < 12 || password.length > 128) { setError('Use a password between 12 and 128 characters.'); return; }
    if (password !== confirmation) { setError('The passwords do not match.'); return; }

    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/session/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }) });
      if (!response.ok) {
        if (response.status === 429) setError('Too many reset attempts. Wait before trying again or requesting a new link.');
        else if (response.status >= 500) setError('Password reset is temporarily unavailable. Please try again shortly.');
        else setError('This reset link is invalid or has expired. Request a new reset link to continue.');
        return;
      }
      setMessage('Your password was reset. Existing dashboard sessions have been signed out. Sign in with your new password.');
    } catch {
      setError('We could not reach Sluice. Check your connection and try again.');
    } finally { setBusy(false); }
  }

  return (
    <form noValidate onSubmit={submit} className="mt-8 space-y-5">
      {error && <div role="alert" className={errorBoxClass}>{error}</div>}
      {message && <div role="status" className={statusBoxClass}>{message}</div>}
      <div className="space-y-2">
        <label htmlFor="password" className={labelClass}>New password</label>
        <PasswordInput id="password" autoComplete="new-password" minLength={12} maxLength={128} invalid={Boolean(error)} describedBy="password-help" onChange={() => setError('')} />
        <p id="password-help" className="text-xs text-muted-foreground">12 to 128 characters</p>
      </div>
      <div className="space-y-2">
        <label htmlFor="passwordConfirmation" className={labelClass}>Confirm new password</label>
        <PasswordInput id="passwordConfirmation" name="passwordConfirmation" autoComplete="new-password" minLength={12} maxLength={128} invalid={Boolean(error)} onChange={() => setError('')} />
      </div>
      <button type="submit" className={primaryButtonClass} disabled={!token || busy || Boolean(message)} aria-busy={busy}>{busy ? 'Resetting password…' : 'Reset password'}</button>
      <p className="text-center text-sm text-muted-foreground">{message ? <Link className={linkClass} href="/login">Continue to sign in</Link> : <Link className={linkClass} href="/forgot-password">Request a new reset link</Link>}</p>
    </form>
  );
}
