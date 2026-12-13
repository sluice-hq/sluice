'use client';
/* eslint-disable react-hooks/set-state-in-effect -- Query results hydrate the local draft editor. */

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import {
  createPipeline, getPipeline, getPipelineHistory, publishPipeline, saveDraft, validatePipeline,
  type PipelineDefinition, type ValidationReport,
} from '@/api/pipelines';
import { pipelineListQuery, projectProcessorReleasesQuery } from '@/api/queries';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LocalTime } from '@/components/ui/local-time';
import { useSelectedProjectId } from '@/hooks/useSelectedProjectId';
import {
  acceptsAll, configDefaults, DEFAULT_NAME, emptyDefinition, MAX_STEPS, nextStepId, pipelineFlow, stepInputs,
  releaseKey, reorder,
} from '@/lib/pipeline-definition';
import { cleanSlugInput, slugFromName, uniqueSlug } from '@/lib/slug';
import { cn } from '@/lib/utils';
import { PipelineFlow } from './PipelineFlow';
import { StarterTemplates } from './StarterTemplates';
import { StepCard } from './StepCard';

type Mode = 'form' | 'json';
type PipelineAction = 'save' | 'validate' | 'publish';

const fieldLabel = 'grid gap-1.5 text-xs font-medium text-muted-foreground';
const notice = 'rounded-lg border p-3 text-sm';
const statusLabel = (status: string) => status.charAt(0) + status.slice(1).toLowerCase();

/**
 * The pipeline being edited: details, the flow it describes, the steps (or the same definition as JSON), and save,
 * validate and publish. Loaded on demand by PoliciesView. A new `key` starts it over on another pipeline.
 */
export function PipelineEditor({ selected, handoffApplied, onCreated, onHandoffApplied, onDirtyChange, onBusyChange }: {
  selected: string;
  /** The processor handed over from the Processors page that was already added, so it is added once per visit. */
  handoffApplied: string;
  onCreated: (slug: string) => void;
  onHandoffApplied: (key: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const projectId = useSelectedProjectId() ?? '';
  const [name, setName] = useState(DEFAULT_NAME);
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<Mode>('form');
  const [definition, setDefinition] = useState<PipelineDefinition>(emptyDefinition);
  const [json, setJson] = useState(JSON.stringify(emptyDefinition, null, 2));
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [message, setMessage] = useState('');
  const [busyAction, setBusyAction] = useState<PipelineAction | null>(null);
  const [dirty, setDirty] = useState(false);
  const [slugEdited, setSlugEdited] = useState(false);
  // Set by a failed Validate; only a later passing Validate clears it, so editing alone never re-enables Publish.
  const [validationFailed, setValidationFailed] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [settle, setSettle] = useState(0);
  const hydratedPipeline = useRef<string | null>(null);
  const publishDialogRef = useRef<HTMLDivElement>(null);
  const publishButtonRef = useRef<HTMLButtonElement>(null);

  const { data: pipelineList = [] } = useQuery(pipelineListQuery());
  const takenSlugs = useMemo(() => pipelineList.map((item) => item.slug), [pipelineList]);
  const projectReleasesQuery = useQuery({ ...projectProcessorReleasesQuery(projectId), enabled: !!projectId });
  const projectReleases = useMemo(() => projectReleasesQuery.data ?? [], [projectReleasesQuery.data]);
  const processors = useMemo(() => projectReleases.map((item) => item.processor), [projectReleases]);
  const enabledProcessors = useMemo(() => projectReleases.filter((item) => item.enabled).map((item) => item.processor), [projectReleases]);
  const projectReleasesReady = !!projectId && projectReleasesQuery.isSuccess;
  const { data: detail } = useQuery({ queryKey: ['pipeline', selected], queryFn: () => getPipeline(selected), enabled: !!selected });
  const { data: history = [] } = useQuery({ queryKey: ['pipeline-history', selected], queryFn: () => getPipelineHistory(selected), enabled: !!selected });

  const processorMap = useMemo(() => new Map(processors.map((item) => [releaseKey(item.slug, item.version), item])), [processors]);
  const enabledKeys = useMemo(() => new Set(enabledProcessors.map((item) => releaseKey(item.slug, item.version))), [enabledProcessors]);
  const unavailableSteps = projectReleasesReady ? definition.steps.filter((step) => !enabledKeys.has(releaseKey(step.processor, step.version))) : [];
  const busy = busyAction !== null;

  // In JSON view the text is the truth; the strip follows it while it parses and keeps the last good flow while it does not.
  const flowDefinition = useMemo(() => {
    if (mode !== 'json') return definition;
    try {
      const parsed = JSON.parse(json) as PipelineDefinition;
      return Array.isArray(parsed.steps) && Array.isArray(parsed.input?.mimeTypes) ? parsed : definition;
    } catch { return definition; }
  }, [mode, json, definition]);
  const flow = useMemo(() => pipelineFlow(flowDefinition, processorMap), [flowDefinition, processorMap]);

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => { if (confirmPublish) publishDialogRef.current?.focus(); }, [confirmPublish]);

  useEffect(() => {
    if (!detail || hydratedPipeline.current === selected) return;
    const editable = detail.draft ?? history.find((version) => version.status === 'PUBLISHED');
    if (!editable) return;
    setDefinition(editable.definition);
    setJson(JSON.stringify(editable.definition, null, 2));
    setReport(editable.validation);
    setValidationFailed(editable.validation?.valid === false);
    setName(detail.pipeline.name);
    setDescription(detail.pipeline.description ?? '');
    setDirty(false);
    hydratedPipeline.current = selected;
  }, [detail, history, selected]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    const slug = searchParams.get('processor') ?? '';
    const version = searchParams.get('version') ?? '';
    const key = releaseKey(slug, version);
    if (!slug || !version || handoffApplied === key || !enabledKeys.has(key)) return;
    const processor = processorMap.get(key);
    if (!processor) return;
    update({ ...definition, steps: [...definition.steps, { id: nextStepId(definition, slug), processor: slug, version, config: configDefaults(processor) }] });
    setMessage(`${processor.displayName} v${version} added from Processors.`);
    onHandoffApplied(key);
  }, [definition, enabledKeys, processorMap, searchParams, handoffApplied, onHandoffApplied]);

  // A new pipeline's slug follows its name until the user edits the slug, and steps aside for slugs already in use.
  useEffect(() => {
    if (selected || slugEdited || dirty) return;
    const slug = uniqueSlug(slugFromName(name), takenSlugs);
    if (slug === definition.slug) return;
    const next = { ...definition, slug };
    setDefinition(next);
    setJson(JSON.stringify(next, null, 2));
  }, [definition, dirty, name, selected, slugEdited, takenSlugs]);

  function update(next: PipelineDefinition) { setDefinition(next); setJson(JSON.stringify(next, null, 2)); setReport(null); setDirty(true); }
  function updateStep(index: number, patch: Record<string, unknown>) {
    update({ ...definition, steps: definition.steps.map((step, i) => i === index ? { ...step, ...patch } : step) });
  }
  function changeName(next: string) {
    setName(next); setDirty(true);
    if (slugEdited) return;
    const slug = uniqueSlug(slugFromName(next), takenSlugs);
    if (mode === 'json') {
      try {
        const parsed = JSON.parse(json) as PipelineDefinition;
        setDefinition({ ...definition, slug });
        setJson(JSON.stringify({ ...parsed, slug }, null, 2));
      } catch { /* The JSON is mid-edit; the slug is read from it when it is next valid. */ }
    } else {
      update({ ...definition, slug });
    }
  }
  function changeSlug(next: string) { setSlugEdited(true); update({ ...definition, slug: next }); }
  function changeJson(next: string) {
    setJson(next); setReport(null); setDirty(true);
    try {
      const slug = (JSON.parse(next) as { slug?: unknown }).slug;
      if (typeof slug === 'string' && slug !== definition.slug) setSlugEdited(true);
    } catch { /* Not valid yet. */ }
  }
  function switchMode(next: Mode) {
    if (next === 'form') {
      try { const parsed = JSON.parse(json) as PipelineDefinition; setDefinition(parsed); setMessage(''); }
      catch { setMessage('Fix the JSON syntax before opening Form view.'); return; }
    }
    setMode(next);
  }

  async function act(action: PipelineAction) {
    setBusyAction(action); setMessage('');
    let target = selected;
    try {
      const current = mode === 'json' ? JSON.parse(json) as PipelineDefinition : definition;
      setDefinition(current);
      if (action === 'save') {
        if (!selected) {
          const created = await createPipeline(name, description, current);
          target = created.pipeline.slug;
          onCreated(target);
        } else {
          await saveDraft(selected, detail?.draft?.revision ?? 0, current);
        }
        setDirty(false);
        setMessage('Draft saved.');
      } else if (action === 'validate') {
        if (!selected) throw new Error('Save the pipeline before validating it.');
        const result = await validatePipeline(selected, current); setReport(result); setValidationFailed(!result.valid);
        setMessage(result.valid ? 'Pipeline is valid and ready to publish.' : 'Validation found issues.');
      } else {
        if (!selected || !detail?.draft) throw new Error('Save a draft before publishing.');
        if (validationFailed) throw new Error('Fix the validation issues and validate again before publishing.');
        await publishPipeline(selected, detail.draft.revision); setMessage('Published an immutable version. The first publish becomes stable.');
        setConfirmPublish(false); setDirty(false);
      }
      await queryClient.invalidateQueries({ queryKey: ['pipelines'] });
      await queryClient.invalidateQueries({ queryKey: ['pipeline', target] });
      await queryClient.invalidateQueries({ queryKey: ['pipeline-history', target] });
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The operation failed.'); }
    finally { setBusyAction(null); }
  }

  const { inputs: stepArriving, output: precedingOutput } = stepInputs(definition, processorMap);
  const nextProcessor = enabledProcessors.find((candidate) => acceptsAll(precedingOutput, candidate.input.mimeTypes));

  return (
    <div className="min-w-0 space-y-5 rounded-container border border-border bg-card p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={fieldLabel}>
          Name
          <Input value={name} onChange={(event) => changeName(event.target.value)} disabled={!!selected} />
        </label>
        <label className={fieldLabel}>
          Description
          <Input value={description} onChange={(event) => { setDescription(event.target.value); setDirty(true); }} disabled={!!selected} />
        </label>
      </div>

      <PipelineFlow flow={flow} />

      <div role="group" aria-label="Pipeline editor mode" className="inline-flex w-fit gap-1 rounded-lg bg-muted p-1">
        {(['form', 'json'] as const).map((value) => (
          <button
            key={value} type="button" aria-pressed={mode === value} onClick={() => switchMode(value)}
            className={cn('h-8 cursor-pointer rounded-md px-3 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm')}
          >
            {value === 'form' ? 'Form' : 'JSON'}
          </button>
        ))}
      </div>

      {mode === 'json' ? (
        <textarea
          aria-label="Canonical pipeline JSON" value={json} spellCheck={false} onChange={(event) => changeJson(event.target.value)}
          className="min-h-96 w-full rounded-lg border border-input bg-card p-4 font-mono text-sm text-foreground"
        />
      ) : (
        <div className="space-y-5">
          <label className={fieldLabel}>
            Pipeline slug
            <Input value={definition.slug} disabled={!!selected} onChange={(event) => changeSlug(cleanSlugInput(event.target.value))} className="font-mono" />
          </label>
          <StarterTemplates
            definition={definition} processors={enabledProcessors} processorMap={processorMap} releasesReady={projectReleasesReady}
            dirty={dirty} update={update} onApplied={() => setSettle((value) => value + 1)}
          />
          <label className={fieldLabel}>
            Input MIME types
            <Input
              value={definition.input.mimeTypes.join(', ')}
              onChange={(event) => update({ ...definition, input: { ...definition.input, mimeTypes: event.target.value.split(',').map((v) => v.trim()).filter(Boolean) } })}
            />
          </label>
          <section
            key={settle} aria-label="Pipeline definition steps"
            className={cn('space-y-3 rounded-container border border-transparent p-1', settle > 0 && 'sluice-template-settle')}
          >
            {definition.steps.length > 0 && (
              <ol className="space-y-3">
                {definition.steps.map((step, index) => (
                  <StepCard
                    key={`${step.id}-${index}`} index={index} count={definition.steps.length} step={step}
                    selected={processorMap.get(releaseKey(step.processor, step.version))} processors={enabledProcessors}
                    previous={stepArriving[index]}
                    onPatch={(patch) => updateStep(index, patch)} onMove={(to) => update(reorder(definition, index, to))}
                    onRemove={() => update({ ...definition, steps: definition.steps.filter((_, i) => i !== index) })}
                  />
                ))}
              </ol>
            )}
            {definition.steps.length === 0 && <p className="rounded-lg border border-dashed border-border-strong p-4 text-sm text-muted-foreground">No processor steps yet. Apply a starter template or add the next compatible enabled release.</p>}
            <Button
              type="button" variant="outline" disabled={!nextProcessor || definition.steps.length >= MAX_STEPS}
              onClick={() => { if (nextProcessor) update({ ...definition, steps: [...definition.steps, { id: nextStepId(definition), processor: nextProcessor.slug, version: nextProcessor.version, config: configDefaults(nextProcessor) }] }); }}
            >
              <Plus aria-hidden="true" />Add ordered step
            </Button>
          </section>
        </div>
      )}

      {!!projectId && projectReleasesQuery.isLoading && <p role="status" className={cn(notice, 'border-border text-muted-foreground')}>Loading enabled processor releases…</p>}
      {!!projectId && projectReleasesQuery.isError && <p role="alert" className={cn(notice, 'border-block-line bg-block-subtle')}>Enabled processor releases could not be loaded. Step availability cannot be checked until they load.</p>}
      {unavailableSteps.length > 0 && (
        <p role="alert" className={cn(notice, 'border-review-line bg-review-subtle')}>
          {unavailableSteps.length} step release(s) are not enabled for this project. Enable or replace them before publishing.{' '}
          <Link href="/processors" className="font-medium text-link underline-offset-2 hover:text-link-hover hover:underline">Open processors</Link>
        </p>
      )}
      {report && (
        <div className={cn(notice, report.valid ? 'border-allow-line bg-allow-subtle' : 'border-block-line bg-block-subtle')}>
          <p className="font-semibold">{report.valid ? 'Valid pipeline' : `${report.errors.length} validation issue(s)`}</p>
          {report.errors.map((error) => <p key={`${error.path}-${error.code}`} className="mt-1 font-mono text-xs">{error.path}: {error.message}</p>)}
        </div>
      )}
      {message && <p role="status" className={cn(notice, 'border-border bg-muted/60')}>{message}</p>}
      {dirty && <p className="text-xs font-medium text-review">Unsaved changes. Save and validate before publishing.</p>}

      {confirmPublish && (
        <div
          ref={publishDialogRef} role="alertdialog" tabIndex={-1} aria-label="Confirm pipeline publication" aria-describedby="publish-confirmation-description"
          onKeyDown={(event) => { if (event.key === 'Escape' && !busy) { event.preventDefault(); setConfirmPublish(false); publishButtonRef.current?.focus(); } }}
          className="rounded-container border border-allow-line bg-allow-subtle p-4 text-sm outline-none"
        >
          <p className="font-semibold">Publish an immutable pipeline version?</p>
          <p id="publish-confirmation-description" className="mt-1">Published definitions cannot be edited. Save any final changes first.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="allow" disabled={busy} aria-busy={busyAction === 'publish'} onClick={() => act('publish')}>
              {busyAction === 'publish' ? 'Publishing…' : 'Confirm publish'}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { setConfirmPublish(false); publishButtonRef.current?.focus(); }}>Cancel</Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} aria-busy={busyAction === 'save'} onClick={() => act('save')}>{busyAction === 'save' ? 'Saving…' : 'Save draft'}</Button>
        <Button type="button" variant="outline" disabled={busy || !selected} aria-busy={busyAction === 'validate'} onClick={() => act('validate')}>{busyAction === 'validate' ? 'Validating…' : 'Validate'}</Button>
        <Button ref={publishButtonRef} type="button" variant="outline" disabled={busy || !detail?.draft || dirty || validationFailed} onClick={() => setConfirmPublish(true)}>Publish immutable version</Button>
      </div>

      {!!selected && (
        <section aria-labelledby="version-history-heading" className="space-y-2 border-t border-border pt-4">
          <h2 id="version-history-heading" className="text-sm font-semibold">Version history</h2>
          <ul aria-label="Versions" className="space-y-1.5">
            {history.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-8 font-semibold tabular-nums">v{item.versionNumber}</span>
                <Badge variant="outline">{statusLabel(item.status)}</Badge>
                {detail?.pipeline.stableVersion === item.versionNumber && <Badge variant="secondary">Stable</Badge>}
                <LocalTime value={item.publishedAt ?? item.createdAt} className="text-xs text-muted-foreground" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
