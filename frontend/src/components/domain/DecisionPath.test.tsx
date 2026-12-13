import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DecisionPath,
  decidingGate,
  formatCost,
  formatLatency,
  gateStateText,
  summarizePath,
  totalCostUsd,
  type DecisionGate,
  type GateState,
} from '@/components/domain/DecisionPath';

afterEach(cleanup);

const gates = (states: GateState[], extra: Record<string, Partial<DecisionGate>> = {}): DecisionGate[] =>
  ['fingerprint', 'local-model', 'openai', 'azure', 'reviewer'].map((id, index) => ({ id, state: states[index] ?? 'not-reached', ...extra[id] }));

describe('DecisionPath (full)', () => {
  it('is an ordered list with one item per gate, in order', () => {
    render(<DecisionPath gates={gates(['passed', 'allow'])} />);
    const list = screen.getByRole('list', { name: 'Decision path' });
    expect(list.tagName).toBe('OL');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(items.map((item) => item.querySelector('span.font-semibold')?.textContent)).toEqual(['Fingerprint', 'Local model', 'OpenAI', 'Azure', 'Reviewer']);
  });

  it.each<[GateState, string]>([
    ['skipped', 'Skipped'],
    ['passed', 'Unsure'],
    ['allow', 'Allowed'],
    ['review', 'In review'],
    ['block', 'Blocked'],
    ['not-reached', 'Not reached'],
  ])('says %s in words, not colour alone', (state, text) => {
    render(<DecisionPath gates={[{ id: 'azure', state }]} showSummary={false} />);
    const item = screen.getByRole('listitem');
    expect(within(item).getByText(text)).toBeTruthy();
    expect(item.querySelector(`[data-state="${state}"]`)).not.toBeNull();
  });

  it('marks the deciding gate as the current step and no other', () => {
    render(<DecisionPath gates={gates(['passed', 'block'])} />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.getAttribute('aria-current'))).toEqual([null, 'step', null, null, null]);
  });

  it('shows cost and latency only when asked, and only for gates that have them', () => {
    const data = gates(['passed', 'allow'], { 'local-model': { costUsd: 0, latencyMs: 38 }, fingerprint: { costUsd: 0.0004, latencyMs: 1480 } });
    const { rerender } = render(<DecisionPath gates={data} />);
    expect(screen.queryByText('38 ms')).toBeNull();
    rerender(<DecisionPath gates={data} showMetrics />);
    expect(screen.getByText('38 ms')).toBeTruthy();
    expect(screen.getByText('1.5 s')).toBeTruthy();
    expect(screen.getByText('$0.0004')).toBeTruthy();
    expect(screen.getAllByText('$0').length).toBeGreaterThan(0);
  });

  it('draws the reviewer gate as a square and the others as circles', () => {
    const { container } = render(<DecisionPath gates={gates(['passed', 'passed', 'passed', 'passed', 'review'])} />);
    const markers = container.querySelectorAll('[data-state]');
    expect(markers[4].className).toContain('rounded-[4px]');
    expect(markers[0].className).toContain('rounded-full');
  });

  it('uses a custom label for the list and custom wording for a gate', () => {
    render(<DecisionPath label="Path for img_8f2c41" gates={[{ id: 'fingerprint', state: 'passed', detail: 'No match' }]} />);
    expect(screen.getByRole('list', { name: 'Path for img_8f2c41' })).toBeTruthy();
    expect(screen.getByText('No match')).toBeTruthy();
  });

  it('prints the outcome and the total cost', () => {
    render(<DecisionPath gates={gates(['block'], { fingerprint: { costUsd: 0 } })} showMetrics />);
    expect(screen.getByText('Blocked by fingerprint')).toBeTruthy();
    expect(screen.getByText('$0 spent')).toBeTruthy();
  });
});

describe('DecisionPath (compact)', () => {
  it('is one ordered list whose items carry the gate and its state as text', () => {
    render(<DecisionPath gates={gates(['block'])} variant="compact" />);
    const list = screen.getByRole('list', { name: 'Decision path' });
    expect(list.tagName).toBe('OL');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(items[0].textContent).toBe('Fingerprint: Blocked');
    expect(items[1].textContent).toBe('Local model: Not reached');
    expect(items[0].getAttribute('title')).toBe('Fingerprint: Blocked');
  });

  it('shows no summary or metrics', () => {
    render(<DecisionPath gates={gates(['block'], { fingerprint: { costUsd: 0.5, latencyMs: 10 } })} variant="compact" showMetrics />);
    expect(screen.queryByText(/spent/)).toBeNull();
    expect(screen.queryByText('10 ms')).toBeNull();
  });
});

describe('path helpers', () => {
  it('finds the first deciding gate', () => {
    expect(decidingGate(gates(['passed', 'allow']))?.id).toBe('local-model');
    expect(decidingGate(gates(['passed', 'passed']))).toBeUndefined();
  });

  it('summarises the outcome', () => {
    expect(summarizePath(gates(['block']))).toBe('Blocked by fingerprint');
    expect(summarizePath(gates(['passed', 'allow']))).toBe('Allowed by local model');
    expect(summarizePath(gates(['passed', 'passed', 'passed', 'passed', 'review']))).toBe('In review after every gate was unsure');
    expect(summarizePath(gates(['passed', 'passed', 'review']))).toBe('In review after every gate was unsure');
    expect(summarizePath(gates(['skipped', 'review']))).toBe('Sent to review by local model');
    expect(summarizePath(gates(['passed', 'passed', 'passed', 'passed', 'block']))).toBe('Blocked by reviewer');
    expect(summarizePath(gates(['passed']))).toBe('No decision yet');
  });

  it('formats cost, latency and totals', () => {
    expect(formatCost(0)).toBe('$0');
    expect(formatCost(0.006)).toBe('$0.006');
    expect(formatCost(0.0004)).toBe('$0.0004');
    expect(formatCost(4.123)).toBe('$4.12');
    expect(formatLatency(38)).toBe('38 ms');
    expect(formatLatency(1480)).toBe('1.5 s');
    expect(totalCostUsd(gates(['passed', 'passed'], { fingerprint: { costUsd: 0.25 }, 'local-model': { costUsd: 0.5 } }))).toBe(0.75);
  });

  it('prefers a gate detail over the default word', () => {
    expect(gateStateText({ id: 'x', state: 'passed', detail: 'nsfw 0.52' })).toBe('nsfw 0.52');
    expect(gateStateText({ id: 'x', state: 'passed' })).toBe('Unsure');
  });
});
