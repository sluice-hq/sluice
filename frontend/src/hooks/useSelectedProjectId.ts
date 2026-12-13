import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from '@/api/session';

/** The project the user has selected, from the same ['session'] query the shell reads. Undefined until it loads. */
export function useSelectedProjectId(): string | undefined {
  const { data } = useQuery(sessionQuery);
  return data?.selectedProjectId;
}
