import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { CheckCircle2, Clock, XCircle, Loader2, AlertTriangle, ShieldX, type LucideIcon } from 'lucide-react';

interface StatusBadgeProps {
  status: string;
  className?: string;
}

type BadgeVariant = 'allow' | 'review' | 'block' | 'outline';

// Colour is for decisions only. Run and upload states (pending, running, completed, failed) stay neutral and are
// told apart by icon and word; only decision values and review-needed carry allow, review or block colour.
const configs: Record<string, { variant: BadgeVariant; icon: LucideIcon; label?: string }> = {
  PENDING: { variant: 'outline', icon: Clock },
  PROCESSING: { variant: 'outline', icon: Loader2 },
  RUNNING: { variant: 'outline', icon: Loader2 },
  QUEUED: { variant: 'outline', icon: Clock },
  RETRY_WAIT: { variant: 'outline', icon: Clock, label: 'Waiting to retry' },
  REVIEW_REQUIRED: { variant: 'review', icon: AlertTriangle, label: 'Review needed' },
  ALLOW: { variant: 'allow', icon: CheckCircle2, label: 'Allowed' },
  REVIEW: { variant: 'review', icon: AlertTriangle, label: 'In review' },
  BLOCK: { variant: 'block', icon: ShieldX, label: 'Blocked' },
  COMPLETED: { variant: 'outline', icon: CheckCircle2 },
  FAILED: { variant: 'outline', icon: XCircle },
};

// "RETRY_WAIT" -> "Retry wait". Sentence case everywhere. The visible word is the accessible name; the raw API value
// stays in data-status for tests and scripts.
function sentenceCase(status: string): string {
  const text = status.replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The word shown for a status, in sentence case: the badge text and the filter options use the same one. */
export function statusLabel(status: string): string {
  return configs[status]?.label ?? sentenceCase(status);
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const config = configs[status] ?? { variant: 'outline' as const, icon: Clock };
  const Icon = config.icon;

  return (
    <Badge variant={config.variant} data-status={status} className={cn('h-6 gap-1.5 px-2', className)}>
      <Icon aria-hidden="true" className={cn('size-3.5', (status === 'RUNNING' || status === 'PROCESSING') && 'animate-spin')} />
      {statusLabel(status)}
    </Badge>
  );
}
