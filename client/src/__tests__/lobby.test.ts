// PRIVATE LOBBIES — the net layer (cycle 167; the Meta API since Story 13.3).
// A scripted Meta API (a fake `fetch`: the lobby's POST routes and its pushed
// stream) and a stubbed SDK drive net/lobby.ts through: CREATE, JOIN by code,
// every refusal (the Meta API's three, and a malformed code that never leaves
// the client), the pushed state → `LobbyView` fold, the senders, LEAVE, a lobby
// that ends under the captain, and the seat → arena hand-off through the queue
// path's own stage 2.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONFIG,
  TICKET_HEADER,
  DEFAULT_SHIFT,
  FORM_FAILED_ERROR,
  LOBBY_EVENT,
  LOBBY_REFUSAL,
  MSG,
  PROTOCOL_VERSION,
  SHIFT_IDS,
  SHIP_CLASS_IDS,
  encodeSseEvent,
  protocolVersionError,
} from '@salvo/shared';

/** Any real hull — the lobby forwards `cls` verbatim. */
const CLS = SHIP_CLASS_IDS[0];
/** A Shift that is not the default — so a forwarded pick is observable. */
const OTHER_SHIFT = SHIFT_IDS.find((id) => id !== DEFAULT_SHIFT)!;
/** A well-formed join code at whatever length CONFIG rules. */
const CODE = 'Q'.repeat(CONFIG.lobby.codeLength);

interface FakeRoom {
  sessionId: string;
  reconnection: { enabled: boolean; maxRetries: number };
  reconnectionToken: string;
  onStateChange: (cb: (s: unknown) => void) => void;
  onMessage: (type: string, cb: (m: unknown) => void) => void;
  onReconnect: (cb: () => void) => void;
  onError: (cb: (code: number, message?: string) => void) => void;
  onLeave: (cb: (code: number) => void) => void;
  leave: () => Promise<void>;
  send: (type: string, msg: unknown) => void;
  fire: (type: string, msg: unknown) => void;
  has: (type: string) => boolean;
}

function fakeRoom(sessionId: string): FakeRoom {
  const handlers = new Map<string, (m: unknown) => void>();
  return {
    sessionId,
    reconnection: { enabled: false, maxRetries: 0 },
    reconnectionToken: 'r:tok',
    onStateChange: () => undefined,
    onMessage: (type, cb) => void handlers.set(type, cb),
    onReconnect: () => undefined,
    onError: () => undefined,
    onLeave: () => undefined,
    leave: () => Promise.resolve(),
    send: () => undefined,
    fire: (type, msg) => handlers.get(type)?.(msg),
    has: (type) => handlers.has(type),
  };
}

let arenaRoom = fakeRoom('arena-session');
let consumed: unknown = null;
/** Every endpoint a `Client` was built on, and every other way in it was asked for. */
let clientEndpoints: string[] = [];
let otherDoors: string[] = [];

vi.mock('@colyseus/sdk', () => ({
  Client: class {
    constructor(endpoint: string) {
      clientEndpoints.push(endpoint);
    }
    create(name: string): Promise<FakeRoom> {
      otherDoors.push(`create:${name}`);
      return Promise.resolve(arenaRoom);
    }
    joinById(id: string): Promise<FakeRoom> {
      otherDoors.push(`joinById:${id}`);
      return Promise.resolve(arenaRoom);
    }
    consumeSeatReservation(res: unknown): Promise<FakeRoom> {
      consumed = res;
      return Promise.resolve(arenaRoom);
    }
  },
}));

import {
  clampSeedText,
  createLobby,
  isWellFormedCode,
  joinLobby,
  leaveLobby,
  lobbyActive,
  lobbyView,
  makeDeadlineAnchor,
  normalizeCode,
  sendBotFill,
  sendReady,
  sendSeed,
  sendStart,
  type LobbyHooks,
  type LobbyView,
} from '../net/lobby.js';
import { connectErrorStatus, QueueError } from '../net/connection.js';
import { META_STREAM } from '../net/metaStream.js';
import { loadResumeAddress } from '../net/resumeToken.js';

/** The home status lines a failure maps to, read off the ONE mapper rather than
 *  typed: which BRANCH a failure lands on is the contract, the wording is Eric's
 *  (Story 9.14, ruling R3). */
const VERSION_GATE = connectErrorStatus({ code: 525 });
const QUEUE_CLOSED = connectErrorStatus(new QueueError('closed'));
const CONNECTION_FAILED = connectErrorStatus(new Error('unreachable'));

function hooks(): LobbyHooks & { views: LobbyView[]; calls: string[] } {
  const views: LobbyView[] = [];
  const calls: string[] = [];
  return {
    views,
    calls,
    onLobby: (v) => void views.push(v),
    onSeat: () => void calls.push('seat'),
    onError: (r) => void calls.push(`error:${r}`),
    onLeft: () => void calls.push('left'),
  };
}

const TICKET = 'ticket-0123456789abcdef';

const STATE = {
  code: CODE,
  you: 'me',
  hostId: 'me',
  seedText: '',
  botFill: false,
  countdownEndT: 0,
  forced: false,
  phase: 'open',
  players: [
    { id: 'me', name: 'NEMO', ready: false, slot: 0 },
    { id: 'b', name: 'AHAB', ready: true, slot: 1 },
  ],
};

/** The seat the lobby pushes: Colyseus's own seat fields, naming the game
 *  server that issued it. */
const SEAT = { name: 'arena', sessionId: 'arena-session', roomId: 'arena-1', processId: 'gs2', publicAddress: 'game-2.test:2567' };

/** One open `GET /lobby/stream`, as the test drives it. */
interface FakeLobbyStream {
  ticket: string | null;
  open: boolean;
  /** True when the CLIENT let it go (abort). */
  aborted: boolean;
  push(event: string, data: unknown): void;
  /** The Meta API's side ending the stream with no outcome — a drop. */
  end(): void;
}

interface Posted {
  path: string;
  body: Record<string, unknown>;
  keepalive: boolean;
}

/** The Meta API's lobby routes, scripted. */
interface FakeMeta {
  /** Every POST, in the order it arrived. */
  posts: Posted[];
  streams: FakeLobbyStream[];
  /** What `POST /lobby/create` and `/lobby/join` answer. */
  enterAnswer: { status: number; payload: unknown };
  /** When set, no request reaches the Meta API at all. */
  unreachable: boolean;
  /** The status a new stream answers with (200 opens one). */
  streamStatus: number;
  /** When set, POSTed controls are held back until `release()`. */
  holdControls: boolean;
  release(): void;
  /** The stream the captain is aboard on, once it is open. */
  aboard(): Promise<FakeLobbyStream>;
  to(path: string): Posted[];
}

function jsonAnswer(status: number, payload: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } }));
}

function openFakeStream(fake: FakeMeta, ticket: string | null, signal: AbortSignal | null | undefined): Promise<Response> {
  if (fake.streamStatus !== 200) return jsonAnswer(fake.streamStatus, { error: 'x', kind: 'gone' });
  let ctl: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      ctl = c;
    },
  });
  const encoder = new TextEncoder();
  const stream: FakeLobbyStream = {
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

const ENTER = new Set(['/lobby/create', '/lobby/join']);

/** Stand in for the Meta API's lobby routes (and install it as `fetch`). */
function fakeMeta(): FakeMeta {
  const held: Array<() => void> = [];
  const fake: FakeMeta = {
    posts: [],
    streams: [],
    enterAnswer: { status: 200, payload: { ticket: TICKET, you: 'me' } },
    unreachable: false,
    streamStatus: 200,
    holdControls: false,
    release: () => held.splice(0).forEach((go) => go()),
    aboard: () =>
      vi.waitFor(() => {
        const newest = fake.streams.at(-1);
        if (newest === undefined || !newest.open) throw new Error('no lobby stream is open yet');
        return newest;
      }),
    to: (path) => fake.posts.filter((p) => p.path === path),
  };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (fake.unreachable) throw new TypeError('Failed to fetch');
    const { pathname, search } = new URL(url);
    // The ticket rides its header; a stream URL carrying anything is no ticket at all.
    const ticket = search === '' ? new Headers(init?.headers).get(TICKET_HEADER) : null;
    if (pathname === '/lobby/stream') return openFakeStream(fake, ticket, init?.signal);
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    if (ENTER.has(pathname)) {
      fake.posts.push({ path: pathname, body, keepalive: init?.keepalive === true });
      return jsonAnswer(fake.enterAnswer.status, fake.enterAnswer.payload);
    }
    if (fake.holdControls && pathname !== '/lobby/leave') await new Promise<void>((go) => held.push(go));
    fake.posts.push({ path: pathname, body, keepalive: init?.keepalive === true });
    return jsonAnswer(200, pathname === '/lobby/leave' ? { left: true } : { applied: true });
  });
  return fake;
}

let meta: FakeMeta = fakeMeta();

beforeEach(() => {
  meta = fakeMeta();
  arenaRoom = fakeRoom('arena-session');
  consumed = null;
  clientEndpoints = [];
  otherDoors = [];
  sessionStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  leaveLobby();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A created lobby with its stream open. */
async function aboard(h = hooks(), deploy = {}) {
  const pending = createLobby(deploy, h);
  const stream = await meta.aboard();
  return { h, pending, stream };
}

describe('pure helpers', () => {
  it('normalizes a code: uppercase, A–Z only', () => {
    expect(normalizeCode('k7x-q2m')).toBe('KXQM');
    expect(isWellFormedCode('QWERT1')).toBe(false);
  });

  it('clamps the seed text: trimmed, at most CONFIG.lobby.seedTextMax', () => {
    expect(clampSeedText('  bananas  ')).toBe('bananas');
    expect(clampSeedText('x'.repeat(50))).toHaveLength(CONFIG.lobby.seedTextMax);
  });

  it('anchors STARTS IN at arrival — a skewed clock is clamped to the full countdownMs', () => {
    let now = 5_000;
    const anchor = makeDeadlineAnchor(() => now);
    expect(anchor(0)).toBeNull();
    // A server instant wildly off this client's clock still counts the full countdown.
    expect(anchor(99_999_999)).toBe(5_000 + CONFIG.lobby.countdownMs);
    now = 8_000;
    expect(anchor(99_999_999)).toBe(5_000 + CONFIG.lobby.countdownMs); // same arm, same deadline
    expect(anchor(0)).toBeNull(); // cancelled
    expect(anchor(99_999_999)).toBe(8_000 + CONFIG.lobby.countdownMs); // re-armed fresh
  });

  // Review (Codex): a late joiner deep into a forced countdown saw the full count.
  it('a late joiner sees the true remainder, clamped to [0, countdownMs]', () => {
    const now = 50_000;
    expect(makeDeadlineAnchor(() => now)(now + CONFIG.lobby.countdownMs / 2)).toBe(now + CONFIG.lobby.countdownMs / 2); // half out, not the full count
    expect(makeDeadlineAnchor(() => now)(now + 10 * CONFIG.lobby.countdownMs)).toBe(now + CONFIG.lobby.countdownMs);
    expect(makeDeadlineAnchor(() => now)(now - 3_000)).toBe(now); // past: 0:00 until the patch clears it
  });

  it('on the real clock, endT = Date.now() + 1000 anchors ~1 s out', () => {
    const anchor = makeDeadlineAnchor();
    const at = anchor(Date.now() + 1_000) as number;
    expect(at - Date.now()).toBeLessThanOrEqual(1_000);
    expect(at - Date.now()).toBeGreaterThan(500);
  });

  it('folds a pushed state into a view, roster in join order', () => {
    const v = lobbyView(STATE, null);
    expect(v).toEqual({
      code: CODE,
      hostId: 'me',
      mySessionId: 'me',
      seedText: '',
      botFill: false,
      countdownEndT: 0,
      deadlineAt: null,
      forced: false,
      players: [
        { id: 'me', name: 'NEMO', ready: false, slot: 0 },
        { id: 'b', name: 'AHAB', ready: true, slot: 1 },
      ],
      phase: 'open',
    });
  });

  it("folds each captain's sticky server slot (Eric R2), index order when absent", () => {
    const players = [
      { id: 'me', name: 'NEMO', ready: false, slot: 4 },
      { id: 'b', name: 'AHAB', ready: true, slot: 0 },
    ];
    expect(lobbyView({ ...STATE, players }, null).players.map((p) => p.slot)).toEqual([4, 0]);
    const bare = STATE.players.map(({ id, name, ready }) => ({ id, name, ready }));
    expect(lobbyView({ ...STATE, players: bare }, null).players.map((p) => p.slot)).toEqual([0, 1]);
  });

  it('a state missing fields folds to an empty open lobby rather than throwing', () => {
    const v = lobbyView({}, null);
    expect(v.players).toEqual([]);
    expect(v.phase).toBe('open');
    expect(v.countdownEndT).toBe(0);
  });
});

describe('CREATE', () => {
  it("asks the Meta API with the queue door's join options, then follows its stream", async () => {
    const { h, pending, stream } = await aboard(hooks(), { name: 'NEMO', cls: CLS, shift: OTHER_SHIFT });
    expect(meta.posts).toHaveLength(1);
    expect(meta.posts[0].path).toBe('/lobby/create');
    expect(meta.posts[0].body).toMatchObject({ pv: PROTOCOL_VERSION, name: 'NEMO', cls: CLS, shift: OTHER_SHIFT });
    expect(meta.posts[0].body).not.toHaveProperty('gun');
    expect(meta.posts[0].body).not.toHaveProperty('kit'); // Story 10.5: the kit left the join
    expect(stream.ticket).toBe(TICKET);
    stream.push(LOBBY_EVENT.state, STATE);
    await vi.waitFor(() => expect(h.views).toHaveLength(1));
    expect(h.views[0]).toMatchObject({ code: CODE, mySessionId: 'me', hostId: 'me', phase: 'open', deadlineAt: null });
    expect(h.views[0].players.map((p) => p.name)).toEqual(['NEMO', 'AHAB']);
    expect(lobbyActive()).toBe(true);
    leaveLobby();
    expect(await pending).toBeNull();
    expect(h.calls).toEqual(['left']);
    // No game server was asked for anything: the lobby is the Meta API's.
    expect(clientEndpoints).toEqual([]);
  });

  it('every pushed state is a fresh view; a countdown is anchored on this client’s clock', async () => {
    const { h, stream } = await aboard();
    stream.push(LOBBY_EVENT.state, STATE);
    const endT = Date.now() + CONFIG.lobby.countdownMs;
    stream.push(LOBBY_EVENT.state, { ...STATE, countdownEndT: endT, forced: true });
    await vi.waitFor(() => expect(h.views).toHaveLength(2));
    expect(h.views[1].forced).toBe(true);
    expect(h.views[1].countdownEndT).toBe(endT);
    expect(h.views[1].deadlineAt).toBeGreaterThan(Date.now());
    stream.push(LOBBY_EVENT.state, STATE);
    await vi.waitFor(() => expect(h.views).toHaveLength(3));
    expect(h.views[2].deadlineAt).toBeNull();
  });

  it('a refused create (version gate) reports the queue door copy and settles null', async () => {
    meta.enterAnswer = { status: 409, payload: { kind: 'version', error: protocolVersionError(1) } };
    const h = hooks();
    expect(await createLobby({}, h)).toBeNull();
    expect(h.calls).toEqual([`error:${VERSION_GATE}`]);
    expect(meta.streams).toHaveLength(0);
  });

  it('a Meta API that cannot be reached is a connection failure', async () => {
    meta.unreachable = true;
    const h = hooks();
    expect(await createLobby({}, h)).toBeNull();
    expect(h.calls).toEqual([`error:${CONNECTION_FAILED}`]);
  });

  it('an answer with no ticket is a connection failure, and no stream is opened', async () => {
    meta.enterAnswer = { status: 200, payload: { ticket: 'short' } };
    const h = hooks();
    expect(await createLobby({}, h)).toBeNull();
    expect(h.calls).toEqual([`error:${CONNECTION_FAILED}`]);
    expect(meta.streams).toHaveLength(0);
  });

  it('the seat hands off to the arena through the queue path stage 2, on the game server the seat names', async () => {
    const { h, pending, stream } = await aboard(hooks(), { name: 'NEMO' });
    stream.push(LOBBY_EVENT.state, { ...STATE, phase: 'started' });
    stream.push(LOBBY_EVENT.seat, { seat: SEAT });
    await vi.waitFor(() => expect(arenaRoom.has(MSG.welcome)).toBe(true));
    expect(consumed).toEqual(SEAT);
    expect(clientEndpoints).toEqual([`ws://${SEAT.publicAddress}`]);
    expect(otherDoors).toEqual([]);
    expect(loadResumeAddress()).toBe(SEAT.publicAddress); // a reload goes back to that server
    expect(arenaRoom.reconnection.enabled).toBe(true); // outfitted like any arena
    arenaRoom.fire(MSG.welcome, { sessionId: 's', mapSeed: 1, fogSeed: 1, mapRadius: 1, playerCap: 20 });
    const conn = await pending;
    expect(conn?.room).toBe(arenaRoom);
    expect(h.calls).toEqual(['seat']);
    expect(lobbyActive()).toBe(false);
    expect(meta.to('/lobby/leave')).toHaveLength(0); // a seated captain did not leave
  });

  it.each([
    ['the match could not form', LOBBY_EVENT.failed, { error: FORM_FAILED_ERROR }],
    ['the lobby let the captain go', LOBBY_EVENT.gone, {}],
    ['the seat cannot be read', LOBBY_EVENT.seat, { seat: { ...SEAT, publicAddress: 'https://evil.test/x?y' } }],
  ] as const)('when %s it is the queue door copy, never silent', async (_why, event, data) => {
    const { h, pending, stream } = await aboard();
    stream.push(event, data);
    expect(await pending).toBeNull();
    expect(h.calls).toEqual([`error:${QUEUE_CLOSED}`]);
    expect(lobbyActive()).toBe(false);
    expect(clientEndpoints).toEqual([]);
  });

  it('a stream the Meta API no longer knows ends the lobby the same way', async () => {
    meta.streamStatus = 404;
    const h = hooks();
    expect(await createLobby({}, h)).toBeNull();
    expect(h.calls).toEqual([`error:${QUEUE_CLOSED}`]);
  });

  it('a dropped stream is re-opened with the same ticket, and the lobby carries on', async () => {
    vi.useFakeTimers();
    try {
      const { h, pending, stream } = await aboard();
      stream.push(LOBBY_EVENT.state, STATE);
      await vi.waitFor(() => expect(h.views).toHaveLength(1));
      stream.end();
      await vi.advanceTimersByTimeAsync(META_STREAM.retryFirst);
      const again = await meta.aboard();
      expect(again).not.toBe(stream);
      expect(again.ticket).toBe(TICKET);
      again.push(LOBBY_EVENT.state, { ...STATE, botFill: true });
      await vi.waitFor(() => expect(h.views).toHaveLength(2));
      expect(h.calls).toEqual([]);
      leaveLobby();
      await pending;
    } finally {
      vi.useRealTimers();
    }
  });

  it('a stream that cannot be got back ends the lobby with the queue door copy', async () => {
    vi.useFakeTimers();
    try {
      const { h, pending, stream } = await aboard();
      meta.unreachable = true;
      stream.end();
      await vi.advanceTimersByTimeAsync(META_STREAM.giveUpAfter + META_STREAM.retryMax);
      expect(await pending).toBeNull();
      expect(h.calls).toEqual([`error:${QUEUE_CLOSED}`]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('LEAVE settles at once, lets go of the stream, and tells the Meta API in a request that outlives the page', async () => {
    const { h, pending, stream } = await aboard();
    leaveLobby();
    expect(lobbyActive()).toBe(false);
    expect(await pending).toBeNull();
    expect(h.calls).toEqual(['left']);
    expect(stream.aborted).toBe(true);
    await vi.waitFor(() => expect(meta.to('/lobby/leave')).toHaveLength(1));
    expect(meta.to('/lobby/leave')[0]).toMatchObject({ body: { ticket: TICKET }, keepalive: true });
  });

  it('no view is painted after LEAVE, even for a state already on its way', async () => {
    const { h, pending, stream } = await aboard();
    stream.push(LOBBY_EVENT.state, STATE);
    leaveLobby();
    await pending;
    expect(h.views).toEqual([]);
  });

  it('a page going away says goodbye for the captain', async () => {
    const { pending } = await aboard();
    globalThis.dispatchEvent(new Event('pagehide'));
    await vi.waitFor(() => expect(meta.to('/lobby/leave')).toHaveLength(1));
    expect(meta.to('/lobby/leave')[0].keepalive).toBe(true);
    leaveLobby();
    await pending;
    // ...and only while a lobby is live.
    const before = meta.to('/lobby/leave').length;
    globalThis.dispatchEvent(new Event('pagehide'));
    await new Promise((r) => setTimeout(r, 0));
    expect(meta.to('/lobby/leave')).toHaveLength(before);
  });
});

describe('senders', () => {
  it('POST the ruling 9 controls as this captain, and nothing once the lobby is gone', async () => {
    const { pending } = await aboard();
    sendReady(true);
    sendSeed('  bananas ');
    sendBotFill(true);
    sendStart();
    await vi.waitFor(() => expect(meta.posts).toHaveLength(5));
    expect(meta.posts.slice(1).map(({ path, body }) => ({ path, body }))).toEqual([
      { path: '/lobby/ready', body: { ticket: TICKET, ready: true } },
      { path: '/lobby/seed', body: { ticket: TICKET, text: 'bananas' } },
      { path: '/lobby/botfill', body: { ticket: TICKET, on: true } },
      { path: '/lobby/start', body: { ticket: TICKET } },
    ]);
    leaveLobby();
    await pending;
    const before = meta.posts.length;
    sendReady(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(meta.posts.filter((p) => p.path === '/lobby/ready')).toHaveLength(1);
    expect(meta.posts.length).toBeGreaterThanOrEqual(before);
  });

  it('reach the lobby in the order they were pressed, one at a time', async () => {
    const { pending } = await aboard();
    meta.holdControls = true;
    sendReady(true);
    sendReady(false);
    sendReady(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(meta.to('/lobby/ready')).toHaveLength(0); // the first is still out; none overtook it
    for (let i = 1; i <= 3; i++) {
      meta.release();
      await vi.waitFor(() => expect(meta.to('/lobby/ready')).toHaveLength(i));
    }
    expect(meta.to('/lobby/ready').map((p) => p.body.ready)).toEqual([true, false, true]);
    leaveLobby();
    await pending;
  });
});

describe('JOIN', () => {
  it('boards by code (any case) in one request with the join options, then follows the stream', async () => {
    const h = hooks();
    const pending = joinLobby(CODE.toLowerCase(), { name: 'NEMO', cls: CLS }, h);
    const stream = await meta.aboard();
    expect(meta.posts).toHaveLength(1);
    expect(meta.posts[0].path).toBe('/lobby/join');
    expect(meta.posts[0].body).toMatchObject({ pv: PROTOCOL_VERSION, name: 'NEMO', cls: CLS, code: CODE });
    expect(stream.ticket).toBe(TICKET);
    stream.push(LOBBY_EVENT.state, { ...STATE, you: 'b' });
    await vi.waitFor(() => expect(h.views).toHaveLength(1));
    expect(h.views[0].mySessionId).toBe('b');
    leaveLobby();
    expect(await pending).toBeNull();
  });

  it.each([
    [404, LOBBY_REFUSAL.none],
    [409, LOBBY_REFUSAL.full],
    [409, LOBBY_REFUSAL.started],
  ] as const)('a %i refusal reaches onError as the Meta API said it, with no stream', async (status, reason) => {
    meta.enterAnswer = { status, payload: { kind: 'lobby', error: reason } };
    const h = hooks();
    expect(await joinLobby(CODE, {}, h)).toBeNull();
    expect(h.calls).toEqual([`error:${reason}`]);
    expect(meta.streams).toHaveLength(0);
  });

  it('a malformed code is refused locally as no such lobby, with no request', async () => {
    const h = hooks();
    expect(await joinLobby('QW3', {}, h)).toBeNull();
    expect(h.calls).toEqual([`error:${LOBBY_REFUSAL.none}`]);
    expect(meta.posts).toHaveLength(0);
  });

  it('a version-gate refusal takes the queue door copy', async () => {
    meta.enterAnswer = { status: 409, payload: { kind: 'version', error: protocolVersionError(1) } };
    const h = hooks();
    expect(await joinLobby(CODE, {}, h)).toBeNull();
    expect(h.calls).toEqual([`error:${VERSION_GATE}`]);
  });

  it('an unreachable Meta API is a connection failure, not a refusal', async () => {
    meta.unreachable = true;
    const h = hooks();
    expect(await joinLobby(CODE, {}, h)).toBeNull();
    expect(h.calls).toEqual([`error:${CONNECTION_FAILED}`]);
  });

  it('a garbled answer is a connection failure, never a guessed refusal', async () => {
    meta.enterAnswer = { status: 500, payload: { error: 'boom' } };
    const h = hooks();
    expect(await joinLobby(CODE, {}, h)).toBeNull();
    expect(h.calls).toEqual([`error:${CONNECTION_FAILED}`]);
  });
});
