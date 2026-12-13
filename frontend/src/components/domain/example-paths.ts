import type { DecisionGate } from '@/components/domain/DecisionPath';

// A made-up upload for the public pages: it shows what the decision path is, not real data.
export const exampleAllowedPath: readonly DecisionGate[] = [
  { id: 'fingerprint', state: 'passed', detail: 'No match', costUsd: 0, latencyMs: 2 },
  { id: 'local-model', state: 'allow', costUsd: 0, latencyMs: 38 },
  { id: 'openai', state: 'not-reached' },
  { id: 'azure', state: 'not-reached' },
  { id: 'reviewer', state: 'not-reached' },
];
