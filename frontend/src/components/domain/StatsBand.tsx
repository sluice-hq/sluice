import Link from 'next/link';
import type { StatFigure } from '@/lib/dashboard-mapper';
import { cn } from '@/lib/utils';

/**
 * One bordered band with a figure per cell, hairlines between them (the gap shows the band's border colour).
 * A figure with an href is a link to the list it counts.
 */
export function StatsBand({ figures }: { figures: StatFigure[] }) {
  return (
    <section aria-label="Totals" className="grid grid-cols-2 gap-px overflow-hidden rounded-container border border-border bg-border sm:grid-cols-5">
      {figures.map((figure) => {
        const content = (
          <>
            <span className="block text-sm text-muted-foreground">{figure.label}</span>{' '}
            <span data-numeric className="mt-1 block text-2xl font-semibold tabular-nums text-foreground lg:text-3xl">{figure.value}</span>
          </>
        );
        const cell = 'block bg-card px-5 py-4 last:col-span-2 sm:last:col-span-1';
        return figure.href ? (
          <Link key={figure.label} href={figure.href} className={cn(cell, 'transition-colors hover:bg-muted focus-visible:-outline-offset-2')}>{content}</Link>
        ) : (
          <div key={figure.label} className={cell}>{content}</div>
        );
      })}
    </section>
  );
}
