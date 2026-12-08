// The queue's routes over HTTP (Story 13.3, AC 6 / AC 8; epic-13 amendment 13):
// TWO Meta API copies — two Express apps, each with its own QueueService and
// its own open streams — over ONE in-memory Redis stand-in. A captain's POSTs
// go to one copy and their stream to the other, as they do behind a load
// balancer with no sticky sessions.

import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CONFIG,
  FORM_FAILED_ERROR,
  PROTOCOL_VERSION,
  QUEUE_EVENT,
  drainSse,
  isQueueTicket,
  protocolVersionError,
  type PlayErrorResponse,
  type QueueJoinResponse,
  type QueueLeaveResponse,
  type QueueSeatEvent,
  type QueueStatusMsg,
  type SseEvent,
} from '@salvo/shared';
import { createApp } from '../app.js';
import type { FormRequest, FormResult } from '../formMatch.js';
import { openDoor } from '../door.js';
import type { Former } from '../play.js';
import { queueFillSettings } from '../queueFill.js';
import { QueueService } from '../queueService.js';
import { QueueStreams } from '../queueStreams.js';
import { memoryLog } from './fakeLink.js';
import { FakeClock, FakePush, FakeQueueStore, seat } from './fakeQueue.js';

const PORTAL = 'http://portal.test';
const HOLD_S = 30;
const HOLD_MS = HOLD_S * 1000;
/** The copies' tickers, fast: the tests wait on real time only for these. */
const TICK_MS = 15;

class RecordingFormer implements Former {
  readonly requests: FormRequest[] = [];
  fail = false;
  async form(request: FormRequest): Promise<FormResult> {
    this.requests.push(request);
    if (this.fail) return { ok: false, error: FORM_FAILED_ERROR, reason: 'no-server' };
    return {
      ok: true, serverId: 'gs1', address: 'game-1.test:2567', roomId: 'room-1',
      seats: request.captains.map((_c, i) => seat(i)),
    };
  }
}

interface Copy {
  base: string;
  service: QueueService;
  streams: QueueStreams;
  close(): Promise<void>;
}

interface Stack {
  clock: FakeClock;
  store: FakeQueueStore;
  push: FakePush;
  former: RecordingFormer;
  a: Copy;
  b: Copy;
}

const open: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((close) => close()));
});

async function bootCopy(s: Omit<Stack, 'a' | 'b'>): Promise<Copy> {
  const log = memoryLog();
  const service = new QueueService({
    store: s.store, push: s.push, former: s.former, log,
    fill: queueFillSettings({ HC_QUEUE_BOT_FILL: String(HOLD_S) }),
    timing: { tickMs: TICK_MS, kickRetryMs: 5 },
  });
  const streams = new QueueStreams({ store: s.store, push: s.push, cfg: service.cfg, log, tickMs: TICK_MS, heartbeatMs: TICK_MS });
  service.start();
  await streams.start();
  const app = createApp({
    build: { version: '9.9.9-test', build: 'abc123' },
    portalOrigins: [PORTAL],
    queue: { queue: service, streams, door: openDoor },
  });
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  const copy: Copy = {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    service,
    streams,
    close: async () => {
      await streams.stop();
      await service.stop();
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
  open.push(copy.close);
  return copy;
}

async function stack(): Promise<Stack> {
  const clock = new FakeClock();
  const shared = { clock, store: new FakeQueueStore(clock), push: new FakePush(clock), former: new RecordingFormer() };
  return { ...shared, a: await bootCopy(shared), b: await bootCopy(shared) };
}

function post(base: string, path: string, body: unknown): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: PORTAL },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function joinVia(copy: Copy, name: string): Promise<string> {
  const res = await post(copy.base, '/queue/join', { pv: PROTOCOL_VERSION, name });
  expect(res.status).toBe(200);
  return ((await res.json()) as QueueJoinResponse).ticket;
}

interface Reading {
  res: Response;
  events: SseEvent[];
  /** Resolves when the server ends the stream. */
  ended: Promise<void>;
  /** The first event named `event` at or after index `from`, once it arrives. */
  next(event: string, from?: number): Promise<SseEvent>;
  abort(): void;
}

/** Open a captain's stream on `copy` and read it as a browser would. */
async function streamVia(copy: Copy, ticket: string): Promise<Reading> {
  const ctrl = new AbortController();
  const res = await fetch(`${copy.base}/queue/stream?ticket=${ticket}`, { signal: ctrl.signal, headers: { Origin: PORTAL } });
  const events: SseEvent[] = [];
  const ended = (async () => {
    if (res.body === null) return;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        const drained = drainSse(buffer + decoder.decode(value, { stream: true }));
        buffer = drained.rest;
        events.push(...drained.events);
      }
    } catch {
      /* aborted by the test */
    }
  })();
  open.push(async () => ctrl.abort());
  return {
    res,
    events,
    ended,
    next: (event, from = 0) =>
      waitFor(() => events.slice(from).find((e) => e.event === event), `a "${event}" event`),
    abort: () => ctrl.abort(),
  };
}

async function waitFor<T>(read: () => T | undefined | false, label: string, timeoutMs = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = read();
    if (v !== undefined && v !== false) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

/**
 * Let `ms` of the queue's clock pass the way time really does: a little at a
 * time, with the copies' tickers running in between — so an open stream keeps
 * vouching for its captain exactly as it would over a real half minute.
 */
async function pass(s: Stack, ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 4000) {
    s.clock.advance(Math.min(left, 4000));
    await new Promise((r) => setTimeout(r, TICK_MS * 3));
  }
}

function statusOf(e: SseEvent): QueueStatusMsg {
  return JSON.parse(e.data) as QueueStatusMsg;
}

describe('POST /queue/join', () => {
  it('pools a sanitized captain and hands back an unguessable ticket', async () => {
    const s = await stack();
    const res = await post(s.a.base, '/queue/join', {
      pv: PROTOCOL_VERSION, name: '  ERIC  ', cls: 'no-such-hull', shift: 42, mapSeed: 7, botFill: true, solo: true,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(PORTAL);
    const { ticket } = (await res.json()) as QueueJoinResponse;
    expect(isQueueTicket(ticket)).toBe(true);
    expect(ticket).not.toBe(await joinVia(s.a, 'OTHER'));
    // Exactly a captain reached the pool: nothing else a browser sent.
    const pooled = JSON.parse(s.store.captains.get(ticket) ?? '{}') as Record<string, unknown>;
    expect(Object.keys(pooled).sort()).toEqual(['cls', 'horn', 'name', 'shift']);
    expect(pooled.name).toBe('ERIC');
  });

  it('turns a stale bundle away with the refresh sentence, and pools nobody', async () => {
    const s = await stack();
    for (const pv of [undefined, PROTOCOL_VERSION - 1, String(PROTOCOL_VERSION)]) {
      const res = await post(s.a.base, '/queue/join', { pv, name: 'STALE' });
      expect(res.status).toBe(409);
      expect((await res.json()) as PlayErrorResponse).toEqual({ error: protocolVersionError(pv), kind: 'version' });
    }
    expect(s.store.pool).toEqual([]);
  });

  it('refuses a body that is not a join in the API’s own shape', async () => {
    const s = await stack();
    for (const body of ['[1,2]', '"x"', '{not json']) {
      const res = await post(s.a.base, '/queue/join', body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('bad-request');
    }
    expect(s.store.pool).toEqual([]);
  });

  it('answers 503 in the API’s own shape while Redis is away', async () => {
    const s = await stack();
    s.store.down = true;
    const res = await post(s.a.base, '/queue/join', { pv: PROTOCOL_VERSION });
    expect(res.status).toBe(503);
    expect((await res.json()) as PlayErrorResponse).toEqual({ error: FORM_FAILED_ERROR, kind: 'unavailable' });
  });
});

describe('POST /queue/leave', () => {
  it('takes the captain out of the pool from ANY copy; twice is not an error', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const first = await post(s.b.base, '/queue/leave', { ticket });
    expect(first.status).toBe(200);
    expect((await first.json()) as QueueLeaveResponse).toEqual({ left: true });
    expect(s.store.pool).toEqual([]);
    const second = await post(s.a.base, '/queue/leave', { ticket });
    expect((await second.json()) as QueueLeaveResponse).toEqual({ left: false });
  });

  it('refuses anything that is not a ticket', async () => {
    const s = await stack();
    for (const body of [{}, { ticket: 7 }, { ticket: 'short' }, { ticket: 'has spaces and/slashes..........' }]) {
      const res = await post(s.a.base, '/queue/leave', body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('bad-request');
    }
  });
});

describe('GET /queue/stream', () => {
  it('is a server-sent-events stream no proxy may buffer or transform', async () => {
    const s = await stack();
    const stream = await streamVia(s.b, await joinVia(s.a, 'ALPHA'));
    expect(stream.res.status).toBe(200);
    expect(stream.res.headers.get('content-type')).toContain('text/event-stream');
    expect(stream.res.headers.get('cache-control')).toContain('no-cache');
    expect(stream.res.headers.get('cache-control')).toContain('no-transform');
    expect(stream.res.headers.get('x-accel-buffering')).toBe('no');
    expect(stream.res.headers.get('access-control-allow-origin')).toBe(PORTAL);
  });

  it('refuses a malformed ticket, and one that names nobody, before any stream opens', async () => {
    const s = await stack();
    const bad = await fetch(`${s.a.base}/queue/stream?ticket=nope`);
    expect(bad.status).toBe(400);
    const none = await fetch(`${s.a.base}/queue/stream`);
    expect(none.status).toBe(400);
    const unknown = await fetch(`${s.a.base}/queue/stream?ticket=${'x'.repeat(32)}`);
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as PlayErrorResponse).kind).toBe('gone');
  });

  it('pushes the status at once, and a join POSTed to the OTHER copy as it happens', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const stream = await streamVia(s.b, ticket);
    const first = statusOf(await stream.next(QUEUE_EVENT.status));
    expect(first).toEqual({ n: 1, min: 1, cap: CONFIG.map.playerCap, startsInMs: HOLD_MS });

    await joinVia(s.a, 'BRAVO');
    await waitFor(() => stream.events.some((e) => e.event === QUEUE_EVENT.status && statusOf(e).n === 2), 'the new count');
  });

  it('keeps pushing the countdown while the timer counts', async () => {
    const s = await stack();
    const stream = await streamVia(s.b, await joinVia(s.a, 'ALPHA'));
    await stream.next(QUEUE_EVENT.status);
    s.clock.advance(7000);
    await waitFor(
      () => stream.events.some((e) => e.event === QUEUE_EVENT.status && statusOf(e).startsInMs === HOLD_MS - 7000),
      'the countdown to move with no join or leave at all',
    );
  });

  it('join on A / stream on B, and the reverse: one match, each captain their own seat', async () => {
    const s = await stack();
    const onA = await joinVia(s.a, 'ALPHA');
    const onB = await joinVia(s.b, 'BRAVO');
    const streamA = await streamVia(s.b, onA);
    const streamB = await streamVia(s.a, onB);
    await Promise.all([streamA.next(QUEUE_EVENT.status), streamB.next(QUEUE_EVENT.status)]);

    await pass(s, HOLD_MS);
    const seats = await Promise.all([streamA, streamB].map(async (r) => (JSON.parse((await r.next(QUEUE_EVENT.seat)).data) as QueueSeatEvent).seat));
    expect(s.former.requests).toHaveLength(1);
    expect(s.former.requests[0].captains.map((c) => c.name)).toEqual(['ALPHA', 'BRAVO']);
    expect(seats.map((x) => x.sessionId)).toEqual(['s0', 's1']);
    // The stream ends itself once the seat is delivered.
    await Promise.all([streamA.ended, streamB.ended]);
    expect(s.a.streams.size + s.b.streams.size).toBe(0);
  });

  it('a form that fails reaches every captain as `failed`', async () => {
    const s = await stack();
    s.former.fail = true;
    const stream = await streamVia(s.b, await joinVia(s.a, 'ALPHA'));
    await stream.next(QUEUE_EVENT.status);
    await pass(s, HOLD_MS);
    expect(JSON.parse((await stream.next(QUEUE_EVENT.failed)).data)).toEqual({ error: FORM_FAILED_ERROR });
    await stream.ended;
  });

  it('a seat formed while the captain was away is there when they reconnect — to either copy', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const first = await streamVia(s.a, ticket);
    await first.next(QUEUE_EVENT.status);
    await pass(s, HOLD_MS - 3000);
    first.abort(); // the connection drops, three seconds before the hold ends
    await waitFor(() => s.a.streams.size === 0, 'the copy to notice the closed stream');

    await pass(s, 3000); // the match forms with no stream open anywhere
    await waitFor(() => s.former.requests.length === 1, 'the form');
    await s.a.service.idle();
    await s.b.service.idle();

    const back = await streamVia(s.b, ticket);
    const { seat: got } = JSON.parse((await back.next(QUEUE_EVENT.seat)).data) as QueueSeatEvent;
    expect(got).toEqual(seat(0));
  });

  it('a leave POSTed to one copy ends the stream held by the other with `gone`', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const other = await joinVia(s.a, 'BRAVO');
    const stream = await streamVia(s.b, ticket);
    const watcher = await streamVia(s.b, other);
    await stream.next(QUEUE_EVENT.status);
    await post(s.a.base, '/queue/leave', { ticket });
    await stream.next(QUEUE_EVENT.gone);
    await stream.ended;
    // ...and the captain still waiting is told the count dropped.
    await waitFor(() => watcher.events.some((e) => e.event === QUEUE_EVENT.status && statusOf(e).n === 1), 'the lower count');
  });

  it('a captain whose stream stays closed past the grace is dropped, and told so if they come back', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const stream = await streamVia(s.b, ticket);
    await stream.next(QUEUE_EVENT.status);
    stream.abort();
    await waitFor(() => s.b.streams.size === 0, 'the copy to notice the closed stream');
    await new Promise((r) => setTimeout(r, TICK_MS * 2)); // the last "seen" lands
    s.clock.advance(HOLD_MS / 2); // past the grace, short of the hold
    await waitFor(() => s.store.pool.length === 0, 'the drop');
    expect(s.former.requests).toHaveLength(0);
    const back = await fetch(`${s.a.base}/queue/stream?ticket=${ticket}`);
    expect(back.status).toBe(404);
  });
});
