// The lobby's routes over HTTP (Story 13.3, AC 6 / AC 9; epic-13 amendment 13):
// TWO Meta API copies — two Express apps, each with its own lobbies, line and
// its own open streams — over ONE in-memory Redis stand-in. A member's POSTs go
// to one copy and their stream to the other, as they do behind a load balancer
// with no sticky sessions.

import { afterEach, describe, expect, it } from 'vitest';
import {
  CONFIG,
  DEFAULT_CLASS_ID,
  FORM_FAILED_ERROR,
  LOBBY_EVENT,
  LOBBY_REFUSAL,
  LOBBY_RULES,
  PROTOCOL_VERSION,
  isLobbyTicket,
  protocolVersionError,
  type LobbyActionResponse,
  type LobbyEnterResponse,
  type LobbyLeaveResponse,
  type LobbySeatEvent,
  type LobbyStateEvent,
  type PlayErrorResponse,
} from '@salvo/shared';
import { LOBBY_TIMING } from '../lobbyService.js';
import { announcement } from './fakeLink.js';
import { FAILED, world, type World } from './harness.js';
import {
  PORTAL,
  askStream,
  bootHttp,
  closeAll,
  pass as passClock,
  post,
  readStream,
  waitFor,
  type HttpCopy,
  type Reading as RawReading,
} from './httpHarness.js';

const COUNT = CONFIG.lobby.countdownMs;
/** The copies' tickers, fast: the tests wait on real time only for these. */
const TICK_MS = 15;

type Copy = HttpCopy;

interface Stack {
  w: World;
  a: Copy;
  b: Copy;
}

afterEach(closeAll);

async function stack(): Promise<Stack> {
  const w = world();
  return { w, a: await bootHttp(w, { tickMs: TICK_MS }), b: await bootHttp(w, { tickMs: TICK_MS }) };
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

interface Reading extends RawReading {
  /** The newest pushed state satisfying `test`, once one arrives. */
  state(test: (s: LobbyStateEvent) => boolean, label: string): Promise<LobbyStateEvent>;
}

/** Open a member's stream on `copy` and read it as a browser would. */
async function streamVia(copy: Copy, ticket: string): Promise<Reading> {
  const raw = await readStream(copy.base, '/lobby/stream', ticket);
  const states = (): LobbyStateEvent[] =>
    raw.events.filter((e) => e.event === LOBBY_EVENT.state).map((e) => JSON.parse(e.data) as LobbyStateEvent);
  return { ...raw, state: (test, label) => waitFor(() => states().reverse().find(test), label) };
}

/** Let `ms` pass with the copies' tickers running in between (httpHarness). */
function pass(s: Stack, ms: number): Promise<void> {
  return passClock(s.w, ms, TICK_MS);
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
    expect(state.players).toEqual([{ id: you, name: 'ERIC', ready: false, slot: 0, cls: DEFAULT_CLASS_ID }]);
    expect(state.code).toMatch(new RegExp(`^[A-Z]{${CONFIG.lobby.codeLength}}$`));
    // Nothing a browser sent set the lobby's options.
    expect(state.bots).toEqual([]);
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
    expect(await s.a.copy.lobbies.aboard()).toBe(0);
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

  it('a member’s own ticket beside the code re-joins in place: same ticket and id, the new options on their seat', async () => {
    const s = await stack();
    const { code } = await hosted(s);
    const guest = await joinVia(s.b, code, 'GUEST');
    const res = await post(s.a.base, '/lobby/join', { pv: PROTOCOL_VERSION, code, name: 'GUEST', horn: 'bell', ticket: guest.ticket });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(guest);
    const record = s.w.lobbyStore.recordOf(s.w.lobbyStore.lobbyOf(guest.ticket) ?? '');
    expect(record?.seats).toHaveLength(2);
    expect(record?.seats[1].captain.horn).toBe('bell');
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
    s.w.lobbyStore.seen.forEach((_at, ticket) => s.w.lobbyStore.seen.set(ticket, s.w.clock.now + COUNT)); // every stream open
    await pass(s, COUNT);
    await hostStream.next(LOBBY_EVENT.seat);
    expect(await refusalOf(code)).toEqual({ status: 409, body: { kind: 'lobby', error: LOBBY_REFUSAL.started } });
  });
});

describe('the members’ actions', () => {
  it('ready from anyone; seed, bots, removal and start from the host only — on whichever copy they land', async () => {
    const s = await stack();
    const { host, hostStream, code } = await hosted(s);
    const guest = await joinVia(s.b, code, 'GUEST');
    const guestStream = await streamVia(s.a, guest.ticket);

    expect(await act(s.a, '/lobby/seed', { ticket: guest.ticket, text: 'mine' })).toEqual({ applied: false });
    expect(await act(s.b, '/lobby/bot/fill', { ticket: guest.ticket, tier: 'hard' })).toEqual({ applied: false });
    expect(await act(s.b, '/lobby/bot/add', { ticket: guest.ticket, slot: 5, tier: 'hard' })).toEqual({ applied: false });
    expect(await act(s.a, '/lobby/remove', { ticket: guest.ticket, id: host.you })).toEqual({ applied: false });
    expect(await act(s.a, '/lobby/start', { ticket: guest.ticket })).toEqual({ applied: false });

    expect(await act(s.b, '/lobby/ready', { ticket: guest.ticket, ready: true })).toEqual({ applied: true });
    expect(await act(s.b, '/lobby/seed', { ticket: host.ticket, text: '  bananas  ' })).toEqual({ applied: true });
    expect(await act(s.a, '/lobby/bot/add', { ticket: host.ticket, slot: 5, tier: 'easy' })).toEqual({ applied: true });
    expect(await act(s.a, '/lobby/bot/add', { ticket: host.ticket, slot: 5, tier: 'easy' })).toEqual({ applied: false });
    const added = await guestStream.state((x) => x.bots.length === 1 && x.seedText !== '', 'the host’s options');
    expect(added.seedText).toBe('bananas');
    expect(added.players.map((p) => p.ready)).toEqual([false, true]);
    expect(added.countdownEndT).toBe(0);
    const [bot] = added.bots;
    expect(bot).toMatchObject({ slot: 5, tier: 'easy' });
    expect(await act(s.b, '/lobby/bot/tier', { ticket: host.ticket, bot: bot.id, tier: 'hard' })).toEqual({ applied: true });
    await hostStream.state((x) => x.bots[0]?.tier === 'hard', 'the tier on the host’s stream');
    expect(await act(s.b, '/lobby/remove', { ticket: host.ticket, id: bot.id })).toEqual({ applied: true });
    await guestStream.state((x) => x.bots.length === 0, 'the bot gone');
    expect(await act(s.a, '/lobby/bot/fill', { ticket: host.ticket, tier: 'normal' })).toEqual({ applied: true });
    const filled = await hostStream.state((x) => x.bots.length + x.players.length === LOBBY_RULES.berths, 'the berths filled');
    expect(filled.bots.every((b) => b.tier === 'normal')).toBe(true);
  });

  it('a malformed action is a bad request; a ticket that names nobody is `gone`', async () => {
    const s = await stack();
    const { host } = await hosted(s);
    const bad: Array<[string, unknown]> = [
      ['/lobby/ready', { ticket: host.ticket, ready: 'yes' }],
      ['/lobby/seed', { ticket: host.ticket, text: 7 }],
      ['/lobby/bot/fill', { ticket: host.ticket }],
      ['/lobby/bot/fill', { ticket: host.ticket, tier: 'impossible' }],
      ['/lobby/bot/add', { ticket: host.ticket, slot: '3', tier: 'hard' }],
      ['/lobby/bot/add', { ticket: host.ticket, slot: 3 }],
      ['/lobby/bot/tier', { ticket: host.ticket, tier: 'hard' }],
      ['/lobby/remove', { ticket: host.ticket, id: 7 }],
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

  it('the host removes a captain: their stream ends with `removed`; their browser and their ticket are refused with 403, another browser from the same address is not', async () => {
    const s = await stack();
    const { host, hostStream, code } = await hosted(s);
    const GUEST_BROWSER = 'guest-browser-id-0002';
    const joined = await post(s.b.base, '/lobby/join', { pv: PROTOCOL_VERSION, code, name: 'GUEST', browser: GUEST_BROWSER });
    expect(joined.status).toBe(200);
    const guest = (await joined.json()) as LobbyEnterResponse;
    const guestStream = await streamVia(s.a, guest.ticket);
    await guestStream.state((x) => x.players.length === 2, 'a roster of two');
    expect(await act(s.b, '/lobby/remove', { ticket: host.ticket, id: host.you })).toEqual({ applied: false });
    expect(await act(s.b, '/lobby/remove', { ticket: host.ticket, id: guest.you })).toEqual({ applied: true });
    await guestStream.next(LOBBY_EVENT.removed);
    await guestStream.ended;
    expect(guestStream.events.some((e) => e.event === LOBBY_EVENT.gone)).toBe(false);
    await hostStream.state((x) => x.players.length === 1, 'a roster of one');
    const refused = async (body: Record<string, unknown>): Promise<void> => {
      const again = await post(s.a.base, '/lobby/join', { pv: PROTOCOL_VERSION, name: 'GUEST', code, ...body });
      expect(again.status).toBe(403);
      expect((await again.json()) as PlayErrorResponse).toEqual({ kind: 'lobby', error: LOBBY_REFUSAL.removed });
    };
    // The same browser, with or without its removed ticket; the ticket alone.
    await refused({ browser: GUEST_BROWSER, ticket: guest.ticket });
    await refused({ browser: GUEST_BROWSER });
    await refused({ ticket: guest.ticket });
    // Every test request comes from the same address: another browser boards.
    expect((await post(s.a.base, '/lobby/join', { pv: PROTOCOL_VERSION, name: 'ROOMMATE', code, browser: 'other-browser-id-0003' })).status).toBe(200);
    // A malformed browser id is no browser id, never an error.
    expect((await post(s.a.base, '/lobby/join', { pv: PROTOCOL_VERSION, name: 'ODD', code, browser: 'bad id!' })).status).toBe(200);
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
    const malformed = await askStream(s.a.base, '/lobby/stream', 'nope');
    expect(malformed.status).toBe(400);
    const nobody = await askStream(s.a.base, '/lobby/stream', 'x'.repeat(32));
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
    expect(counting.countdownEndT).toBe(s.w.clock.now + COUNT);
    expect(s.w.former.requests).toHaveLength(0);

    await pass(s, COUNT);
    const seats = await Promise.all(
      [hostStream, guestStream].map(async (r) => (JSON.parse((await r.next(LOBBY_EVENT.seat)).data) as LobbySeatEvent).seat),
    );
    expect(seats.map((x) => x.sessionId)).toEqual(['s0', 's1']);
    expect(s.w.former.requests).toHaveLength(1);
    expect(s.w.former.requests[0]).toMatchObject({ mode: 'private', botFill: false, seedText: 'bananas' });
    expect(s.w.former.requests[0].captains.map((c) => c.name)).toEqual(['HOST', 'GUEST']);
    // The members were told the match formed before the seat, and the stream
    // ends itself once the seat is delivered.
    await hostStream.state((x) => x.phase === 'started', 'the started state');
    await Promise.all([hostStream.ended, guestStream.ended]);
    expect(s.a.lobbyStreams.size + s.b.lobbyStreams.size).toBe(0);
  });

  it('no room on any server: the members are shown `started` and wait — no `failed` — then seated when one opens', async () => {
    const s = await stack();
    s.w.servers = [];
    const { host, hostStream, code } = await hosted(s);
    const guest = await joinVia(s.b, code, 'GUEST');
    const guestStream = await streamVia(s.a, guest.ticket);
    await act(s.a, '/lobby/start', { ticket: host.ticket });
    await pass(s, COUNT);
    await Promise.all([hostStream, guestStream].map((r) => r.state((x) => x.phase === 'started', 'the started state')));
    await pass(s, LOBBY_TIMING.markTtlMs * 2); // far past an unwatched lobby's life
    expect(s.w.former.requests).toHaveLength(0);
    for (const stream of [hostStream, guestStream]) {
      expect(stream.names().every((n) => n === LOBBY_EVENT.state)).toBe(true);
    }
    // Leaving is over once the lobby has started.
    const leave = await post(s.b.base, '/lobby/leave', { ticket: guest.ticket });
    expect((await leave.json()) as LobbyLeaveResponse).toEqual({ left: false });

    s.w.servers = [announcement()];
    await Promise.all([hostStream.next(LOBBY_EVENT.seat), guestStream.next(LOBBY_EVENT.seat)]);
    expect(s.w.former.requests).toHaveLength(1);
    expect(s.w.former.requests[0].captains.map((c) => c.name)).toEqual(['HOST', 'GUEST']);
  });

  it('a form that fails reaches every member as `failed`', async () => {
    const s = await stack();
    s.w.former.answer = () => FAILED;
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
    await waitFor(() => s.a.lobbyStreams.size === 0, 'the copy to notice the closed stream');
    await new Promise((r) => setTimeout(r, TICK_MS * 2)); // the last "seen" lands
    await pass(s, LOBBY_TIMING.presenceGraceMs + 1000);
    await hostStream.state((x) => x.players.length === 1, 'the roster without the absent member');
    const back = await askStream(s.b.base, '/lobby/stream', guest.ticket);
    expect(back.status).toBe(404);
  });

  it('answers in the API’s shape when Redis is away', async () => {
    const s = await stack();
    s.w.lobbyStore.down = true;
    const res = await post(s.a.base, '/lobby/create', { pv: PROTOCOL_VERSION, name: 'A' });
    expect(res.status).toBe(503);
    expect((await res.json()) as PlayErrorResponse).toEqual({ kind: 'unavailable', error: FORM_FAILED_ERROR });
  });
});
