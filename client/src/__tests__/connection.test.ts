// Story 0.2: the 0.17 SDK's same-Room auto-reconnect is now ENABLED — an
// abnormal close fires onDrop and retries the same room with the reconnection
// token while the server holds the ship through its grace window. connect()
// sets reconnection.enabled + a maxRetries sized to span that window, and rides
// a `pv` (PROTOCOL_VERSION) in the join options for the server's version gate.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONFIG,
  TICKET_HEADER,
  DEFAULT_HORN_ID,
  HORN_IDS,
  DEFAULT_SHIFT,
  SHIFT_IDS,
  SHIP_CLASS_IDS,
  MSG,
  PROTOCOL_VERSION,
  type ShiftId,
} from '@salvo/shared';

interface FakeRoom {
  reconnection: { enabled: boolean; maxRetries: number };
  /** Story 6.7: what the SDK re-assigns on EVERY JOIN_ROOM ack — the value the
   *  client must keep re-persisting, since an in-page resume ROTATES it. */
  reconnectionToken: string;
  onMessage: (type: string, cb: (msg: unknown) => void) => void;
  /** The SDK's reconnect signal — `createSignal()`, so registering is a CALL. */
  onReconnect: (cb: () => void) => void;
  onError: (cb: (code: number, message?: string) => void) => void;
  onLeave: (cb: (code: number) => void) => void;
  leave: () => Promise<void>;
  left: number;
  send: (type: string, msg: unknown) => void;
  sent: Array<{ type: string; msg: unknown }>;
  fire: (type: string, msg: unknown) => void;
  /**
   * A RECONNECT ACK, in the SDK's real order (@colyseus/sdk 0.18.2
   * `build/Room.mjs`): `onReconnect.invoke()` runs its handlers SYNCHRONOUSLY
   * (`:483`, via `EventEmitter.invoke`'s `forEach`) and the rotated token is
   * assigned on the NEXT LINE (`:485`). Modelling that order is the whole point
   * — a handler that reads `reconnectionToken` directly sees the OLD value, and
   * only a continuation scheduled out of it sees the new one.
   */
  fireReconnect: (rotated: string) => void;
  fireError: (code: number, message?: string) => void;
  fireLeave: (code: number) => void;
  has: (type: string) => boolean;
}

function fakeRoom(): FakeRoom {
  const handlers = new Map<string, (msg: unknown) => void>();
  const errorHandlers: Array<(code: number, message?: string) => void> = [];
  const leaveHandlers: Array<(code: number) => void> = [];
  const reconnectHandlers: Array<() => void> = [];
  const sent: Array<{ type: string; msg: unknown }> = [];
  const self: FakeRoom = {
    // The SDK's shipping defaults — connect() is expected to (re)assert these on
    // the ARENA room and to leave them untouched on the QUEUE room (Story 6.1).
    reconnection: { enabled: true, maxRetries: 15 },
    reconnectionToken: 'arena-1:tok-join',
    onMessage: (type, cb) => void handlers.set(type, cb),
    onReconnect: (cb) => void reconnectHandlers.push(cb),
    onError: (cb) => void errorHandlers.push(cb),
    onLeave: (cb) => void leaveHandlers.push(cb),
    leave: () => {
      self.left++;
      return Promise.resolve();
    },
    left: 0,
    send: (type, msg) => void sent.push({ type, msg }),
    sent,
    fire: (type, msg) => handlers.get(type)?.(msg),
    fireReconnect: (rotated) => {
      reconnectHandlers.forEach((cb) => cb()); // invoked BEFORE the rotation...
      self.reconnectionToken = rotated; // ...which lands on the next line.
    },
    fireError: (code, message) => errorHandlers.forEach((cb) => cb(code, message)),
    fireLeave: (code) => leaveHandlers.forEach((cb) => cb(code)),
    has: (type) => handlers.has(type),
  };
  return self;
}

// Story 6.1: connect() is a TWO-STAGE join — the queue, then the arena. Since
// Story 13.3 the queue is the META API's (`fakeMeta` below stands in for it):
// a POST to join, a pushed stream to wait on, and the seat arrives down the
// stream. `room` is the arena the seat is consumed into. `joinOrCreate` stays
// on the fake Client only so the tests can assert it is NEVER called.
let room: FakeRoom = fakeRoom();
let lastJoinRoomName: string | undefined;
let lastReservation: unknown;
// Story 13.3: the SOLO VS AI door no longer asks a game server for anything —
// it asks the Meta API for a seat. `create()` stays on the fake only so the
// tests can assert it is NEVER called.
let lastCreateRoomName: string | undefined;
let lastCreateOpts: Record<string, unknown> | undefined;
/** Every endpoint a `Client` was built on, in order (Story 13.3: the solo and
 *  resume clients are built on the game server's own address). */
let clientEndpoints: string[] = [];
// Story 6.7: the resume door.
let lastReconnectToken: string | undefined;
let reconnectRejection: Error | null = null;

vi.mock('@colyseus/sdk', () => ({
  Client: class {
    constructor(endpoint: string) {
      clientEndpoints.push(endpoint);
    }
    joinOrCreate(name: string, opts?: Record<string, unknown>): Promise<FakeRoom> {
      lastJoinRoomName = name;
      void opts;
      return Promise.resolve(room);
    }
    create(name: string, opts?: Record<string, unknown>): Promise<FakeRoom> {
      lastCreateRoomName = name;
      lastCreateOpts = opts;
      return Promise.resolve(room);
    }
    consumeSeatReservation(res: unknown): Promise<FakeRoom> {
      lastReservation = res;
      return Promise.resolve(room);
    }
    // Story 6.7: the refresh-resume door. `reconnectRejection` models the
    // ordinary failures — an expired grace, a disposed room, a redeployed
    // server — all of which the SDK surfaces as a rejected matchmake request.
    reconnect(token: string): Promise<FakeRoom> {
      lastReconnectToken = token;
      if (reconnectRejection) return Promise.reject(reconnectRejection);
      return Promise.resolve(room);
    }
  },
}));

import {
  arenaFromSeat,
  connectErrorStatus,
  joinOptions,
  resumeConnection,
  resumeFailedStatus,
  loadHornPref,
  saveHornPref,
  HORN_PREF_KEY,
  QueueError,
  RECONNECT_MAX_RETRIES,
  type Connection,
} from '../net/connection';
import {
  RESUME_ADDRESS_KEY,
  RESUME_TOKEN_KEY,
  clearResumeToken,
  loadResumeAddress,
  loadResumeToken,
  saveResumeAddress,
  saveResumeToken,
} from '../net/resumeToken';
import {
  FORM_FAILED_ERROR,
  QUEUE_EVENT,
  SOLO_CREATE_THROTTLE_ERROR,
  encodeSseEvent,
  protocolVersionError,
} from '@salvo/shared';
import { QUEUE_STREAM, SEAT_DOOR, waitForSeat, type ConnectHooks } from '../net/queue';

/**
 * `connect()` LEFT THE GAME WITH ITS HOME (Story 13.5): the site joins the
 * queue and hands the game a seat. These suites still drive both halves end to
 * end, so this is the retired function rebuilt from the two that remain: the
 * queue's `waitForSeat` (net/queue.ts) and the game's `arenaFromSeat`.
 */
async function connect(
  name?: string,
  cls?: string,
  hooks: ConnectHooks = {},
  solo = false,
  shift?: ShiftId,
): Promise<Connection> {
  const opts = joinOptions(name, cls, shift);
  if (!solo) return await arenaFromSeat(await waitForSeat(SEAT_DOOR.queue, opts, hooks));
  try {
    return await arenaFromSeat(await waitForSeat(SEAT_DOOR.solo, opts, {}));
  } catch (err) {
    throw err instanceof QueueError ? new Error(`solo: ${err.message}`) : err;
  }
}

/** Did the join reject because the captain cancelled? (Not a failure.) */
function isQueueCancelled(err: unknown): boolean {
  return err instanceof QueueError && err.cancelled;
}

// Reset the fake rooms and captured options before EVERY test.
beforeEach(() => {
  meta = fakeMeta();
  room = fakeRoom();
  lastReservation = undefined;
  lastJoinRoomName = undefined;
  lastCreateRoomName = undefined;
  lastCreateOpts = undefined;
  lastReconnectToken = undefined;
  reconnectRejection = null;
  clientEndpoints = [];
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The seat pushed for a solo request: Colyseus's own seat fields, naming the
 *  game server that issued it. */
const SOLO_SEAT = {
  name: 'arena',
  sessionId: 'solo-session',
  roomId: 'arena-9',
  processId: 'gs1',
  publicAddress: 'game-1.test:2567',
};

/** One open `GET /queue/stream`, as the test drives it. */
interface FakeQueueStream {
  ticket: string | null;
  /** False once it has ended, from either side. */
  open: boolean;
  /** True when the CLIENT let it go (abort). */
  aborted: boolean;
  push(event: string, data: unknown): void;
  /** The Meta API's side ending the stream with no outcome — a drop. */
  end(): void;
}

/** The Meta API's queue, scripted: what was asked of it and the streams it holds. */
interface FakeMeta {
  /** The body of every `POST /queue/join`. */
  joins: Array<Record<string, unknown>>;
  /** The body of every `POST /play/solo` — answered as a join is. */
  solos: Array<Record<string, unknown>>;
  /** The ticket of every `POST /queue/leave`. */
  leaves: unknown[];
  /** Every other path asked for. */
  others: string[];
  streams: FakeQueueStream[];
  joinAnswer: { status: number; payload: unknown };
  /** When set, the join request itself fails (the Meta API cannot be reached). */
  joinUnreachable: boolean;
  /** The status a new stream answers with (200 opens one). */
  streamStatus: number;
  /** When set, a new stream cannot be opened at all. */
  streamUnreachable: boolean;
  /** The stream the captain is waiting on, once it is open. */
  pooled(): Promise<FakeQueueStream>;
  /** Push an event down the newest stream. */
  push(event: string, data: unknown): void;
}

const TICKET = 'ticket-0123456789abcdef';

function jsonAnswer(status: number, payload: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } }));
}

function openFakeStream(fake: FakeMeta, ticket: string | null, signal: AbortSignal | null | undefined): Promise<Response> {
  if (fake.streamUnreachable) return Promise.reject(new TypeError('Failed to fetch'));
  if (fake.streamStatus !== 200) return jsonAnswer(fake.streamStatus, { error: 'x', kind: 'gone' });
  let ctl: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      ctl = c;
    },
  });
  const encoder = new TextEncoder();
  const stream: FakeQueueStream = {
    ticket,
    open: true,
    aborted: false,
    push: (event, data) => ctl?.enqueue(encoder.encode(encodeSseEvent(event, data))),
    end: () => {
      if (!stream.open) return;
      stream.open = false;
      ctl?.close();
    },
  };
  signal?.addEventListener('abort', () => {
    if (!stream.open) return;
    stream.open = false;
    stream.aborted = true;
    ctl?.error(new DOMException('The operation was aborted.', 'AbortError'));
  });
  fake.streams.push(stream);
  return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
}

/** Stand in for the Meta API's queue routes (and install it as `fetch`). */
function fakeMeta(): FakeMeta {
  const fake: FakeMeta = {
    joins: [],
    solos: [],
    leaves: [],
    others: [],
    streams: [],
    joinAnswer: { status: 200, payload: { ticket: TICKET } },
    joinUnreachable: false,
    streamStatus: 200,
    streamUnreachable: false,
    pooled: () =>
      vi.waitFor(() => {
        const newest = fake.streams.at(-1);
        if (newest === undefined || !newest.open) throw new Error('no queue stream is open yet');
        return newest;
      }),
    push: (event, data) => {
      const newest = fake.streams.at(-1);
      if (newest === undefined || !newest.open) throw new Error('no queue stream is open');
      newest.push(event, data);
    },
  };
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const { pathname, search } = new URL(url);
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    if (pathname === '/queue/join' || pathname === '/play/solo') {
      if (fake.joinUnreachable) return Promise.reject(new TypeError('Failed to fetch'));
      (pathname === '/play/solo' ? fake.solos : fake.joins).push(body);
      return jsonAnswer(fake.joinAnswer.status, fake.joinAnswer.payload);
    }
    if (pathname === '/queue/leave') {
      fake.leaves.push(body.ticket);
      return jsonAnswer(200, { left: true });
    }
    // The ticket rides its header; a stream URL carrying anything is no ticket at all.
    const ticket = search === '' ? new Headers(init?.headers).get(TICKET_HEADER) : null;
    if (pathname === '/queue/stream') return openFakeStream(fake, ticket, init?.signal);
    fake.others.push(pathname);
    return jsonAnswer(404, {});
  });
  return fake;
}

let meta: FakeMeta = fakeMeta();

/**
 * Reproduce the SDK's reconnection backoff (Room.ts): each attempt waits
 * min(maxDelay, max(minDelay, floor(2^attempt * delay))) with delay=100,
 * minDelay=100, maxDelay=5000. Returns the cumulative wall time (ms) spent
 * across `attempts` retries — the window during which a late-recovering network
 * can still resume the held ship.
 */
function cumulativeBackoffMs(attempts: number): number {
  let total = 0;
  for (let n = 1; n <= attempts; n++) {
    total += Math.min(5000, Math.max(100, Math.floor(Math.pow(2, n) * 100)));
  }
  return total;
}

const GRACE_MS = CONFIG.net.reconnectGraceSeconds * 1000;
const DROP_SKEW_MS = 5_000; // server-side drop-detection slack

/** The seat the queue pushes: Colyseus's own seat fields, naming the game
 *  server that issued it — the client only ever forwards it. */
const SEAT = {
  name: 'arena',
  sessionId: 'arena-session',
  roomId: 'arena-1',
  processId: 'gs2',
  publicAddress: 'game-2.test:2567',
};

const WELCOME = { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1, playerCap: 6 };

/** Wait until the arena room is waiting on its welcome. */
async function boarding(): Promise<void> {
  await vi.waitFor(() => {
    if (!room.has(MSG.welcome)) throw new Error('welcome handler not yet registered');
  });
}

/** Drive connect() through the queue: wait for the stream, push the seat down
 *  it, then fire the ARENA welcome it awaits. */
async function connectAndWelcome(
  hooks: ConnectHooks = {},
  shift?: ShiftId,
): Promise<Awaited<ReturnType<typeof connect>>> {
  const pending = connect('tester', undefined, hooks, false, shift);
  await meta.pooled();
  meta.push(QUEUE_EVENT.seat, { seat: SEAT });
  await vi.waitFor(() => {
    if (!room.has(MSG.welcome)) throw new Error('welcome handler not yet registered');
  });
  room.fire(MSG.welcome, { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1, playerCap: 6 });
  return pending;
}

/** Let a `queueMicrotask` continuation run. It is queued BEFORE this resolver,
 *  so awaiting this is deterministic rather than a race. */
function flushMicrotasks(): Promise<void> {
  return new Promise<void>((resolve) => queueMicrotask(resolve));
}

describe('connect — the two-stage queue → arena join (Story 6.1; the queue is the Meta API’s since Story 13.3)', () => {
  it('joins the QUEUE at the Meta API and reaches the arena only by consuming the pushed seat', async () => {
    const conn = await connectAndWelcome();
    expect(meta.joins).toHaveLength(1);
    // The stream is followed with the ticket the join handed back.
    expect(meta.streams.map((s) => s.ticket)).toEqual([TICKET]);
    // The seat is forwarded VERBATIM — the client never rebuilds it.
    expect(lastReservation).toEqual(SEAT);
    // And the Connection describes the ARENA room, so bindRoom/buildGame see
    // exactly what they saw before the queue existed.
    expect(conn.room).toBe(room);
    // No game server is ever asked to let the captain in.
    expect(lastJoinRoomName).toBeUndefined();
    expect(lastCreateRoomName).toBeUndefined();
    // Nothing is left open behind the seat, and a seated captain does not
    // "leave" the queue: the match took them out of it.
    expect(meta.streams.every((s) => !s.open)).toBe(true);
    expect(meta.leaves).toEqual([]);
  });

  it('consumes the seat on a Client built for the game server the seat names, and remembers it', async () => {
    await connectAndWelcome();
    expect(clientEndpoints).toHaveLength(1);
    expect(new URL(clientEndpoints[0]).host).toBe(SEAT.publicAddress);
    expect(loadResumeAddress()).toBe(SEAT.publicAddress);
  });

  it('does NOT resolve until the ARENA welcome lands (the home must stay up)', async () => {
    let settled = false;
    const pending = connect('tester').then(
      () => void (settled = true),
      () => void (settled = true),
    );
    await meta.pooled();
    meta.push(QUEUE_EVENT.seat, { seat: SEAT });
    // Seated, but no welcome yet: startGame() hides the home and stops the
    // ambient scene the instant this resolves, so resolving here would drop the
    // player onto a black canvas.
    await boarding();
    expect(settled).toBe(false);
    room.fire(MSG.welcome, WELCOME);
    await pending;
    expect(settled).toBe(true);
  });

  it('never times out the QUEUE wait — only the arena handshake has a deadline', async () => {
    vi.useFakeTimers();
    try {
      let settled = false;
      const pending = connect('tester').then(
        () => void (settled = true),
        () => void (settled = true),
      );
      await vi.advanceTimersByTimeAsync(0); // let the queue join resolve
      const stream = meta.streams[0];
      // Well past WELCOME_TIMEOUT_MS (5s) AND past CONFIG.match.queueTimerMs:
      // a pooled captain waits, and with bot fill off (Story 10.11) a pool below
      // the arm minimum waits indefinitely. The Meta API's heartbeat is what
      // tells a quiet stream from a dead one.
      for (let waited = 0; waited < 180_000; waited += 5000) {
        stream.push(QUEUE_EVENT.status, { n: 1, min: 2, cap: 16, startsInMs: null });
        await vi.advanceTimersByTimeAsync(5000);
      }
      expect(settled).toBe(false);
      expect(meta.streams).toHaveLength(1); // one stream, held the whole time
      meta.push(QUEUE_EVENT.seat, { seat: SEAT });
      await vi.advanceTimersByTimeAsync(0);
      room.fire(MSG.welcome, WELCOME);
      await pending;
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hands out the canceller once pooled and withdraws it once seated', async () => {
    const seen: unknown[] = [];
    const cancels: Array<(() => void) | null> = [];
    await connectAndWelcome({
      onQueue: (q) => void seen.push(q),
      onQueued: (c) => void cancels.push(c),
    });
    expect(cancels).toHaveLength(2);
    expect(typeof cancels[0]).toBe('function'); // handed the canceller when pooled
    expect(cancels[1]).toBeNull(); // withdrawn the moment the wait ends
    expect(seen).toEqual([]);
  });

  it('pushes every status through onQueue while pooled', async () => {
    const seen: unknown[] = [];
    const pending = connect('tester', undefined, { onQueue: (q) => void seen.push(q) });
    await meta.pooled();
    const first = { n: 1, min: 2, cap: 20, startsInMs: null };
    const second = { n: 2, min: 2, cap: 20, startsInMs: CONFIG.match.queueTimerMs };
    meta.push(QUEUE_EVENT.status, first);
    meta.push(QUEUE_EVENT.status, second);
    await vi.waitFor(() => expect(seen).toEqual([first, second]));
    meta.push(QUEUE_EVENT.seat, { seat: SEAT });
    await boarding();
    room.fire(MSG.welcome, WELCOME);
    await pending;
  });

  it('ignores what is not a status rather than painting it', async () => {
    const seen: unknown[] = [];
    const pending = connect('tester', undefined, { onQueue: (q) => void seen.push(q) });
    await meta.pooled();
    meta.push(QUEUE_EVENT.status, { n: 'many' });
    meta.push(QUEUE_EVENT.status, 'soon');
    meta.push('something-new', { n: 9, min: 9, cap: 9, startsInMs: 9 });
    const real = { n: 3, min: 2, cap: 20, startsInMs: 1000 };
    meta.push(QUEUE_EVENT.status, real);
    await vi.waitFor(() => expect(seen).toEqual([real]));
    meta.push(QUEUE_EVENT.seat, { seat: SEAT });
    await boarding();
    room.fire(MSG.welcome, WELCOME);
    await pending;
  });

  it('CANCEL leaves the queue and rejects as CANCELLED, not as a failure', async () => {
    let cancel: (() => void) | null = null;
    const pending = connect('tester', undefined, {
      onQueued: (c) => {
        if (c) cancel = c;
      },
    });
    const stream = await meta.pooled();
    (cancel as unknown as () => void)();
    await expect(pending).rejects.toThrow(QueueError);
    // The stream the player deliberately let go must not be re-reported as a
    // drop. The rejection carries the CANCEL, and since Eric's 2026-08-18
    // ruling it carries NO STATUS COPY AT ALL: leaving the pool is not a
    // connection outcome, so the caller hands the status line back to the
    // server register instead of writing queue chatter onto it.
    await pending.catch((err) => expect(isQueueCancelled(err)).toBe(true));
    // The Meta API is told, with the captain's own ticket, and the stream is let go.
    expect(meta.leaves).toEqual([TICKET]);
    expect(stream.aborted).toBe(true);
    expect(meta.streams).toHaveLength(1); // ...and never re-opened
    expect(lastReservation).toBeUndefined();
  });

  it('a dropped stream is re-opened with the SAME ticket, and the seat still lands', async () => {
    const seen: unknown[] = [];
    const pending = connect('tester', undefined, { onQueue: (q) => void seen.push(q) });
    const first = await meta.pooled();
    first.end(); // the connection drops (or the Meta API copy restarts)
    const second = await meta.pooled();
    expect(second).not.toBe(first);
    expect(second.ticket).toBe(TICKET);
    expect(meta.joins).toHaveLength(1); // the same place in the pool: no second join
    const status = { n: 4, min: 2, cap: 20, startsInMs: 3000 };
    meta.push(QUEUE_EVENT.status, status);
    await vi.waitFor(() => expect(seen).toEqual([status]));
    meta.push(QUEUE_EVENT.seat, { seat: SEAT });
    await boarding();
    room.fire(MSG.welcome, WELCOME);
    await pending;
    expect(lastReservation).toEqual(SEAT);
    expect(meta.leaves).toEqual([]);
  });

  it('a stream that cannot be got back is a QUEUE failure, never ":2567 is down"', async () => {
    vi.useFakeTimers();
    try {
      const cancels: Array<(() => void) | null> = [];
      const outcome = connect('tester', undefined, { onQueued: (c) => void cancels.push(c) }).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(0);
      meta.streamUnreachable = true;
      meta.streams[0].end();
      // It keeps trying for a bounded while...
      await vi.advanceTimersByTimeAsync(QUEUE_STREAM.giveUpAfter / 2);
      expect(cancels).toHaveLength(1);
      // ...and then gives up.
      await vi.advanceTimersByTimeAsync(QUEUE_STREAM.giveUpAfter);
      const err = await outcome;
      expect(isQueueCancelled(err)).toBe(false);
      // The queue join SUCCEEDED, so the server is demonstrably reachable.
      expect(connectErrorStatus(err)).toBe(QUEUE_LINE);
      expect(connectErrorStatus(err)).not.toBe(SERVER_DOWN_LINE);
      expect(cancels.at(-1)).toBeNull();
      expect(meta.leaves).toEqual([TICKET]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a match that could not be formed reports as a queue failure', async () => {
    const pending = connect('tester').catch((e: unknown) => e);
    await meta.pooled();
    meta.push(QUEUE_EVENT.failed, { error: FORM_FAILED_ERROR });
    const err = await pending;
    expect(err).toBeInstanceOf(QueueError);
    expect(connectErrorStatus(err)).toBe(QUEUE_LINE);
    expect(lastReservation).toBeUndefined();
    expect(meta.streams).toHaveLength(1); // an outcome is final: no reconnect
  });

  it('being dropped from the queue reports the same way — pushed, or answered on a reconnect', async () => {
    const pushed = connect('tester').catch((e: unknown) => e);
    await meta.pooled();
    meta.push(QUEUE_EVENT.gone, {});
    expect(connectErrorStatus(await pushed)).toBe(QUEUE_LINE);

    meta = fakeMeta();
    const answered = connect('tester').catch((e: unknown) => e);
    const stream = await meta.pooled();
    meta.streamStatus = 404; // the ticket is gone by the time the stream is re-opened
    stream.end();
    const err = await answered;
    expect(err).toBeInstanceOf(QueueError);
    expect(connectErrorStatus(err)).toBe(QUEUE_LINE);
  });

  it('refuses a pushed seat that is not one rather than handing it to the SDK', async () => {
    for (const seat of [{ ...SEAT, publicAddress: 'https://evil.test' }, { roomId: 'x' }, undefined]) {
      meta = fakeMeta();
      const pending = connect('tester').catch((e: unknown) => e);
      await meta.pooled();
      meta.push(QUEUE_EVENT.seat, { seat });
      expect(await pending).toBeInstanceOf(QueueError);
    }
    expect(lastReservation).toBeUndefined();
  });

  it('a stale bundle is turned away at the join with the refresh line, and never pools', async () => {
    const cancels: unknown[] = [];
    meta.joinAnswer = { status: 409, payload: { error: protocolVersionError(-1), kind: 'version' } };
    const err = await connect('tester', undefined, { onQueued: (c) => void cancels.push(c) }).catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(QueueError);
    expect(connectErrorStatus(err)).toBe(VERSION_LINE);
    expect(meta.streams).toEqual([]);
    expect(cancels).toEqual([]); // the queue window never opened
  });

  it('a join that cannot reach the Meta API is an ordinary failed connection, not a queue line', async () => {
    meta.joinUnreachable = true;
    const unreachable = await connect('tester').catch((e: unknown) => e);
    expect(unreachable).not.toBeInstanceOf(QueueError);
    expect(connectErrorStatus(unreachable)).toBe(SERVER_DOWN_LINE);

    meta = fakeMeta();
    meta.joinAnswer = { status: 503, payload: { error: FORM_FAILED_ERROR, kind: 'unavailable' } };
    const refused = await connect('tester').catch((e: unknown) => e);
    expect(refused).not.toBeInstanceOf(QueueError);
    expect(connectErrorStatus(refused)).toBe(SERVER_DOWN_LINE);

    meta = fakeMeta();
    meta.joinAnswer = { status: 200, payload: { ticket: 'no' } };
    const ticketless = await connect('tester').catch((e: unknown) => e);
    expect(connectErrorStatus(ticketless)).toBe(SERVER_DOWN_LINE);
    expect(meta.streams).toEqual([]);
  });
});

describe('connect — the SOLO VS AI door (Story 6.5; through the Meta API since Story 13.3, a ticket since epic-13 amendment 15 c)', () => {
  const SOLO_CLASS = SHIP_CLASS_IDS[SHIP_CLASS_IDS.length - 1];
  const SOLO_WELCOME = { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1, playerCap: 20 };

  /** Drive the solo path: the ticket, the seat down the stream, the arena welcome. */
  async function connectSolo(hooks: ConnectHooks = {}): Promise<Awaited<ReturnType<typeof connect>>> {
    const pending = connect('tester', SOLO_CLASS, hooks, true);
    await meta.pooled();
    meta.push(QUEUE_EVENT.seat, { seat: SOLO_SEAT });
    await boarding();
    room.fire(MSG.welcome, SOLO_WELCOME);
    return await pending;
  }

  it('posts /play/solo, then follows the queue stream with the ticket it was given, and boards the seat', async () => {
    const conn = await connectSolo();
    expect(meta.solos).toHaveLength(1);
    expect(meta.joins).toEqual([]); // never the pool
    expect(meta.others).toEqual([]);
    expect(meta.streams).toHaveLength(1);
    expect(meta.streams[0].ticket).toBe(TICKET);
    expect(lastReservation).toEqual(SOLO_SEAT);
    // The browser has no door on a game server: neither matchmake method is called.
    expect(lastCreateRoomName).toBeUndefined();
    expect(lastCreateOpts).toBeUndefined();
    expect(lastJoinRoomName).toBeUndefined();
    expect(conn.room).toBe(room);
    expect(meta.leaves).toEqual([]); // seated: nothing to leave
  });

  it('consumes the seat on a Client built for the game server the seat names', async () => {
    await connectSolo();
    expect(clientEndpoints).toHaveLength(1);
    expect(new URL(clientEndpoints[0]).host).toBe(SOLO_SEAT.publicAddress);
  });

  it('still rides the PROTOCOL_VERSION gate and the full identity options', async () => {
    await connectSolo();
    const body = meta.solos[0];
    expect(body.pv).toBe(PROTOCOL_VERSION);
    expect(body.cls).toBe(SOLO_CLASS);
    expect(body.name).toBe('tester');
    expect(body.horn).toBe(DEFAULT_HORN_ID);
    // Story 10.4: the SEAT'S SHIFT rides the solo door exactly as it rides the
    // queue door — the solo arena seats a captain the same way.
    expect(body.shift).toBe(DEFAULT_SHIFT);
    expect(body).not.toHaveProperty('kit'); // Story 10.5: the kit left the join
  });

  it('binds NO queue channel and hands out NO canceller — the player sees CONNECTING…, never a queue window', async () => {
    const seen: unknown[] = [];
    const cancels: Array<(() => void) | null> = [];
    const pending = connect(
      'tester',
      SOLO_CLASS,
      { onQueue: (q) => void seen.push(q), onQueued: (c) => void cancels.push(c) },
      true,
    );
    await meta.pooled();
    // Even a status pushed down its stream never reaches a hook: R4 (no lie on
    // screen) — a queue readout is structurally unreachable on this path.
    meta.push(QUEUE_EVENT.status, { n: 3, min: 2, cap: 20, startsInMs: 1000 });
    meta.push(QUEUE_EVENT.seat, { seat: SOLO_SEAT });
    await boarding();
    room.fire(MSG.welcome, SOLO_WELCOME);
    await pending;
    expect(seen).toEqual([]);
    expect(cancels).toEqual([]);
  });

  it('a page closed while it waits for a server leaves the wait, with the ticket', async () => {
    const pending = connect('tester', SOLO_CLASS, {}, true).catch((e: unknown) => e);
    await meta.pooled();
    globalThis.dispatchEvent(new Event('pagehide'));
    await vi.waitFor(() => expect(meta.leaves).toEqual([TICKET]));
    meta.push(QUEUE_EVENT.gone, {}); // the Meta API's answer to the leave
    await pending;
    expect(lastReservation).toBeUndefined();
  });

  it('sets the same arena reconnect policy as a queued join', async () => {
    const conn = await connectSolo();
    expect(conn.room.reconnection.enabled).toBe(true);
    expect(conn.room.reconnection.maxRetries).toBe(RECONNECT_MAX_RETRIES);
  });

  it("remembers the game server's address beside the resume token", async () => {
    await connectSolo();
    expect(loadResumeToken()).toBe('arena-1:tok-join');
    expect(loadResumeAddress()).toBe(SOLO_SEAT.publicAddress);
    // ...and a deliberate leave forgets both together.
    clearResumeToken();
    expect(loadResumeAddress()).toBeNull();
  });

  it('a version refusal from the Meta API reads as the refresh line', async () => {
    meta.joinAnswer = { status: 409, payload: { error: protocolVersionError(-1), kind: 'version' } };
    const err = await connect('tester', SOLO_CLASS, {}, true).catch((e: unknown) => e);
    expect(connectErrorStatus(err)).toBe(VERSION_LINE);
    expect(meta.streams).toEqual([]);
    expect(lastReservation).toBeUndefined();
  });

  it('every other failure to get the ticket is an ordinary failed connection, never a queue line', async () => {
    const refusals = [
      { status: 429, payload: { error: SOLO_CREATE_THROTTLE_ERROR, kind: 'throttled' } },
      { status: 401, payload: { error: 'x', kind: 'unauthorized' } },
      { status: 503, payload: { error: FORM_FAILED_ERROR, kind: 'unavailable' } },
      { status: 200, payload: { seat: SOLO_SEAT } }, // the old answer: a seat is not a ticket
      { status: 200, payload: {} },
    ];
    for (const answer of refusals) {
      meta = fakeMeta();
      meta.joinAnswer = answer;
      const err = await connect('tester', SOLO_CLASS, {}, true).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(QueueError);
      expect(connectErrorStatus(err)).toBe(SERVER_DOWN_LINE);
      expect(meta.streams).toEqual([]);
    }
    meta = fakeMeta();
    meta.joinUnreachable = true;
    const unreachable = await connect('tester', SOLO_CLASS, {}, true).catch((e: unknown) => e);
    expect(unreachable).not.toBeInstanceOf(QueueError);
    expect(connectErrorStatus(unreachable)).toBe(SERVER_DOWN_LINE);
    expect(lastReservation).toBeUndefined();
  });

  it('once the ticket is held, a failed match, a dropped ticket and a lost stream read as a failed solo always has — never the queue line', async () => {
    const failed = connect('tester', SOLO_CLASS, {}, true).catch((e: unknown) => e);
    await meta.pooled();
    meta.push(QUEUE_EVENT.failed, { error: FORM_FAILED_ERROR });
    const failedErr = await failed;
    expect(failedErr).not.toBeInstanceOf(QueueError);
    expect(connectErrorStatus(failedErr)).toBe(SERVER_DOWN_LINE);

    meta = fakeMeta();
    const gone = connect('tester', SOLO_CLASS, {}, true).catch((e: unknown) => e);
    await meta.pooled();
    meta.push(QUEUE_EVENT.gone, {});
    expect(connectErrorStatus(await gone)).toBe(SERVER_DOWN_LINE);

    meta = fakeMeta();
    const lost = connect('tester', SOLO_CLASS, {}, true).catch((e: unknown) => e);
    const stream = await meta.pooled();
    meta.streamStatus = 404; // the ticket is gone by the time the stream is re-opened
    stream.end();
    const err = await lost;
    expect(err).not.toBeInstanceOf(QueueError);
    expect(isQueueCancelled(err)).toBe(false);
    expect(connectErrorStatus(err)).toBe(SERVER_DOWN_LINE);
    expect(meta.leaves).toEqual([TICKET]); // and the wait is left behind it
    expect(lastReservation).toBeUndefined();
  });

  it('refuses a pushed seat that is not one rather than handing it to the SDK', async () => {
    for (const seat of [{ ...SOLO_SEAT, publicAddress: 'https://evil.test' }, { roomId: 'x' }, undefined]) {
      meta = fakeMeta();
      const pending = connect('tester', SOLO_CLASS, {}, true).catch((e: unknown) => e);
      await meta.pooled();
      meta.push(QUEUE_EVENT.seat, { seat });
      const err = await pending;
      expect(err).toBeInstanceOf(Error);
      expect(connectErrorStatus(err)).toBe(SERVER_DOWN_LINE);
    }
    expect(lastReservation).toBeUndefined();
  });

  it('leaves the PLAY path on the queue', async () => {
    await connectAndWelcome();
    expect(meta.joins).toHaveLength(1);
    expect(meta.solos).toEqual([]); // the Meta API's solo route is the solo door only
    expect(meta.joins[0].solo).toBeUndefined(); // and `solo` never rides a queue join
  });
});

describe('connect', () => {
  it('enables SDK auto-reconnection with a grace-spanning retry budget (story 0.2)', async () => {
    const conn = await connectAndWelcome();
    expect(conn.room.reconnection.enabled).toBe(true);
    expect(conn.room.reconnection.maxRetries).toBe(RECONNECT_MAX_RETRIES);
    // Assert the DERIVED property, not a hand-picked margin: the cumulative SDK
    // backoff across RECONNECT_MAX_RETRIES attempts must outlast the 60s server
    // grace plus drop-detection skew, or a late-recovering network gives up
    // while the seat is still held. (Guards the retry count from silent erosion.)
    expect(cumulativeBackoffMs(conn.room.reconnection.maxRetries)).toBeGreaterThanOrEqual(
      GRACE_MS + DROP_SKEW_MS,
    );
  });

  it('rides the current PROTOCOL_VERSION as `pv` in the join options', async () => {
    await connectAndWelcome();
    expect(meta.joins[0]?.pv).toBe(PROTOCOL_VERSION);
  });

  it("forwards the seat's Shift as `shift` — DEFAULT_SHIFT when the caller names none", async () => {
    await connectAndWelcome();
    // Story 10.4: the Shift is the captain's PICK (the seat's, not the hull's),
    // re-sanitized server-side exactly like `cls`. Always SENT, never omitted.
    expect(meta.joins[0]?.shift).toBe(DEFAULT_SHIFT);
  });

  it('forwards the THREADED Shift pick verbatim (startGame, connect, joinOptions)', async () => {
    const other = SHIFT_IDS.find((id) => id !== DEFAULT_SHIFT) as ShiftId;
    await connectAndWelcome({}, other);
    expect(meta.joins[0]?.shift).toBe(other);
  });

  it('carries no retired seat-gun or color-preference key (Story 10.4)', async () => {
    await connectAndWelcome();
    expect(meta.joins[0]).not.toHaveProperty('gun');
    expect(meta.joins[0]).not.toHaveProperty('colorPref');
  });

  // Story 10.5 (2026-11-05, epic-10 amendment 11): the consumable kit left
  // the join with the kit — no `kit` key is ever sent.
  it('sends no `kit` key (the kit retired)', async () => {
    await connectAndWelcome();
    expect(meta.joins[0]).not.toHaveProperty('kit');
  });

  it('forwards the persisted foghorn variant as `horn` (Story 4.5, amendment 52)', async () => {
    await connectAndWelcome();
    // ALWAYS sent (loadHornPref never returns undefined) and re-sanitized
    // server-side in onJoin, exactly like `cls`.
    expect(meta.joins[0]?.horn).toBe(DEFAULT_HORN_ID);
  });

  it('Story 10.13: a stored NON-DEFAULT horn (the class bay’s pick) rides the join as-is', async () => {
    const picked = HORN_IDS.find((id) => id !== DEFAULT_HORN_ID);
    expect(picked).toBeDefined();
    saveHornPref(picked as (typeof HORN_IDS)[number]);
    try {
      await connectAndWelcome();
      expect(meta.joins[0]?.horn).toBe(picked);
    } finally {
      localStorage.removeItem(HORN_PREF_KEY);
    }
  });

  it('rejects immediately when the socket closes during the welcome handshake', async () => {
    const pending = connect('tester');
    await meta.pooled();
    meta.push(QUEUE_EVENT.seat, { seat: SEAT });
    await vi.waitFor(() => {
      if (!room.has(MSG.welcome)) throw new Error('welcome handler not yet registered');
    });
    room.fireLeave(1006);
    await expect(pending).rejects.toThrow(/closed during the welcome handshake|connection closed/);
  });

  it('echoes the server ping nonce immediately (D1 RTT measurement)', async () => {
    await connectAndWelcome();
    // The ping handler is registered pre-welcome (alongside the frame handler).
    expect(room.has(MSG.ping)).toBe(true);
    room.fire(MSG.ping, { n: 7, t: 123456 });
    // Echoes back ONLY the nonce on the same channel — no server send time, no state.
    expect(room.sent).toEqual([{ type: MSG.ping, msg: { n: 7 } }]);
    room.fire(MSG.ping, { n: 8, t: 123556 });
    expect(room.sent[1]).toEqual({ type: MSG.ping, msg: { n: 8 } });
  });
});

/** A MatchMakeError-shaped error: an Error carrying a numeric `.code`. */
function codedError(code: number, message: string): Error {
  const e = new Error(message);
  (e as unknown as { code: number }).code = code;
  return e;
}

// The three status lines connectErrorStatus can paint, named by the input that
// selects each — so the tests pin which failure maps to which line, never the copy.
const VERSION_LINE = connectErrorStatus(codedError(525, 'onAuth failed'));
const SERVER_DOWN_LINE = connectErrorStatus(undefined);
const QUEUE_LINE = connectErrorStatus(new QueueError('queue closed'));

describe('connectErrorStatus', () => {
  it('maps the server pv-gate rejection (code 525) to the refresh line — even without version text', () => {
    // The SDK surfaces the ServerError(AUTH_FAILED) as MatchMakeError.code = 525;
    // the code alone is authoritative, regardless of the message wording. The
    // refresh line is PRESENT and distinct from the server-down hint.
    expect(VERSION_LINE.length).toBeGreaterThan(0);
    expect(VERSION_LINE).not.toBe(SERVER_DOWN_LINE);
    expect(VERSION_LINE).not.toBe(QUEUE_LINE);
  });

  it('falls back to the exact "version mismatch" phrase only for a codeless error', () => {
    expect(connectErrorStatus(new Error('version mismatch — please refresh'))).toBe(VERSION_LINE);
  });

  it('does NOT mislabel an unrelated codeless failure that merely contains "version"', () => {
    // A ws protocol error / proxy page can carry "version" without being a stale
    // bundle — the tightened phrase (exact "version mismatch") must not fire.
    expect(connectErrorStatus(new Error('websocket protocol version 13 unsupported'))).toBe(SERVER_DOWN_LINE);
  });

  it('does NOT treat a non-525 coded failure as a version rejection', () => {
    // A different MatchMakeError code is a different failure, even if its text
    // happens to say "version mismatch" — the code discriminates first.
    expect(connectErrorStatus(codedError(523, 'version mismatch'))).toBe(SERVER_DOWN_LINE);
  });

  it('keeps the generic server-down hint for other failures', () => {
    expect(SERVER_DOWN_LINE.length).toBeGreaterThan(0);
    expect(connectErrorStatus(new Error('timed out waiting for welcome'))).toBe(SERVER_DOWN_LINE);
  });
});

describe('loadHornPref — the persisted foghorn variant (Story 4.5, amendment 52)', () => {
  afterEach(() => localStorage.removeItem(HORN_PREF_KEY));

  it('FAILS OPEN to the default horn for an absent key (nothing picked yet)', () => {
    localStorage.removeItem(HORN_PREF_KEY);
    expect(loadHornPref()).toBe(DEFAULT_HORN_ID);
  });

  it('FAILS OPEN for a corrupt, empty, or unknown id — never silence, never a throw', () => {
    for (const junk of ['', '   ', 'not-a-horn', '42', '[]']) {
      localStorage.setItem(HORN_PREF_KEY, junk);
      expect(loadHornPref()).toBe(DEFAULT_HORN_ID);
    }
  });

  it('returns a valid stored id unchanged — every catalog id round-trips through saveHornPref', () => {
    for (const id of HORN_IDS) {
      saveHornPref(id);
      expect(loadHornPref()).toBe(id);
    }
  });

  it('saveHornPref survives storage that throws', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => saveHornPref(DEFAULT_HORN_ID)).not.toThrow();
    spy.mockRestore();
  });

  it('survives storage that throws (blocked / private-mode localStorage)', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(loadHornPref()).toBe(DEFAULT_HORN_ID);
    spy.mockRestore();
  });
});

describe('joinOptions — the seat payload (Story 10.4)', () => {
  it('defaults the Shift to DEFAULT_SHIFT and carries neither `gun` nor `colorPref`', () => {
    const opts = joinOptions('tester', SHIP_CLASS_IDS[0]);
    expect(opts.shift).toBe(DEFAULT_SHIFT);
    expect(opts).not.toHaveProperty('gun');
    expect(opts).not.toHaveProperty('colorPref');
  });

  it('carries every Shift id it is handed, verbatim', () => {
    for (const id of SHIFT_IDS) expect(joinOptions('tester', SHIP_CLASS_IDS[0], id).shift, id).toBe(id);
  });
});

// --- Story 6.7: THE RESUME TOKEN ---------------------------------------------
//
// A refresh used to lose the match outright, because `room.reconnectionToken`
// lives on the Room object and dies with the tab's JS heap. `sessionStorage` was
// used NOWHERE in `client/src` before this story.

describe('the resume token store (net/resumeToken.ts)', () => {
  it('round-trips a well-formed `roomId:token` through sessionStorage', () => {
    saveResumeToken('arena-1:abc');
    expect(sessionStorage.getItem(RESUME_TOKEN_KEY)).toBe('arena-1:abc');
    expect(loadResumeToken()).toBe('arena-1:abc');
    clearResumeToken();
    expect(loadResumeToken()).toBeNull();
    expect(sessionStorage.getItem(RESUME_TOKEN_KEY)).toBeNull();
  });

  it('reads a MALFORMED stored value as absent rather than handing it to the SDK', () => {
    // `Client.reconnect()` splits on ':' and THROWS on anything that is not
    // `roomId:token` (@colyseus/sdk 0.18.2 build/Client.mjs:131-134), so a corrupt key
    // must land on the home screen, never as an exception on the boot path.
    for (const junk of ['', 'no-colon', ':', 'roomonly:', ':tokenonly']) {
      sessionStorage.setItem(RESUME_TOKEN_KEY, junk);
      expect(loadResumeToken()).toBeNull();
    }
  });

  it('never persists something reconnect() would throw on', () => {
    saveResumeToken('no-colon');
    expect(sessionStorage.getItem(RESUME_TOKEN_KEY)).toBeNull();
  });
});

describe('connect — persisting the reconnection token (Story 6.7)', () => {
  it('persists the token so a page refresh has something to resume with', async () => {
    expect(sessionStorage.getItem(RESUME_TOKEN_KEY)).toBeNull();
    await connectAndWelcome();
    expect(loadResumeToken()).toBe('arena-1:tok-join');
  });

  it('RE-WRITES the token on every ack, not once at connect (ruling R9)', async () => {
    await connectAndWelcome();
    expect(loadResumeToken()).toBe('arena-1:tok-join');
    // An in-page resume ROTATES the token server-side: the SDK re-assigns
    // `room.reconnectionToken` on EVERY JOIN_ROOM ack, reconnects included. A
    // write-once client would carry the DEAD pre-resume token into the next
    // refresh and fast-fail deterministically on a session that was fully
    // entitled to resume — the half-resume double fault R9 names.
    room.reconnectionToken = 'arena-1:tok-rotated';
    room.fire(MSG.frame, { t: 1, tick: 1, ackSeq: 0, contacts: [], mines: [] });
    expect(loadResumeToken()).toBe('arena-1:tok-rotated');
  });

  it('the frame channel alone still refreshes it, with no resume signal fired at all', async () => {
    await connectAndWelcome();
    room.reconnectionToken = 'arena-1:tok-rotated';
    expect(loadResumeToken()).toBe('arena-1:tok-join'); // nothing has acked yet
    room.fire(MSG.frame, { t: 2, tick: 2, ackSeq: 0, contacts: [], mines: [] });
    expect(loadResumeToken()).toBe('arena-1:tok-rotated');
  });

  it('re-writes the ROTATED token ON THE RESUME ACK, not on the first frame after it', async () => {
    // THE WINDOW THIS CLOSES. Frames are one tick apart (50ms), so a
    // frame-driven write left `sessionStorage` holding the PRE-ROTATION token
    // for a whole tick after a successful in-page resume — and a second drop or
    // a refresh inside it fast-fails on a dead token, which is the half-resume
    // double fault R9 exists to prevent.
    //
    // Verified against @colyseus/sdk 0.18.2 `build/Room.mjs`: the JOIN_ROOM
    // handler calls `onReconnect.invoke()` (`:483`) and assigns the rotated
    // token on the NEXT LINE (`:485`), both synchronous. So the handler itself
    // must NOT read the token — a microtask scheduled out of it must.
    await connectAndWelcome();
    let insideHandler: string | null = null;
    room.onReconnect(() => void (insideHandler = loadResumeToken()));
    room.fireReconnect('arena-1:tok-rotated');
    expect(insideHandler).toBe('arena-1:tok-join'); // the OLD value, as the SDK dictates
    await flushMicrotasks();
    expect(loadResumeToken()).toBe('arena-1:tok-rotated');
    // ...and no frame was involved: the belt-and-braces path never ran.
    expect(room.sent.length).toBe(0);
  });

  it('clears the token when the welcome handshake fails — a half-open room is not resumable', async () => {
    const pending = connect('tester');
    await meta.pooled();
    meta.push(QUEUE_EVENT.seat, { seat: SEAT });
    await vi.waitFor(() => {
      if (!room.has(MSG.welcome)) throw new Error('welcome handler not yet registered');
    });
    expect(loadResumeToken()).toBe('arena-1:tok-join'); // the join ack persisted it
    room.fireError(500, 'boom');
    await expect(pending).rejects.toThrow();
    expect(loadResumeToken()).toBeNull();
  });
});

describe('resumeConnection — the refresh resume (Story 6.7)', () => {
  it('resolves NULL without touching the network when nothing is stored', async () => {
    expect(await resumeConnection()).toBeNull();
    expect(lastReconnectToken).toBeUndefined(); // no matchmake request at all
  });

  it('resolves NULL on a malformed stored token, without asking the SDK to throw', async () => {
    sessionStorage.setItem(RESUME_TOKEN_KEY, 'garbage');
    expect(await resumeConnection()).toBeNull();
    expect(lastReconnectToken).toBeUndefined();
  });

  it('reconnects on the stored token and CONSUMES the re-sent welcome', async () => {
    saveResumeToken('arena-1:stored');
    const pending = resumeConnection();
    await vi.waitFor(() => {
      if (!room.has(MSG.welcome)) throw new Error('welcome handler not yet registered');
    });
    room.fire(MSG.welcome, { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1, playerCap: 6 });
    const conn = await pending;
    expect(lastReconnectToken).toBe('arena-1:stored');
    // The welcome is consumed HERE, before any Game exists: `welcome.sessionId`
    // feeds createGameState, which is NOT idempotent, so it must never be fed
    // into a live Game.
    expect(conn?.welcome.sessionId).toBe('s');
    expect(conn?.room).toBe(room);
    // ...and the resumed room gets the SAME reconnect policy an ordinary join
    // does, or the next in-page drop would run on the SDK's own defaults.
    expect(conn?.room.reconnection.enabled).toBe(true);
    expect(conn?.room.reconnection.maxRetries).toBe(RECONNECT_MAX_RETRIES);
    // ...and the resume's own ack re-persisted the token it came back with.
    expect(loadResumeToken()).toBe('arena-1:tok-join');
  });

  it('goes STRAIGHT to the game server the seat named (Story 13.3)', async () => {
    saveResumeToken('arena-1:stored');
    saveResumeAddress('game-2.test:2567');
    const pending = resumeConnection();
    await vi.waitFor(() => {
      if (!room.has(MSG.welcome)) throw new Error('welcome handler not yet registered');
    });
    room.fire(MSG.welcome, { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1, playerCap: 6 });
    await pending;
    expect(lastReconnectToken).toBe('arena-1:stored');
    expect(clientEndpoints).toHaveLength(1);
    expect(new URL(clientEndpoints[0]).host).toBe('game-2.test:2567');
    // The address is kept for the next reload: only a failure or a leave clears it.
    expect(loadResumeAddress()).toBe('game-2.test:2567');
  });

  it('never builds a Client on a stored address that is not a bare host', async () => {
    saveResumeToken('arena-1:stored');
    sessionStorage.setItem(RESUME_ADDRESS_KEY, 'https://evil.test/x?y');
    const pending = resumeConnection();
    await vi.waitFor(() => {
      if (!room.has(MSG.welcome)) throw new Error('welcome handler not yet registered');
    });
    room.fire(MSG.welcome, { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1, playerCap: 6 });
    await pending;
    expect(clientEndpoints[0]).not.toContain('evil.test');
  });

  it('a failed resume forgets the address with the token', async () => {
    saveResumeToken('arena-1:expired');
    saveResumeAddress('game-2.test:2567');
    reconnectRejection = new Error('reconnection token invalid or expired');
    await expect(resumeConnection()).rejects.toThrow();
    expect(loadResumeAddress()).toBeNull();
  });

  it('CLEARS a stale token and rejects, so the next reload cannot loop on it', async () => {
    saveResumeToken('arena-1:expired');
    reconnectRejection = new Error('reconnection token invalid or expired');
    await expect(resumeConnection()).rejects.toThrow(/invalid or expired/);
    expect(loadResumeToken()).toBeNull();
  });

  it('CLEARS the token when the resumed room never sends a welcome', async () => {
    saveResumeToken('arena-1:stored');
    const pending = resumeConnection();
    await vi.waitFor(() => {
      if (!room.has(MSG.welcome)) throw new Error('welcome handler not yet registered');
    });
    room.fireLeave(1006);
    await expect(pending).rejects.toThrow();
    expect(loadResumeToken()).toBeNull();
  });

  it('captures a `results` that lands BEFORE the welcome — the resume ordering', async () => {
    // Core awaits the reconnection deferred's resolve before calling
    // `onReconnect`, so ArenaRoom's `lastResults` re-send goes out FIRST and the
    // welcome second. `results` is a ONE-SHOT with no next tick to say it again,
    // so a resume into the results window would otherwise never open the final
    // table at all. bindRoom replays whatever this holder caught.
    saveResumeToken('arena-1:stored');
    const pending = resumeConnection();
    await vi.waitFor(() => {
      if (!room.has(MSG.results)) throw new Error('results handler not yet registered');
    });
    room.fire(MSG.results, { rows: [], winnerId: 'w' });
    room.fire(MSG.welcome, { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1, playerCap: 6 });
    const conn = await pending;
    expect(conn?.early.results).toEqual({ rows: [], winnerId: 'w' });
    expect(conn?.early.bound).toBe(false); // bindRoom has not attached yet
  });

  it('a failed resume paints a non-empty info-tone line for the home status, never a dead screen', () => {
    const line = resumeFailedStatus();
    expect(line.text.length).toBeGreaterThan(0);
    expect(line.tone).toBe('info'); // an expired grace is ordinary, not a refusal
  });
});
