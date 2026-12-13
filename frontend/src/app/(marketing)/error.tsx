'use client';

import { useEffect } from 'react';
import { EmptyState } from '@/components/domain/EmptyState';
import { CenteredPage } from '@/components/layout/CenteredPage';
import { buttonVariants } from '@/components/ui/button-variants';

export default function MarketingError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <CenteredPage>
      <EmptyState
        title="Something went wrong"
        description="This page could not be shown."
        action={<button type="button" className={buttonVariants()} onClick={() => retry()}>Try again</button>}
      />
    </CenteredPage>
  );
}
