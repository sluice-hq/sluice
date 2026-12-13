// Theme preference: light, dark or follow the system. The choice lives in localStorage; the `dark` class on <html>
// is the single switch the CSS reads. A tiny inline script (themeInitScript) sets the class before first paint, so
// there is no flash of the wrong theme, and keeps it in step with the system setting and other tabs afterwards.

export const THEME_STORAGE_KEY = 'sluice-theme';
export const THEME_EVENT = 'sluice-theme';

export const THEME_PREFERENCES = ['light', 'dark', 'system'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = 'light' | 'dark';

/** Anything that is not a known preference (missing, old, tampered) falls back to following the system. */
export function parseThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system';
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === 'light' || preference === 'dark') return preference;
  return systemPrefersDark ? 'dark' : 'light';
}

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'setItem'>;

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null; // storage blocked (private mode, disabled cookies)
  }
}

export function readStoredTheme(storage: ReadableStorage | null = browserStorage()): ThemePreference {
  try {
    return parseThemePreference(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

/** Saves the choice and tells the page script and any mounted switch to re-apply it. */
export function setThemePreference(preference: ThemePreference, storage: WritableStorage | null = browserStorage()): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // The theme still applies for this page view even when it cannot be remembered.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(THEME_EVENT));
}

// Runs in <head> before the body paints. Mirrors parseThemePreference and resolveTheme; theme.test.ts runs this
// exact string against stored, missing and invalid values so the two cannot drift apart.
export const themeInitScript =
  "(function(){var d=document.documentElement,m=window.matchMedia?window.matchMedia('(prefers-color-scheme: dark)'):null;" +
  "function a(){var p;try{p=localStorage.getItem('" + THEME_STORAGE_KEY + "')}catch(e){}" +
  "d.classList.toggle('dark',p==='dark'||(p!=='light'&&!!m&&m.matches))}" +
  "a();if(m&&m.addEventListener)m.addEventListener('change',a);" +
  "window.addEventListener('storage',a);window.addEventListener('" + THEME_EVENT + "',a)})()";
