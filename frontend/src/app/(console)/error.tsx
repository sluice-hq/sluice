'use client';

import { useEffect } from 'react';
import { EmptyState } from '@/components/domain/EmptyState';
import { buttonVariants } from '@/components/ui/button-variants';

export default function ConsoleError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <EmptyState
      title="Something went wrong"
      description="This page could not be shown."
      action={<button type="button" className={buttonVariants()} onClick={() => retry()}>Try again</button>}
    />
  );
}
