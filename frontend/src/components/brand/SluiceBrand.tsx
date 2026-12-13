import Link from 'next/link';
import { cn } from '@/lib/utils';

const sizes = {
  small: { image: 'size-8', text: 'text-base', gap: 'gap-2' },
  medium: { image: 'size-10', text: 'text-xl', gap: 'gap-2.5' },
  large: { image: 'size-10', text: 'text-[30px]', gap: 'gap-1' },
  rail: { image: 'size-7', text: 'text-lg', gap: 'gap-2.5' },
} as const;

/**
 * The mark and the name. A plain <img> on purpose: the mark is a small SVG that next/image could not make smaller,
 * and next/image would add its client code to every page that shows the brand, public pages included.
 */
export function SluiceBrand({
  href = '/',
  size = 'medium',
  className,
  iconOnly = false,
}: {
  href?: string;
  size?: keyof typeof sizes;
  className?: string;
  /** Hide the name and keep the mark, for the collapsed rail. The link keeps its accessible name. */
  iconOnly?: boolean;
}) {
  const variant = sizes[size];

  return (
    <Link
      href={href}
      data-slot="sluice-brand"
      aria-label="Sluice"
      className={cn(
        'inline-flex w-fit items-center rounded-md transition-opacity hover:opacity-90',
        variant.gap,
        className,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/sluice-mark.svg" alt="" width={42} height={42} decoding="async" className={cn('shrink-0 object-contain', variant.image)} />
      <span className={cn('font-bold tracking-tight text-foreground', variant.text, iconOnly && 'hidden')}>Sluice</span>
    </Link>
  );
}
