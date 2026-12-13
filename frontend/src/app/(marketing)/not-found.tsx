import Link from 'next/link';
import { EmptyState } from '@/components/domain/EmptyState';
import { CenteredPage } from '@/components/layout/CenteredPage';
import { buttonVariants } from '@/components/ui/button-variants';

export default function MarketingNotFound() {
  return (
    <CenteredPage>
      <EmptyState
        title="Page not found"
        description="This page does not exist."
        action={<Link href="/" className={buttonVariants()}>Back to home</Link>}
      />
    </CenteredPage>
  );
}
