import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Session } from '@/api/session';

/**
 * When /api/session replaced a stale project cookie, lists fetched before it ran used the old project. Read them
 * again, once per such response; the session itself is what just answered, so it is left alone.
 */
export function useProjectRepair(session: Session | undefined, dataUpdatedAt: number) {
  const queryClient = useQueryClient();
  const handled = useRef(0);
  const repaired = Boolean(session?.projectRepaired);

  useEffect(() => {
    if (!repaired || dataUpdatedAt === handled.current) return;
    handled.current = dataUpdatedAt;
    void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
  }, [dataUpdatedAt, queryClient, repaired]);
}
