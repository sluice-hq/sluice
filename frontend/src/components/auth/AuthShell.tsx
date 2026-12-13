import type { ReactNode } from 'react';
import { SluiceBrand } from '@/components/brand/SluiceBrand';
import { DecisionPath } from '@/components/domain/DecisionPath';
import { exampleAllowedPath } from '@/components/domain/example-paths';

// A server component: the frame and the example path cost no JavaScript. Only the form passed in as children is client code.
export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1fr)_minmax(28rem,0.9fr)]">
      <section className="hidden border-r border-border bg-card px-10 py-10 lg:flex lg:flex-col xl:px-[8vw]">
        <SluiceBrand href="/" size="medium" />
        <div className="my-auto max-w-xl pb-14">
          <DecisionPath gates={exampleAllowedPath} showMetrics label="Example decision path" />
        </div>
      </section>

      <section className="flex items-center justify-center px-5 py-8 sm:px-8 lg:px-12">
        <div className="w-full max-w-md">
          <SluiceBrand href="/" size="small" className="mb-12 lg:hidden" />
          <h1 id="auth-heading" className="text-2xl font-bold tracking-tight">{title}</h1>
          {children}
        </div>
      </section>
    </main>
  );
}
