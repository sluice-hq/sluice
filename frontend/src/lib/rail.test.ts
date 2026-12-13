import { describe, expect, it } from 'vitest';
import { RAIL_STORAGE_KEY, readRailCollapsed, setRailCollapsed } from '@/lib/rail';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => { data[key] = value; },
  };
}

describe('rail state', () => {
  it('starts expanded when nothing is stored', () => {
    expect(readRailCollapsed(memoryStorage())).toBe(false);
  });

  it('remembers a collapsed rail', () => {
    const storage = memoryStorage();
    setRailCollapsed(true, storage);
    expect(storage.data[RAIL_STORAGE_KEY]).toBe('collapsed');
    expect(readRailCollapsed(storage)).toBe(true);
    setRailCollapsed(false, storage);
    expect(readRailCollapsed(storage)).toBe(false);
  });

  it('treats anything else as expanded', () => {
    expect(readRailCollapsed(memoryStorage({ [RAIL_STORAGE_KEY]: 'sideways' }))).toBe(false);
  });

  it('survives storage that throws', () => {
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(readRailCollapsed(broken)).toBe(false);
    expect(() => setRailCollapsed(true, broken)).not.toThrow();
  });

  it('survives having no storage at all', () => {
    expect(readRailCollapsed(null)).toBe(false);
    expect(() => setRailCollapsed(true, null)).not.toThrow();
  });
});
