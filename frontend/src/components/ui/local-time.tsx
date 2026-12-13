'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/** False while rendering on the server and during hydration, true afterwards. */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

type Style = 'date-time' | 'date' | 'time';

const formats: Record<Style, Intl.DateTimeFormatOptions> = {
  'date-time': { dateStyle: 'medium', timeStyle: 'short' },
  date: { dateStyle: 'medium' },
  time: { hour: '2-digit', minute: '2-digit' },
};

export function formatLocalTime(value: string, style: Style, timeZone?: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not available';
  return new Intl.DateTimeFormat('en-US', { ...formats[style], timeZone }).format(date);
}

/**
 * A timestamp in the reader's time zone. The server does not know that zone, so the server render and the first
 * browser render show UTC (marked as such), then the browser switches to local time. This keeps hydration exact.
 */
export function LocalTime({ value, style = 'date-time', className }: { value: string | null | undefined; style?: Style; className?: string }) {
  const hydrated = useHydrated();
  if (!value) return <span className={className}>Not available</span>;
  const text = hydrated ? formatLocalTime(value, style) : `${formatLocalTime(value, style, 'UTC')} UTC`;
  return <time dateTime={value} title={value} className={className}>{text}</time>;
}
