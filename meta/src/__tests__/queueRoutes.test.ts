// The queue's routes over HTTP (Story 13.3, AC 6 / AC 8; epic-13 amendments 13
// and 15): TWO Meta API copies — two Express apps, each with its own queue,
// line and open streams — over ONE in-memory Redis stand-in. A captain's POSTs
// go to one copy and their stream to the other, as they do behind a load
// balancer with no sticky sessions. (The join's own limit is joinLimit.test.ts;
// Solo vs AI on these same routes is solo.test.ts.)

import { afterEach, describe, expect, it } from 'vitest';
import {
  FORM_FAILED_ERROR,
  PROTOCOL_VERSION,
  QUEUE_EVENT,
  TICKET_HEADER,
  isQueueTicket,
  protocolVersionError,
  type PlayErrorResponse,
  type QueueJoinResponse,
  type QueueLeaveResponse,
  type QueueSeatEvent,
  type QueueStatusMsg,
  type SseEvent,
} from '@salvo/shared';
import { announcement } from './fakeLink.js';
import { seat } from './fakeQueue.js';
import { FAILED, HOLD_MS, world, type World } from './harness.js';
import { askStream, bootHttp, closeAll, pass, post, readStream, waitFor, type HttpCopy, type Reading } from './httpHarness.js';

/** The copies' tickers, fast: the tests wait on real time only for these. */
const TICK_MS = 15;

interface Stack {
  w: World;
  a: HttpCopy;
  b: HttpCopy;
}

afterEach(closeAll);

async function stack(): Promise<Stack> {
  const w = world();
  return { w, a: await bootHttp(w, { tickMs: TICK_MS }), b: await bootHttp(w, { tickMs: TICK_MS }) };
}

async function joinVia(copy: HttpCopy, name: string): Promise<string> {
  const res = await post(copy.base, '/queue/join', { pv: PROTOCOL_VERSION, name });
  expect(res.status).toBe(200);
  return ((await res.json()) as QueueJoinResponse).ticket;
}

function streamVia(copy: HttpCopy, ticket: string): Promise<Reading> {
  return readStream(copy.base, '/queue/stream', ticket);
}

function statusOf(e: SseEvent): QueueStatusMsg {
  return JSON.parse(e.data) as QueueStatusMsg;
}

function statuses(stream: Reading): QueueStatusMsg[] {
  return stream.events.filter((e) => e.event === QUEUE_EVENT.status).map(statusOf);
}

/** The statuses that carry no countdown — with the bot fill on (one captain
 *  arms the pool), only a READY match's. */
function readyTold(stream: Reading): QueueStatusMsg[] {
  return statuses(stream).filter((x) => x.startsInMs === null);
}

describe('POST /queue/join', () => {
  it('pools a sanitized captain and hands back an unguessable ticket', async () => {
    const s = await stack();
    const res = await post(s.a.base, '/queue/join', {
      pv: PROTOCOL_VERSION, name: '  ERIC  ', cls: 'no-such-hull', shift: 42, mapSeed: 7, botFill: true, solo: true,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://portal.test');
    const { ticket } = (await res.json()) as QueueJoinResponse;
    expect(isQueueTicket(ticket)).toBe(true);
    expect(ticket).not.toBe(await joinVia(s.a, 'OTHER'));
    // Exactly a captain reached the pool: nothing else a browser sent.
    const pooled = JSON.parse(s.w.queueStore.captains.get(ticket) ?? '{}') as Record<string, unknown>;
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
    expect(s.w.queueStore.pool).toEqual([]);
  });

  it('refuses a body that is not a join in the API’s own shape', async () => {
    const s = await stack();
    for (const body of ['[1,2]', '"x"', '{not json']) {
      const res = await post(s.a.base, '/queue/join', body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('bad-request');
    }
    expect(s.w.queueStore.pool).toEqual([]);
  });

  it('answers 503 in the API’s own shape while Redis is away', async () => {
    const s = await stack();
    s.w.queueStore.down = true;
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
    expect(s.w.queueStore.pool).toEqual([]);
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
    expect(stream.res.headers.get('access-control-allow-origin')).toBe('http://portal.test');
  });

  it('refuses a malformed ticket, and one that names nobody, before any stream opens', async () => {
    const s = await stack();
    const bad = await askStream(s.a.base, '/queue/stream', 'nope');
    expect(bad.status).toBe(400);
    const none = await fetch(`${s.a.base}/queue/stream`);
    expect(none.status).toBe(400);
    const unknown = await askStream(s.a.base, '/queue/stream', 'x'.repeat(32));
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as PlayErrorResponse).kind).toBe('gone');
  });

  it('takes the ticket from its header and never from the URL, where logs and proxies would keep it', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const inUrl = await fetch(`${s.b.base}/queue/stream?ticket=${ticket}`);
    expect(inUrl.status).toBe(400);
    const stream = await streamVia(s.b, ticket);
    expect(stream.res.status).toBe(200);
  });

  it('lets a browser on the Portal send the ticket header (CORS)', async () => {
    const s = await stack();
    const pre = await fetch(`${s.a.base}/queue/stream`, { method: 'OPTIONS', headers: { Origin: 'http://portal.test' } });
    const allowed = (pre.headers.get('access-control-allow-headers') ?? '').toLowerCase().split(/\s*,\s*/);
    expect(allowed).toContain(TICKET_HEADER.toLowerCase());
  });

  it('pushes the status at once, and the new count when a join lands on the OTHER copy', async () => {
    const s = await stack();
    const stream = await streamVia(s.b, await joinVia(s.a, 'ALPHA'));
    const first = statusOf(await stream.next(QUEUE_EVENT.status));
    expect(first.n).toBe(1);
    expect(typeof first.startsInMs).toBe('number');

    await joinVia(s.a, 'BRAVO'); // POSTed to the OTHER copy
    await waitFor(() => statuses(stream).some((x) => x.n === 2), 'the new count');
  });

  it('join on A / stream on B, and the reverse: one match, each captain their own seat', async () => {
    const s = await stack();
    const onA = await joinVia(s.a, 'ALPHA');
    const onB = await joinVia(s.b, 'BRAVO');
    const streamA = await streamVia(s.b, onA);
    const streamB = await streamVia(s.a, onB);
    await Promise.all([streamA.next(QUEUE_EVENT.status), streamB.next(QUEUE_EVENT.status)]);

    await pass(s.w, HOLD_MS, TICK_MS);
    const seats = await Promise.all([streamA, streamB].map(async (r) => (JSON.parse((await r.next(QUEUE_EVENT.seat)).data) as QueueSeatEvent).seat));
    expect(s.w.former.requests).toHaveLength(1);
    expect(s.w.former.requests[0].captains.map((c) => c.name)).toEqual(['ALPHA', 'BRAVO']);
    expect(seats.map((x) => x.sessionId)).toEqual(['s0', 's1']);
    // The stream ends itself once the seat is delivered.
    await Promise.all([streamA.ended, streamB.ended]);
    expect(s.a.queueStreams.size + s.b.queueStreams.size).toBe(0);
  });

  it('no room on any server: the stream is told its count once more, countdown cleared, and stays open; a server opens and the seat follows', async () => {
    const s = await stack();
    s.w.servers = [];
    const stream = await streamVia(s.b, await joinVia(s.a, 'ALPHA'));
    await stream.next(QUEUE_EVENT.status);
    await pass(s.w, HOLD_MS, TICK_MS);
    await waitFor(() => readyTold(stream).length > 0, 'the ready status');
    await pass(s.w, HOLD_MS, TICK_MS); // as long again, waiting for room
    expect(readyTold(stream)).toEqual([{ ...statuses(stream)[0], startsInMs: null }]);
    expect(stream.names().every((name) => name === QUEUE_EVENT.status)).toBe(true);
    expect(s.w.former.requests).toHaveLength(0);

    s.w.servers = [announcement()];
    const { seat: got } = JSON.parse((await stream.next(QUEUE_EVENT.seat)).data) as QueueSeatEvent;
    expect(got).toEqual(seat(0));
    await stream.ended;
  });

  it('a captain can CANCEL while their match waits for room, from either copy', async () => {
    const s = await stack();
    s.w.servers = [];
    const ticket = await joinVia(s.a, 'ALPHA');
    const stream = await streamVia(s.b, ticket);
    await pass(s.w, HOLD_MS, TICK_MS);
    await waitFor(() => readyTold(stream).length > 0, 'the ready status');
    const res = await post(s.a.base, '/queue/leave', { ticket });
    expect((await res.json()) as QueueLeaveResponse).toEqual({ left: true });
    await stream.next(QUEUE_EVENT.gone);
    await stream.ended;
    s.w.servers = [announcement()];
    await new Promise((r) => setTimeout(r, TICK_MS * 6));
    expect(s.w.former.requests).toHaveLength(0); // never hosted
  });

  it('a real failure reaches every captain as `failed`', async () => {
    const s = await stack();
    s.w.former.answer = () => FAILED;
    const stream = await streamVia(s.b, await joinVia(s.a, 'ALPHA'));
    await stream.next(QUEUE_EVENT.status);
    await pass(s.w, HOLD_MS, TICK_MS);
    expect(JSON.parse((await stream.next(QUEUE_EVENT.failed)).data)).toEqual({ error: FORM_FAILED_ERROR });
    await stream.ended;
  });

  it('a seat formed while the captain was away is there when they reconnect — to either copy', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const first = await streamVia(s.a, ticket);
    await first.next(QUEUE_EVENT.status);
    await pass(s.w, HOLD_MS - 3000, TICK_MS);
    first.abort(); // the connection drops, three seconds before the hold ends
    await waitFor(() => s.a.queueStreams.size === 0, 'the copy to notice the closed stream');

    await pass(s.w, 3000, TICK_MS); // the match forms with no stream open anywhere
    await waitFor(() => s.w.former.requests.length === 1, 'the form');
    await s.a.copy.settle();
    await s.b.copy.settle();

    const back = await streamVia(s.b, ticket);
    const { seat: got } = JSON.parse((await back.next(QUEUE_EVENT.seat)).data) as QueueSeatEvent;
    expect(got).toEqual(seat(0));
  });

  it('a leave POSTed to one copy ends the stream held by the other with `gone`', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const stream = await streamVia(s.b, ticket);
    await stream.next(QUEUE_EVENT.status);
    await post(s.a.base, '/queue/leave', { ticket });
    await stream.next(QUEUE_EVENT.gone);
    await stream.ended;
  });

  it('a captain whose stream stays closed past the grace is dropped, and told so if they come back', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const stream = await streamVia(s.b, ticket);
    await stream.next(QUEUE_EVENT.status);
    stream.abort();
    await waitFor(() => s.b.queueStreams.size === 0, 'the copy to notice the closed stream');
    await new Promise((r) => setTimeout(r, TICK_MS * 2)); // the last "seen" lands
    s.w.clock.advance(HOLD_MS / 2); // past the grace, short of the hold
    await waitFor(() => s.w.queueStore.pool.length === 0, 'the drop');
    expect(s.w.former.requests).toHaveLength(0);
    const back = await askStream(s.a.base, '/queue/stream', ticket);
    expect(back.status).toBe(404);
  });
});
