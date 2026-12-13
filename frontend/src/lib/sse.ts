// Incremental parser for a text/event-stream body. Feed it decoded text in whatever pieces the network delivers.
// Line breaks may be LF, CR or CRLF, and a CRLF may be split across two pieces. A message is only complete once
// its blank line has arrived, so a trailing partial message is held back and never dispatched.
export interface SseMessage {
  /** The joined `data:` lines; empty when the message only carried a `retry:` hint. */
  data: string;
  /** Reconnection delay in milliseconds, from a `retry:` line. */
  retry?: number;
}

export function createSseParser() {
  let buffer = '';
  let previousEndedWithCr = false;

  function parseBlock(block: string): SseMessage | null {
    const data: string[] = [];
    let retry: number | undefined;
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'data') data.push(value);
      else if (field === 'retry' && /^\d+$/.test(value)) retry = Number(value);
    }
    return data.length > 0 || retry !== undefined ? { data: data.join('\n'), retry } : null;
  }

  return {
    feed(text: string): SseMessage[] {
      if (text.length === 0) return [];
      // The LF of a CRLF whose CR ended the previous piece belongs to that same line break.
      if (previousEndedWithCr && text.startsWith('\n')) text = text.slice(1);
      previousEndedWithCr = text.endsWith('\r');
      buffer += text.replace(/\r\n?/g, '\n');

      const messages: SseMessage[] = [];
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const message = parseBlock(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        if (message) messages.push(message);
        boundary = buffer.indexOf('\n\n');
      }
      return messages;
    },
  };
}
