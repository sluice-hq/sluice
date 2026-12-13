import { Button } from '@/components/ui/button';

/** The line under a list: what is shown, and the Previous and Next buttons. */
export function ListFooter({ summary, first, last, onPrevious, onNext }: {
  summary: string;
  first: boolean;
  last: boolean;
  onPrevious: () => void;
  onNext: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground">
      <span className="tabular-nums">{summary}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={first} onClick={onPrevious}>Previous</Button>
        <Button variant="outline" size="sm" disabled={last} onClick={onNext}>Next</Button>
      </div>
    </div>
  );
}
