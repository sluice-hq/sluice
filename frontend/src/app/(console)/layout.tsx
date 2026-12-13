import Providers from '@/components/providers';
import AppShell from '@/components/layout/AppShell';

export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <AppShell>{children}</AppShell>
    </Providers>
  );
}
