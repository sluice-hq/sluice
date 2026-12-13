'use client';

import { useEffect } from 'react';
import { PublicNotice, noticeActionClass } from '@/components/layout/PublicNotice';

export default function MarketingError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <PublicNotice title="Something went wrong" action={<button type="button" className={noticeActionClass} onClick={() => retry()}>Try again</button>} />;
}
