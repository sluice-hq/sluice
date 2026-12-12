// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { csrfHeaders } from '@/lib/csrf';

describe('csrfHeaders without a document (server render)', () => {
  it('returns no header instead of throwing', () => {
    expect(typeof document).toBe('undefined');
    expect(csrfHeaders('POST')).toEqual({});
  });
});
