'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToastProvider, useToast } from '@/components/ui/toast';
import { DecisionPath, type DecisionGate, type GateState } from '@/components/domain/DecisionPath';
import { EmptyState } from '@/components/domain/EmptyState';
import { StatusBadge } from '@/components/domain/StatusBadge';
import { ThemeSwitch } from '@/components/layout/ThemeSwitch';

const ids = ['fingerprint', 'local-model', 'openai', 'azure', 'reviewer'] as const;
function path(states: readonly GateState[], extra: Partial<Record<(typeof ids)[number], Partial<DecisionGate>>> = {}): DecisionGate[] {
  return ids.map((id, index) => ({ id, state: states[index] ?? 'not-reached', ...extra[id] }));
}

const blockedByFingerprint = path(['block'], { fingerprint: { costUsd: 0, latencyMs: 4, detail: 'Match, distance 2' } });
const allowedByLocal = path(['passed', 'allow'], {
  fingerprint: { costUsd: 0, latencyMs: 5, detail: 'No match' },
  'local-model': { costUsd: 0, latencyMs: 38 },
});
const reviewAfterAll = path(['passed', 'passed', 'passed', 'passed', 'review'], {
  fingerprint: { costUsd: 0, latencyMs: 5, detail: 'No match' },
  'local-model': { costUsd: 0, latencyMs: 41, detail: 'nsfw 0.52' },
  openai: { costUsd: 0.0004, latencyMs: 620 },
  azure: { costUsd: 0.0016, latencyMs: 1480 },
});
const skippedLocal = path(['passed', 'skipped', 'allow'], { openai: { costUsd: 0.0004, latencyMs: 710 } });
const states: ReadonlyArray<{ state: GateState; id: string }> = [
  { state: 'skipped', id: 'fingerprint' },
  { state: 'passed', id: 'local-model' },
  { state: 'allow', id: 'openai' },
  { state: 'review', id: 'azure' },
  { state: 'block', id: 'fingerprint' },
  { state: 'not-reached', id: 'reviewer' },
];

const swatches = [
  ['Canvas', 'bg-background'], ['Stage', 'bg-stage'], ['Card', 'bg-card'], ['Muted', 'bg-muted'],
  ['Action', 'bg-primary'], ['Allow', 'bg-allow'], ['Review', 'bg-review'], ['Block', 'bg-block'],
] as const;

const sizes = [
  ['text-3xl font-extrabold', 'Page title', '34'], ['text-2xl font-bold', 'Section heading', '28'], ['text-xl font-bold', 'Panel heading', '23'],
  ['text-lg font-semibold', 'Card heading', '19'], ['text-base', 'Reading text, forms and dialogs', '16'], ['text-sm', 'Tables, navigation and controls', '14'],
  ['text-xs text-muted-foreground', 'Column headers and captions', '12'],
] as const;

export function DesignGallery() {
  return (
    <ToastProvider>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">Design system</h1>
          <ThemeSwitch />
        </header>
        <div className="grid gap-6 xl:grid-cols-2">
          <Pane theme="light" />
          <Pane theme="dark" />
        </div>
      </div>
    </ToastProvider>
  );
}

function Pane({ theme }: { theme: 'light' | 'dark' }) {
  return (
    <section aria-label={`${theme} theme`} className={`${theme} space-y-8 rounded-panel border border-border bg-background p-6 text-foreground`}>
      <h2 className="text-xl font-bold">{theme === 'light' ? 'Light' : 'Dark'}</h2>
      <Colours />
      <Type />
      <Controls theme={theme} />
      <Surfaces />
      <Paths />
    </section>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      {children}
    </div>
  );
}

function Colours() {
  return (
    <Block title="Colour">
      <div className="grid grid-cols-4 gap-3">
        {swatches.map(([name, cls]) => (
          <div key={name} className="space-y-1.5 text-sm">
            <div className={`h-12 rounded-lg border border-border ${cls}`} />
            {name}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <span className="decision-allow rounded-md border px-2 py-1 text-sm font-semibold">Allowed</span>
        <span className="decision-review rounded-md border px-2 py-1 text-sm font-semibold">In review</span>
        <span className="decision-block rounded-md border px-2 py-1 text-sm font-semibold">Blocked</span>
        <a href="#colour-link" className="px-2 py-1 text-sm text-link underline underline-offset-4">Link</a>
      </div>
    </Block>
  );
}

function Type() {
  return (
    <Block title="Type">
      <div className="space-y-1">
        {sizes.map(([cls, text, px]) => (
          <div key={px} className={cls}>{text} <span className="text-sm font-normal text-muted-foreground">{px}</span></div>
        ))}
        <p className="rounded-lg border border-border bg-card px-3 py-2 font-mono text-base">img_0O1lI5S8B sk_live_Il1O0o</p>
        <p className="text-sm tabular-nums">Counts line up: 1,111 and 8,888</p>
      </div>
    </Block>
  );
}

function Controls({ theme }: { theme: string }) {
  const [tab, setTab] = useState('overview');
  return (
    <div className="space-y-8">
      <Block title="Button">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Primary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="link">Link</Button>
          <Button variant="allow">Allow</Button>
          <Button variant="block">Block</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="xs">Extra small</Button>
          <Button size="sm">Small</Button>
          <Button>Default</Button>
          <Button size="lg">Large</Button>
        </div>
      </Block>

      <Block title="Input and select">
        <div className="flex flex-wrap items-start gap-3">
          <Input aria-label={`Name, ${theme}`} placeholder="Name" className="max-w-56" />
          <Input aria-label={`Disabled, ${theme}`} placeholder="Disabled" disabled className="max-w-56" />
          <Input aria-label={`Invalid, ${theme}`} defaultValue="Not valid" aria-invalid className="max-w-56" />
          <Select defaultValue="all" items={[{ value: 'all', label: 'Any decision' }, { value: 'allow', label: 'Allowed' }, { value: 'review', label: 'In review' }, { value: 'block', label: 'Blocked' }]}>
            <SelectTrigger aria-label={`Decision, ${theme}`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any decision</SelectItem>
              <SelectItem value="allow">Allowed</SelectItem>
              <SelectItem value="review">In review</SelectItem>
              <SelectItem value="block">Blocked</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Block>

      <Block title="Tabs">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList aria-label={`Sections, ${theme}`}>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
            <TabsTrigger value="notes">Notes</TabsTrigger>
          </TabsList>
          <TabsContent value="overview">Overview panel</TabsContent>
          <TabsContent value="history">History panel</TabsContent>
          <TabsContent value="notes">Notes panel</TabsContent>
        </Tabs>
        <Tabs defaultValue="all">
          <TabsList variant="segmented" aria-label={`Filter, ${theme}`}>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="review">Review</TabsTrigger>
            <TabsTrigger value="blocked">Blocked</TabsTrigger>
          </TabsList>
        </Tabs>
      </Block>

      <Block title="Badge">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="outline">Outline</Badge>
          <Badge variant="destructive">Destructive</Badge>
          <Badge variant="allow">Allowed</Badge>
          <Badge variant="review">In review</Badge>
          <Badge variant="block">Blocked</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'ALLOW', 'REVIEW', 'BLOCK'].map((status) => <StatusBadge key={status} status={status} />)}
        </div>
      </Block>

      <Block title="Dialog and toast">
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>Open dialog</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Block this image?</DialogTitle>
                <DialogDescription>It is added to the blocklist and future uploads of it are blocked.</DialogDescription>
              </DialogHeader>
              <DialogFooter showCloseButton>
                <Button variant="block">Block image</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <ToastButton />
        </div>
      </Block>
    </div>
  );
}

function ToastButton() {
  const toast = useToast();
  return (
    <Button variant="outline" onClick={() => toast.add({ title: 'Image blocked', description: 'img_8f2c41', type: 'block' })}>
      Show toast
    </Button>
  );
}

function Surfaces() {
  return (
    <div className="space-y-8">
      <Block title="Table">
        <div className="rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Media</TableHead>
                <TableHead>Decision</TableHead>
                <TableHead>Path</TableHead>
                <TableHead className="text-right">Cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-mono text-xs">img_8f2c41</TableCell>
                <TableCell><Badge variant="block">Blocked</Badge></TableCell>
                <TableCell><DecisionPath gates={blockedByFingerprint} variant="compact" /></TableCell>
                <TableCell className="text-right">$0</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-mono text-xs">img_77a90e</TableCell>
                <TableCell><Badge variant="allow">Allowed</Badge></TableCell>
                <TableCell><DecisionPath gates={allowedByLocal} variant="compact" /></TableCell>
                <TableCell className="text-right">$0</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-mono text-xs">img_1c0b3d</TableCell>
                <TableCell><Badge variant="review">In review</Badge></TableCell>
                <TableCell><DecisionPath gates={reviewAfterAll} variant="compact" /></TableCell>
                <TableCell className="text-right">$0.002</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </Block>

      <Block title="Skeleton">
        <div className="space-y-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-12 w-full" />
        </div>
      </Block>

      <Block title="Empty state">
        <EmptyState title="No media yet" description="Upload a test file to see its decision path." action={<Button>Upload a test file</Button>} />
      </Block>
    </div>
  );
}

function Paths() {
  return (
    <div className="space-y-6">
      <Block title="Decision path states">
        <div className="grid gap-3 sm:grid-cols-2">
          {states.map(({ state, id }) => (
            <div key={state} className="rounded-xl border border-border bg-card p-3">
              <DecisionPath gates={[{ id, state }]} showSummary={false} label={`State ${state}`} />
              <p className="mt-2 font-mono text-xs text-muted-foreground">{state}</p>
            </div>
          ))}
        </div>
      </Block>
      <Block title="Decision path">
        <div className="space-y-3">
          {[blockedByFingerprint, allowedByLocal, reviewAfterAll, skippedLocal].map((gates, index) => (
            <div key={index} className="rounded-xl border border-border bg-card p-4">
              <DecisionPath gates={gates} showMetrics />
            </div>
          ))}
        </div>
      </Block>
      <Block title="Compact">
        <div className="flex flex-wrap gap-6">
          {[blockedByFingerprint, allowedByLocal, reviewAfterAll, skippedLocal].map((gates, index) => (
            <DecisionPath key={index} gates={gates} variant="compact" />
          ))}
        </div>
      </Block>
    </div>
  );
}
