'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { Copy } from 'lucide-react';
import type { ProjectProcessorRelease } from '@/api/processors';
import { Button, buttonVariants } from '@/components/ui/button';

/**
 * What can be done with one release: enable it, use it in a pipeline, disable it (after a confirmation that takes
 * focus and closes on Escape), and copy its step JSON.
 */
export function ReleaseActions({ release, projectId, pending, confirming, onEnable, onAskDisable, onCancelDisable, onDisable, onCopy }: {
  release: ProjectProcessorRelease; projectId: string; pending: boolean; confirming: boolean;
  onEnable: () => void; onAskDisable: () => void; onCancelDisable: () => void; onDisable: () => void; onCopy: () => void;
}) {
  const processor = release.processor;
  const href = `/policies?processor=${encodeURIComponent(processor.slug)}&version=${encodeURIComponent(processor.version)}`;
  const dialogRef = useRef<HTMLDivElement>(null);
  const disableRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    if (confirming) dialogRef.current?.focus();
    else if (wasConfirming.current) disableRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  // A confirmed disable removes the Disable button, so focus goes to the Enable button that replaces it.
  const enableRef = useRef<HTMLButtonElement>(null);
  const wasEnabled = useRef(release.enabled);
  useEffect(() => {
    if (wasEnabled.current && !release.enabled) enableRef.current?.focus();
    wasEnabled.current = release.enabled;
  }, [release.enabled]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {release.enabled ? (
          <>
            <Link href={href} className={buttonVariants({ size: 'sm' })}>Use in pipeline</Link>
            <Button ref={disableRef} type="button" size="sm" variant="outline" disabled={pending} onClick={onAskDisable}>Disable</Button>
          </>
        ) : (
          <Button ref={enableRef} type="button" size="sm" disabled={pending || !projectId} onClick={onEnable}>{pending ? 'Enabling…' : 'Enable for project'}</Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={onCopy}><Copy aria-hidden="true" />Copy step JSON</Button>
      </div>
      {confirming && (
        <div
          ref={dialogRef} role="alertdialog" tabIndex={-1} aria-label={`Disable ${processor.displayName} ${processor.version}`}
          onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onCancelDisable(); } }}
          className="rounded-container border border-review-line bg-review-subtle p-3 text-sm outline-none"
        >
          <p>Disable this release for new pipeline authoring? Published pipelines remain unchanged.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={onDisable}>Confirm disable</Button>
            <Button type="button" size="sm" variant="ghost" onClick={onCancelDisable}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
