'use client';

import Link from 'next/link';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import type { ProcessorContract } from '@/api/processors';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { acceptsAll, configDefaults, configProperties, type PipelineStep } from '@/lib/pipeline-definition';
import { ConfigControl } from './ConfigControl';
import { ProcessorPicker } from './ProcessorPicker';

/** One step of the definition: its id, the exact release, what that release accepts and produces, and its settings. */
export function StepCard({ index, count, step, selected, processors, previous, onPatch, onMove, onRemove }: {
  index: number; count: number; step: PipelineStep; selected?: ProcessorContract; processors: ProcessorContract[]; previous: string[];
  onPatch: (patch: Record<string, unknown>) => void; onMove: (to: number) => void; onRemove: () => void;
}) {
  const properties = selected ? configProperties(selected) : {};
  const compatible = !selected || acceptsAll(previous, selected.input.mimeTypes);
  return (
    <li className="space-y-3 rounded-container border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold">Step {index + 1}</span>
        <div className="flex flex-wrap gap-1">
          <Button type="button" size="xs" variant="ghost" disabled={index === 0} onClick={() => onMove(index - 1)}><ArrowUp aria-hidden="true" />Move up</Button>
          <Button type="button" size="xs" variant="ghost" disabled={index === count - 1} onClick={() => onMove(index + 1)}><ArrowDown aria-hidden="true" />Move down</Button>
          <Button type="button" size="xs" variant="destructive" onClick={onRemove}><Trash2 aria-hidden="true" />Remove step</Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
          Step id
          <Input value={step.id} onChange={(event) => onPatch({ id: event.target.value })} />
        </label>
        <ProcessorPicker
          pickerId={`step-${index}`} processors={processors} selected={selected} acceptedInputs={previous}
          onSelect={(processor) => onPatch({ processor: processor.slug, version: processor.version, config: configDefaults(processor) })}
        />
      </div>
      {selected && (
        <div className="space-y-1 rounded-lg bg-muted/60 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{selected.displayName} v{selected.version}</span>
            <Badge variant={selected.status === 'DEPRECATED' ? 'review' : 'outline'} className="capitalize">{selected.status.toLowerCase()}</Badge>
          </div>
          <p className="text-muted-foreground">{selected.description}</p>
          <p className="text-muted-foreground">Accepts {selected.input.mimeTypes.join(', ')} and produces {selected.output.mimeTypes.join(', ')}</p>
          <Link className="inline-block text-link underline-offset-2 hover:text-link-hover hover:underline" href={`/processors#processor-${selected.slug}`}>View full processor details</Link>
          {selected.status === 'DEPRECATED' && <p role="alert" className="pt-1 font-medium text-review">This release is deprecated. Use it only when compatibility with an existing pipeline requires it.</p>}
        </div>
      )}
      {!compatible && <p role="alert" className="rounded-lg border border-block-line bg-block-subtle p-2 text-sm text-block">This processor cannot accept the preceding output. Reorder the steps or choose a compatible release.</p>}
      {Object.keys(properties).length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(properties).map(([key, schema]) => (
            <ConfigControl key={key} name={key} schema={schema} value={step.config[key]} onChange={(value) => onPatch({ config: { ...step.config, [key]: value } })} />
          ))}
        </div>
      )}
    </li>
  );
}
