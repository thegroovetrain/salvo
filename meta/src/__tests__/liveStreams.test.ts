// THE LIVE DATA, PUSHED (epic-13 amendment 37): one payload on connect, then
// one only when it changed; the open stream is the tab's presence and leaves
// the count the moment it closes; a failed or hung read keeps the streams open
// and tells them `unavailable`; the clocks run only while a stream is open;
// each tick is one real read; the route over real HTTP.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LIVENESS_EVENT,
  LIVENESS_STREAM_PATH,
  LIVENESS_UNAVAILABLE_EVENT,
  drainSse,
  type GameServerAnnouncement,
  type LivenessPayload,
} from '@salvo/shared';
import { createApp } from '../app.js';
import { LIVENESS_CACHE_MS, LIVENESS_READ_TIMEOUT_MS, LiveCounts, PRESENCE_TTL_MS } from '../liveness.js';
import { LIVE_STREAM_TICK_MS, LiveStreams } from '../liveStreams.js';
import type { SseStream } from '../sse.js';
import { FakeCounters } from './fakeCounters.js';
import { announcement } from './fakeLink.js';
import { FakeClock } from './fakeQueue.js';

class FakeStream implements SseStream {
  /** Every event in order: a payload, or the `unavailable` mark. */
  readonly events: Array<LivenessPayload | 'unavailable'> = [];
  closed = false;
  private readonly listeners: Array<() => void> = [];
  get sent(): LivenessPayload[] {
    return this.events.filter((e): e is LivenessPayload => e !== 'unavailable');
  }
  send(event: string, data: unknown): void {
    if (this.closed) return;
    if (event === LIVENESS_EVENT) this.events.push(data as LivenessPayload);
    if (event === LIVENESS_UNAVAILABLE_EVENT) this.events.push('unavailable');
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

interface WorldOpts {
  /** Read the wall clock (fake timers) instead of a hand-moved one. */
  wall?: boolean;
  tickMs?: number;
}

function world(opts: WorldOpts = {}) {
  const clock = new FakeClock();
  const counters = new FakeCounters(clock);
  const w = {
    clock,
    counters,
    servers: [] as GameServerAnnouncement[],
    fail: false,
    /** A read that never answers. */
    hang: false,
    /** Real reads of the registry. */
    reads: 0,
    /** How long a read takes, in timer ms (fake timers only). */
    latency: 0,
    live: undefined as unknown as LiveCounts,
    streams: undefined as unknown as LiveStreams,
  };
  w.live = new LiveCounts({
    servers: async () => {
      w.reads++;
      if (w.latency > 0) await new Promise((r) => setTimeout(r, w.latency));
      if (w.hang) await new Promise(() => undefined);
      if (w.fail) throw new Error('redis is down');
      return w.servers;
    },
    queue: async () => ({ pooled: 0, min: 2, cap: 20, deadlineAt: null }),
    lobbies: async () => 0,
    counters,
    now: opts.wall === true ? () => Date.now() : () => clock.now,
  });
  w.streams = new LiveStreams({ live: w.live, log: silent, tickMs: opts.tickMs });
  return w;
}

/** One tick by hand, after the counts' cache window (no timers involved). */
async function tick(w: ReturnType<typeof world>): Promise<void> {
  w.clock.advance(LIVENESS_CACHE_MS);
  w.streams.request();
  await w.streams.settled();
}

afterEach(() => {
  vi.useRealTimers();
});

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
    await w.streams.stop();
  });

  it('counts an open stream as its tab’s presence for as long as it is open', async () => {
    const w = world();
    const s = new FakeStream();
    await w.streams.attach(s, 'tab-aaaaaaaa');
    expect(s.sent[0].playersOnline).toBe(1);
    // Held open well past the presence expiry: the copy keeps it counted itself.
    for (let t = 0; t < PRESENCE_TTL_MS * 3; t += LIVENESS_CACHE_MS) await tick(w);
    expect((await w.live.payload()).playersOnline).toBe(1);
    await w.streams.stop();
  });

  it('takes a closed stream’s tab out of the count AT ONCE — a player who pressed Play is not also a home viewer', async () => {
    const w = world();
    const s = new FakeStream();
    await w.streams.attach(s, 'tab-aaaaaaaa');
    s.close();
    expect(w.streams.size).toBe(0);
    await vi.waitFor(async () => expect((await w.live.payload()).playersOnline).toBe(0));
  });

  it('keeps the tab counted while another open stream here carries the same id', async () => {
    const w = world();
    const a = new FakeStream();
    const b = new FakeStream();
    await w.streams.attach(a, 'tab-aaaaaaaa');
    await w.streams.attach(b, 'tab-aaaaaaaa');
    a.close();
    await w.streams.settled();
    expect((await w.live.payload()).playersOnline).toBe(1);
    await w.streams.stop();
  });

  it('a stream without a tab id is told the counts but is not counted', async () => {
    const w = world();
    const s = new FakeStream();
    await w.streams.attach(s, null);
    expect(s.sent[0].playersOnline).toBe(0);
    await w.streams.stop();
  });

  it('a FAILED read keeps the streams open, tells each `unavailable` once, and pushes the payload again on recovery', async () => {
    const w = world();
    const s = new FakeStream();
    await w.streams.attach(s, null);
    w.fail = true;
    await tick(w);
    await tick(w);
    await tick(w);
    expect(s.closed).toBe(false);
    expect(w.streams.size).toBe(1);
    expect(s.events.slice(1)).toEqual(['unavailable']);
    w.fail = false;
    await tick(w);
    expect(s.events).toHaveLength(3);
    expect(s.events[2]).not.toBe('unavailable');
    await w.streams.stop();
  });

  it('a stream that connects during an outage is told `unavailable` and stays open', async () => {
    const w = world();
    w.fail = true;
    const s = new FakeStream();
    await w.streams.attach(s, null);
    expect(s.events).toEqual(['unavailable']);
    expect(s.closed).toBe(false);
    await w.streams.stop();
  });

  it('a HUNG read times out into `unavailable` without closing the stream, and the next good read is pushed', async () => {
    vi.useFakeTimers();
    const w = world({ wall: true });
    const s = new FakeStream();
    await w.streams.attach(s, null);
    w.hang = true;
    await vi.advanceTimersByTimeAsync(LIVE_STREAM_TICK_MS + LIVENESS_READ_TIMEOUT_MS);
    expect(s.events.at(-1)).toBe('unavailable');
    expect(s.closed).toBe(false);
    w.hang = false;
    await vi.advanceTimersByTimeAsync(LIVE_STREAM_TICK_MS);
    expect(s.events.at(-1)).not.toBe('unavailable');
    expect(s.sent).toHaveLength(2);
    await w.streams.stop();
  });

  it('runs its clocks only while a stream is open', async () => {
    vi.useFakeTimers();
    const w = world({ wall: true });
    expect(vi.getTimerCount()).toBe(0);
    const s = new FakeStream();
    await w.streams.attach(s, null);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    s.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ticks at the old poll’s pace (presence survives two missed ticks) and every tick is ONE real read', async () => {
    expect(LIVE_STREAM_TICK_MS * 3).toBeLessThanOrEqual(PRESENCE_TTL_MS);
    expect(LIVE_STREAM_TICK_MS).toBeGreaterThan(LIVENESS_CACHE_MS);
    vi.useFakeTimers();
    const w = world({ wall: true });
    w.latency = 1; // a read takes time
    const attached = w.streams.attach(new FakeStream(), null);
    await vi.advanceTimersByTimeAsync(w.latency);
    await attached;
    const ticks = 6;
    await vi.advanceTimersByTimeAsync(LIVE_STREAM_TICK_MS * ticks);
    expect(w.reads).toBe(ticks + 1);
    await w.streams.stop();
  });

  it('a tick one cache window after the last read is a real read, however long that read took', async () => {
    vi.useFakeTimers();
    const w = world({ wall: true, tickMs: LIVENESS_CACHE_MS });
    w.latency = Math.floor(LIVENESS_CACHE_MS / 4);
    const attached = w.streams.attach(new FakeStream(), null);
    await vi.advanceTimersByTimeAsync(w.latency);
    await attached;
    const before = w.reads;
    const ticks = 6;
    await vi.advanceTimersByTimeAsync(LIVENESS_CACHE_MS * ticks);
    expect(w.reads - before).toBe(ticks);
    await w.streams.stop();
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
