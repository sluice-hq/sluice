'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { PasswordInput } from '@/components/auth/PasswordInput';
import { errorBoxClass, emailPattern, fieldErrorClass, inputClass, labelClass, linkClass, primaryButtonClass, responseBody } from '@/components/auth/auth-ui';
import { navigateWithReload } from '@/lib/navigation';

type LoginFields = {
  email: string;
  password: string;
};

type FieldErrors = Partial<Record<keyof LoginFields, string>>;

function validate(fields: LoginFields): FieldErrors {
  const errors: FieldErrors = {};

  if (!fields.email) {
    errors.email = 'Enter your email address.';
  } else if (!emailPattern.test(fields.email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!fields.password) {
    errors.password = 'Enter your password.';
  } else if (fields.password.length > 128) {
    errors.password = 'Use no more than 128 characters.';
  }

  return errors;
}

function formAlert(response: Response, body: unknown): string {
  if (response.status === 401) return 'The email or password is incorrect.';
  if (response.status >= 500) return 'Sign in is temporarily unavailable. Please try again in a moment.';
  if (body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string') {
    return body.detail;
  }
  return 'We could not sign you in. Check your details and try again.';
}

export function LoginForm() {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState('');
  const [busy, setBusy] = useState(false);

  function clearFieldError(field: keyof LoginFields) {
    setFieldErrors((errors) => {
      if (!errors[field]) return errors;
      const next = { ...errors };
      delete next[field];
      return next;
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const data = new FormData(event.currentTarget);
    const fields: LoginFields = {
      email: String(data.get('email') ?? '').trim(),
      password: String(data.get('password') ?? ''),
    };
    const errors = validate(fields);

    setFieldErrors(errors);
    setAlert('');
    if (Object.keys(errors).length > 0) return;

    setBusy(true);
    try {
      const response = await fetch('/api/session/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      });
      const body = await responseBody(response);

      if (!response.ok) {
        setAlert(formAlert(response, body));
        return;
      }

      navigateWithReload('/app');
    } catch {
      setAlert('We could not reach Sluice. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={submit} className="mt-8 space-y-5">
      {alert && <div role="alert" className={errorBoxClass}>{alert}</div>}

      <div className="space-y-2">
        <label htmlFor="email" className={labelClass}>Email address</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? 'email-error' : undefined}
          onChange={() => clearFieldError('email')}
          className={inputClass}
        />
        {fieldErrors.email && <p id="email-error" className={fieldErrorClass}>{fieldErrors.email}</p>}
      </div>

      <div className="space-y-2">
        <label htmlFor="password" className={labelClass}>Password</label>
        <PasswordInput
          id="password"
          autoComplete="current-password"
          maxLength={128}
          invalid={Boolean(fieldErrors.password)}
          describedBy={fieldErrors.password ? 'password-error' : undefined}
          onChange={() => clearFieldError('password')}
        />
        {fieldErrors.password && <p id="password-error" className={fieldErrorClass}>{fieldErrors.password}</p>}
      </div>

      <button type="submit" className={primaryButtonClass} disabled={busy} aria-busy={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <p className="text-center text-sm"><Link className={linkClass} href="/forgot-password">Forgot your password?</Link></p>
      <p className="text-center text-sm text-muted-foreground">New to Sluice? <Link className={linkClass} href="/signup">Create an account</Link></p>
    </form>
  );
}
