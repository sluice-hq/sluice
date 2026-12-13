import { Suspense } from 'react';
import Providers from '@/components/providers';
import AppShell from '@/components/layout/AppShell';
import { AppShellSkeleton } from '@/components/layout/AppShellSkeleton';
import { Prefetch } from '@/components/data/Prefetch';
import { serverSession } from '@/lib/session-data';

// The frame needs the session (user, projects, selected project) before it renders anything, so the server fetches
// it and the first HTML already holds the frame and the page. The pages prefetch their own data the same way.
export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <Suspense fallback={<AppShellSkeleton />}>
        <Prefetch queries={[{ queryKey: ['session'], queryFn: serverSession }]}>
          <AppShell>{children}</AppShell>
        </Prefetch>
      </Suspense>
    </Providers>
  );
}
