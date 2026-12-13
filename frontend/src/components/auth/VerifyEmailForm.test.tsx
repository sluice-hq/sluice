import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VerifyEmailForm } from './VerifyEmailForm';

const navigateWithReload = vi.fn();
let search = '';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
}));

vi.mock('@/lib/navigation', () => ({ navigateWithReload: (url: string) => navigateWithReload(url) }));

const fetchMock = vi.fn();

const emailField = () => screen.getByLabelText('Email address') as HTMLInputElement;

function setCookie(value: string) {
  document.cookie = `${value}; path=/`;
}

function signedInAs(email: string) {
  setCookie('sluice_csrf=csrf-token');
  fetchMock.mockImplementation(async (url: string) => (url === '/api/session'
    ? Response.json({ user: { id: 'u1', email } })
    : new Response(null, { status: 204 })));
}

beforeEach(() => {
  search = '';
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  document.cookie = 'sluice_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

describe('verify-email form, signed out', () => {
  it('shows an empty form and does not ask for a session it cannot have', async () => {
    render(<VerifyEmailForm />);
    await screen.findByLabelText('Email address');
    expect(emailField().value).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });
});

describe('verify-email form, signed in', () => {
  it('prefills the signed-in address and offers sign out', async () => {
    signedInAs('me@example.com');
    render(<VerifyEmailForm />);
    await waitFor(() => expect(emailField().value).toBe('me@example.com'));
    expect(screen.getByText(/Signed in as me@example.com/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('prefers the address from the sign-up redirect over the session', async () => {
    search = 'email=new%40example.com';
    signedInAs('me@example.com');
    render(<VerifyEmailForm />);
    await screen.findByRole('button', { name: 'Sign out' });
    expect(emailField().value).toBe('new@example.com');
  });

  it('keeps what the user typed when the session arrives afterwards', async () => {
    signedInAs('me@example.com');
    render(<VerifyEmailForm />);
    fireEvent.change(emailField(), { target: { value: 'other@example.com' } });
    await screen.findByRole('button', { name: 'Sign out' });
    expect(emailField().value).toBe('other@example.com');
  });

  it('signs out with the CSRF header and goes to the sign-in page', async () => {
    signedInAs('me@example.com');
    render(<VerifyEmailForm />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(navigateWithReload).toHaveBeenCalledWith('/login'));
    const logout = fetchMock.mock.calls.find(([url]) => url === '/api/session/logout');
    expect(logout?.[1].method).toBe('POST');
    expect((logout?.[1].headers as Headers).get('X-Sluice-CSRF')).toBe('csrf-token');
  });

  it('says so when sign out fails, and stays on the page', async () => {
    signedInAs('me@example.com');
    fetchMock.mockImplementation(async (url: string) => (url === '/api/session'
      ? Response.json({ user: { id: 'u1', email: 'me@example.com' } })
      : new Response('{}', { status: 500 })));
    render(<VerifyEmailForm />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Could not sign out. Please try again.')).toBeTruthy();
    expect(navigateWithReload).not.toHaveBeenCalled();
  });
});
