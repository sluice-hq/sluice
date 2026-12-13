import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { Session } from '@/api/session';
import { useProjectRepair } from '@/hooks/useProjectRepair';

const session: Session = { user: { id: 'u', email: 'a@b.c', createdAt: '' }, projects: [{ id: 'p', name: 'P', role: 'OWNER' }], selectedProjectId: 'p' };

function setup() {
  const client = new QueryClient();
  client.setQueryData(['session'], session);
  client.setQueryData(['runs', 0], { content: [] });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

const stateOf = (client: QueryClient, key: unknown[]) => client.getQueryState(key)!.isInvalidated;

describe('useProjectRepair', () => {
  it('invalidates every query except the session when the cookie was repaired', () => {
    const { client, wrapper } = setup();
    renderHook(() => useProjectRepair({ ...session, projectRepaired: true }, 1), { wrapper });
    expect(stateOf(client, ['runs', 0])).toBe(true);
    expect(stateOf(client, ['session'])).toBe(false);
  });

  it('does nothing when the cookie was fine', () => {
    const { client, wrapper } = setup();
    renderHook(() => useProjectRepair({ ...session, projectRepaired: false }, 1), { wrapper });
    renderHook(() => useProjectRepair(session, 2), { wrapper });
    expect(stateOf(client, ['runs', 0])).toBe(false);
  });

  it('acts once per response, and again for a new one', () => {
    const { client, wrapper } = setup();
    const repaired = { ...session, projectRepaired: true };
    const { rerender } = renderHook(({ at }) => useProjectRepair(repaired, at), { wrapper, initialProps: { at: 1 } });
    client.setQueryData(['runs', 0], { content: [] });
    rerender({ at: 1 });
    expect(stateOf(client, ['runs', 0])).toBe(false);
    rerender({ at: 2 });
    expect(stateOf(client, ['runs', 0])).toBe(true);
  });
});
