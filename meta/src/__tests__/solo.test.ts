// SOLO VS AI (epic-13 amendments 15 c and 16): a ready match of ONE. `POST
// /queue/join` with kind 'vsai' answers a TICKET; the captain then waits on the queue's own
// stream and leaves with the queue's own leave. With room the seat is there at
// once; with none the match waits in the line like every other, and nobody is
// told it failed. The stream tells a solo no status — there is no count or
// countdown on its screen to feed. Over the in-memory stand-ins — the service by hand, then the routes
// over HTTP through the real MatchFormer and the in-memory link, so what is
// checked is the request a game server would be handed. (The door's key and
// the match-start limit on this route are door.test.ts.)

import { afterEach, describe, expect, it } from 'vitest';
import {
  BOT_DIFFICULTIES,
  DEFAULT_BOT_DIFFICULTY,
  FORM_FAILED_ERROR,
  NAME_MAX,
  PROTOCOL_VERSION,
  QUEUE_EVENT,
  QUEUE_KIND,
  QUEUE_STATE,
  isQueueTicket,
  type PlayErrorResponse,
  type QueueJoinResponse,
  type QueueLeaveResponse,
  type QueueSeatEvent,
  type QueueStateEvent,
} from '@salvo/shared';
import { MatchFormer } from '../formMatch.js';
import { QUEUE_TIMING } from '../queueService.js';
import { liveServers } from '../registry.js';
import { announcement, memoryLog, seatsEveryone } from './fakeLink.js';
import { FakeStream, seat } from './fakeQueue.js';
import { FAILED, FILL_OFF, SEAT_BUILD, SEAT_PV, captain, metaCopy, queueState, stepLine, stepQueue, world, type World } from './harness.js';
import { askStream, bootHttp, closeAll, post, readStream, waitFor, type HttpCopy } from './httpHarness.js';

const TICK_MS = 15;

const formers: MatchFormer[] = [];
afterEach(async () => {
  await closeAll();
  await Promise.all(formers.splice(0).map((f) => f.stop()));
});

describe('QueueService.solo', () => {
  it('answers a ticket of the queue’s own kind, and with room the seat is under it at once', async () => {
    const w = world();
    const a = metaCopy(w);
    const ticket = await a.queue.solo(captain('ADA'));
    expect(isQueueTicket(ticket)).toBe(true);
    await a.settle();
    expect(await queueState(w, ticket)).toBe('seat');
    expect(w.line.order()).toEqual([]);
  });

  it('asks for a Solo vs AI match of that one captain, bot-filled — whatever the queue’s own bot fill is', async () => {
    for (const fill of [undefined, FILL_OFF]) {
      const w = world();
      const a = metaCopy(w, { fill });
      await a.queue.solo(captain('ADA'));
      await a.settle();
      expect(w.former.requests).toEqual([{ mode: 'soloVsAi', botFill: true, captains: [captain('ADA')] }]);
    }
  });

  it('never touches the pool: nobody is pooled, nothing arms, the live count does not move', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const ticket = await a.queue.solo(captain('ADA'));
    await a.settle();
    await stepQueue(a);
    expect(w.queueStore.pool).toEqual([]);
    expect(w.queueStore.armedAtMs).toBeNull();
    expect((await a.queue.liveCounts()).pooled).toBe(0);
    expect(await queueState(w, ticket)).toBe('forming');
  });

  it('each solo is its own match: two at once are two requests of one captain each', async () => {
    const w = world();
    const a = metaCopy(w);
    const b = metaCopy(w);
    const tickets = [await a.queue.solo(captain('ONE')), await b.queue.solo(captain('TWO'))];
    await Promise.all([a.settle(), b.settle()]);
    await stepLine(a); // either copy picks up what the other's kick missed
    expect(w.former.requests.map((r) => r.captains.map((c) => c.name))).toEqual([['ONE'], ['TWO']]);
    for (const ticket of tickets) expect(await queueState(w, ticket)).toBe('seat');
  });
});

describe('a solo’s stream', () => {
  it('with room: the seat, and nothing before it, and the stream ends', async () => {
    const w = world();
    const a = metaCopy(w);
    const ticket = await a.queue.solo(captain('ADA'));
    await a.settle();
    const stream = new FakeStream();
    await metaCopy(w).queueStreams().attach(ticket, stream);
    expect(stream.events).toEqual([{ event: QUEUE_EVENT.seat, data: { seat: seat(0), build: SEAT_BUILD, pv: SEAT_PV } }]);
    expect(stream.closed).toBe(true);
  });

  it('with NO room: it stays open, told once that it waits — no `failed` — then seats when a server opens', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const held = metaCopy(w).queueStreams();
    const ticket = await a.queue.solo(captain('ADA'));
    await a.settle();
    const stream = new FakeStream();
    await held.attach(ticket, stream);
    for (let second = 0; second < 45; second++) {
      w.clock.advance(1000);
      held.request(true);
      await held.settled();
      await stepQueue(a); // the queue's step, grace and all, runs throughout
    }
    expect(stream.events).toEqual([{ event: QUEUE_EVENT.state, data: { state: QUEUE_STATE.waitingForServer, queuePosition: 1 } }]);
    expect(stream.closed).toBe(false);
    expect(w.former.requests).toHaveLength(0);

    w.servers = [announcement()];
    await stepLine(a);
    held.request(true);
    await held.settled();
    expect(stream.named(QUEUE_EVENT.seat)).toEqual([{ seat: seat(0), build: SEAT_BUILD, pv: SEAT_PV }]);
    expect(stream.named(QUEUE_EVENT.failed)).toEqual([]);
    expect(stream.closed).toBe(true);
  });

  it('a real failure is still told: `failed`, with the door’s sentence', async () => {
    const w = world();
    w.former.answer = () => FAILED;
    const a = metaCopy(w);
    const ticket = await a.queue.solo(captain('ADA'));
    await a.settle();
    const stream = new FakeStream();
    await a.queueStreams().attach(ticket, stream);
    expect(stream.named(QUEUE_EVENT.failed)).toEqual([{ error: FORM_FAILED_ERROR }]);
    expect(stream.closed).toBe(true);
  });
});

describe('leaving a waiting solo', () => {
  it('the queue’s own leave cancels it, and it is never hosted afterwards', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const b = metaCopy(w);
    const ticket = await a.queue.solo(captain('ADA'));
    await a.settle();
    expect(await b.queue.leave(ticket)).toBe('left');
    await b.settle();
    expect(await queueState(w, ticket)).toBe('gone');
    expect(await b.queue.leave(ticket)).toBe('gone');

    w.servers = [announcement()];
    for (const copy of [a, b]) await stepLine(copy);
    expect(w.former.requests).toHaveLength(0);
    expect(w.line.order()).toEqual([]);
  });

  it('a waiting solo whose captain never opens a stream is dropped after the grace, like any waiting captain', async () => {
    const w = world();
    w.servers = [];
    const a = metaCopy(w);
    const ticket = await a.queue.solo(captain('ADA'));
    await a.settle();
    w.clock.advance(QUEUE_TIMING.presenceGraceMs - 1);
    await stepQueue(a);
    expect(w.queueStore.batchOf(ticket)).toBeDefined();
    w.clock.advance(1);
    await stepQueue(a);
    expect(await queueState(w, ticket)).toBe('gone');
    w.servers = [announcement()];
    await stepLine(a);
    expect(w.former.requests).toHaveLength(0);
  });
});

describe('POST /queue/join, kind vsai, over HTTP and the in-memory link', () => {
  /** Two copies that ask through the REAL former and read the REAL registry. */
  async function stack(w: World): Promise<{ a: HttpCopy; b: HttpCopy }> {
    const boot = (metaId: string): Promise<HttpCopy> => {
      const former = new MatchFormer({
        port: w.link, metaId, region: 'us', log: memoryLog(),
        hostTimeoutMs: 300, hostStartByMs: 200, replyWaitSec: 0.05, retryDelayMs: 10,
      });
      former.start();
      formers.push(former);
      return bootHttp(w, { former, servers: () => liveServers(w.link), tickMs: TICK_MS });
    };
    return { a: await boot('meta-a'), b: await boot('meta-b') };
  }

  function liveServer(w: World): void {
    const gs = announcement({ id: 'gs1' });
    w.link.addServer(gs, seatsEveryone(gs));
  }

  async function soloVia(copy: HttpCopy, body: Record<string, unknown> = {}): Promise<string> {
    const res = await post(copy.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: QUEUE_KIND.vsai, ...body });
    expect(res.status).toBe(200);
    const answer = (await res.json()) as QueueJoinResponse;
    expect(Object.keys(answer)).toEqual(['ticket']); // a ticket, never a seat
    return answer.ticket;
  }

  it('answers a ticket; the seat — naming the game server — is on the queue’s stream, on either copy', async () => {
    const w = world();
    liveServer(w);
    const s = await stack(w);
    const ticket = await soloVia(s.a, { name: 'ADA', cls: 'bismarck' });
    expect(isQueueTicket(ticket)).toBe(true);
    const stream = await readStream(s.b.base, '/queue/stream', ticket);
    const { seat: got } = JSON.parse((await stream.next(QUEUE_EVENT.seat)).data) as QueueSeatEvent;
    expect(got.publicAddress).toBe('game-1.test:2567');
    expect(got.sessionId).toBeTruthy();
    await stream.ended;
    expect(stream.names().filter((n) => n !== QUEUE_EVENT.state)).toEqual([QUEUE_EVENT.seat]);
    // What the game server was asked for: one captain, bot-filled, in the solo mode.
    expect(w.link.pushed).toHaveLength(1);
    expect(w.link.pushed[0].request).toMatchObject({ mode: 'soloVsAi', expectedCaptains: 1, botFill: true });
    expect(w.link.pushed[0].request.captains).toHaveLength(1);
  });

  it('with no live server it still answers a ticket; the stream waits, then seats when one appears', async () => {
    const w = world();
    const s = await stack(w);
    const ticket = await soloVia(s.a);
    const stream = await readStream(s.b.base, '/queue/stream', ticket);
    await new Promise((r) => setTimeout(r, TICK_MS * 8)); // many steps of both copies' lines
    expect(stream.events.map((e) => JSON.parse(e.data) as QueueStateEvent)).toEqual([{ state: QUEUE_STATE.waitingForServer, queuePosition: 1 }]);
    expect(w.link.pushed).toHaveLength(0);

    liveServer(w);
    await stream.next(QUEUE_EVENT.seat);
    await stream.ended;
    const said = stream.events.map((e) => (e.event === QUEUE_EVENT.state ? (JSON.parse(e.data) as QueueStateEvent).state : e.event));
    expect(said).toEqual([QUEUE_STATE.waitingForServer, QUEUE_STATE.allocating, QUEUE_EVENT.seat]);
    expect(w.link.pushed).toHaveLength(1);
  });

  it('POST /queue/leave cancels a waiting solo — on the other copy — and it is never hosted', async () => {
    const w = world();
    const s = await stack(w);
    const ticket = await soloVia(s.a);
    const stream = await readStream(s.a.base, '/queue/stream', ticket);
    const res = await post(s.b.base, '/queue/leave', { ticket });
    expect(res.status).toBe(200);
    expect((await res.json()) as QueueLeaveResponse).toEqual({ left: true });
    await stream.next(QUEUE_EVENT.gone);
    await stream.ended;

    liveServer(w);
    await new Promise((r) => setTimeout(r, TICK_MS * 8));
    expect(w.link.pushed).toHaveLength(0);
    expect((await askStream(s.b.base, '/queue/stream', ticket)).status).toBe(404);
  });

  it('refuses a stale or missing protocol version before anything is put in line', async () => {
    const w = world();
    liveServer(w);
    const s = await stack(w);
    for (const body of [{ pv: PROTOCOL_VERSION - 1, kind: QUEUE_KIND.vsai }, { name: 'ADA', kind: QUEUE_KIND.vsai }]) {
      const res = await post(s.a.base, '/queue/join', body);
      expect(res.status).toBe(409);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('version');
    }
    expect(w.line.order()).toEqual([]);
    expect(w.link.pushed).toHaveLength(0);
  });

  it('answers a body that is not JSON, or not an object, as a bad request', async () => {
    const w = world();
    liveServer(w);
    const s = await stack(w);
    for (const body of ['{not json', '[1,2,3]']) {
      const res = await post(s.a.base, '/queue/join', body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('bad-request');
    }
    expect(w.link.pushed).toHaveLength(0);
  });

  it('answers 503 in the API’s own shape while Redis is away', async () => {
    const w = world();
    const s = await stack(w);
    w.queueStore.down = true;
    const res = await post(s.a.base, '/queue/join', { pv: PROTOCOL_VERSION, kind: QUEUE_KIND.vsai });
    expect(res.status).toBe(503);
    expect((await res.json()) as PlayErrorResponse).toEqual({ error: FORM_FAILED_ERROR, kind: 'unavailable' });
  });

  it('lets nothing a browser sent reach the link unsanitized', async () => {
    const w = world();
    liveServer(w);
    const s = await stack(w);
    await soloVia(s.a, {
      name: '  ‮EVIL​ NAME THAT IS FAR TOO LONG  ',
      cls: { $ne: null },
      horn: 42,
      shift: 'not-a-shift',
      botFill: false,
      mode: 'private',
      mapSeed: 7,
      matchOverride: { sandbox: true },
      expectedCaptains: 99,
      metaId: 'someone-else',
      captains: [{}, {}, {}],
    });
    const { request } = await waitFor(() => w.link.pushed[0], 'the request to cross the link');
    expect(request.captains).toHaveLength(1);
    const one = request.captains[0];
    expect(Object.keys(one).sort()).toEqual(['cls', 'horn', 'name', 'shift']);
    expect(one.name).not.toMatch(/\p{C}/u);
    expect(Array.from(one.name ?? '').length).toBeLessThanOrEqual(NAME_MAX);
    for (const field of [one.cls, one.horn, one.shift]) expect(typeof field).toBe('string');
    // The match's own shape is the route's, never the body's.
    expect(request).toMatchObject({ mode: 'soloVsAi', botFill: true, expectedCaptains: 1 });
    expect(['meta-a', 'meta-b']).toContain(request.metaId);
    expect(request.mapSeed).toBeUndefined();
    expect(request).not.toHaveProperty('matchOverride');
  });

  it('carries the join’s bot difficulty to the game server; absent or unknown is the default, never a refusal', async () => {
    const w = world();
    liveServer(w);
    const s = await stack(w);
    const asked: { difficulty: unknown; expected: string }[] = [
      ...BOT_DIFFICULTIES.map((tier) => ({ difficulty: tier, expected: tier })),
      ...[undefined, 'insane', 'HARD', 42, null, { tier: 'hard' }].map((difficulty) => ({ difficulty, expected: DEFAULT_BOT_DIFFICULTY })),
    ];
    for (const [i, { difficulty, expected }] of asked.entries()) {
      await soloVia(s.a, { difficulty });
      const { request } = await waitFor(() => w.link.pushed[i], 'the request to cross the link');
      expect(request.botDifficulty, String(difficulty)).toBe(expected);
      // The tier rides the match, never the captain.
      expect(request.captains[0]).not.toHaveProperty('difficulty');
    }
  });

  it('has no door of its own: the old POST /play/solo is not found, and nothing is put in line', async () => {
    const w = world();
    liveServer(w);
    const s = await stack(w);
    const res = await post(s.a.base, '/play/solo', { pv: PROTOCOL_VERSION });
    expect(res.status).toBe(404);
    expect(w.line.order()).toEqual([]);
    expect(w.link.pushed).toHaveLength(0);
  });
});
