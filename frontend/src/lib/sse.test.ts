import { describe, expect, it } from 'vitest';
import { createSseParser } from '@/lib/sse';

describe('createSseParser', () => {
  it('returns a message once its blank line has arrived', () => {
    const parser = createSseParser();
    expect(parser.feed('data: one\n')).toEqual([]);
    expect(parser.feed('\n')).toEqual([{ data: 'one', retry: undefined }]);
  });

  it('returns several messages from one piece, in order', () => {
    expect(createSseParser().feed('data: a\n\ndata: b\n\n').map((m) => m.data)).toEqual(['a', 'b']);
  });

  it('joins data lines with a newline and strips one leading space only', () => {
    expect(createSseParser().feed('data:x\ndata:  y\n\n')[0].data).toBe('x\n y');
  });

  it('accepts CRLF and lone CR line breaks', () => {
    expect(createSseParser().feed('data: a\r\n\r\n')[0].data).toBe('a');
    expect(createSseParser().feed('data: a\r\r')[0].data).toBe('a');
  });

  it('treats a CRLF split between the CR and the LF as one line break', () => {
    const parser = createSseParser();
    expect(parser.feed('data: a\r\n\r')).toEqual([{ data: 'a', retry: undefined }]);
    expect(parser.feed('\n')).toEqual([]);
    expect(parser.feed('data: b\n\n').map((m) => m.data)).toEqual(['b']);
  });

  it('does not swallow a real LF that follows a CR-terminated piece of a new line', () => {
    const parser = createSseParser();
    parser.feed('data: a\r');
    // "\n" here completes the CRLF; the blank line is the next "\n".
    expect(parser.feed('\n\n').map((m) => m.data)).toEqual(['a']);
  });

  it('reads retry hints, with or without data', () => {
    const parser = createSseParser();
    expect(parser.feed('retry: 1500\n\n')).toEqual([{ data: '', retry: 1500 }]);
    expect(parser.feed('retry: 2000\ndata: x\n\n')).toEqual([{ data: 'x', retry: 2000 }]);
    expect(parser.feed('retry: soon\n\n')).toEqual([]);
  });

  it('ignores comments, event names and ids', () => {
    expect(createSseParser().feed(': keepalive\n\n')).toEqual([]);
    expect(createSseParser().feed('event: JobStatusChanged\nid: 7\ndata: x\n\n').map((m) => m.data)).toEqual(['x']);
  });

  it('never dispatches a trailing message that has no blank line', () => {
    expect(createSseParser().feed('data: partial\n')).toEqual([]);
  });
});
