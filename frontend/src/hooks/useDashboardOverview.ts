import { useQuery } from '@tanstack/react-query';
import { getDashboardOverview } from '@/api/dashboard';
import { pauseWhenHidden } from '@/lib/polling';

// The overview page and the onboarding checklist both read the dashboard counters. They share this one query key,
// so the data is fetched, and polled, once.
export function useDashboardOverview({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['dashboard'],
    queryFn: getDashboardOverview,
    refetchInterval: 5000,
    ...pauseWhenHidden,
    enabled,
  });
}
