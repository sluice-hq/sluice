'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { errorBoxClass, emailPattern, inputClass, labelClass, linkClass, primaryButtonClass, statusBoxClass } from '@/components/auth/auth-ui';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = email.trim();
    if (!emailPattern.test(normalizedEmail)) { setError('Enter a valid email address.'); setMessage(''); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/session/recovery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: normalizedEmail }) });
      if (!response.ok) {
        if (response.status === 429) {
          const retryAfter = response.headers.get('Retry-After');
          setError(retryAfter
            ? `Too many recovery requests. Try again in ${retryAfter} seconds.`
            : 'Too many recovery requests. Wait before trying again.');
          return;
        }
        throw new Error();
      }
      setMessage('If an account exists for this address, we sent a password reset link. Check your inbox and follow the link to continue.');
    } catch {
      setError('We could not start password recovery right now. Please try again shortly.');
    } finally { setBusy(false); }
  }

  return (
    <form noValidate onSubmit={submit} className="mt-8 space-y-5">
      {error && <div role="alert" className={errorBoxClass}>{error}</div>}
      {message && <div role="status" className={statusBoxClass}>{message}</div>}
      <div className="space-y-2">
        <label htmlFor="email" className={labelClass}>Email address</label>
        <input id="email" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} />
      </div>
      <button type="submit" className={primaryButtonClass} disabled={busy} aria-busy={busy}>{busy ? 'Sending reset link…' : 'Send reset link'}</button>
      <p className="text-center text-sm text-muted-foreground">Remembered it? <Link className={linkClass} href="/login">Back to sign in</Link></p>
    </form>
  );
}
