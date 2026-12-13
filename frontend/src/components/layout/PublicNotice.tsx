import type { ReactNode } from 'react';

// Error and not-found screens for the public routes. Plain markup on purpose: the error boundary is part of every
// public page's JavaScript, so it must not pull icons, class merging or Base UI along.
export const noticeActionClass =
  'inline-flex h-10 items-center rounded-control bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover';

export function PublicNotice({ title, action }: { title: string; action: ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-background p-6 text-foreground">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <div className="mt-5">{action}</div>
      </div>
    </main>
  );
}
