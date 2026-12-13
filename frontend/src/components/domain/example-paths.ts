import type { DecisionGate } from '@/components/domain/DecisionPath';

// A made-up upload for the public pages: it shows what the decision path is, not real data. The steps are the
// ones a policy can run today: image checks, then content moderation through Azure AI Content Safety.
export const exampleAllowedPath: readonly DecisionGate[] = [
  { id: 'mime-validation', label: 'File type', state: 'passed', detail: 'image/jpeg', costUsd: 0, latencyMs: 4 },
  { id: 'resize', label: 'Resize', state: 'passed', detail: 'Done', costUsd: 0, latencyMs: 62 },
  { id: 'azure', label: 'Content safety', state: 'allow', costUsd: 0.0015, latencyMs: 340 },
];
