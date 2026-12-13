import { useQuery } from '@tanstack/react-query';
import { dashboardQuery } from '@/api/queries';
import { pauseWhenHidden } from '@/lib/polling';

// The overview page and the onboarding checklist both read the dashboard counters. They share this one query, the
// same definition the server prefetches, so the data is fetched, and polled, once.
export function useDashboardOverview({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    ...dashboardQuery(),
    refetchInterval: 5000,
    ...pauseWhenHidden,
    enabled,
  });
}
