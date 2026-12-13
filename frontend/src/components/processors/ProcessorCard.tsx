'use client';

import { Check, ChevronRight } from 'lucide-react';
import type { ProjectProcessorRelease } from '@/api/processors';
import { Badge } from '@/components/ui/badge';
import { LocalTime } from '@/components/ui/local-time';
import { configProperties } from '@/lib/pipeline-definition';
import { byteLabel, releaseKey, stepJson, type ProcessorProduct } from '@/lib/processor-catalog';
import { formatCount } from '@/lib/utils';
import { ReleaseActions } from './ReleaseActions';

export type CardActions = {
  projectId: string;
  pendingKey?: string;
  confirmingKey: string | null;
  onEnable: (release: ProjectProcessorRelease) => void;
  onAskDisable: (release: ProjectProcessorRelease) => void;
  onCancelDisable: () => void;
  onDisable: (release: ProjectProcessorRelease) => void;
  onCopy: (release: ProjectProcessorRelease) => void;
};

const statusLabel = (status: string) => status.charAt(0) + status.slice(1).toLowerCase();

function actionsFor(release: ProjectProcessorRelease, a: CardActions) {
  return (
    <ReleaseActions
      release={release} projectId={a.projectId} pending={a.pendingKey === releaseKey(release)} confirming={a.confirmingKey === releaseKey(release)}
      onEnable={() => a.onEnable(release)} onAskDisable={() => a.onAskDisable(release)} onCancelDisable={a.onCancelDisable}
      onDisable={() => a.onDisable(release)} onCopy={() => a.onCopy(release)}
    />
  );
}

function Limits({ label, contract }: { label: string; contract: ProjectProcessorRelease['processor']['input'] }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-medium">{contract.kind}, {contract.mimeTypes.join(', ')}</p>
      <p className="mt-1 text-xs text-muted-foreground">Up to {byteLabel(contract.maxBytes)} and {formatCount(contract.maxPixels)} pixels</p>
    </div>
  );
}

/** One processor: the essentials and the actions on the recommended release, with everything else behind Details. */
export function ProcessorCard({ product, actions }: { product: ProcessorProduct; actions: CardActions }) {
  const release = product.recommended;
  const processor = release.processor;
  const properties = configProperties(processor);
  const propertyList = Object.entries(properties);
  return (
    <article id={`processor-${processor.slug}`} className="scroll-mt-4 overflow-hidden rounded-container border border-border bg-card target:border-primary target:ring-1 target:ring-primary">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h3 className="text-base font-semibold">{processor.displayName}</h3>
          <Badge variant="secondary">Recommended v{processor.version}</Badge>
          <Badge variant={processor.status === 'DEPRECATED' ? 'review' : 'outline'}>{statusLabel(processor.status)}</Badge>
          {release.enabled
            ? <Badge variant="outline"><Check aria-hidden="true" />Enabled</Badge>
            : <Badge variant="ghost">Not enabled</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">{processor.description}</p>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Accepts</dt><dd className="font-medium">{processor.input.mimeTypes.join(', ')}</dd></div>
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Produces</dt><dd className="font-medium">{processor.output.mimeTypes.join(', ')}</dd></div>
        </dl>
        {actionsFor(release, actions)}
      </div>
      <details className="group border-t border-border">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-link hover:bg-muted [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden="true" className="size-4 transition-transform group-open:rotate-90" />
          Details
        </summary>
        <div className="grid gap-5 border-t border-border p-4 lg:grid-cols-2">
          {processor.slug === 'governance.content-safety' && (
            <p className="rounded-lg border border-review-line bg-review-subtle p-3 text-sm lg:col-span-2">
              Azure execution requires a static JPEG, PNG or WebP of at most 4 MB, with each dimension between 50 and 2048 pixels. Azure rejects inputs outside its provider limits.
            </p>
          )}
          <section className="space-y-2">
            <h4 className="text-sm font-semibold">Compatibility</h4>
            <div className="grid gap-2 sm:grid-cols-2">
              <Limits label="Input" contract={processor.input} />
              <Limits label="Output" contract={processor.output} />
            </div>
          </section>
          <section className="space-y-2">
            <h4 className="text-sm font-semibold">Runtime budgets</h4>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-lg border border-border p-3"><p className="text-sm font-semibold">{processor.limits.timeoutSeconds}s</p><p className="mt-1 text-muted-foreground">time budget</p></div>
              <div className="rounded-lg border border-border p-3"><p className="text-sm font-semibold">{processor.limits.memoryMb} MB</p><p className="mt-1 text-muted-foreground">memory budget</p></div>
              <div className="rounded-lg border border-border p-3"><p className="text-sm font-semibold">{byteLabel(processor.limits.maxOutputBytes)}</p><p className="mt-1 text-muted-foreground">max output</p></div>
            </div>
            <p className="text-xs text-muted-foreground">Permissions: {processor.permissions.length ? processor.permissions.join(', ') : 'none declared'}</p>
          </section>
          <section className="space-y-2">
            <h4 className="text-sm font-semibold">Configuration contract</h4>
            {propertyList.length ? (
              <ul className="space-y-2">
                {propertyList.map(([key, property]) => (
                  <li key={key} className="rounded-lg border border-border p-3 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <code className="font-mono font-medium text-link">{key}</code>
                      <span className="text-xs text-muted-foreground">{property.type ?? 'value'}{property.enum ? `, ${property.enum.join(', ')}` : ''}</span>
                    </div>
                    {property.description || property.default !== undefined ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {property.description}
                        {property.default !== undefined ? ` Default: ${JSON.stringify(property.default)}.` : ''}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No configuration fields.</p>}
          </section>
          <section className="space-y-2">
            <h4 className="text-sm font-semibold">Pipeline step example</h4>
            <pre tabIndex={0} aria-label={`Step JSON for ${processor.displayName}`} className="overflow-x-auto rounded-lg border border-border bg-stage p-3 text-xs"><code>{stepJson(processor)}</code></pre>
          </section>
          <section className="space-y-1 lg:col-span-2">
            <h4 className="text-sm font-semibold">Release notes</h4>
            <p className="text-sm text-muted-foreground">{processor.releaseNotes || 'None supplied.'}</p>
            <p className="text-xs text-muted-foreground">Published by {processor.publisher} on <LocalTime value={processor.publishedAt} style="date" /></p>
          </section>
          {product.history.length > 0 && (
            <details className="rounded-lg border border-border px-3 py-2 lg:col-span-2">
              <summary className="cursor-pointer text-sm font-medium">Version history ({product.history.length})</summary>
              <ul className="mt-3 space-y-3 border-t border-border pt-3">
                {product.history.map((older) => (
                  <li key={releaseKey(older)} className="space-y-2 border-b border-border pb-3 last:border-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">v{older.processor.version}</span>
                      <Badge variant="outline">{statusLabel(older.processor.status)}</Badge>
                      <span className="text-xs text-muted-foreground">{older.enabled ? 'Enabled' : 'Not enabled'}</span>
                    </div>
                    <p className="text-sm text-muted-foreground">{older.processor.releaseNotes || 'None supplied.'}</p>
                    {actionsFor(older, actions)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </details>
    </article>
  );
}
