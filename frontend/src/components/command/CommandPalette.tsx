'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@base-ui/react/dialog';
import { Search } from 'lucide-react';
import { filterCommands } from '@/lib/command-filter';
import { consolePages } from '@/lib/console-pages';
import { globalShortcuts, keyLabel, paletteShortcuts, type ShortcutInfo } from '@/lib/shortcuts';
import { setThemePreference } from '@/lib/theme';
import type { CommandMode } from './CommandHost';

interface Command {
  id: string;
  label: string;
  keywords: readonly string[];
  /** Shown at the right of the row. */
  hint: string;
  run: () => void;
}

interface Props {
  mode: CommandMode | null;
  onModeChange: (mode: CommandMode | null) => void;
  apple: boolean;
}

const popupClass =
  'fixed left-1/2 top-[12vh] z-50 flex max-h-[76vh] w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg shadow-black/30 transition-[opacity,scale] duration-100 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0';
const backdropClass = 'fixed inset-0 z-50 bg-black/50 transition-opacity duration-100 data-ending-style:opacity-0 data-starting-style:opacity-0';

export default function CommandPalette({ mode, onModeChange, apple }: Props) {
  return (
    <>
      <Dialog.Root open={mode === 'palette'} onOpenChange={(open) => { if (!open) onModeChange(null); }}>
        <Dialog.Portal>
          <Dialog.Backdrop className={backdropClass} />
          <Dialog.Popup className={popupClass}>
            <Dialog.Title className="sr-only">Search or jump to</Dialog.Title>
            <PaletteBody onClose={() => onModeChange(null)} onShowHelp={() => onModeChange('help')} />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={mode === 'help'} onOpenChange={(open) => { if (!open) onModeChange(null); }}>
        <Dialog.Portal>
          <Dialog.Backdrop className={backdropClass} />
          <Dialog.Popup className={popupClass}>
            <ShortcutHelp apple={apple} />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function PaletteBody({ onClose, onShowHelp }: { onClose: () => void; onShowHelp: () => void }) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const commands = useMemo<Command[]>(() => [
    ...consolePages.map((page) => ({
      id: `page:${page.href}`,
      label: page.name,
      keywords: page.keywords,
      hint: page.href,
      run: () => router.push(page.href),
    })),
    { id: 'theme:light', label: 'Use light theme', keywords: ['appearance', 'switch', 'day'], hint: 'Theme', run: () => setThemePreference('light') },
    { id: 'theme:dark', label: 'Use dark theme', keywords: ['appearance', 'switch', 'night'], hint: 'Theme', run: () => setThemePreference('dark') },
    { id: 'theme:system', label: 'Match system theme', keywords: ['appearance', 'switch', 'auto'], hint: 'Theme', run: () => setThemePreference('system') },
    { id: 'help', label: 'Keyboard shortcuts', keywords: ['keys', 'help', 'hotkeys'], hint: '?', run: onShowHelp },
  ], [router, onShowHelp]);

  const results = useMemo(() => filterCommands(commands, query), [commands, query]);
  const activeIndex = Math.min(active, Math.max(results.length - 1, 0));
  const activeId = results[activeIndex] ? `${listId}-${activeIndex}` : undefined;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function choose(command: Command | undefined) {
    if (!command) return;
    // Theme changes and the help dialog replace this dialog themselves; pages need it closed first.
    if (command.id.startsWith('page:')) onClose();
    command.run();
    if (command.id.startsWith('theme:')) onClose();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(results.length ? (activeIndex + 1) % results.length : 0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(results.length ? (activeIndex - 1 + results.length) % results.length : 0);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(results[activeIndex]);
    }
  }

  return (
    <>
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          type="text"
          role="combobox"
          aria-label="Search or jump to"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          placeholder="Search pages and actions"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setActive(0); }}
          onKeyDown={onKeyDown}
          className="h-12 w-full bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>
      <ul id={listId} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
        {results.map((command, index) => (
          <li
            key={command.id}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === activeIndex}
            onMouseMove={() => setActive(index)}
            onClick={() => choose(command)}
            className="flex cursor-pointer items-center justify-between gap-4 rounded-lg px-3 py-2.5 text-sm aria-selected:bg-muted"
          >
            <span className="truncate">{command.label}</span>
            <span className={command.id.startsWith('page:') ? 'truncate font-mono text-xs text-muted-foreground' : 'text-xs text-muted-foreground'}>{command.hint}</span>
          </li>
        ))}
        {results.length === 0 && <li role="presentation" className="px-3 py-6 text-center text-sm text-muted-foreground">No matches</li>}
      </ul>
      <div role="status" className="sr-only">{results.length === 1 ? '1 result' : `${results.length} results`}</div>
    </>
  );
}

function Keys({ keys, apple }: { keys: ShortcutInfo['keys']; apple: boolean }) {
  return (
    <span className="flex shrink-0 gap-1">
      {keys.map((key) => (
        <kbd key={key} className="min-w-6 rounded-sm border border-border-strong px-1.5 text-center font-mono text-xs">{keyLabel(key, apple)}</kbd>
      ))}
    </span>
  );
}

function ShortcutHelp({ apple }: { apple: boolean }) {
  return (
    <div className="overflow-y-auto p-5">
      <Dialog.Title className="text-lg font-semibold">Keyboard shortcuts</Dialog.Title>
      <Section title="Anywhere" shortcuts={globalShortcuts} apple={apple} />
      <Section title="In search" shortcuts={paletteShortcuts} apple={apple} />
      <div className="mt-5 flex justify-end">
        <Dialog.Close className="inline-flex h-10 items-center rounded-lg border border-border-strong px-4 text-sm font-semibold transition-colors hover:bg-muted">Close</Dialog.Close>
      </div>
    </div>
  );
}

function Section({ title, shortcuts, apple }: { title: string; shortcuts: readonly ShortcutInfo[]; apple: boolean }) {
  return (
    <section className="mt-4">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      <dl className="mt-2 divide-y divide-border">
        {shortcuts.map((shortcut) => (
          <div key={shortcut.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
            <dt>{shortcut.description}</dt>
            <dd><Keys keys={shortcut.keys} apple={apple} /></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
