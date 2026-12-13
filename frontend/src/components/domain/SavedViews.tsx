'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useId, useState, useSyncExternalStore, type FormEvent } from 'react';
import { Bookmark, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSelectedProjectId } from '@/hooks/useSelectedProjectId';
import {
  MAX_SAVED_VIEWS, MAX_VIEW_NAME_LENGTH, parseViews, removeView, saveView, savedViewsKey, subscribeToSavedViews, viewQuery,
  type SaveFailure, type SavedViewPage,
} from '@/lib/saved-views';

const messages: Record<SaveFailure, string> = {
  name: 'Enter a name for this view.',
  filters: 'Apply a filter first.',
  limit: `A page keeps ${MAX_SAVED_VIEWS} views. Remove one to save another.`,
  storage: 'This browser would not store the view.',
};

// The server and the first browser render show no views; the stored ones appear right after hydration.
const noViews: string | null = null;

/** Saved filter combinations for one list page: links above the table, and a control to save the current filters. */
export function SavedViews({ page }: { page: SavedViewPage }) {
  const projectId = useSelectedProjectId();
  const searchParams = useSearchParams();
  const current = viewQuery(searchParams.toString());
  const inputId = useId();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const raw = useSyncExternalStore(
    subscribeToSavedViews,
    () => (projectId ? window.localStorage.getItem(savedViewsKey(projectId, page)) : null),
    () => noViews,
  );
  const views = parseViews(raw);
  const basePath = `/${page}`;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!projectId) return;
    const result = saveView(window.localStorage, projectId, page, name, searchParams.toString());
    if (!result.ok) {
      setError(messages[result.reason]);
      return;
    }
    setName('');
    setError('');
    setAdding(false);
  }

  if (!projectId) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-slot="saved-views">
      {views.length > 0 ? (
        <nav aria-label="Saved views">
          <ul className="flex flex-wrap items-center gap-2">
            {views.map((view) => {
              const active = view.query === current;
              return (
                <li key={view.name} className="inline-flex h-8 items-center rounded-md border border-border-strong text-sm">
                  <Link
                    href={`${basePath}?${view.query}`}
                    aria-current={active ? 'page' : undefined}
                    className={`rounded-l-md px-2.5 leading-8 hover:bg-muted ${active ? 'font-semibold text-foreground' : 'text-link'}`}
                  >
                    {view.name}
                  </Link>
                  <button
                    type="button"
                    aria-label={`Remove saved view ${view.name}`}
                    onClick={() => removeView(window.localStorage, projectId, page, view.name)}
                    className="grid h-8 w-7 place-items-center rounded-r-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
      {adding ? (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2" aria-label="Save view">
          <label htmlFor={inputId} className="sr-only">View name</label>
          <Input
            id={inputId}
            value={name}
            onChange={(event) => { setName(event.target.value); setError(''); }}
            maxLength={MAX_VIEW_NAME_LENGTH}
            placeholder="View name"
            autoFocus
            className="h-8 w-48"
          />
          <Button type="submit" size="sm">Save</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setAdding(false); setName(''); setError(''); }}>Cancel</Button>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </form>
      ) : (
        <Button type="button" size="sm" variant="outline" disabled={!current} onClick={() => setAdding(true)}>
          <Bookmark aria-hidden="true" />
          Save view
        </Button>
      )}
    </div>
  );
}
