import { useQuery } from '@tanstack/react-query';

interface Session {
  selectedProjectId?: string;
}

/** The project the user has selected, from the same ['session'] query the shell reads. Undefined until it loads. */
export function useSelectedProjectId(): string | undefined {
  const { data } = useQuery<Session>({
    queryKey: ['session'],
    queryFn: async () => {
      const response = await fetch('/api/session', { cache: 'no-store' });
      if (!response.ok) throw new Error('Not signed in');
      return response.json();
    },
    retry: false,
    staleTime: 30_000,
  });
  return data?.selectedProjectId;
}
