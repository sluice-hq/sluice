'use client';

import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { Search } from 'lucide-react';
import { isApplePlatform, isEditableTarget, keyLabel, matchShortcut } from '@/lib/shortcuts';

export type CommandMode = 'palette' | 'help';

// The palette and the shortcut help live in their own chunk. Nothing here imports them statically, so no page
// carries their code until someone opens one: the chunk loads on first open, or earlier when the trigger is hovered
// or focused.
const loadPalette = () => import('./CommandPalette');
const CommandPalette = lazy(loadPalette);

const noopSubscribe = () => () => {};

/** The header button, the global key listener, and the lazily loaded dialogs. Mounted once, in the console shell. */
export function CommandHost() {
  const [mode, setMode] = useState<CommandMode | null>(null);
  // Stays true after the first open so the dialog can animate out and give focus back.
  const [requested, setRequested] = useState(false);
  const apple = useSyncExternalStore(noopSubscribe, isApplePlatform, () => false);

  function open(next: CommandMode) {
    setRequested(true);
    setMode(next);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return;
      const action = matchShortcut(event);
      if (!action) return;
      if (action === 'help' && isEditableTarget(event.target)) return;
      event.preventDefault();
      setRequested(true);
      if (action === 'palette') setMode((current) => (current === 'palette' ? null : 'palette'));
      else setMode((current) => current ?? 'help');
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        data-slot="command-trigger"
        aria-label="Search or jump to"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={() => open('palette')}
        onPointerEnter={loadPalette}
        onFocus={loadPalette}
        className="inline-flex h-10 items-center gap-3 rounded-lg border border-border-strong bg-card px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Search className="size-4" aria-hidden="true" />
        <span className="hidden lg:inline">Search or jump to</span>
        <kbd className="hidden rounded-sm border border-border-strong px-1.5 text-xs lg:inline" aria-hidden="true">
          {keyLabel('Mod', apple)} K
        </kbd>
      </button>
      {requested && (
        <Suspense fallback={null}>
          <CommandPalette mode={mode} onModeChange={setMode} apple={apple} />
        </Suspense>
      )}
    </>
  );
}
