// Story 0.2: the 0.17 SDK's same-Room auto-reconnect is now ENABLED — an
// abnormal close fires onDrop and retries the same room with the reconnection
// token while the server holds the ship through its grace window. Boarding
// sets reconnection.enabled + a maxRetries sized to span that window.
//
// THE GAME NO LONGER QUEUES (Story 13.5): the site waits for the seat and the
// game boards it (`arenaFromSeat`). The queue's own wait is the site's, tested
// with it; the join options are `net/joinOptions.ts`'s, re-exported here.
import { CloseCode } from '@colyseus/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONFIG,
  DEFAULT_HORN_ID,
  HORN_IDS,
  MAP_STOCK_TIMING,
  DEFAULT_SHIFT,
  SHIFT_IDS,
  SHIP_CLASS_IDS,
  MSG,
  PROTOCOL_VERSION,
  FrameEncoder,
  type FrameMsg,
} from '@salvo/shared';

/** The smallest frame the server sends, at `tick`. */
const frame = (tick: number): FrameMsg => ({ t: tick * 50, tick, ackSeq: 0, contacts: [], events: [], mines: [] });

interface FakeRoom {
  connection: { isOpen: boolean; close: (code: number) => void };
  closedWith: number[];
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
  send: (type: string, msg?: unknown) => void;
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
    connection: {
      isOpen: true,
      close: (code) => {
        self.connection.isOpen = false;
        self.closedWith.push(code);
      },
    },
    closedWith: [],
    // The SDK's shipping defaults — boarding is expected to (re)assert these on
    // the ARENA room.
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

// `room` is the arena the seat is consumed into.
let room: FakeRoom = fakeRoom();
let lastReservation: unknown;
/** Every endpoint a `Client` was built on, in order (Story 13.3: the seat and
 *  resume clients are built on the game server's own address). */
let clientEndpoints: string[] = [];
// Story 6.7: the resume door.
let lastReconnectToken: string | undefined;
let reconnectRejection: Error | null = null;

vi.mock('@colyseus/sdk', async (original) => ({
  CloseCode: (await original<typeof import('@colyseus/sdk')>()).CloseCode,
  Client: class {
    constructor(endpoint: string) {
      clientEndpoints.push(endpoint);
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

// The map builds, one entry per build asked for, finished by the test.
interface FakeBuild {
  seed: number;
  finish: (map: unknown) => void;
  fail: (err: Error) => void;
  cancelled: boolean;
}
let builds: FakeBuild[] = [];
/** The map a build finishes with by itself; null: the test finishes it. */
let readyMap: ((seed: number) => unknown) | null = null;
const mapOf = (seed: number): unknown => ({ seed, radius: 1 });

vi.mock('../net/mapBuild', () => ({
  startMapBuild: (seed: number) => {
    const b: FakeBuild = { seed, finish: () => undefined, fail: () => undefined, cancelled: false };
    const map = new Promise((resolve, reject) => {
      b.finish = resolve;
      b.fail = reject;
    });
    if (readyMap !== null) b.finish(readyMap(seed));
    builds.push(b);
    return { seed, map, cancel: () => void (b.cancelled = true) };
  },
}));

import { MatchDisbanded } from '../net/boarding';
import { gameBuilt } from '../net/loaded';
import {
  arenaFromSeat,
  joinOptions,
  resumeConnection,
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
import { HORN_KEY } from '../net/joinOptions';

// Reset the fake room and captured values before EVERY test.
beforeEach(() => {
  room = fakeRoom();
  lastReservation = undefined;
  lastReconnectToken = undefined;
  reconnectRejection = null;
  clientEndpoints = [];
  builds = [];
  readyMap = mapOf;
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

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

const WELCOME = { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1 };

/** Wait until the arena room is waiting on its welcome. */
async function boarding(): Promise<void> {
  await vi.waitFor(() => {
    if (!room.has(MSG.welcome)) throw new Error('welcome handler not yet registered');
  });
}


/** Board the seat and fire the ARENA welcome it awaits. */
async function connectAndWelcome(): Promise<Connection> {
  const pending = arenaFromSeat(SEAT);
  await boarding();
  room.fire(MSG.welcome, WELCOME);
  return pending;
}

/** Let a `queueMicrotask` continuation run. It is queued BEFORE this resolver,
 *  so awaiting this is deterministic rather than a race. */
function flushMicrotasks(): Promise<void> {
  return new Promise<void>((resolve) => queueMicrotask(resolve));
}

describe('arenaFromSeat — boarding the seat the site was handed (Story 13.3; Story 13.5)', () => {
  it('consumes the seat VERBATIM and describes the ARENA room', async () => {
    const conn = await connectAndWelcome();
    expect(lastReservation).toEqual(SEAT);
    expect(conn.room).toBe(room);
  });

  it('consumes the seat on a Client built for the game server the seat names, and remembers it', async () => {
    await connectAndWelcome();
    expect(clientEndpoints).toHaveLength(1);
    expect(new URL(clientEndpoints[0]).host).toBe(SEAT.publicAddress);
    expect(loadResumeAddress()).toBe(SEAT.publicAddress);
  });

  it('does NOT resolve until the ARENA welcome lands', async () => {
    let settled = false;
    const pending = arenaFromSeat(SEAT).then(
      () => void (settled = true),
      () => void (settled = true),
    );
    await boarding();
    expect(settled).toBe(false);
    room.fire(MSG.welcome, WELCOME);
    await pending;
    expect(settled).toBe(true);
  });

  it('enables SDK auto-reconnection with a grace-spanning retry budget once the game is built (story 0.2)', async () => {
    const conn = await connectAndWelcome();
    expect(conn.room.reconnection.enabled).toBe(false); // a drop before that must end the wait
    gameBuilt(conn.room);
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

  it('rejects immediately when the socket closes during the welcome handshake', async () => {
    const pending = arenaFromSeat(SEAT);
    await boarding();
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

describe('the loading stage: the map is built while the server gets its own', () => {
  const settled = async (p: Promise<unknown>): Promise<boolean> => {
    let done = false;
    p.then(() => (done = true), () => (done = true));
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    return done;
  };

  it('starts on `loading` and uses that map when the welcome names the same seed', async () => {
    const pending = arenaFromSeat(SEAT);
    await boarding();
    room.fire(MSG.loading, { mapSeed: WELCOME.mapSeed });
    expect(builds.map((b) => b.seed)).toEqual([WELCOME.mapSeed]);
    room.fire(MSG.welcome, WELCOME);
    expect((await pending).map).toEqual(mapOf(WELCOME.mapSeed));
    expect(builds).toHaveLength(1);
  });

  it('a welcome naming another seed throws the early map away and builds that one', async () => {
    const pending = arenaFromSeat(SEAT);
    await boarding();
    room.fire(MSG.loading, { mapSeed: 99 });
    room.fire(MSG.welcome, WELCOME);
    expect((await pending).map).toEqual(mapOf(WELCOME.mapSeed));
    expect(builds.map((b) => b.seed)).toEqual([99, WELCOME.mapSeed]);
    expect(builds[0].cancelled).toBe(true);
  });

  it('with no `loading` it builds from the welcome, and waits for the map', async () => {
    readyMap = null;
    const pending = arenaFromSeat(SEAT);
    await boarding();
    expect(builds).toEqual([]);
    room.fire(MSG.welcome, WELCOME);
    expect(await settled(pending)).toBe(false);
    expect(builds.map((b) => b.seed)).toEqual([WELCOME.mapSeed]);
    builds[0].finish(mapOf(1));
    expect((await pending).map).toEqual(mapOf(1));
  });

  it('a map that cannot be built fails the connection and leaves the room', async () => {
    readyMap = null;
    const pending = arenaFromSeat(SEAT);
    await boarding();
    room.fire(MSG.loading, { mapSeed: 1 });
    builds[0].fail(new Error('no valid map')); // before anybody waits for it
    room.fire(MSG.welcome, WELCOME);
    await expect(pending).rejects.toThrow('no valid map');
    expect(room.left).toBe(1);
  });

  // The server closes a room that got no map in `giveUpMs`; its verdict must
  // arrive before the browser's own patience runs out, seed known or not.
  it.each([true, false])('waits past the server\'s own limit for the welcome (loading sent: %s), then gives up', async (seedKnown) => {
    vi.useFakeTimers();
    try {
      const pending = arenaFromSeat(SEAT);
      const outcome = settled(pending);
      await outcome;
      if (seedKnown) room.fire(MSG.loading, { mapSeed: 1 });
      await vi.advanceTimersByTimeAsync(MAP_STOCK_TIMING.giveUpMs + 1_000);
      expect(await settled(pending)).toBe(false);
      await vi.advanceTimersByTimeAsync(MAP_STOCK_TIMING.giveUpMs);
      await expect(pending).rejects.toThrow();
      expect(room.left).toBe(1);
      expect(builds.every((b) => b.cancelled)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['for the welcome', false],
    ['for the map', true],
  ])('a close while waiting %s rejects at once and stops the build', async (_what, welcomed) => {
    readyMap = null;
    const pending = arenaFromSeat(SEAT);
    await boarding();
    room.fire(MSG.loading, { mapSeed: 1 });
    if (welcomed) room.fire(MSG.welcome, WELCOME);
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    room.fireLeave(1006);
    await expect(pending).rejects.toThrow('1006');
    expect(builds[0].cancelled).toBe(true);
    expect(loadResumeToken()).toBeNull();
  });

  it('giving up on it rejects, stops the build and leaves the room; a late seed builds nothing', async () => {
    readyMap = null;
    const ctl = new AbortController();
    const pending = arenaFromSeat(SEAT, ctl.signal);
    await boarding();
    room.fire(MSG.loading, { mapSeed: 1 });
    ctl.abort();
    await expect(pending).rejects.toThrow();
    expect(builds[0].cancelled).toBe(true);
    expect(room.left).toBe(1);
    room.fire(MSG.loading, { mapSeed: 2 });
    expect(builds).toHaveLength(1);
  });

  it('a match disbanded while loading is told apart from a failure', async () => {
    const pending = arenaFromSeat(SEAT);
    await boarding();
    room.fire(MSG.requeue, { reason: 'cohortLost' });
    room.fireLeave(4000);
    await expect(pending).rejects.toBeInstanceOf(MatchDisbanded);
  });

  it('answers pings and still reports the end of the room while nothing is bound yet', async () => {
    const conn = await connectAndWelcome();
    room.fire(MSG.ping, { n: 3, t: 1 });
    expect(room.sent).toEqual([{ type: MSG.ping, msg: { n: 3 } }]);
    room.fireLeave(1006);
    await expect(conn.over).rejects.toThrow('1006');
  });
});

describe('gameBuilt — telling the server this captain has loaded', () => {
  const loadedSent = (): number => room.sent.filter((m) => m.type === MSG.loaded).length;

  it('says it once, and again after an in-page reconnect, once the join is acknowledged', async () => {
    const conn = await connectAndWelcome();
    expect(loadedSent()).toBe(0);
    gameBuilt(conn.room);
    expect(loadedSent()).toBe(1);
    room.fire(MSG.welcome, WELCOME); // a repeated welcome is not a reconnect
    room.onReconnect(() => expect(loadedSent()).toBe(1)); // not from inside the SDK's handler
    room.fireReconnect('arena-1:tok-rotated');
    await flushMicrotasks();
    expect(loadedSent()).toBe(2);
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

  it('rides the current PROTOCOL_VERSION as `pv`, and sends no retired `kit` key', () => {
    const opts = joinOptions('tester');
    expect(opts.pv).toBe(PROTOCOL_VERSION);
    expect(opts).not.toHaveProperty('kit');
  });

  it('forwards the persisted foghorn variant as `horn` — the default when none, or junk, is stored', () => {
    try {
      expect(joinOptions('tester').horn).toBe(DEFAULT_HORN_ID);
      for (const id of HORN_IDS) {
        localStorage.setItem(HORN_KEY, id);
        expect(joinOptions('tester').horn).toBe(id);
      }
      for (const junk of ['', 'not-a-horn', '[]']) {
        localStorage.setItem(HORN_KEY, junk);
        expect(joinOptions('tester').horn).toBe(DEFAULT_HORN_ID);
      }
    } finally {
      localStorage.removeItem(HORN_KEY);
    }
  });
});

describe('the frame channel', () => {
  it('decodes frames that land before a handler is bound, and keeps its decoder across an in-page reconnect', async () => {
    const encoder = new FrameEncoder();
    const mines = [{ id: 'm1', x: 1.5, y: 2.5, own: true, by: 's' }];
    const pending = arenaFromSeat(SEAT);
    await boarding();
    room.fire(MSG.frame, encoder.encode({ ...frame(1), mines })); // before the welcome
    room.fire(MSG.welcome, WELCOME);
    const conn = await pending;
    expect(conn.early.messages).toEqual([{ frame: { ...frame(1), mines } }]); // kept for the game
    const got: FrameMsg[] = [];
    conn.sink.handler = (f) => void got.push(f);

    room.fire(MSG.frame, encoder.encode({ ...frame(2), mines })); // the mine is not resent
    encoder.reset();
    room.fireReconnect('arena-1:tok-rotated');
    room.fire(MSG.frame, encoder.encode(frame(3)));
    expect(got).toEqual([{ ...frame(2), mines }, frame(3)]);
  });

  it('a frame that will not decode drops the socket once, for the reconnect that brings a keyframe', async () => {
    const encoder = new FrameEncoder();
    const pending = arenaFromSeat(SEAT);
    await boarding();
    room.fire(MSG.welcome, WELCOME);
    const conn = await pending;
    const got: FrameMsg[] = [];
    conn.sink.handler = (f) => void got.push(f);

    encoder.encode(frame(1)); // never arrives
    expect(() => room.fire(MSG.frame, encoder.encode(frame(2)))).toThrow(Error);
    expect(() => room.fire(MSG.frame, encoder.encode(frame(3)))).toThrow(Error);
    expect(room.closedWith).toEqual([CloseCode.MAY_TRY_RECONNECT]);

    encoder.reset();
    room.fire(MSG.frame, encoder.encode(frame(4)));
    expect(got).toEqual([frame(4)]);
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

describe('boarding — persisting the reconnection token (Story 6.7)', () => {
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
    room.fire(MSG.frame, new FrameEncoder().encode(frame(1)));
    expect(loadResumeToken()).toBe('arena-1:tok-rotated');
  });

  it('the frame channel alone still refreshes it, with no resume signal fired at all', async () => {
    await connectAndWelcome();
    room.reconnectionToken = 'arena-1:tok-rotated';
    expect(loadResumeToken()).toBe('arena-1:tok-join'); // nothing has acked yet
    room.fire(MSG.frame, new FrameEncoder().encode(frame(2)));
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
    const pending = arenaFromSeat(SEAT);
    await boarding();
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
    room.fire(MSG.welcome, { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1 });
    const conn = await pending;
    expect(lastReconnectToken).toBe('arena-1:stored');
    // The welcome is consumed HERE, before any Game exists: `welcome.sessionId`
    // feeds createGameState, which is NOT idempotent, so it must never be fed
    // into a live Game.
    expect(conn?.welcome.sessionId).toBe('s');
    expect(conn?.room).toBe(room);
    // ...and the resumed room gets the SAME reconnect policy an ordinary join
    // does, or the next in-page drop would run on the SDK's own defaults.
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
    room.fire(MSG.welcome, { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1 });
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
    room.fire(MSG.welcome, { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1 });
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
    room.fire(MSG.welcome, { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1 });
    const conn = await pending;
    expect(conn?.early.messages).toEqual([{ results: { rows: [], winnerId: 'w' } }]);
    expect(conn?.early.bound).toBe(false); // bindRoom has not attached yet
  });

});
