import Link from 'next/link';
import { EmptyState } from '@/components/domain/EmptyState';
import { CenteredPage } from '@/components/layout/CenteredPage';
import { buttonVariants } from '@/components/ui/button-variants';

export default function AuthNotFound() {
  return (
    <CenteredPage>
      <EmptyState
        title="Page not found"
        description="This page does not exist."
        action={<Link href="/login" className={buttonVariants()}>Back to sign in</Link>}
      />
    </CenteredPage>
  );
}
