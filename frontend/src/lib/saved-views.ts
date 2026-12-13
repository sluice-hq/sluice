/**
 * Saved views: a name and a query string per list page, kept in localStorage for the project that was selected when
 * they were saved. Nothing here touches the network, and a view is only a link (`/media?status=PENDING`), so the
 * server can still prefetch the list it opens.
 */
export type SavedViewPage = 'media' | 'runs' | 'decisions';

export interface SavedView {
  name: string;
  /** The query string without the leading "?" and without a page number. */
  query: string;
}

export const MAX_SAVED_VIEWS = 8;
export const MAX_VIEW_NAME_LENGTH = 30;

export type SaveFailure = 'name' | 'filters' | 'limit' | 'storage';
export type SaveResult = { ok: true; views: SavedView[] } | { ok: false; reason: SaveFailure };

type ReadableStorage = Pick<Storage, 'getItem'>;
type WritableStorage = ReadableStorage & Pick<Storage, 'setItem'>;

export function savedViewsKey(projectId: string, page: SavedViewPage): string {
  return `sluice:saved-views:${projectId}:${page}`;
}

/** A page number is not part of a view: opening a view always starts on the first page. */
export function viewQuery(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('page');
  return params.toString();
}

export function normalizeViewName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, MAX_VIEW_NAME_LENGTH);
}

/** Reads the stored text, tolerating anything: bad JSON, the wrong shape, extra or duplicate entries. */
export function parseViews(raw: string | null): SavedView[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const views: SavedView[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const { name, query } = item as Record<string, unknown>;
    if (typeof name !== 'string' || typeof query !== 'string') continue;
    const cleanName = normalizeViewName(name);
    if (!cleanName || views.some((view) => sameName(view.name, cleanName))) continue;
    views.push({ name: cleanName, query });
    if (views.length === MAX_SAVED_VIEWS) break;
  }
  return views;
}

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function readViews(storage: ReadableStorage, projectId: string, page: SavedViewPage): SavedView[] {
  try {
    return parseViews(storage.getItem(savedViewsKey(projectId, page)));
  } catch {
    return [];
  }
}

/** Saving a name that exists replaces that view in place; a new name is added at the end, up to the limit. */
export function addView(views: readonly SavedView[], name: string, search: string): SaveResult {
  const cleanName = normalizeViewName(name);
  if (!cleanName) return { ok: false, reason: 'name' };
  const query = viewQuery(search);
  if (!query) return { ok: false, reason: 'filters' };
  const existing = views.findIndex((view) => sameName(view.name, cleanName));
  if (existing >= 0) {
    const next = [...views];
    next[existing] = { name: next[existing].name, query };
    return { ok: true, views: next };
  }
  if (views.length >= MAX_SAVED_VIEWS) return { ok: false, reason: 'limit' };
  return { ok: true, views: [...views, { name: cleanName, query }] };
}

export function withoutView(views: readonly SavedView[], name: string): SavedView[] {
  return views.filter((view) => !sameName(view.name, name));
}

const listeners = new Set<() => void>();

/** For useSyncExternalStore: runs `callback` after any change here, or in another tab. */
export function subscribeToSavedViews(callback: () => void): () => void {
  listeners.add(callback);
  window.addEventListener('storage', callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener('storage', callback);
  };
}

function write(storage: WritableStorage, projectId: string, page: SavedViewPage, views: SavedView[]): boolean {
  try {
    storage.setItem(savedViewsKey(projectId, page), JSON.stringify(views));
  } catch {
    return false;
  }
  listeners.forEach((listener) => listener());
  return true;
}

export function saveView(storage: WritableStorage, projectId: string, page: SavedViewPage, name: string, search: string): SaveResult {
  const result = addView(readViews(storage, projectId, page), name, search);
  if (!result.ok) return result;
  return write(storage, projectId, page, result.views) ? result : { ok: false, reason: 'storage' };
}

export function removeView(storage: WritableStorage, projectId: string, page: SavedViewPage, name: string): SavedView[] {
  const views = withoutView(readViews(storage, projectId, page), name);
  write(storage, projectId, page, views);
  return views;
}
