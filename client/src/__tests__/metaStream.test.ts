// THE PUSHED-STREAM LOOP (net/metaStream.ts; epic-13 amendment 37: live data
// is pushed, never polled). How a followed stream behaves when the Meta API
// answers but sends nothing, when the transport drops, and when the ticket is
// gone: it never turns into a request loop, it outlasts the Meta API's
// presence grace before giving a waiting captain up, and it tells a definitive
// end from a lost transport.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { META_STREAM, StreamOver, followStream } from '../net/metaStream.js';
import { QueueEnded, followQueueTicket } from '../net/queue.js';
import { LobbyEnded, followLobby } from '../net/lobbyApi.js';

/** A 200 whose body ends at once: the stream "answered" and closed. */
const emptyOk = (): Response =>
  new Response(new ReadableStream<Uint8Array>({ start: (c) => c.close() }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

let calls = 0;

function stubFetch(answer: () => Promise<Response>): void {
  calls = 0;
  vi.stubGlobal('fetch', () => {
    calls++;
    return answer();
  });
}

/** Settle a promise without letting a rejection go unhandled; read it later. */
function track<T>(p: Promise<T>): { done: () => boolean; error: () => unknown } {
  let done = false;
  let error: unknown;
  p.then(
    () => (done = true),
    (e: unknown) => {
      done = true;
      error = e;
    },
  );
  return { done: () => done, error: () => error };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a stream that answers 200 and closes before any event', () => {
  it('is not polled: the retries back off and the wait gives up', async () => {
    stubFetch(async () => emptyOk());
    const ctrl = new AbortController();
    const t = track(followStream({ path: '/queue/stream', ticket: 't', signal: ctrl.signal, onEvent: () => undefined }));
    await vi.advanceTimersByTimeAsync(60_000);
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(0);
    // A minute of a 250 ms loop is hundreds of requests; a backed-off,
    // bounded retry is a handful.
    expect(calls).toBeLessThan(15);
    expect(t.error()).toBeInstanceOf(StreamOver);
    expect((t.error() as StreamOver).kind).toBe('lost');
  });

  it('a stream that delivered a heartbeat counts as alive again', async () => {
    let n = 0;
    stubFetch(async () => {
      n++;
      if (n % 2 === 0) return emptyOk();
      const body = new ReadableStream<Uint8Array>({
        start: (c) => {
          c.enqueue(new TextEncoder().encode(': heartbeat\n\n'));
          c.close();
        },
      });
      return new Response(body, { status: 200 });
    });
    const ctrl = new AbortController();
    const t = track(followStream({ path: '/queue/stream', ticket: 't', signal: ctrl.signal, onEvent: () => undefined }));
    await vi.advanceTimersByTimeAsync(META_STREAM.outlastGrace * 3);
    expect(t.done()).toBe(false); // every other connect carried a byte: never given up
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(0);
  });
});

describe('the queue and lobby streams outlast the presence grace', () => {
  it('the give-up for a waiting captain is longer than the grace the Meta API keeps their place', () => {
    // meta/src/queueService.ts presenceGraceMs (10 s); the client may not import meta.
    expect(META_STREAM.outlastGrace).toBeGreaterThan(10_000);
  });

  it('a queue ticket on a dropped transport is not given up before the grace, and ends as lost', async () => {
    stubFetch(() => Promise.reject(new TypeError('network down')));
    const ctrl = new AbortController();
    const t = track(followQueueTicket('t', ctrl.signal));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.done()).toBe(false);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.error()).toBeInstanceOf(QueueEnded);
    expect((t.error() as QueueEnded).lost).toBe(true);
  });

  it('a lobby ticket on a dropped transport is not given up before the grace, and ends as lost', async () => {
    stubFetch(() => Promise.reject(new TypeError('network down')));
    const ctrl = new AbortController();
    const t = track(followLobby('t', ctrl.signal, () => undefined));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.done()).toBe(false);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.error()).toBeInstanceOf(LobbyEnded);
    expect((t.error() as LobbyEnded).kind).toBe('lost');
  });

  it('a 404 gone is a definitive end at once, not a lost transport', async () => {
    stubFetch(async () => new Response(JSON.stringify({ error: 'gone' }), { status: 404 }));
    const q = track(followQueueTicket('t', new AbortController().signal));
    const l = track(followLobby('t', new AbortController().signal, () => undefined));
    await vi.advanceTimersByTimeAsync(0);
    expect((q.error() as QueueEnded).lost).toBe(false);
    expect((l.error() as LobbyEnded).kind).toBe('over');
    expect(calls).toBe(2);
  });
});
