import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pauseWhenHidden } from '@/lib/polling';

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('pauseWhenHidden', () => {
  it('stops interval fetches while the tab is hidden and resumes them when it is visible', async () => {
    const queryFn = vi.fn(async () => 'data');
    const client = new QueryClient();
    setVisibility('hidden');
    const observer = new QueryObserver(client, { queryKey: ['poll'], queryFn, refetchInterval: 10, ...pauseWhenHidden });
    const unsubscribe = observer.subscribe(() => undefined);

    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(queryFn).toHaveBeenCalledTimes(1); // the initial load only

    setVisibility('visible');
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(queryFn.mock.calls.length).toBeGreaterThan(2);
    unsubscribe();
    client.clear();
  });

  it('would keep polling in the background if the flag were true', async () => {
    const queryFn = vi.fn(async () => 'data');
    const client = new QueryClient();
    setVisibility('hidden');
    const observer = new QueryObserver(client, { queryKey: ['poll'], queryFn, refetchInterval: 10, refetchIntervalInBackground: true });
    const unsubscribe = observer.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(queryFn.mock.calls.length).toBeGreaterThan(2);
    unsubscribe();
    client.clear();
  });
});
