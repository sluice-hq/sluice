'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { PasswordInput } from '@/components/auth/PasswordInput';
import { errorBoxClass, emailPattern, fieldErrorClass, inputClass, labelClass, linkClass, primaryButtonClass, responseBody } from '@/components/auth/auth-ui';
import { navigateWithReload } from '@/lib/navigation';

type SignupFields = {
  email: string;
  password: string;
  projectName: string;
};

type FieldErrors = Partial<Record<keyof SignupFields, string>>;

function validate(fields: SignupFields): FieldErrors {
  const errors: FieldErrors = {};

  if (!fields.email) {
    errors.email = 'Enter your email address.';
  } else if (!emailPattern.test(fields.email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!fields.password) {
    errors.password = 'Create a password.';
  } else if (fields.password.length < 12) {
    errors.password = 'Use at least 12 characters.';
  } else if (fields.password.length > 128) {
    errors.password = 'Use no more than 128 characters.';
  }

  if (!fields.projectName) {
    errors.projectName = 'Name your first project.';
  } else if (fields.projectName.length > 100) {
    errors.projectName = 'Use no more than 100 characters.';
  }

  return errors;
}

function formAlert(response: Response, body: unknown): string {
  if (response.status === 409) {
    return 'An account with this email already exists. Sign in instead, or use a different email.';
  }

  if (response.status >= 500) {
    return 'We could not create your account right now. Please try again in a moment.';
  }

  if (body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string') {
    return body.detail;
  }

  return 'We could not create your account. Check the details above and try again.';
}

export function SignupForm() {
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [alert, setAlert] = useState('');
  const [busy, setBusy] = useState(false);

  function clearFieldError(field: keyof SignupFields) {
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
    const fields: SignupFields = {
      email: String(data.get('email') ?? '').trim(),
      password: String(data.get('password') ?? ''),
      projectName: String(data.get('projectName') ?? '').trim(),
    };
    const errors = validate(fields);

    setFieldErrors(errors);
    setAlert('');
    if (Object.keys(errors).length > 0) return;

    setBusy(true);
    try {
      const response = await fetch('/api/session/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      });
      const body = await responseBody(response);

      if (!response.ok) {
        setAlert(formAlert(response, body));
        return;
      }

      navigateWithReload(`/verify-email?email=${encodeURIComponent(fields.email)}`);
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
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          invalid={Boolean(fieldErrors.password)}
          describedBy="password-help"
          onChange={() => clearFieldError('password')}
        />
        <p id="password-help" className={fieldErrors.password ? fieldErrorClass : 'text-xs text-muted-foreground'}>
          {fieldErrors.password ?? '12 to 128 characters'}
        </p>
      </div>

      <div className="space-y-2">
        <label htmlFor="projectName" className={labelClass}>First project name</label>
        <input
          id="projectName"
          name="projectName"
          maxLength={100}
          aria-invalid={Boolean(fieldErrors.projectName)}
          aria-describedby={fieldErrors.projectName ? 'project-name-error' : undefined}
          onChange={() => clearFieldError('projectName')}
          className={inputClass}
        />
        {fieldErrors.projectName && <p id="project-name-error" className={fieldErrorClass}>{fieldErrors.projectName}</p>}
      </div>

      <button type="submit" className={primaryButtonClass} disabled={busy} aria-busy={busy}>
        {busy ? 'Creating account…' : 'Create account'}
      </button>
      <p className="text-center text-sm text-muted-foreground">Already registered? <Link className={linkClass} href="/login">Sign in</Link></p>
    </form>
  );
}
