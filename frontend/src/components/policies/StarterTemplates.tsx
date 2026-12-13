'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { PipelineDefinition } from '@/api/pipelines';
import type { ProcessorContract } from '@/api/processors';
import { Button, buttonVariants } from '@/components/ui/button';
import { buildTemplateSteps, groupBySlug, STARTER_TEMPLATES, type ProcessorMap, type StarterTemplate } from '@/lib/pipeline-definition';
import { cn } from '@/lib/utils';

/**
 * Complete flows built only from releases enabled for the project. Applying one over unsaved steps asks first, in an
 * inline alertdialog that takes focus, closes on Escape and hands focus back to the template button.
 */
export function StarterTemplates({ definition, processors, processorMap, releasesReady, dirty, update, onApplied }: {
  definition: PipelineDefinition; processors: ProcessorContract[]; processorMap: ProcessorMap; releasesReady: boolean; dirty: boolean;
  update: (next: PipelineDefinition) => void; onApplied: () => void;
}) {
  const [pending, setPending] = useState<StarterTemplate | null>(null);
  const [status, setStatus] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef(new Map<string, HTMLButtonElement>());
  const releasesBySlug = groupBySlug(processors);
  const canUse = (slugs: string[]) => slugs.every((slug) => releasesBySlug.has(slug));
  const active = STARTER_TEMPLATES.find((template) => template.slugs.length === definition.steps.length
    && template.slugs.every((slug, index) => definition.steps[index]?.processor === slug));

  useEffect(() => {
    if (pending) dialogRef.current?.focus();
  }, [pending]);

  const restoreFocus = (templateId: string) => window.requestAnimationFrame(() => buttonRefs.current.get(templateId)?.focus());
  const templateStepNames = (template: StarterTemplate) => template.slugs.map((slug) => releasesBySlug.get(slug)?.[0]?.displayName ?? slug);
  const currentStepNames = () => definition.steps.map((step) => processorMap.get(`${step.processor}@${step.version}`)?.displayName ?? step.processor);

  function apply(template: StarterTemplate) {
    const steps = buildTemplateSteps(template.slugs, releasesBySlug);
    if (!steps) return;
    const previousCount = definition.steps.length;
    update({ ...definition, steps });
    setPending(null);
    onApplied();
    setStatus(`Template applied: ${template.name}. Replaced ${previousCount} ${previousCount === 1 ? 'step' : 'steps'} with ${steps.length}: ${templateStepNames(template).join(' → ')}. Output: ${template.output}.`);
    restoreFocus(template.id);
  }

  function keepCurrent(template: StarterTemplate) {
    setPending(null);
    setStatus(`Kept the current pipeline steps. ${template.name} was not applied.`);
    restoreFocus(template.id);
  }

  function choose(template: StarterTemplate) {
    if (active?.id === template.id) {
      setStatus(`${template.name} is already applied. Flow: ${template.flow}. Output: ${template.output}.`);
      return;
    }
    if (dirty && definition.steps.length > 0) {
      setPending(template);
      return;
    }
    apply(template);
  }

  if (processors.length === 0) {
    if (!releasesReady) return null;
    return (
      <section className="rounded-container border border-dashed border-border-strong bg-card p-5">
        <h2 className="text-base font-semibold">Enable a processor to start building</h2>
        <p className="mt-1 text-sm text-muted-foreground">This project has no enabled processors.</p>
        <Link href="/processors" className={cn(buttonVariants({ size: 'sm' }), 'mt-3')}>Browse processors</Link>
      </section>
    );
  }

  return (
    <section aria-labelledby="starter-templates-heading" className="space-y-3">
      <h2 id="starter-templates-heading" className="text-sm font-semibold">Starter templates</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {STARTER_TEMPLATES.map((template) => {
          const selected = active?.id === template.id;
          return (
            <button
              key={template.id}
              ref={(node) => { if (node) buttonRefs.current.set(template.id, node); else buttonRefs.current.delete(template.id); }}
              type="button" disabled={!canUse(template.slugs)} aria-pressed={selected} onClick={() => choose(template)}
              className={cn(
                'cursor-pointer rounded-container border bg-card p-3 text-left text-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50',
                selected ? 'border-primary ring-1 ring-primary' : 'border-border-strong',
              )}
            >
              <span className="flex items-center justify-between gap-3">
                <span className="font-semibold">{template.name}</span>
                <span className="text-xs font-medium text-muted-foreground">{selected ? 'Selected' : 'Apply'}</span>
              </span>
              <span className="mt-1.5 block text-xs text-muted-foreground">{template.flow}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">Output: {template.output}</span>
            </button>
          );
        })}
      </div>
      {status && <p role="status" aria-live="polite" className="rounded-lg border border-border bg-muted/60 p-3 text-sm">{status}</p>}
      {pending && (
        <div
          ref={dialogRef} role="alertdialog" tabIndex={-1} aria-label="Confirm starter template" aria-describedby="starter-template-confirmation-description"
          onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); keepCurrent(pending); } }}
          className="rounded-container border border-review-line bg-review-subtle p-4 text-sm outline-none"
        >
          <p className="font-semibold">Replace unsaved pipeline steps?</p>
          <p id="starter-template-confirmation-description" className="mt-1">Input settings stay. The ordered steps are replaced.</p>
          <dl className="mt-3 space-y-2 text-xs">
            <div><dt className="font-semibold">Current flow</dt><dd>{currentStepNames().join(' → ') || 'No steps'}</dd></div>
            <div><dt className="font-semibold">New flow</dt><dd>{templateStepNames(pending).join(' → ')}</dd></div>
            <div><dt className="font-semibold">Result</dt><dd>{pending.output}</dd></div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => apply(pending)}>Apply {pending.name}</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => keepCurrent(pending)}>Keep current steps</Button>
          </div>
        </div>
      )}
    </section>
  );
}
