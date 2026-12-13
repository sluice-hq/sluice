'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ProcessorContract } from '@/api/processors';
import { Button } from '@/components/ui/button';
import { acceptsAll } from '@/lib/pipeline-definition';
import { cn } from '@/lib/utils';

/** Chooses the exact release for a step. Releases that cannot take the preceding output are listed but disabled. */
export function ProcessorPicker({ pickerId, processors, selected, acceptedInputs, onSelect }: {
  pickerId: string; processors: ProcessorContract[]; selected?: ProcessorContract; acceptedInputs: string[]; onSelect: (processor: ProcessorContract) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const needle = query.toLowerCase();
  const results = processors.filter((processor) => `${processor.displayName} ${processor.slug} ${processor.version} ${processor.category} ${processor.description} ${processor.input.mimeTypes.join(' ')} ${processor.output.mimeTypes.join(' ')}`.toLowerCase().includes(needle));
  const compatible = (processor: ProcessorContract) => acceptsAll(acceptedInputs, processor.input.mimeTypes);
  const groups = [...new Set(results.map((processor) => processor.category))].sort();
  const orderedResults = groups.flatMap((group) => results.filter((processor) => processor.category === group));
  const listId = `processor-options-${pickerId}`;

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  function choose(processor: ProcessorContract) {
    if (!compatible(processor)) return;
    onSelect(processor); setOpen(false); setQuery('');
    triggerRef.current?.focus();
  }

  return (
    <div ref={rootRef} className="relative grid gap-1.5 text-xs font-medium text-muted-foreground">
      <span>Exact processor release</span>
      <Button
        ref={triggerRef} type="button" variant="outline" aria-label="Select exact processor release" aria-haspopup="listbox"
        aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen((value) => !value)}
        className="w-full justify-between bg-card text-left font-normal"
      >
        <span className="truncate">{selected ? `${selected.displayName} v${selected.version}` : 'Choose a processor'}</span>
        <ChevronDown aria-hidden="true" className="text-muted-foreground" />
      </Button>
      {open && (
        <div className="absolute top-full z-20 mt-1 w-full min-w-72 rounded-container border border-border bg-popover p-2 shadow-lg shadow-black/10">
          <input
            autoFocus role="combobox" aria-label="Search enabled processor releases" aria-autocomplete="list" aria-expanded="true"
            aria-controls={listId} aria-activedescendant={orderedResults[highlighted] ? `${listId}-${highlighted}` : undefined}
            value={query} placeholder="Search name, category or file type"
            onChange={(event) => { setQuery(event.target.value); setHighlighted(0); }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); }
              if (event.key === 'ArrowDown') { event.preventDefault(); setHighlighted((value) => Math.min(value + 1, orderedResults.length - 1)); }
              if (event.key === 'ArrowUp') { event.preventDefault(); setHighlighted((value) => Math.max(value - 1, 0)); }
              if (event.key === 'Enter' && orderedResults[highlighted]) { event.preventDefault(); choose(orderedResults[highlighted]); }
            }}
            className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm font-normal text-foreground placeholder:text-muted-foreground"
          />
          <div id={listId} role="listbox" aria-label="Enabled processor releases" className="mt-2 max-h-72 overflow-y-auto">
            {groups.map((group) => (
              <div key={group} role="group" aria-label={group}>
                <p className="px-2 py-1 text-xs font-semibold text-muted-foreground">{group}</p>
                {orderedResults.map((processor, index) => processor.category === group && (
                  <Button
                    id={`${listId}-${index}`} role="option" aria-selected={`${processor.slug}@${processor.version}` === `${selected?.slug}@${selected?.version}`}
                    aria-disabled={!compatible(processor)} key={`${processor.slug}@${processor.version}`} type="button" variant="ghost"
                    disabled={!compatible(processor)} onClick={() => choose(processor)}
                    className={cn('h-auto w-full justify-start whitespace-normal px-2 py-2 text-left font-normal', index === highlighted && 'bg-muted')}
                  >
                    <span className="block">
                      <span className="block font-medium">{processor.displayName} v{processor.version}</span>
                      <span className="block text-xs text-muted-foreground">{processor.input.mimeTypes.join(', ')} to {processor.output.mimeTypes.join(', ')}</span>
                    </span>
                  </Button>
                ))}
              </div>
            ))}
            {orderedResults.length === 0 && <p className="p-3 text-sm text-muted-foreground">No enabled releases match this search.</p>}
          </div>
          <Link href="/processors" className="mt-2 block border-t border-border px-2 pt-2 text-xs font-medium text-link hover:underline">Manage processors</Link>
        </div>
      )}
    </div>
  );
}
