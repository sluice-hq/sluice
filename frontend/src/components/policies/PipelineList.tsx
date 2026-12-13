'use client';

import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type { PipelineSummary } from '@/api/pipelines';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { filterPipelines, type PipelineStateFilter } from '@/lib/pipeline-definition';
import { cn } from '@/lib/utils';

const fieldLabel = 'grid gap-1.5 text-xs font-medium text-muted-foreground';
const note = 'rounded-lg border border-dashed border-border-strong p-3 text-sm text-muted-foreground';

/** The project's pipelines with a search and a state filter. Choosing one, or New pipeline, is the parent's business. */
export function PipelineList({ pipelines, loading, failed, selected, busy, onSelect }: {
  pipelines: PipelineSummary[]; loading: boolean; failed: boolean; selected: string; busy: boolean; onSelect: (slug: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [state, setState] = useState<PipelineStateFilter>('all');
  const visible = useMemo(() => filterPipelines(pipelines, search, state), [pipelines, search, state]);

  return (
    <aside aria-label="Pipelines" className="space-y-3 rounded-container border border-border bg-card p-4 lg:sticky lg:top-4 lg:self-start">
      <Button type="button" onClick={() => onSelect('')} disabled={busy} className="w-full"><Plus aria-hidden="true" />New pipeline</Button>
      <label className={fieldLabel}>
        Search pipelines
        <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or slug" />
      </label>
      <label className={fieldLabel}>
        Pipeline state
        <NativeSelect value={state} onChange={(event) => setState(event.target.value as PipelineStateFilter)}>
          <option value="all">All states</option>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
        </NativeSelect>
      </label>
      <p className="text-xs text-muted-foreground" aria-live="polite">Showing {visible.length} of {pipelines.length} pipelines</p>
      {loading && <div aria-hidden="true" className="space-y-2"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>}
      {failed && <p role="alert" className={note}>Pipelines could not be loaded.</p>}
      <ul className="space-y-2">
        {visible.map((item) => {
          const current = selected === item.slug;
          return (
            <li key={item.id}>
              <button
                type="button" onClick={() => onSelect(item.slug)} disabled={busy} aria-current={current ? 'true' : undefined}
                className={cn(
                  'w-full cursor-pointer rounded-lg border p-3 text-left transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50',
                  current ? 'border-primary bg-muted ring-1 ring-primary' : 'border-border-strong',
                )}
              >
                <span className="block text-sm font-semibold">{item.name}</span>
                <span className="block break-all font-mono text-xs text-muted-foreground">{item.slug}</span>
                <span className="mt-1.5 flex flex-wrap gap-1">
                  {item.draftVersion !== null && <Badge variant="outline">Draft v{item.draftVersion}</Badge>}
                  {item.stableVersion !== null && <Badge variant="outline">Published v{item.stableVersion}</Badge>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {pipelines.length > 0 && visible.length === 0 && <p className={note}>No pipelines match this search and state.</p>}
      {!loading && !failed && pipelines.length === 0 && <p className={note}>No pipelines yet.</p>}
    </aside>
  );
}
