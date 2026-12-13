// Whether the navigation rail is collapsed to icons. The choice lives in localStorage, like the theme, and is
// shared between tabs. A blocked or missing store means the rail starts expanded and still works for this page view.

export const RAIL_STORAGE_KEY = 'sluice-rail';
export const RAIL_EVENT = 'sluice-rail';

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = Pick<Storage, 'setItem'>;

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null; // storage blocked (private mode, disabled cookies)
  }
}

export function readRailCollapsed(storage: ReadableStorage | null = browserStorage()): boolean {
  try {
    return storage?.getItem(RAIL_STORAGE_KEY) === 'collapsed';
  } catch {
    return false;
  }
}

export function setRailCollapsed(collapsed: boolean, storage: WritableStorage | null = browserStorage()): void {
  try {
    storage?.setItem(RAIL_STORAGE_KEY, collapsed ? 'collapsed' : 'expanded');
  } catch {
    // The rail still changes for this page view even when the choice cannot be remembered.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(RAIL_EVENT));
}

export function subscribeToRail(onChange: () => void): () => void {
  window.addEventListener(RAIL_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(RAIL_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
