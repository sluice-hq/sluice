import { cn } from '@/lib/utils';

// The decision path: the gates a media item passes through, like the locks of a sluice. It shows which gate
// decided, which were skipped or never reached, and what each cost and how long it took. State is never carried
// by colour alone: every gate has a word, decided gates also have a glyph, and the reviewer gate is square.

export type GateState = 'skipped' | 'passed' | 'allow' | 'review' | 'block' | 'not-reached';

export interface DecisionGate {
  /** Stable key, for example "fingerprint". The reviewer gate is drawn square. */
  id: string;
  /** Display name. Defaults to the name of a known gate id, or the id itself. */
  label?: string;
  state: GateState;
  /** What this gate cost, in US dollars. Shown when showMetrics is on. */
  costUsd?: number;
  /** How long this gate took, in milliseconds. Shown when showMetrics is on. */
  latencyMs?: number;
  /** Replaces the default word for the state, for example "No match" or "nsfw 0.52". */
  detail?: string;
}

export interface DecisionPathProps {
  gates: readonly DecisionGate[];
  /** full: gates with labels, words and optional metrics. compact: one line of marks for table cells. */
  variant?: 'full' | 'compact';
  /** Show cost and latency under each gate (full variant only). */
  showMetrics?: boolean;
  /** Show the one-line outcome under the path, for example "Blocked by fingerprint" (full variant only). */
  showSummary?: boolean;
  /** Accessible name of the list. */
  label?: string;
  className?: string;
}

export const GATE_LABELS: Readonly<Record<string, string>> = {
  fingerprint: 'Fingerprint',
  'local-model': 'Local model',
  openai: 'OpenAI',
  azure: 'Azure',
  reviewer: 'Reviewer',
};

export const DEFAULT_GATE_ORDER = ['fingerprint', 'local-model', 'openai', 'azure', 'reviewer'] as const;

const DECIDED: ReadonlySet<GateState> = new Set<GateState>(['allow', 'review', 'block']);

export function gateLabel(gate: DecisionGate): string {
  return gate.label ?? GATE_LABELS[gate.id] ?? gate.id;
}

/** The word shown for a gate's state: the detail when there is one, otherwise the default for the state. */
export function gateStateText(gate: DecisionGate): string {
  return gate.detail ?? defaultStateText(gate.state);
}

function defaultStateText(state: GateState): string {
  switch (state) {
    case 'allow': return 'Allowed';
    case 'review': return 'In review';
    case 'block': return 'Blocked';
    case 'passed': return 'Unsure';
    case 'skipped': return 'Skipped';
    case 'not-reached': return 'Not reached';
  }
}

/** The first gate that decided, if any. */
export function decidingGate(gates: readonly DecisionGate[]): DecisionGate | undefined {
  return gates.find((gate) => DECIDED.has(gate.state));
}

export function formatCost(usd: number): string {
  if (usd === 0) return '$0';
  // Keep sub-cent amounts readable: $0.006, $0.0004. Larger amounts use two decimals.
  if (usd < 0.01) return `$${Number(usd.toPrecision(2))}`;
  return `$${usd.toFixed(2)}`;
}

export function formatLatency(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function totalCostUsd(gates: readonly DecisionGate[]): number {
  return gates.reduce((sum, gate) => sum + (gate.costUsd ?? 0), 0);
}

/** "Blocked by fingerprint", "Sent to review by azure", "In review after every gate was unsure", or "No decision yet". */
export function summarizePath(gates: readonly DecisionGate[]): string {
  const decided = decidingGate(gates);
  if (!decided) return 'No decision yet';
  const position = gates.indexOf(decided);
  const unsureBefore = gates.slice(0, position).filter((gate) => gate.state === 'passed').length;
  if (decided.state === 'review' && position > 0 && unsureBefore === position) {
    return 'In review after every gate was unsure';
  }
  const name = gateLabel(decided).toLowerCase();
  return decided.state === 'review' ? `Sent to review by ${name}` : `${defaultStateText(decided.state)} by ${name}`;
}

const stateTone: Record<GateState, string> = {
  allow: 'text-allow',
  review: 'text-review',
  block: 'text-block',
  passed: 'text-foreground',
  skipped: 'text-muted-foreground',
  'not-reached': 'text-muted-foreground',
};

// Decided: filled with the decision colour. Unsure: solid ring. Skipped: dashed ring. Not reached: faint ring.
const markerTone: Record<GateState, string> = {
  allow: 'border-allow bg-allow text-allow-foreground',
  review: 'border-review bg-review text-review-foreground',
  block: 'border-block bg-block text-block-foreground',
  passed: 'border-foreground bg-transparent',
  skipped: 'border-dashed border-muted-foreground bg-transparent',
  'not-reached': 'border-border-strong bg-transparent',
};

// Inline paths rather than lucide icons: lucide's icon component is a client component, so using it here would send the
// icon runtime to every page that shows a path, public pages included. Same shapes as lucide's check, eye and x.
const glyphPaths = {
  allow: <path d="M20 6 9 17l-5-5" />,
  review: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></>,
  block: <path d="M18 6 6 18M6 6l12 12" />,
} as const;

function Glyph({ state }: { state: 'allow' | 'review' | 'block' }) {
  return (
    <svg className="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {glyphPaths[state]}
    </svg>
  );
}

function Marker({ gate, size }: { gate: DecisionGate; size: 'full' | 'compact' }) {
  const decidedState = size === 'full' && (gate.state === 'allow' || gate.state === 'review' || gate.state === 'block') ? gate.state : null;
  return (
    <span
      aria-hidden="true"
      data-state={gate.state}
      className={cn(
        'grid shrink-0 place-items-center border-2',
        gate.id === 'reviewer' ? 'rounded-[4px]' : 'rounded-full',
        size === 'full' ? 'size-5' : 'size-3',
        markerTone[gate.state],
      )}
    >
      {decidedState && <Glyph state={decidedState} />}
    </span>
  );
}

// The channel after a gate is lit when the item flowed through it (unsure or skipped), faint otherwise.
function flowsThrough(gate: DecisionGate): boolean {
  return gate.state === 'passed' || gate.state === 'skipped';
}

export function DecisionPath({
  gates,
  variant = 'full',
  showMetrics = false,
  showSummary = true,
  label = 'Decision path',
  className,
}: DecisionPathProps) {
  if (variant === 'compact') {
    return (
      <ol
        aria-label={label}
        data-slot="decision-path"
        data-variant="compact"
        className={cn('inline-flex items-center', className)}
      >
        {gates.map((gate, index) => (
          <li
            key={gate.id}
            title={`${gateLabel(gate)}: ${gateStateText(gate)}`}
            aria-current={DECIDED.has(gate.state) ? 'step' : undefined}
            className="flex items-center"
          >
            <Marker gate={gate} size="compact" />
            <span className="sr-only">{`${gateLabel(gate)}: ${gateStateText(gate)}`}</span>
            {index < gates.length - 1 && (
              <span aria-hidden="true" className={cn('h-0.5 w-2.5', flowsThrough(gate) ? 'bg-foreground' : 'bg-border-strong')} />
            )}
          </li>
        ))}
      </ol>
    );
  }

  const decided = decidingGate(gates);
  return (
    <div data-slot="decision-path" data-variant="full" className={cn('flex flex-col gap-3', className)}>
      <ol aria-label={label} className="flex items-start">
        {gates.map((gate, index) => {
          const last = index === gates.length - 1;
          const hasCost = showMetrics && gate.costUsd !== undefined;
          const hasLatency = showMetrics && gate.latencyMs !== undefined;
          return (
            <li
              key={gate.id}
              aria-current={DECIDED.has(gate.state) ? 'step' : undefined}
              className={cn('flex min-w-0 flex-col gap-2', last ? 'shrink-0' : 'flex-1')}
            >
              <div className="flex items-center">
                <Marker gate={gate} size="full" />
                {!last && <span aria-hidden="true" className={cn('h-0.5 flex-1', flowsThrough(gate) ? 'bg-foreground' : 'bg-border-strong')} />}
              </div>
              <div className="flex min-w-0 flex-col pr-2">
                <span className="truncate text-sm font-semibold">{gateLabel(gate)}</span>
                <span className={cn('truncate text-xs', stateTone[gate.state], DECIDED.has(gate.state) && 'font-semibold')}>{gateStateText(gate)}</span>
                {(hasCost || hasLatency) && (
                  <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground tabular-nums">
                    {hasCost && <span>{formatCost(gate.costUsd!)}</span>}
                    {hasLatency && <span>{formatLatency(gate.latencyMs!)}</span>}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {showSummary && (
        <p className="text-sm">
          <strong className={cn('font-semibold', decided && stateTone[decided.state])}>{summarizePath(gates)}</strong>
          {showMetrics && <span className="ml-2 text-muted-foreground tabular-nums">{formatCost(totalCostUsd(gates))} spent</span>}
        </p>
      )}
    </div>
  );
}
