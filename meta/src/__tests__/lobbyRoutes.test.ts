// The lobby's routes over HTTP (Story 13.3, AC 6 / AC 9; epic-13 amendment 13):
// TWO Meta API copies — two Express apps, each with its own LobbyService and
// its own open streams — over ONE in-memory Redis stand-in. A member's POSTs go
// to one copy and their stream to the other, as they do behind a load balancer
// with no sticky sessions.

import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CONFIG,
  FORM_FAILED_ERROR,
  LOBBY_EVENT,
  LOBBY_REFUSAL,
  PROTOCOL_VERSION,
  drainSse,
  isLobbyTicket,
  protocolVersionError,
  type LobbyActionResponse,
  type LobbyEnterResponse,
  type LobbyLeaveResponse,
  type LobbySeatEvent,
  type LobbyStateEvent,
  type PlayErrorResponse,
  type SseEvent,
} from '@salvo/shared';
import { createApp } from '../app.js';
import type { FormRequest, FormResult } from '../formMatch.js';
import { LOBBY_TIMING, LobbyService } from '../lobbyService.js';
import { LobbyStreams } from '../lobbyStreams.js';
import { openGate } from '../createThrottle.js';
import { openDoor } from '../door.js';
import type { Former } from '../play.js';
import { memoryLog } from './fakeLink.js';
import { FakeLobbyStore } from './fakeLobby.js';
import { FakeClock, FakePush, seat } from './fakeQueue.js';

const PORTAL = 'http://portal.test';
const COUNT = CONFIG.lobby.countdownMs;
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
  service: LobbyService;
  streams: LobbyStreams;
}

interface Stack {
  clock: FakeClock;
  store: FakeLobbyStore;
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
  const service = new LobbyService({
    store: s.store, push: s.push, former: s.former, log,
    timing: { tickMs: TICK_MS, kickRetryMs: 5 },
  });
  const streams = new LobbyStreams({
    store: s.store, push: s.push, log, recordTtlMs: LOBBY_TIMING.recordTtlMs, tickMs: TICK_MS, heartbeatMs: TICK_MS,
  });
  service.start();
  await streams.start();
  const app = createApp({
    build: { version: '9.9.9-test', build: 'abc123' },
    portalOrigins: [PORTAL],
    lobby: { lobbies: service, streams, door: openDoor, admitCreate: openGate },
  });
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  open.push(async () => {
    await streams.stop();
    await service.stop();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  });
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, service, streams };
}

async function stack(): Promise<Stack> {
  const clock = new FakeClock();
  const shared = { clock, store: new FakeLobbyStore(clock), push: new FakePush(clock), former: new RecordingFormer() };
  return { ...shared, a: await bootCopy(shared), b: await bootCopy(shared) };
}

function post(base: string, path: string, body: unknown): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: PORTAL },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function act(copy: Copy, path: string, body: unknown): Promise<LobbyActionResponse> {
  const res = await post(copy.base, path, body);
  expect(res.status).toBe(200);
  return (await res.json()) as LobbyActionResponse;
}

async function createVia(copy: Copy, name: string): Promise<LobbyEnterResponse> {
  const res = await post(copy.base, '/lobby/create', { pv: PROTOCOL_VERSION, name });
  expect(res.status).toBe(200);
  return (await res.json()) as LobbyEnterResponse;
}

async function joinVia(copy: Copy, code: string, name: string): Promise<LobbyEnterResponse> {
  const res = await post(copy.base, '/lobby/join', { pv: PROTOCOL_VERSION, code, name });
  expect(res.status).toBe(200);
  return (await res.json()) as LobbyEnterResponse;
}

interface Reading {
  res: Response;
  events: SseEvent[];
  /** Resolves when the server ends the stream. */
  ended: Promise<void>;
  /** The first event named `event` at or after index `from`, once it arrives. */
  next(event: string, from?: number): Promise<SseEvent>;
  /** The newest pushed state satisfying `test`, once one arrives. */
  state(test: (s: LobbyStateEvent) => boolean, label: string): Promise<LobbyStateEvent>;
  abort(): void;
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

/** Open a member's stream on `copy` and read it as a browser would. */
async function streamVia(copy: Copy, ticket: string): Promise<Reading> {
  const ctrl = new AbortController();
  const res = await fetch(`${copy.base}/lobby/stream?ticket=${ticket}`, { signal: ctrl.signal, headers: { Origin: PORTAL } });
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
  const states = (): LobbyStateEvent[] =>
    events.filter((e) => e.event === LOBBY_EVENT.state).map((e) => JSON.parse(e.data) as LobbyStateEvent);
  return {
    res,
    events,
    ended,
    next: (event, from = 0) => waitFor(() => events.slice(from).find((e) => e.event === event), `a "${event}" event`),
    state: (test, label) => waitFor(() => states().reverse().find(test), label),
    abort: () => ctrl.abort(),
  };
}

/**
 * Let `ms` of the lobbies' clock pass the way time really does: a little at a
 * time, with the copies' tickers running in between — so an open stream keeps
 * vouching for its captain exactly as it would over real seconds.
 */
async function pass(s: Stack, ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 4000) {
    s.clock.advance(Math.min(left, 4000));
    await new Promise((r) => setTimeout(r, TICK_MS * 3));
  }
}

/** A lobby created on A with its host's stream on B; returns its code. */
async function hosted(s: Stack): Promise<{ host: LobbyEnterResponse; hostStream: Reading; code: string }> {
  const host = await createVia(s.a, 'HOST');
  const hostStream = await streamVia(s.b, host.ticket);
  const first = await hostStream.state(() => true, 'the first state');
  return { host, hostStream, code: first.code };
}

describe('POST /lobby/create', () => {
  it('opens a lobby with its creator as host, and answers with their ticket and public id', async () => {
    const s = await stack();
    const res = await post(s.a.base, '/lobby/create', { pv: PROTOCOL_VERSION, name: '  ERIC  ', cls: 'no-such-hull', botFill: true, mapSeed: 7 });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe(PORTAL);
    const { ticket, you } = (await res.json()) as LobbyEnterResponse;
    expect(isLobbyTicket(ticket)).toBe(true);
    expect(you).not.toBe(ticket);
    const stream = await streamVia(s.b, ticket);
    expect(stream.res.headers.get('content-type')).toContain('text/event-stream');
    const state = await stream.state(() => true, 'the first state');
    expect(state.you).toBe(you);
    expect(state.hostId).toBe(you);
    expect(state.players).toEqual([{ id: you, name: 'ERIC', ready: false, slot: 0 }]);
    expect(state.code).toMatch(new RegExp(`^[A-Z]{${CONFIG.lobby.codeLength}}$`));
    // Nothing a browser sent set the lobby's options.
    expect(state.botFill).toBe(false);
    expect(state.seedText).toBe('');
  });

  it('turns a stale bundle away with the refresh sentence, on create and on join', async () => {
    const s = await stack();
    for (const path of ['/lobby/create', '/lobby/join']) {
      const res = await post(s.a.base, path, { pv: PROTOCOL_VERSION - 1, code: 'ABCDEF' });
      expect(res.status).toBe(409);
      const body = (await res.json()) as PlayErrorResponse;
      expect(body).toEqual({ kind: 'version', error: protocolVersionError(PROTOCOL_VERSION - 1) });
    }
    expect(await s.a.service.aboard()).toBe(0);
  });

  it('a body that is not a request is a bad request, in the API’s own shape', async () => {
    const s = await stack();
    for (const body of ['[]', '{nope', '"x"']) {
      const res = await post(s.a.base, '/lobby/create', body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('bad-request');
    }
  });
});

describe('POST /lobby/join', () => {
  it('boards by code on the other copy, and every member is pushed the new roster', async () => {
    const s = await stack();
    const { host, hostStream, code } = await hosted(s);
    const guest = await joinVia(s.b, code.toLowerCase(), 'GUEST');
    const guestStream = await streamVia(s.a, guest.ticket);
    for (const stream of [hostStream, guestStream]) {
      const state = await stream.state((x) => x.players.length === 2, 'a roster of two');
      expect(state.players.map((p) => p.id)).toEqual([host.you, guest.you]);
      expect(state.hostId).toBe(host.you);
    }
    expect((await guestStream.state(() => true, 'a state')).you).toBe(guest.you);
  });

  it('refuses with the join window’s own words: no such lobby, full, started', async () => {
    const s = await stack();
    const refusalOf = async (code: unknown): Promise<{ status: number; body: PlayErrorResponse }> => {
      const res = await post(s.b.base, '/lobby/join', { pv: PROTOCOL_VERSION, code, name: 'LATE' });
      return { status: res.status, body: (await res.json()) as PlayErrorResponse };
    };
    for (const code of ['ZZZZZZ', 'nope', 7, undefined]) {
      expect(await refusalOf(code)).toEqual({ status: 404, body: { kind: 'lobby', error: LOBBY_REFUSAL.none } });
    }

    const { host, hostStream, code } = await hosted(s);
    for (let i = 1; i < CONFIG.map.playerCap; i++) await joinVia(i % 2 === 0 ? s.a : s.b, code, `CAP-${i}`);
    expect(await refusalOf(code)).toEqual({ status: 409, body: { kind: 'lobby', error: LOBBY_REFUSAL.full } });

    expect(await act(s.a, '/lobby/start', { ticket: host.ticket })).toEqual({ applied: true });
    s.store.seen.forEach((_at, ticket) => s.store.seen.set(ticket, s.clock.now + COUNT)); // every stream open
    await pass(s, COUNT);
    await hostStream.next(LOBBY_EVENT.seat);
    expect(await refusalOf(code)).toEqual({ status: 409, body: { kind: 'lobby', error: LOBBY_REFUSAL.started } });
  });
});

describe('the members’ actions', () => {
  it('ready from anyone; seed, bot fill and start from the host only — on whichever copy they land', async () => {
    const s = await stack();
    const { host, hostStream, code } = await hosted(s);
    const guest = await joinVia(s.b, code, 'GUEST');
    const guestStream = await streamVia(s.a, guest.ticket);

    expect(await act(s.a, '/lobby/seed', { ticket: guest.ticket, text: 'mine' })).toEqual({ applied: false });
    expect(await act(s.b, '/lobby/botfill', { ticket: guest.ticket, on: true })).toEqual({ applied: false });
    expect(await act(s.a, '/lobby/start', { ticket: guest.ticket })).toEqual({ applied: false });

    expect(await act(s.b, '/lobby/ready', { ticket: guest.ticket, ready: true })).toEqual({ applied: true });
    expect(await act(s.b, '/lobby/seed', { ticket: host.ticket, text: '  bananas  ' })).toEqual({ applied: true });
    expect(await act(s.a, '/lobby/botfill', { ticket: host.ticket, on: true })).toEqual({ applied: true });
    const state = await guestStream.state((x) => x.botFill && x.seedText !== '', 'the host’s options');
    expect(state.seedText).toBe('bananas');
    expect(state.players.map((p) => p.ready)).toEqual([false, true]);
    expect(state.countdownEndT).toBe(0);
    await hostStream.state((x) => x.botFill, 'the same state on the host’s stream');
  });

  it('a malformed action is a bad request; a ticket that names nobody is `gone`', async () => {
    const s = await stack();
    const { host } = await hosted(s);
    const bad: Array<[string, unknown]> = [
      ['/lobby/ready', { ticket: host.ticket, ready: 'yes' }],
      ['/lobby/seed', { ticket: host.ticket, text: 7 }],
      ['/lobby/botfill', { ticket: host.ticket }],
      ['/lobby/start', { ticket: 'short' }],
      ['/lobby/leave', {}],
    ];
    for (const [path, body] of bad) {
      const res = await post(s.a.base, path, body);
      expect(res.status, path).toBe(400);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('bad-request');
    }
    const stranger = 'x'.repeat(32);
    for (const [path, body] of [['/lobby/ready', { ticket: stranger, ready: true }], ['/lobby/start', { ticket: stranger }]] as const) {
      const res = await post(s.b.base, path, body);
      expect(res.status).toBe(404);
      expect(((await res.json()) as PlayErrorResponse).kind).toBe('gone');
    }
    const left = await post(s.b.base, '/lobby/leave', { ticket: stranger });
    expect((await left.json()) as LobbyLeaveResponse).toEqual({ left: false });
  });

  it('a leave POSTed to one copy ends the stream held by the other with `gone`, and the host passes on', async () => {
    const s = await stack();
    const { host, hostStream, code } = await hosted(s);
    const guest = await joinVia(s.b, code, 'GUEST');
    const guestStream = await streamVia(s.b, guest.ticket);
    await guestStream.state((x) => x.players.length === 2, 'a roster of two');
    const res = await post(s.a.base, '/lobby/leave', { ticket: host.ticket });
    expect((await res.json()) as LobbyLeaveResponse).toEqual({ left: true });
    await hostStream.next(LOBBY_EVENT.gone);
    await hostStream.ended;
    const after = await guestStream.state((x) => x.players.length === 1, 'a roster of one');
    expect(after.hostId).toBe(guest.you);
    const again = await post(s.b.base, '/lobby/leave', { ticket: host.ticket });
    expect((await again.json()) as LobbyLeaveResponse).toEqual({ left: false });
  });
});

describe('GET /lobby/stream', () => {
  it('refuses a malformed ticket and one that names nobody, before any stream is opened', async () => {
    const s = await stack();
    const malformed = await fetch(`${s.a.base}/lobby/stream?ticket=nope`);
    expect(malformed.status).toBe(400);
    const nobody = await fetch(`${s.a.base}/lobby/stream?ticket=${'x'.repeat(32)}`);
    expect(nobody.status).toBe(404);
    expect(((await nobody.json()) as PlayErrorResponse).kind).toBe('gone');
  });

  it('the start: a countdown every member sees, then one match and each member their own seat', async () => {
    const s = await stack();
    const { host, hostStream, code } = await hosted(s);
    const guest = await joinVia(s.b, code, 'GUEST');
    const guestStream = await streamVia(s.a, guest.ticket);
    await act(s.b, '/lobby/seed', { ticket: host.ticket, text: 'bananas' });
    await act(s.b, '/lobby/start', { ticket: host.ticket });
    const counting = await guestStream.state((x) => x.countdownEndT > 0, 'the countdown');
    expect(counting.forced).toBe(true);
    expect(counting.countdownEndT).toBe(s.clock.now + COUNT);
    expect(s.former.requests).toHaveLength(0);

    await pass(s, COUNT);
    const seats = await Promise.all(
      [hostStream, guestStream].map(async (r) => (JSON.parse((await r.next(LOBBY_EVENT.seat)).data) as LobbySeatEvent).seat),
    );
    expect(seats.map((x) => x.sessionId)).toEqual(['s0', 's1']);
    expect(s.former.requests).toHaveLength(1);
    expect(s.former.requests[0]).toMatchObject({ mode: 'private', botFill: false, seedText: 'bananas' });
    expect(s.former.requests[0].captains.map((c) => c.name)).toEqual(['HOST', 'GUEST']);
    // The members were told the match formed before the seat, and the stream
    // ends itself once the seat is delivered.
    await hostStream.state((x) => x.phase === 'started', 'the started state');
    await Promise.all([hostStream.ended, guestStream.ended]);
    expect(s.a.streams.size + s.b.streams.size).toBe(0);
  });

  it('a form that fails reaches every member as `failed`', async () => {
    const s = await stack();
    s.former.fail = true;
    const { host, hostStream, code } = await hosted(s);
    const guest = await joinVia(s.b, code, 'GUEST');
    const guestStream = await streamVia(s.a, guest.ticket);
    await act(s.a, '/lobby/start', { ticket: host.ticket });
    await pass(s, COUNT);
    for (const stream of [hostStream, guestStream]) {
      expect(JSON.parse((await stream.next(LOBBY_EVENT.failed)).data)).toEqual({ error: FORM_FAILED_ERROR });
      await stream.ended;
    }
  });

  it('a member whose stream stays closed past the grace leaves the lobby, and is told so if they come back', async () => {
    const s = await stack();
    const { hostStream, code } = await hosted(s);
    const guest = await joinVia(s.b, code, 'GUEST');
    const guestStream = await streamVia(s.a, guest.ticket);
    await hostStream.state((x) => x.players.length === 2, 'a roster of two');
    guestStream.abort();
    await waitFor(() => s.a.streams.size === 0, 'the copy to notice the closed stream');
    await new Promise((r) => setTimeout(r, TICK_MS * 2)); // the last "seen" lands
    await pass(s, LOBBY_TIMING.presenceGraceMs + 1000);
    await hostStream.state((x) => x.players.length === 1, 'the roster without the absent member');
    const back = await fetch(`${s.b.base}/lobby/stream?ticket=${guest.ticket}`);
    expect(back.status).toBe(404);
  });

  it('answers in the API’s shape when Redis is away', async () => {
    const s = await stack();
    s.store.down = true;
    const res = await post(s.a.base, '/lobby/create', { pv: PROTOCOL_VERSION, name: 'A' });
    expect(res.status).toBe(503);
    expect((await res.json()) as PlayErrorResponse).toEqual({ kind: 'unavailable', error: FORM_FAILED_ERROR });
  });
});
