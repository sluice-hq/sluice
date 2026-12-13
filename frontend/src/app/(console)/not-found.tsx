import Link from 'next/link';
import { EmptyState } from '@/components/domain/EmptyState';
import { buttonVariants } from '@/components/ui/button-variants';

export default function ConsoleNotFound() {
  return (
    <EmptyState
      title="Page not found"
      description="This page does not exist."
      action={<Link href="/app" className={buttonVariants()}>Back to overview</Link>}
    />
  );
}
