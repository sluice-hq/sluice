import { ArrowRight, TriangleAlert } from 'lucide-react';
import { mediaLabels, type PipelineFlowModel } from '@/lib/pipeline-definition';
import { cn } from '@/lib/utils';

const nodeClass = 'flex min-w-0 flex-col justify-center rounded-lg border px-3 py-2 text-sm';

/**
 * The chain a file goes through: the types that come in, each step, and the types that come out. A step that cannot
 * take what precedes it says so in words and carries the block colour.
 */
export function PipelineFlow({ flow }: { flow: PipelineFlowModel }) {
  const arrow = (key: string) => <li key={key} aria-hidden="true" className="flex items-center text-muted-foreground"><ArrowRight className="size-4" /></li>;
  return (
    <section aria-label="Pipeline flow" className="rounded-container border border-border bg-stage p-3">
      <ol className="flex flex-wrap items-stretch gap-2">
        <li className={cn(nodeClass, 'border-border-strong bg-card')}>
          <span className="text-xs text-muted-foreground">Input</span>
          <span className="font-medium">{mediaLabels(flow.input)}</span>
        </li>
        {flow.steps.flatMap((step, index) => [
          arrow(`arrow-${step.id}-${index}`),
          <li
            key={`${step.id}-${index}`}
            className={cn(nodeClass, step.compatible ? 'border-border-strong bg-card' : 'border-block-line bg-block-subtle text-block')}
          >
            <span className={cn('text-xs', step.compatible ? 'text-muted-foreground' : 'text-block')}>Step {index + 1}</span>
            <span className="font-medium">{step.name}</span>
            {step.compatible ? null : (
              <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold">
                <TriangleAlert aria-hidden="true" className="size-3.5" />
                Incompatible input
              </span>
            )}
          </li>,
        ])}
        {arrow('arrow-output')}
        <li className={cn(nodeClass, 'border-border-strong bg-card')}>
          <span className="text-xs text-muted-foreground">Output</span>
          <span className="font-medium">{mediaLabels(flow.output)}</span>
        </li>
      </ol>
    </section>
  );
}
