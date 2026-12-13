import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_EVENT,
  THEME_STORAGE_KEY,
  parseThemePreference,
  readStoredTheme,
  resolveTheme,
  setThemePreference,
  themeInitScript,
} from '@/lib/theme';

describe('parseThemePreference', () => {
  it('accepts the three known values', () => {
    expect(parseThemePreference('light')).toBe('light');
    expect(parseThemePreference('dark')).toBe('dark');
    expect(parseThemePreference('system')).toBe('system');
  });

  it('falls back to system for anything else', () => {
    for (const value of [null, undefined, '', 'Dark', 'blue', 1, {}]) expect(parseThemePreference(value)).toBe('system');
  });
});

describe('resolveTheme', () => {
  it('uses an explicit choice whatever the system says', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('follows the system when the choice is system', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
});

describe('stored preference', () => {
  beforeEach(() => localStorage.clear());

  it('reads a stored value, and treats a missing or invalid one as system', () => {
    expect(readStoredTheme()).toBe('system');
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    expect(readStoredTheme()).toBe('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'purple');
    expect(readStoredTheme()).toBe('system');
  });

  it('treats unreadable storage as system', () => {
    expect(readStoredTheme({ getItem: () => { throw new Error('blocked'); } })).toBe('system');
    expect(readStoredTheme(null)).toBe('system');
  });

  it('saves the choice and announces it', () => {
    const listener = vi.fn();
    window.addEventListener(THEME_EVENT, listener);
    setThemePreference('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener(THEME_EVENT, listener);
  });

  it('still announces the choice when storage refuses the write', () => {
    const listener = vi.fn();
    window.addEventListener(THEME_EVENT, listener);
    setThemePreference('dark', { setItem: () => { throw new Error('quota'); } });
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener(THEME_EVENT, listener);
  });
});

// Runs the real inline script, as the browser does before first paint.
describe('themeInitScript', () => {
  let systemDark = false;
  let onSystemChange: (() => void) | undefined;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = '';
    systemDark = false;
    onSystemChange = undefined;
    vi.stubGlobal('matchMedia', () => ({
      get matches() { return systemDark; },
      addEventListener: (_type: string, listener: () => void) => { onSystemChange = listener; },
    }));
  });

  afterEach(() => {
    document.documentElement.className = '';
  });

  const run = () => new Function(themeInitScript)();
  const isDark = () => document.documentElement.classList.contains('dark');

  it('follows a dark system when nothing is stored', () => {
    systemDark = true;
    run();
    expect(isDark()).toBe(true);
  });

  it('stays light for a light system when nothing is stored', () => {
    run();
    expect(isDark()).toBe(false);
  });

  it('lets a stored choice beat the system', () => {
    systemDark = true;
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    run();
    expect(isDark()).toBe(false);

    document.documentElement.className = '';
    systemDark = false;
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    run();
    expect(isDark()).toBe(true);
  });

  it('ignores an invalid stored value and follows the system', () => {
    systemDark = true;
    localStorage.setItem(THEME_STORAGE_KEY, 'solarized');
    run();
    expect(isDark()).toBe(true);
  });

  it('re-applies when the system setting, the stored choice or another tab changes', () => {
    run();
    expect(isDark()).toBe(false);

    systemDark = true;
    onSystemChange?.();
    expect(isDark()).toBe(true);

    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    window.dispatchEvent(new Event(THEME_EVENT));
    expect(isDark()).toBe(false);
  });

  it('works without matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    run();
    expect(isDark()).toBe(true);
  });
});
