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
  QUEUE_KIND,
  QUEUE_STATE,
  TICKET_HEADER,
  isQueueTicket,
  protocolVersionError,
  type PlayErrorResponse,
  type QueueJoinResponse,
  type QueueLeaveResponse,
  type QueueSeatEvent,
  type QueueStateEvent,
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
  const res = await post(copy.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: QUEUE_KIND.casual, name });
  expect(res.status).toBe(200);
  return ((await res.json()) as QueueJoinResponse).ticket;
}

function streamVia(copy: HttpCopy, ticket: string): Promise<Reading> {
  return readStream(copy.base, '/queue/stream', ticket);
}

const S = QUEUE_STATE;

function states(stream: Reading): QueueStateEvent[] {
  return stream.events.filter((e) => e.event === QUEUE_EVENT.state).map((e) => JSON.parse(e.data) as QueueStateEvent);
}

/** The stream as a list of words: each `state` event's state, any other
 *  event's own name. */
function heard(stream: Reading): string[] {
  return stream.events.map((e) => (e.event === QUEUE_EVENT.state ? (JSON.parse(e.data) as QueueStateEvent).state : e.event));
}

function told(stream: Reading, state: string): boolean {
  return heard(stream).includes(state);
}

describe('POST /queue/join', () => {
  it('pools a sanitized captain and hands back an unguessable ticket', async () => {
    const s = await stack();
    const res = await post(s.a.base, '/queue/join', {
      pv: PROTOCOL_VERSION, kind: QUEUE_KIND.casual, name: '  ERIC  ', cls: 'no-such-hull', shift: 42, mapSeed: 7, botFill: true, solo: true, joinId: 'mine',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://portal.test');
    const { ticket } = (await res.json()) as QueueJoinResponse;
    expect(isQueueTicket(ticket)).toBe(true);
    expect(ticket).not.toBe(await joinVia(s.a, 'OTHER'));
    // Exactly a captain reached the pool — and the join's own id, minted here:
    // nothing else a browser sent.
    const pooled = JSON.parse(s.w.queueStore.captains.get(ticket) ?? '{}') as Record<string, unknown>;
    expect(Object.keys(pooled).sort()).toEqual(['cls', 'horn', 'joinId', 'name', 'shift']);
    expect(pooled.joinId).not.toBe('mine');
    expect(pooled.name).toBe('ERIC');
  });

  it('turns a stale bundle away with the refresh sentence, and pools nobody', async () => {
    const s = await stack();
    for (const pv of [undefined, PROTOCOL_VERSION - 1, String(PROTOCOL_VERSION)]) {
      const res = await post(s.a.base, '/queue/join', { pv, kind: QUEUE_KIND.casual, name: 'STALE' });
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

  it('refuses a missing or unknown kind as a bad request — there is no default — and pools or lines nobody', async () => {
    const s = await stack();
    for (const kind of [undefined, '', 'solo', 'ranked', 'CASUAL', 1, null, ['vsai']]) {
      const res = await post(s.a.base, '/queue/join', { pv: PROTOCOL_VERSION, kind, name: 'NOKIND' });
      expect(res.status).toBe(400);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('bad-request');
    }
    expect(s.w.queueStore.pool).toEqual([]);
    expect(s.w.line.order()).toEqual([]);
  });

  it('kind casual pools the captain; kind vsai puts a ready match in line and pools nobody', async () => {
    const s = await stack();
    const casual = await joinVia(s.a, 'POOLED');
    expect(s.w.queueStore.pool).toContain(casual);
    expect(s.w.line.order()).toEqual([]);
    const res = await post(s.a.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: QUEUE_KIND.vsai, name: 'SOLO' });
    expect(res.status).toBe(200);
    const { ticket } = (await res.json()) as QueueJoinResponse;
    expect(isQueueTicket(ticket)).toBe(true);
    expect(s.w.queueStore.pool).toEqual([casual]);
    // The ready match goes through the line to a game server: a solo, alone.
    const asked = await waitFor(() => s.w.former.requests[0], 'the solo to be hosted');
    expect(asked).toMatchObject({ mode: 'soloVsAi', botFill: true });
    expect(asked.captains).toHaveLength(1);
    expect(s.w.former.requests).toHaveLength(1);
  });

  it('a casual join never carries a bot difficulty, whatever its body says', async () => {
    const s = await stack();
    const res = await post(s.a.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: QUEUE_KIND.casual, name: 'CASUAL', difficulty: 'easy' });
    expect(res.status).toBe(200);
    const { ticket } = (await res.json()) as QueueJoinResponse;
    expect(JSON.parse(s.w.queueStore.captains.get(ticket) ?? '{}')).not.toHaveProperty('difficulty');
  });

  it('answers 503 in the API’s own shape while Redis is away', async () => {
    const s = await stack();
    s.w.queueStore.down = true;
    const res = await post(s.a.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: QUEUE_KIND.casual });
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

  it('NEVER REFUSED (39 j): 200 while a game server is being asked for, from the other copy — the leaver hears `gone` and no seat; the match goes ahead for the rest', async () => {
    const s = await stack();
    s.w.former.hold = true; // the ask stays out
    const stays = await joinVia(s.a, 'STAYS');
    const goes = await joinVia(s.a, 'GOES');
    const staying = await streamVia(s.b, stays);
    const going = await streamVia(s.a, goes);
    await pass(s.w, HOLD_MS, TICK_MS);
    await waitFor(() => told(staying, S.allocating) && told(going, S.allocating), 'ALLOCATING_SERVER');

    const res = await post(s.b.base, '/queue/leave', { ticket: goes });
    expect(res.status).toBe(200);
    expect((await res.json()) as QueueLeaveResponse).toEqual({ left: true });
    await going.next(QUEUE_EVENT.gone);
    await going.ended;
    expect(told(staying, QUEUE_EVENT.gone)).toBe(false);

    s.w.former.release();
    const { seat: got } = JSON.parse((await staying.next(QUEUE_EVENT.seat)).data) as QueueSeatEvent;
    expect(got).toEqual(seat(0));
    expect(told(going, QUEUE_EVENT.seat)).toBe(false);
    expect(s.w.former.requests).toHaveLength(1);
  });

  it('WAITING FOR A SERVER (39 i): a leave is 200 from the other copy; the leaver hears `gone`, the rest hear SEARCHING again and are matched anew', async () => {
    const s = await stack();
    s.w.servers = []; // the found match waits for room
    const stays = await joinVia(s.a, 'STAYS');
    const goes = await joinVia(s.b, 'GOES');
    const staying = await streamVia(s.b, stays);
    const going = await streamVia(s.a, goes);
    await pass(s.w, HOLD_MS, TICK_MS);
    await waitFor(() => told(staying, S.waitingForServer) && told(going, S.waitingForServer), 'WAITING_FOR_SERVER');

    const res = await post(s.b.base, '/queue/leave', { ticket: goes }); // not the copy holding their stream
    expect(res.status).toBe(200);
    expect((await res.json()) as QueueLeaveResponse).toEqual({ left: true });
    await going.next(QUEUE_EVENT.gone);
    await going.ended;
    await waitFor(() => heard(staying).at(-1) === S.searching, 'SEARCHING again');
    const again = states(staying).at(-1);
    expect(again).toMatchObject({ state: S.searching, humanCount: 1 });
    expect(again !== undefined && 'elapsedSeconds' in again && again.elapsedSeconds * 1000).toBeGreaterThanOrEqual(HOLD_MS);
    expect(s.w.former.requests).toHaveLength(0);

    s.w.servers = [announcement()];
    await pass(s.w, HOLD_MS, TICK_MS);
    const { seat: got } = JSON.parse((await staying.next(QUEUE_EVENT.seat)).data) as QueueSeatEvent;
    expect(got).toEqual(seat(0));
    expect(s.w.former.requests).toHaveLength(1);
    expect(s.w.former.requests[0].captains.map((c) => c.name)).toEqual(['STAYS']);
    expect(heard(staying).filter((word) => word === S.matchFound)).toHaveLength(2);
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

  it('pushes SEARCHING at once, and the new count when a join lands on the OTHER copy', async () => {
    const s = await stack();
    const stream = await streamVia(s.b, await joinVia(s.a, 'ALPHA'));
    const first = JSON.parse((await stream.next(QUEUE_EVENT.state)).data) as QueueStateEvent;
    expect(first).toEqual({ state: S.searching, elapsedSeconds: 0, humanCount: 1, maxPlayers: s.a.copy.queue.cfg.cap });

    await joinVia(s.a, 'BRAVO'); // POSTed to the OTHER copy
    await waitFor(() => states(stream).some((x) => 'humanCount' in x && x.humanCount === 2), 'the new count');
  });

  it('join on A / stream on B, and the reverse: one match, each captain their own seat', async () => {
    const s = await stack();
    const onA = await joinVia(s.a, 'ALPHA');
    const onB = await joinVia(s.b, 'BRAVO');
    const streamA = await streamVia(s.b, onA);
    const streamB = await streamVia(s.a, onB);
    await Promise.all([streamA.next(QUEUE_EVENT.state), streamB.next(QUEUE_EVENT.state)]);

    await pass(s.w, HOLD_MS, TICK_MS);
    const seats = await Promise.all([streamA, streamB].map(async (r) => (JSON.parse((await r.next(QUEUE_EVENT.seat)).data) as QueueSeatEvent).seat));
    expect(s.w.former.requests).toHaveLength(1);
    expect(s.w.former.requests[0].captains.map((c) => c.name)).toEqual(['ALPHA', 'BRAVO']);
    expect(seats.map((x) => x.sessionId)).toEqual(['s0', 's1']);
    // Whichever copy held the stream, each captain heard the whole wait, in order.
    for (const stream of [streamA, streamB]) {
      expect(heard(stream).filter((word, i, all) => word !== all[i - 1])).toEqual([
        S.searching, S.finalizing, S.matchFound, S.allocating, QUEUE_EVENT.seat,
      ]);
      expect(told(stream, QUEUE_EVENT.status)).toBe(false);
    }
    // The stream ends itself once the seat is delivered.
    await Promise.all([streamA.ended, streamB.ended]);
    expect(s.a.queueStreams.size + s.b.queueStreams.size).toBe(0);
  });

  it('no room on any server: the stream is told WAITING_FOR_SERVER once and stays open; a server opens and the seat follows', async () => {
    const s = await stack();
    s.w.servers = [];
    const stream = await streamVia(s.b, await joinVia(s.a, 'ALPHA'));
    await stream.next(QUEUE_EVENT.state);
    await pass(s.w, HOLD_MS, TICK_MS);
    await waitFor(() => told(stream, S.waitingForServer), 'WAITING_FOR_SERVER');
    await pass(s.w, HOLD_MS, TICK_MS); // as long again, waiting for room
    expect(heard(stream)).toEqual([S.searching, S.finalizing, S.matchFound, S.waitingForServer]);
    expect(states(stream).at(-1)).toEqual({ state: S.waitingForServer, queuePosition: 1 });
    expect(s.w.former.requests).toHaveLength(0);

    s.w.servers = [announcement()];
    const { seat: got } = JSON.parse((await stream.next(QUEUE_EVENT.seat)).data) as QueueSeatEvent;
    expect(got).toEqual(seat(0));
    await stream.ended;
    expect(heard(stream).slice(4)).toEqual([S.allocating, QUEUE_EVENT.seat]);
  });

  it('WAITING FOR A SERVER (39 i): a captain whose stream stays closed past the grace is out — their ticket names nobody — and the rest search again', async () => {
    const s = await stack();
    s.w.servers = [];
    const stays = await joinVia(s.a, 'STAYS');
    const drops = await joinVia(s.a, 'DROPS');
    const staying = await streamVia(s.a, stays);
    const dropping = await streamVia(s.b, drops);
    await pass(s.w, HOLD_MS, TICK_MS);
    await waitFor(() => told(staying, S.waitingForServer) && told(dropping, S.waitingForServer), 'WAITING_FOR_SERVER');
    dropping.abort();
    await waitFor(() => s.b.queueStreams.size === 0, 'the copy to notice the closed stream');
    await pass(s.w, 12_000, TICK_MS); // past the presence grace, short of a new hold
    await waitFor(() => heard(staying).at(-1) === S.searching, 'SEARCHING again');
    expect(s.w.queueStore.pool).toEqual([stays]);

    const back = await askStream(s.a.base, '/queue/stream', drops);
    expect(back.status).toBe(404);
    expect(((await back.json()) as PlayErrorResponse).kind).toBe('gone');
  });

  it('a captain whose stream drops while waiting and comes back inside the grace — to either copy — keeps their place, then the seat', async () => {
    const s = await stack();
    s.w.servers = [];
    const ticket = await joinVia(s.a, 'ALPHA');
    const first = await streamVia(s.b, ticket);
    await pass(s.w, HOLD_MS, TICK_MS);
    await waitFor(() => told(first, S.waitingForServer), 'WAITING_FOR_SERVER');
    first.abort();
    await waitFor(() => s.b.queueStreams.size === 0, 'the copy to notice the closed stream');
    s.w.clock.advance(4000); // inside the presence grace
    expect(s.w.queueStore.batchOf(ticket)).toBeDefined();

    const back = await streamVia(s.a, ticket);
    await back.next(QUEUE_EVENT.state);
    expect(states(back)).toEqual([{ state: S.waitingForServer, queuePosition: 1 }]);
    s.w.servers = [announcement()];
    await back.next(QUEUE_EVENT.seat);
    expect(heard(back)).toEqual([S.waitingForServer, S.allocating, QUEUE_EVENT.seat]);
  });

  it('a real failure reaches every captain as `failed`', async () => {
    const s = await stack();
    s.w.former.answer = () => FAILED;
    const stream = await streamVia(s.b, await joinVia(s.a, 'ALPHA'));
    await stream.next(QUEUE_EVENT.state);
    await pass(s.w, HOLD_MS, TICK_MS);
    expect(JSON.parse((await stream.next(QUEUE_EVENT.failed)).data)).toEqual({ error: FORM_FAILED_ERROR });
    await stream.ended;
  });

  it('a seat formed while the captain was away is there when they reconnect — to either copy', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const first = await streamVia(s.a, ticket);
    await first.next(QUEUE_EVENT.state);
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
    await stream.next(QUEUE_EVENT.state);
    await post(s.a.base, '/queue/leave', { ticket });
    await stream.next(QUEUE_EVENT.gone);
    await stream.ended;
  });

  it('a captain whose stream stays closed past the grace is dropped, and told so if they come back', async () => {
    const s = await stack();
    const ticket = await joinVia(s.a, 'ALPHA');
    const stream = await streamVia(s.b, ticket);
    await stream.next(QUEUE_EVENT.state);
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
