'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Boxes,
  CodeXml,
  ImageIcon,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Scale,
  Settings,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from 'lucide-react';
import { csrfFetch } from '@/lib/csrf';
import { cn } from '@/lib/utils';
import { SluiceBrand } from '@/components/brand/SluiceBrand';
import { ActionStatus } from '@/components/ui/action-status';
import { AppShellSkeleton } from '@/components/layout/AppShellSkeleton';
import { navigateWithReload } from '@/lib/navigation';
import { consolePages } from '@/lib/console-pages';
import { readRailCollapsed, setRailCollapsed, subscribeToRail } from '@/lib/rail';
import { ThemeSwitch } from '@/components/layout/ThemeSwitch';
import { CommandHost } from '@/components/command/CommandHost';

const navigationIcons: Record<string, LucideIcon> = {
  '/app': LayoutDashboard,
  '/decisions': Scale,
  '/media': ImageIcon,
  '/runs': Activity,
  '/policies': SlidersHorizontal,
  '/processors': Boxes,
  '/developers': CodeXml,
  '/settings': Settings,
};

const navigation = consolePages
  .filter((page) => page.navigation)
  .map((page) => ({ name: page.name, href: page.href, icon: navigationIcons[page.href] }));

type SessionAction = 'project' | 'logout' | null;

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sessionAction, setSessionAction] = useState<SessionAction>(null);
  const [sessionError, setSessionError] = useState('');
  const [sessionMessage, setSessionMessage] = useState('');
  const collapsed = useSyncExternalStore(subscribeToRail, () => readRailCollapsed(), () => false);
  const { data: session, isLoading, isFetching, isError } = useQuery<Session>({
    queryKey: ['session'],
    queryFn: async () => {
      const response = await fetch('/api/session', { cache: 'no-store' });
      if (!response.ok) throw new Error('Not signed in');
      return response.json();
    },
    retry: false,
    // The server renders the frame from its own read of the session. Read it again once in the browser, because this
    // route also renews the CSRF cookie and repairs a stale project cookie, which a server render cannot do.
    refetchOnMount: 'always',
    // While verification is pending, always re-read the session on return so a just-verified user is not bounced
    // back to /verify-email by a cached "required" answer.
    staleTime: (query) => (query.state.data?.emailVerificationRequired ? 0 : 30_000),
  });
  // Act only on a settled answer; a refetch of a cached "required" session may be about to say otherwise.
  const verificationRequired = Boolean(session?.emailVerificationRequired) && !isFetching;

  useEffect(() => {
    if (isError) router.replace('/login');
  }, [isError, router]);

  // /verify-email lives outside the console layout, so it renders without this check and cannot redirect back to itself.
  useEffect(() => {
    if (verificationRequired) router.replace('/verify-email');
  }, [router, verificationRequired]);

  useEffect(() => {
    if (!sessionMessage || sessionAction) return;
    const timeout = window.setTimeout(() => setSessionMessage(''), 4_000);
    return () => window.clearTimeout(timeout);
  }, [sessionAction, sessionMessage]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setMobileMenuOpen(false); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  if (isLoading || !session || session.emailVerificationRequired) {
    // An unverified session is refused by the API everywhere except /auth/me, so render no app pages for it.
    return <AppShellSkeleton />;
  }

  const activeSession = session;
  const selectedProject = activeSession.projects.find((project) => project.id === activeSession.selectedProjectId);

  async function selectProject(projectId: string) {
    if (sessionAction || projectId === activeSession.selectedProjectId) return;
    const nextProject = activeSession.projects.find((project) => project.id === projectId);
    setSessionAction('project');
    setSessionError('');
    setSessionMessage(`Switching to ${nextProject?.name ?? 'project'}...`);
    try {
      const response = await csrfFetch('/api/session/project', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId }) });
      if (!response.ok) throw new Error('Could not switch project. Your current session is still active.');
      const sessionResponse = await fetch('/api/session');
      if (!sessionResponse.ok) throw new Error('Project switched, but fresh project data could not be loaded. Refresh to continue.');
      const refreshedSession = await sessionResponse.json() as Session;
      queryClient.setQueryData<Session>(['session'], refreshedSession);
      await queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
      setSessionMessage(`Switched to ${nextProject?.name ?? 'project'}.`);
    } catch (cause) {
      setSessionMessage('');
      setSessionError(cause instanceof Error ? cause.message : 'Could not switch project.');
    }
    finally { setSessionAction(null); }
  }

  async function logout() {
    if (sessionAction) return;
    setSessionAction('logout'); setSessionError(''); setSessionMessage('Signing out...');
    try {
      const response = await csrfFetch('/api/session/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Could not sign out. Please try again.');
      queryClient.removeQueries({ queryKey: ['session'] });
      navigateWithReload('/login');
    } catch (cause) {
      setSessionMessage('');
      setSessionError(cause instanceof Error ? cause.message : 'Could not sign out.');
    }
    finally { setSessionAction(null); }
  }

  const navigationLinks = (compact: boolean) => navigation.map((item) => {
    const isActive = pathname === item.href || (pathname.startsWith(`${item.href}/`) && item.href !== '/');
    return (
      <Link
        key={item.name}
        href={item.href}
        onClick={() => setMobileMenuOpen(false)}
        aria-current={isActive ? 'page' : undefined}
        title={compact ? item.name : undefined}
        className={cn(
          'flex h-10 items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors',
          compact && 'justify-center px-0',
          isActive
            ? 'bg-sidebar-primary text-sidebar-primary-foreground ring-1 ring-sidebar-border'
            : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
        )}
      >
        <item.icon className="size-[1.125rem] shrink-0" aria-hidden="true" />
        <span className={cn(compact && 'sr-only')}>{item.name}</span>
      </Link>
    );
  });

  return (
    <div className="min-h-screen bg-background text-foreground antialiased selection:bg-primary/30">
      <a
        href="#main-content"
        className="sr-only fixed left-4 top-4 z-50 rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-lg focus:not-sr-only"
      >
        Skip to main content
      </a>

      <aside
        data-slot="rail"
        data-collapsed={collapsed}
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-150 md:flex',
          collapsed ? 'w-[4.5rem]' : 'w-60',
        )}
      >
        <div className={cn('flex h-14 shrink-0 items-center', collapsed ? 'justify-center' : 'px-5')}>
          <SluiceBrand href="/app" size="rail" iconOnly={collapsed} />
        </div>
        <nav aria-label="Main navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {navigationLinks(collapsed)}
        </nav>
        <div className="space-y-2 border-t border-sidebar-border p-3">
          <button
            type="button"
            onClick={() => setRailCollapsed(!collapsed)}
            title={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            className={cn(
              'flex h-10 w-full items-center gap-3 rounded-control px-3 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              collapsed && 'justify-center px-0',
            )}
          >
            {collapsed ? <PanelLeftOpen className="size-[1.125rem]" aria-hidden="true" /> : <PanelLeftClose className="size-[1.125rem]" aria-hidden="true" />}
            <span className={cn(collapsed && 'sr-only')}>{collapsed ? 'Expand navigation' : 'Collapse navigation'}</span>
          </button>
          <ProjectSwitcher id="desktop-project" session={session} collapsed={collapsed} onChange={selectProject} disabled={sessionAction !== null} busy={sessionAction === 'project'} />
          <AccountMenu session={session} role={selectedProject?.role} collapsed={collapsed} onLogout={logout} disabled={sessionAction !== null} />
        </div>
      </aside>

      <div className={cn('min-h-screen transition-[padding] duration-150', collapsed ? 'md:pl-[4.5rem]' : 'md:pl-60')}>
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-background px-4 md:px-8">
          <SluiceBrand href="/app" size="small" className="mr-auto md:hidden" />
          <div className="md:mr-auto"><CommandHost /></div>
          <ThemeSwitch className="hidden md:inline-flex" />
          <button
            type="button"
            className="inline-grid size-10 place-items-center rounded-control border border-border bg-card text-foreground transition-colors hover:bg-muted md:hidden"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
          </button>
        </header>

        {mobileMenuOpen && (
          <div className="fixed inset-x-0 bottom-0 top-14 z-20 overflow-y-auto bg-sidebar px-4 pb-6 pt-3 md:hidden">
            <nav aria-label="Mobile navigation" className="space-y-1">{navigationLinks(false)}</nav>
            <div className="mt-4 space-y-3 border-t border-sidebar-border pt-4">
              <ProjectSwitcher id="mobile-project" session={session} collapsed={false} onChange={selectProject} disabled={sessionAction !== null} busy={sessionAction === 'project'} />
              <ThemeSwitch />
              <div className="flex items-center gap-3">
                <Avatar email={session.user.email} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{session.user.email}</p>
                  <p className="text-xs text-muted-foreground">{roleLabel(selectedProject?.role)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                disabled={sessionAction !== null}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-control border border-border-strong text-sm font-semibold text-foreground transition-colors hover:bg-sidebar-accent disabled:opacity-50"
              >
                <LogOut className="size-4" aria-hidden="true" />
                {sessionAction === 'logout' ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </div>
        )}

        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1500px] px-4 py-6 focus:outline-none sm:px-6 md:px-8 md:py-8">{children}</main>
      </div>

      {(sessionError || sessionMessage) && (
        <div className="fixed bottom-4 right-4 z-40 max-w-sm rounded-container border border-border bg-popover px-4 py-3 shadow-lg shadow-black/20">
          <ActionStatus
            kind={sessionError ? 'error' : sessionAction ? 'pending' : 'success'}
            message={sessionError || sessionMessage}
          />
        </div>
      )}
    </div>
  );
}

// "OWNER" -> "Owner": sentence case, like every other label.
function roleLabel(role?: string): string {
  if (!role) return 'Member';
  return role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
}

function Avatar({ email }: { email: string }) {
  return (
    <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold text-foreground">
      {email.slice(0, 2).toUpperCase()}
    </span>
  );
}

// A native <select>, so the browser's own picker and keyboard handling do the work. Collapsed, the select stays in
// place, invisible over a small badge with the project's initial: it is still the control that is focused and clicked.
function ProjectSwitcher({
  id,
  session,
  collapsed,
  onChange,
  disabled,
  busy,
}: {
  id: string;
  session: Session;
  collapsed: boolean;
  onChange: (projectId: string) => Promise<void>;
  disabled: boolean;
  busy: boolean;
}) {
  const selected = session.projects.find((project) => project.id === session.selectedProjectId);
  return (
    <div className={cn('relative', collapsed && 'mx-auto size-10 rounded-control focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring')}>
      <label className="sr-only" htmlFor={id}>Selected project</label>
      <select
        id={id}
        value={session.selectedProjectId || ''}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-busy={busy}
        title={collapsed ? selected?.name : undefined}
        className={cn(
          'rounded-control border border-input bg-card text-sm text-foreground transition-colors',
          collapsed ? 'absolute inset-0 size-full cursor-pointer opacity-0' : 'h-10 w-full px-3',
        )}
      >
        {session.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
      {collapsed && (
        <span aria-hidden="true" className="pointer-events-none grid size-10 place-items-center rounded-control border border-input bg-card text-sm font-semibold text-foreground">
          {(selected?.name ?? '?').slice(0, 1).toUpperCase()}
        </span>
      )}
    </div>
  );
}

// A disclosure rather than an ARIA menu: one action today, and a plain button in a labelled group is the simpler
// thing for keyboard and screen reader users. Closes on Escape, on a click elsewhere and when focus leaves.
function AccountMenu({
  session,
  role,
  collapsed,
  onLogout,
  disabled,
}: {
  session: Session;
  role?: string;
  collapsed: boolean;
  onLogout: () => Promise<void>;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={collapsed ? session.user.email : undefined}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          'flex w-full items-center gap-3 rounded-control p-1.5 text-left transition-colors hover:bg-sidebar-accent',
          collapsed && 'justify-center',
        )}
      >
        <span className="sr-only">Account menu</span>
        <Avatar email={session.user.email} />
        {!collapsed && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground">{session.user.email}</span>
            <span className="block text-xs text-muted-foreground">{roleLabel(role)}</span>
          </span>
        )}
      </button>
      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="Account"
          className={cn(
            'absolute z-40 w-60 rounded-container border border-border bg-popover p-2 text-popover-foreground shadow-lg shadow-black/30',
            collapsed ? 'bottom-0 left-full ml-3' : 'bottom-full left-0 mb-2 w-full',
          )}
        >
          {collapsed && (
            <div className="px-2 pb-2 pt-1">
              <p className="truncate text-sm font-medium">{session.user.email}</p>
              <p className="text-xs text-muted-foreground">{roleLabel(role)}</p>
            </div>
          )}
          <button
            type="button"
            onClick={onLogout}
            disabled={disabled}
            className="flex h-10 w-full items-center gap-3 rounded-control px-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

interface Session {
  user: { id: string; email: string; createdAt: string };
  projects: Array<{ id: string; name: string; role: string }>;
  selectedProjectId?: string;
  emailVerified?: boolean;
  emailVerificationRequired?: boolean;
}
