'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { errorBoxClass, linkClass, primaryButtonClass, statusBoxClass } from '@/components/auth/auth-ui';

export function ConfirmEmailForm() {
  const token = useSearchParams().get('token') ?? '';
  const [message, setMessage] = useState('');
  const [error, setError] = useState(token ? '' : 'This verification link is incomplete. Request a new one from the verification page.');
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (!token || busy) return;
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/session/verification/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
      if (!response.ok) {
        if (response.status === 429) setError('Too many verification attempts. Wait before trying again or requesting a new link.');
        else if (response.status >= 500) setError('Email verification is temporarily unavailable. Please try again shortly.');
        else setError('This verification link is invalid or has expired. Request a new verification link to continue.');
        return;
      }
      setMessage('Your email is verified. You can return to your dashboard.');
    } catch {
      setError('We could not reach Sluice. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8 space-y-5">
      {error && <div role="alert" className={errorBoxClass}>{error}</div>}
      {message && <div role="status" className={statusBoxClass}>{message}</div>}
      <button type="button" className={primaryButtonClass} disabled={!token || busy || Boolean(message)} aria-busy={busy} onClick={confirm}>{busy ? 'Verifying email…' : 'Verify email'}</button>
      <p className="text-center text-sm text-muted-foreground">{message ? <><Link className={linkClass} href="/app">Open dashboard</Link> or <Link className={linkClass} href="/login">sign in</Link></> : <Link className={linkClass} href="/verify-email">Request a new link</Link>}</p>
    </div>
  );
}
