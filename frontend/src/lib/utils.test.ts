import { describe, expect, it } from 'vitest';
import { cn, formatBytes, formatDuration, formatFact } from '@/lib/utils';

describe('formatBytes', () => {
  it('returns "Not available" for null and undefined', () => {
    expect(formatBytes(null)).toBe('Not available');
    expect(formatBytes(undefined)).toBe('Not available');
  });

  it('prints plain bytes below 1 KB', () => {
    expect(formatBytes(0)).toBe('0 bytes');
    expect(formatBytes(1023)).toBe('1,023 bytes');
  });

  it('switches unit at 1024 and uses two decimals under 10 and one decimal from 10', () => {
    expect(formatBytes(1024)).toBe('1.00 KB');
    expect(formatBytes(1536)).toBe('1.50 KB');
    expect(formatBytes(10 * 1024)).toBe('10.0 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.00 MB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.00 GB');
  });

  it('QUIRK: never goes beyond GB', () => {
    expect(formatBytes(2048 * 1024 ** 3)).toBe('2048.0 GB');
  });
});

describe('formatDuration', () => {
  it('returns "Not available" for null and undefined', () => {
    expect(formatDuration(null)).toBe('Not available');
    expect(formatDuration(undefined)).toBe('Not available');
  });

  it('prints milliseconds below one second', () => {
    expect(formatDuration(0)).toBe('0 ms');
    expect(formatDuration(999)).toBe('999 ms');
  });

  it('prints seconds with two decimals under 10 s and one decimal from 10 s', () => {
    expect(formatDuration(1000)).toBe('1.00 s');
    expect(formatDuration(9994)).toBe('9.99 s');
    expect(formatDuration(10_000)).toBe('10.0 s');
    expect(formatDuration(125_000)).toBe('125.0 s');
  });
});

describe('formatFact', () => {
  it('returns "Not available" for null, undefined and the empty string', () => {
    expect(formatFact(null)).toBe('Not available');
    expect(formatFact(undefined)).toBe('Not available');
    expect(formatFact('')).toBe('Not available');
  });

  it('stringifies values, including zero', () => {
    expect(formatFact(0)).toBe('0');
    expect(formatFact('v1')).toBe('v1');
  });
});

describe('cn', () => {
  it('joins class names and lets later Tailwind utilities win', () => {
    expect(cn('p-2', false && 'hidden', 'p-4', ['text-sm'])).toBe('p-4 text-sm');
  });
});
