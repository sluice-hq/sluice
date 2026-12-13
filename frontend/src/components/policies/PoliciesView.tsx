'use client';

import dynamic from 'next/dynamic';
import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { pipelineListQuery } from '@/api/queries';
import { PipelineList } from './PipelineList';
import { EditorSkeleton } from './PoliciesSkeleton';

// The editor is the heavy part of this page and nothing else uses it, so it loads in the browser after the shell and
// the pipeline list have rendered.
const PipelineEditor = dynamic(() => import('./PipelineEditor').then((module) => module.PipelineEditor), {
  ssr: false,
  loading: () => <EditorSkeleton />,
});

export function PoliciesView() {
  const { data: pipelines = [], isLoading, isError } = useQuery(pipelineListQuery());
  const [selected, setSelected] = useState('');
  // Changes when the user picks another pipeline, which starts the editor over. Saving a new pipeline does not.
  const [editorKey, setEditorKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [handoffApplied, setHandoffApplied] = useState('');

  const select = (next: string) => {
    if (next === selected) return;
    if (dirty && !window.confirm('Discard your unsaved pipeline changes?')) return;
    setSelected(next);
    setEditorKey((value) => value + 1);
    setDirty(false);
  };
  const onCreated = useCallback((slug: string) => setSelected(slug), []);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <PipelineList pipelines={pipelines} loading={isLoading} failed={isError} selected={selected} busy={busy} onSelect={select} />
      <PipelineEditor
        key={editorKey} selected={selected} handoffApplied={handoffApplied} onCreated={onCreated}
        onHandoffApplied={setHandoffApplied} onDirtyChange={setDirty} onBusyChange={setBusy}
      />
    </div>
  );
}
