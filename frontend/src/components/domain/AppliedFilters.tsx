import { X } from 'lucide-react';

/** The filters in effect, each a button that removes just that filter. `label` is also the accessible name's tail. */
export function AppliedFilters({ filters, onRemove, label }: {
  filters: ReadonlyArray<readonly [name: string, text: string]>;
  onRemove: (name: string) => void;
  label: string;
}) {
  if (filters.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <span className="text-xs text-muted-foreground">Applied</span>
      {filters.map(([name, text]) => (
        <button
          key={name}
          type="button"
          onClick={() => onRemove(name)}
          aria-label={`Remove ${text}`}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border-strong px-2 text-xs text-foreground transition-colors hover:bg-muted"
        >
          {text}
          <X aria-hidden="true" className="size-3 text-muted-foreground" />
        </button>
      ))}
    </div>
  );
}
