// THE LIVE DATA, PUSHED (epic-13 amendment 37): one payload on connect, then
// one only when it changed; the open stream is the tab's presence and ages out
// once it closes; a failed read ends the streams; the route over real HTTP.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { LIVENESS_EVENT, LIVENESS_STREAM_PATH, drainSse, type GameServerAnnouncement, type LivenessPayload } from '@salvo/shared';
import { createApp } from '../app.js';
import { LIVENESS_CACHE_MS, LiveCounts, PRESENCE_TTL_MS } from '../liveness.js';
import { LiveStreams } from '../liveStreams.js';
import type { SseStream } from '../sse.js';
import { FakeCounters } from './fakeCounters.js';
import { announcement } from './fakeLink.js';
import { FakeClock } from './fakeQueue.js';

class FakeStream implements SseStream {
  readonly sent: LivenessPayload[] = [];
  closed = false;
  private readonly listeners: Array<() => void> = [];
  send(event: string, data: unknown): void {
    if (!this.closed && event === LIVENESS_EVENT) this.sent.push(data as LivenessPayload);
  }
  comment(): void {}
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const l of this.listeners) l();
  }
  onClose(listener: () => void): void {
    this.listeners.push(listener);
  }
}

const silent = { warn: (): void => undefined };

function world() {
  const clock = new FakeClock();
  const counters = new FakeCounters(clock);
  const w = {
    clock,
    counters,
    servers: [] as GameServerAnnouncement[],
    fail: false,
    live: undefined as unknown as LiveCounts,
    streams: undefined as unknown as LiveStreams,
  };
  w.live = new LiveCounts({
    servers: async () => {
      if (w.fail) throw new Error('redis is down');
      return w.servers;
    },
    queue: async () => ({ pooled: 0, min: 2, cap: 20, deadlineAt: null }),
    lobbies: async () => 0,
    counters,
    now: () => clock.now,
  });
  // No timers in these tests: a tick is `request()` by hand.
  w.streams = new LiveStreams({ live: w.live, log: silent });
  return w;
}

/** One tick of the copy's own timer, after the counts' cache window. */
async function tick(w: ReturnType<typeof world>): Promise<void> {
  w.clock.advance(LIVENESS_CACHE_MS);
  w.streams.request();
  await w.streams.settled();
}

describe('LiveStreams — pushed, never polled', () => {
  it('sends the payload on connect, then nothing while it is unchanged, then the change', async () => {
    const w = world();
    const s = new FakeStream();
    await w.streams.attach(s, null);
    expect(s.sent).toHaveLength(1);
    for (let i = 0; i < 5; i++) await tick(w);
    expect(s.sent).toHaveLength(1);
    w.servers = [announcement({ matches: 2, players: 0 })];
    await tick(w);
    expect(s.sent).toHaveLength(2);
    expect(s.sent[1].liveGames).toBe(2);
  });

  it('counts an open stream as its tab’s presence for as long as it is open, and lets it age out once closed', async () => {
    const w = world();
    const s = new FakeStream();
    await w.streams.attach(s, 'tab-aaaaaaaa');
    expect(s.sent[0].playersOnline).toBe(1);
    // Held open well past the presence expiry: the copy keeps it counted itself.
    for (let t = 0; t < PRESENCE_TTL_MS * 3; t += LIVENESS_CACHE_MS) await tick(w);
    expect((await w.live.payload()).playersOnline).toBe(1);
    s.close();
    expect(w.streams.size).toBe(0);
    w.clock.advance(PRESENCE_TTL_MS + 1);
    expect((await w.live.payload()).playersOnline).toBe(0);
  });

  it('a stream without a tab id is told the counts but is not counted', async () => {
    const w = world();
    const s = new FakeStream();
    await w.streams.attach(s, null);
    expect(s.sent[0].playersOnline).toBe(0);
  });

  it('ends its streams when the counts cannot be read, so the browser shows the failure and reconnects', async () => {
    const w = world();
    const s = new FakeStream();
    await w.streams.attach(s, null);
    w.fail = true;
    await tick(w);
    expect(s.closed).toBe(true);
    expect(w.streams.size).toBe(0);
  });
});

describe(`GET ${LIVENESS_STREAM_PATH}`, () => {
  const open: Array<() => Promise<void>> = [];
  afterEach(async () => {
    await Promise.all(open.splice(0).map((close) => close()));
  });

  it('is an open event stream, readable from the Portal’s origin, whose first event is the payload', async () => {
    const w = world();
    const app = createApp({
      build: { version: '9.9.9-test', build: 'abc123' },
      portalOrigins: ['http://portal.test'],
      live: { live: w.live, streams: w.streams },
    });
    const listening: Server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => listening.once('listening', () => r()));
    open.push(async () => {
      await w.streams.stop();
      await new Promise<void>((r) => listening.close(() => r()));
    });
    const base = `http://127.0.0.1:${(listening.address() as AddressInfo).port}`;
    const ctrl = new AbortController();
    const res = await fetch(`${base}${LIVENESS_STREAM_PATH}?c=tab-aaaaaaaa`, { headers: { Origin: 'http://portal.test' }, signal: ctrl.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(res.headers.get('access-control-allow-origin')).toBe('http://portal.test');
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let first: LivenessPayload | undefined;
    while (first === undefined) {
      const { value, done } = await reader.read();
      if (done) break;
      const drained = drainSse(buffer + decoder.decode(value, { stream: true }));
      buffer = drained.rest;
      const ev = drained.events.find((e) => e.event === LIVENESS_EVENT);
      if (ev !== undefined) first = JSON.parse(ev.data) as LivenessPayload;
    }
    expect(first?.playersOnline).toBe(1);
    ctrl.abort();
  });
});
