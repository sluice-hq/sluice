import type { PlatformService } from '@/lib/dashboard-mapper';
import { cn, formatCount } from '@/lib/utils';

const statusWord: Record<PlatformService['status'], string> = { HEALTHY: 'Healthy', DEGRADED: 'Degraded', DOWN: 'Down' };

/**
 * One quiet row: each service with its latency and status. A healthy service is plain muted text. Degraded and
 * down use the review colour, as a warning: they are not decisions.
 */
export function ServiceStrip({ services }: { services: PlatformService[] }) {
  if (services.length === 0) return null;
  return (
    <section aria-labelledby="system-health" className="flex flex-wrap items-center gap-x-8 gap-y-2 rounded-container border border-border px-4 py-3 text-sm">
      <h2 id="system-health" className="text-sm font-semibold">System health</h2>
      <ul className="flex flex-wrap gap-x-8 gap-y-2">
        {services.map((service) => (
          <li key={service.name} className="flex items-baseline gap-2 tabular-nums">
            <span className="text-foreground">{service.name}</span>
            <span className="text-muted-foreground">{formatCount(service.latencyMs)} ms</span>
            <span className={cn(service.status === 'HEALTHY' ? 'text-muted-foreground' : 'font-semibold text-review')}>{statusWord[service.status] ?? service.status}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
