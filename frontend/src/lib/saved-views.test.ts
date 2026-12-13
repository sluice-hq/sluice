import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_SAVED_VIEWS, parseViews, readViews, removeView, saveView, savedViewsKey, viewQuery,
} from '@/lib/saved-views';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    data,
  };
}

let storage: ReturnType<typeof memoryStorage>;
beforeEach(() => { storage = memoryStorage(); });

describe('saved views', () => {
  it('saves a view and reads it back for the same project and page', () => {
    const result = saveView(storage, 'p1', 'media', 'Pending uploads', 'status=PENDING&type=image');
    expect(result).toEqual({ ok: true, views: [{ name: 'Pending uploads', query: 'status=PENDING&type=image' }] });
    expect(readViews(storage, 'p1', 'media')).toEqual([{ name: 'Pending uploads', query: 'status=PENDING&type=image' }]);
  });

  it('drops the page number, so a view always opens on the first page', () => {
    expect(viewQuery('?status=FAILED&page=3')).toBe('status=FAILED');
    saveView(storage, 'p1', 'runs', 'Failed', 'status=FAILED&page=3');
    expect(readViews(storage, 'p1', 'runs')[0].query).toBe('status=FAILED');
  });

  it('trims and collapses the name, and refuses an empty one or an empty filter set', () => {
    const named = saveView(storage, 'p1', 'runs', '  Failed   runs  ', 'status=FAILED');
    expect(named.ok && named.views[0].name).toBe('Failed runs');
    expect(saveView(storage, 'p1', 'runs', '   ', 'status=FAILED')).toEqual({ ok: false, reason: 'name' });
    expect(saveView(storage, 'p1', 'runs', 'Nothing', 'page=2')).toEqual({ ok: false, reason: 'filters' });
  });

  it('dedupes by name, ignoring case: the second save replaces the query and keeps the position', () => {
    saveView(storage, 'p1', 'decisions', 'Blocked', 'decision=BLOCK');
    saveView(storage, 'p1', 'decisions', 'Other', 'decision=REVIEW');
    const result = saveView(storage, 'p1', 'decisions', 'blocked', 'decision=BLOCK&pipeline=product-images');
    expect(result.ok).toBe(true);
    expect(readViews(storage, 'p1', 'decisions')).toEqual([
      { name: 'Blocked', query: 'decision=BLOCK&pipeline=product-images' },
      { name: 'Other', query: 'decision=REVIEW' },
    ]);
  });

  it('removes a view by name and leaves the rest', () => {
    saveView(storage, 'p1', 'media', 'A', 'q=a');
    saveView(storage, 'p1', 'media', 'B', 'q=b');
    expect(removeView(storage, 'p1', 'media', 'A')).toEqual([{ name: 'B', query: 'q=b' }]);
    expect(readViews(storage, 'p1', 'media')).toEqual([{ name: 'B', query: 'q=b' }]);
    expect(removeView(storage, 'p1', 'media', 'missing')).toEqual([{ name: 'B', query: 'q=b' }]);
  });

  it('keeps at most eight views per page, but still lets an existing name be updated', () => {
    for (let index = 0; index < MAX_SAVED_VIEWS; index += 1) {
      expect(saveView(storage, 'p1', 'media', `View ${index}`, `q=${index}`).ok).toBe(true);
    }
    expect(saveView(storage, 'p1', 'media', 'One too many', 'q=x')).toEqual({ ok: false, reason: 'limit' });
    expect(readViews(storage, 'p1', 'media')).toHaveLength(MAX_SAVED_VIEWS);
    expect(saveView(storage, 'p1', 'media', 'View 3', 'q=changed').ok).toBe(true);
    expect(readViews(storage, 'p1', 'media')[3].query).toBe('q=changed');
    // The limit is per page.
    expect(saveView(storage, 'p1', 'runs', 'First', 'status=FAILED').ok).toBe(true);
  });

  it('survives bad JSON, the wrong shape and junk entries in storage', () => {
    const key = savedViewsKey('p1', 'media');
    storage.data.set(key, '{not json');
    expect(readViews(storage, 'p1', 'media')).toEqual([]);
    storage.data.set(key, '{"name":"x"}');
    expect(readViews(storage, 'p1', 'media')).toEqual([]);
    storage.data.set(key, JSON.stringify([null, 4, { name: 'ok', query: 'q=1' }, { name: 5, query: 'q' }, { name: 'ok', query: 'q=2' }, { name: ' ', query: 'q' }]));
    expect(readViews(storage, 'p1', 'media')).toEqual([{ name: 'ok', query: 'q=1' }]);
    // A save over bad data starts clean instead of failing.
    storage.data.set(key, 'garbage');
    expect(saveView(storage, 'p1', 'media', 'Fresh', 'q=2').ok).toBe(true);
    expect(readViews(storage, 'p1', 'media')).toEqual([{ name: 'Fresh', query: 'q=2' }]);
  });

  it('never returns more than the limit when storage holds more', () => {
    const many = Array.from({ length: 20 }, (_, index) => ({ name: `V${index}`, query: `q=${index}` }));
    expect(parseViews(JSON.stringify(many))).toHaveLength(MAX_SAVED_VIEWS);
  });

  it('keeps projects and pages apart', () => {
    saveView(storage, 'p1', 'media', 'Mine', 'q=mine');
    saveView(storage, 'p2', 'media', 'Theirs', 'q=theirs');
    saveView(storage, 'p1', 'runs', 'Runs view', 'status=FAILED');
    expect(readViews(storage, 'p1', 'media').map((view) => view.name)).toEqual(['Mine']);
    expect(readViews(storage, 'p2', 'media').map((view) => view.name)).toEqual(['Theirs']);
    expect(readViews(storage, 'p1', 'runs').map((view) => view.name)).toEqual(['Runs view']);
    removeView(storage, 'p1', 'media', 'Mine');
    expect(readViews(storage, 'p2', 'media')).toHaveLength(1);
  });

  it('reports a failed write instead of throwing', () => {
    const full = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    expect(saveView(full, 'p1', 'media', 'A', 'q=a')).toEqual({ ok: false, reason: 'storage' });
  });
});
