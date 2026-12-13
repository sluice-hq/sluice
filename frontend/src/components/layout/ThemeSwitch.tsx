'use client';

import { useSyncExternalStore } from 'react';
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { THEME_EVENT, readStoredTheme, setThemePreference, type ThemePreference } from '@/lib/theme';

const options: ReadonlyArray<{ value: ThemePreference; label: string; icon: LucideIcon }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

function subscribe(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function ThemeSwitch({ className }: { className?: string }) {
  const preference = useSyncExternalStore(subscribe, () => readStoredTheme(), () => 'system' as ThemePreference);

  return (
    <div role="group" aria-label="Theme" data-slot="theme-switch" className={cn('inline-flex rounded-control border border-border bg-card p-0.5', className)}>
      {options.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          title={label}
          aria-pressed={preference === value}
          onClick={() => setThemePreference(value)}
          className={cn(
            'grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:text-foreground',
            preference === value && 'bg-muted text-foreground',
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
