// The Meta API's pushed-stream helpers (Story 13.3; epic-13 amendment 13): what
// one end writes, the other reads — however the bytes are cut up on the way.
import { describe, expect, it } from 'vitest';
import { SSE_HEARTBEAT, drainSse, encodeSseEvent, isQueueTicket, type SseEvent } from '../metaApi.js';

/** Read `text` as it would arrive in chunks of `size` characters. */
function readInChunks(text: string, size: number): SseEvent[] {
  const events: SseEvent[] = [];
  let buffer = '';
  for (let at = 0; at < text.length; at += size) {
    const drained = drainSse(buffer + text.slice(at, at + size));
    buffer = drained.rest;
    events.push(...drained.events);
  }
  return events;
}

describe('server-sent events — written by one end, read by the other', () => {
  const sent: Array<[string, unknown]> = [
    ['status', { n: 1, min: 2, cap: 16, startsInMs: null }],
    ['seat', { seat: { name: 'arena', note: 'line one\nline two — “quoted”' } }],
    ['gone', {}],
  ];
  const wire = SSE_HEARTBEAT + sent.map(([event, data]) => encodeSseEvent(event, data)).join(SSE_HEARTBEAT);

  it('round-trips every event, whatever size the chunks are', () => {
    for (const size of [1, 2, 3, 7, 64, wire.length]) {
      const read = readInChunks(wire, size);
      expect(read.map((e) => [e.event, JSON.parse(e.data)]), `chunks of ${size}`).toEqual(sent);
    }
  });

  it('yields nothing for heartbeats alone, and keeps an unfinished event for the next chunk', () => {
    expect(drainSse(SSE_HEARTBEAT + SSE_HEARTBEAT)).toEqual({ events: [], rest: '' });
    const whole = encodeSseEvent('status', { n: 3 });
    const half = drainSse(whole.slice(0, whole.length - 1));
    expect(half.events).toEqual([]);
    expect(drainSse(half.rest + whole.slice(-1)).events).toHaveLength(1);
  });

  it('reads a stream a proxy re-wrote with CRLF line ends', () => {
    const read = readInChunks(wire.replace(/\n/g, '\r\n'), 5);
    expect(read.map((e) => [e.event, JSON.parse(e.data)])).toEqual(sent);
  });
});

describe('isQueueTicket', () => {
  it('accepts only a string safe to put in a key or a URL', () => {
    expect(isQueueTicket('a'.repeat(32))).toBe(true);
    expect(isQueueTicket('AZaz09_-AZaz09_-')).toBe(true);
    for (const bad of [undefined, null, 7, '', 'short', 'a'.repeat(65), 'has space'.repeat(3), 'slash/slash/slash/', '../../etc/passwd..', 'colon:colon:colon:']) {
      expect(isQueueTicket(bad), String(bad)).toBe(false);
    }
  });
});
