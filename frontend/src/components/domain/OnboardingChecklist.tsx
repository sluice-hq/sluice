'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Check, Circle, KeyRound, Rocket, Workflow } from 'lucide-react';
import { listApiKeys } from '@/api/identity';
import { getPublishedPipelines } from '@/api/pipelines';
import { useDashboardOverview } from '@/hooks/useDashboardOverview';

interface Session {
  projects: Array<{ id: string; name: string }>;
  selectedProjectId?: string;
}

export function OnboardingChecklist() {
  const sessionQuery = useQuery<Session>({
    queryKey: ['session'],
    queryFn: async () => {
      const response = await fetch('/api/session', { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not load the selected project.');
      return response.json();
    },
  });
  const projectId = sessionQuery.data?.selectedProjectId;
  const keysQuery = useQuery({
    queryKey: ['api-keys', projectId],
    queryFn: () => listApiKeys(projectId!),
    enabled: Boolean(projectId),
  });
  const pipelinesQuery = useQuery({ queryKey: ['published-pipelines', projectId], queryFn: getPublishedPipelines, enabled: Boolean(projectId) });
  const runsQuery = useDashboardOverview({ enabled: Boolean(projectId) });

  const loading = sessionQuery.isLoading || keysQuery.isLoading || pipelinesQuery.isLoading || runsQuery.isLoading;
  const failed = sessionQuery.isError || keysQuery.isError || pipelinesQuery.isError || runsQuery.isError;
  // Most projects finished onboarding long ago and render nothing here, so a placeholder would only push the
  // overview down and then snap it back on every visit. A new project's checklist appears once its data is in.
  if (loading) return null;
  if (failed || !projectId) {
    return <div role="alert" className="rounded-xl border border-block-line bg-block-subtle p-4 text-sm text-destructive">Onboarding progress could not be loaded. Refresh to try again.</div>;
  }

  const steps = [
    { title: 'Create an API key', description: 'Generate a project-scoped key and save its one-time secret.', done: (keysQuery.data ?? []).some((key) => !key.revokedAt), href: '/settings', icon: KeyRound },
    { title: 'Publish a pipeline', description: 'Publish an immutable version with the stable alias.', done: (pipelinesQuery.data ?? []).length > 0, href: '/policies', icon: Workflow },
    { title: 'Complete your first run', description: 'Use the API flow and wait for a successful terminal result.', done: (runsQuery.data?.completedJobs ?? 0) > 0, href: '/developers', icon: Rocket },
  ];
  if (steps.every((step) => step.done)) return null;
  const project = sessionQuery.data?.projects.find((candidate) => candidate.id === projectId);

  return (
    <section aria-labelledby="onboarding-title" className="rounded-2xl border border-primary/25 bg-card p-5 sm:p-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div><p className="text-xs font-semibold text-link">First-run checklist</p><h2 id="onboarding-title" className="mt-2 text-xl font-semibold">Start your first integration</h2><p className="mt-1 text-sm text-muted-foreground">Live progress for {project?.name ?? 'the selected project'}.</p></div>
        <Link href="/developers" className="text-sm font-semibold text-link underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Open Developers</Link>
      </div>
      <ol className="mt-5 grid gap-3 lg:grid-cols-3">
        {steps.map((step) => <li key={step.title} className="rounded-xl border border-border/80 bg-card/80 p-4"><div className="flex items-start gap-3">{step.done ? <Check className="mt-0.5 size-5 text-allow" aria-label="Complete" /> : <Circle className="mt-0.5 size-5 text-muted-foreground" aria-label="Not complete" />}<div><div className="flex items-center gap-2"><step.icon className="size-4 text-link" aria-hidden="true" /><Link href={step.href} className="font-medium hover:text-link">{step.title}</Link></div><p className="mt-1 text-xs leading-5 text-muted-foreground">{step.description}</p></div></div></li>)}
      </ol>
    </section>
  );
}
