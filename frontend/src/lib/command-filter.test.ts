import { describe, expect, it } from 'vitest';
import { filterCommands } from '@/lib/command-filter';
import { consolePages } from '@/lib/console-pages';
import { isEditableTarget, matchShortcut } from '@/lib/shortcuts';

const items = consolePages.map((page) => ({ label: page.name, keywords: page.keywords, href: page.href }));
const names = (query: string) => filterCommands(items, query).map((item) => item.label);

describe('filterCommands', () => {
  it('returns everything in the original order for an empty query', () => {
    expect(names('')).toEqual(consolePages.map((page) => page.name));
    expect(names('   ')).toEqual(consolePages.map((page) => page.name));
  });

  it('matches on the start of the name, ignoring case', () => {
    expect(names('SET')[0]).toBe('Settings');
    expect(names('over')[0]).toBe('Overview');
  });

  it('matches the start of any word in the name', () => {
    expect(names('media')).toEqual(['Media', 'Upload media']);
    expect(names('upload')).toContain('Upload media');
  });

  it('matches keywords when the name does not match', () => {
    expect(names('webhooks')).toEqual(['Settings']);
    expect(names('jobs')).toEqual(['Runs']);
  });

  it('needs every word of the query to match', () => {
    expect(names('quick start')).toEqual(['Developers']);
    expect(names('old governance')).toEqual([]);
    expect(names('quick overview')).toEqual([]);
  });

  it('ranks a name that starts with the query above a later match', () => {
    const ranked = filterCommands(
      [{ label: 'Run history' }, { label: 'Runs' }, { label: 'Pipelines', keywords: ['run'] }],
      'run',
    );
    expect(ranked.map((item) => item.label)).toEqual(['Run history', 'Runs', 'Pipelines']);
  });

  it('puts word-start matches above plain substring matches', () => {
    const ranked = filterCommands([{ label: 'Digest' }, { label: 'Last step' }], 'st');
    expect(ranked.map((item) => item.label)).toEqual(['Last step', 'Digest']);
  });

  it('ignores accents', () => {
    expect(filterCommands([{ label: 'Résumé' }], 'resume')).toHaveLength(1);
  });

  it('returns nothing when no page matches', () => {
    expect(names('zzzz')).toEqual([]);
  });

  it('does not change the list it is given', () => {
    const before = items.map((item) => item.label);
    filterCommands(items, 'a');
    expect(items.map((item) => item.label)).toEqual(before);
  });
});

describe('console pages', () => {
  it('offers every page the navigation shows, once', () => {
    const hrefs = consolePages.map((page) => page.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const href of ['/app', '/decisions', '/media', '/runs', '/policies', '/processors', '/developers', '/settings', '/media/upload']) {
      expect(hrefs).toContain(href);
    }
  });
});

describe('matchShortcut', () => {
  const key = (init: Partial<KeyboardEvent> & { key: string }) => ({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init });

  it('opens the palette with Ctrl+K or Cmd+K', () => {
    expect(matchShortcut(key({ key: 'k', ctrlKey: true }))).toBe('palette');
    expect(matchShortcut(key({ key: 'K', metaKey: true }))).toBe('palette');
  });

  it('opens the shortcut help with a question mark', () => {
    expect(matchShortcut(key({ key: '?', shiftKey: true }))).toBe('help');
  });

  it('ignores other keys and combinations', () => {
    expect(matchShortcut(key({ key: 'k' }))).toBeNull();
    expect(matchShortcut(key({ key: 'k', ctrlKey: true, altKey: true }))).toBeNull();
    expect(matchShortcut(key({ key: 'k', ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(matchShortcut(key({ key: '?', ctrlKey: true }))).toBeNull();
  });
});

describe('isEditableTarget', () => {
  it('is true for fields and false for plain elements', () => {
    expect(isEditableTarget(document.createElement('input'))).toBe(true);
    expect(isEditableTarget(document.createElement('textarea'))).toBe(true);
    expect(isEditableTarget(document.createElement('select'))).toBe(true);
    const combobox = document.createElement('div');
    combobox.setAttribute('role', 'combobox');
    expect(isEditableTarget(combobox)).toBe(true);
    expect(isEditableTarget(document.createElement('button'))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
