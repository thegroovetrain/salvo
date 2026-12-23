// The game server's side of the link (Story 13.3, AC 16): the announcement,
// "host this match" (sanitizing, the trusted options path, one arena per
// request id, the stale-request drop), the record hand-over, and that a Redis
// failure never throws out of the link; the hard cap and the admission gate
// (epic-13 amendment 15). No Redis and no Colyseus process: the link runs
// against an in-memory port and a recording matchmaker.
import { afterEach, describe, expect, it } from 'vitest';
import {
  BOT_DIFFICULTIES,
  DEFAULT_BOT_DIFFICULTY,
  CONFIG,
  DEFAULT_SHIFT,
  LINK_KEYS,
  LINK_TIMING,
  LINK_VERSION,
  NAME_MAX,
  SHIFT_IDS,
  type GameServerAnnouncement,
  type HostMatchReply,
  type HostMatchRequest,
  type MatchResultEnvelope,
} from '@salvo/shared';
import { ADMISSION_GATE } from '../admission.js';
import { corsHeadersFor } from '../cors.js';
import { SinkWriter, createAccountWriter, NullWriter } from '../game/accountWriter.js';
import type { MatchRecord } from '../game/matchRecord.js';
import { startLink, type Link, type LinkLoad, type Timings } from '../link.js';
import {
  HostLedger,
  createOptionsFor,
  hostMatch,
  sanitizeHostRequest,
  type ArenaMaker,
  type HostRequest,
} from '../linkHost.js';
import type { LinkPort } from '../linkRedis.js';
import type { LogFields, Logger } from '../log.js';
import { linkTicket } from '../rooms/linkTicket.js';
import { sanitizeRoomOptions, type JoinOptions, type RoomOptions } from '../rooms/roomOptions.js';
import { parseServerSettings } from '../serverSettings.js';

// --- stand-ins ---------------------------------------------------------------

class FakePort implements LinkPort {
  down = false;
  announced: Array<{ key: string; json: string; ttlMs: number }> = [];
  withdrawn: string[] = [];
  open = new Set<string>();
  replies: Array<{ listKey: string; reply: HostMatchReply }> = [];
  results: MatchResultEnvelope[] = [];

  private check(): void {
    if (this.down) throw new Error('redis is down');
  }
  async announce(key: string, _index: string, _id: string, json: string, ttlMs: number): Promise<void> {
    this.check();
    this.announced.push({ key, json, ttlMs });
  }
  async withdraw(key: string): Promise<void> {
    this.check();
    this.withdrawn.push(key);
  }
  /** Requests waiting on this server's list. Empty in most tests: the request
   *  loop idles and the tests drive `handleRequest` directly. */
  pending: string[] = [];
  nextRequest(): Promise<string | null> {
    // What is on the list when the pop is asked, or nothing after a short block.
    const next = this.pending.shift();
    if (next !== undefined) return Promise.resolve(next);
    return new Promise((resolve) => setTimeout(() => resolve(null), 5));
  }
  /** Fail only the "is it still open" check that follows a create. */
  checkDown = false;
  async isOpen(openKey: string): Promise<boolean> {
    this.check();
    if (this.checkDown) throw new Error('redis is down');
    return this.open.has(openKey);
  }
  /** The life an open key has left, ms; a key with none set is freshly opened. */
  left = new Map<string, number>();
  async openForMs(openKey: string): Promise<number> {
    this.check();
    if (!this.open.has(openKey)) return 0;
    return this.left.get(openKey) ?? LINK_TIMING.hostTimeoutMs - LINK_TIMING.replyTripMs;
  }
  async reply(listKey: string, json: string): Promise<void> {
    this.check();
    this.replies.push({ listKey, reply: JSON.parse(json) as HostMatchReply });
  }
  async addResult(_stream: string, json: string): Promise<void> {
    this.check();
    this.results.push(JSON.parse(json) as MatchResultEnvelope);
  }
  async ready(): Promise<void> {}
  close(): void {}
}

interface Reserved {
  sessionId: string;
  options: JoinOptions;
  auth: { shift: string };
}

class FakeMaker implements ArenaMaker {
  created: RoomOptions[] = [];
  reserved: Reserved[][] = [];
  /** Per-seat verdicts for the next reservation; default: every seat granted. */
  refuseSeats: number[] = [];
  failCreate = false;
  failReserve = false;
  /** Run inside the create, before it returns (a test's "meanwhile"). */
  duringCreate: () => void = () => undefined;
  disposed: string[] = [];
  private n = 0;

  async create(options: RoomOptions): Promise<{ roomId: string }> {
    if (this.failCreate) throw new Error('create failed');
    this.created.push(options);
    this.duringCreate();
    return { roomId: `room-${this.created.length}` };
  }
  async dispose(roomId: string): Promise<void> {
    this.disposed.push(roomId);
  }
  async reserve(_arena: { roomId: string }, seats: Reserved[]): Promise<boolean[]> {
    if (this.failReserve) throw new Error('reserve failed');
    this.reserved.push(seats);
    return seats.map((_s, i) => !this.refuseSeats.includes(i));
  }
  seat(arena: { roomId: string }, sessionId: string) {
    return { name: 'arena', sessionId, roomId: arena.roomId, processId: 'gs1' };
  }
  newSessionId(): string {
    return `session-${++this.n}`;
  }
}

const quiet: Logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
const WHO = { serverId: 'gs1', address: 'game-1.test:2567' };

function request(over: Partial<HostMatchRequest> = {}): HostMatchRequest {
  return {
    v: LINK_VERSION,
    id: 'req-1',
    metaId: 'meta-a',
    expectedCaptains: 2,
    botFill: false,
    mode: 'standard',
    captains: [
      { name: 'ADA', cls: 'bismarck', horn: 'standard', shift: SHIFT_IDS[SHIFT_IDS.length - 1] },
      { name: 'BOB', cls: 'bismarck', horn: 'standard', shift: DEFAULT_SHIFT },
    ],
    ...over,
  };
}

function okRequest(over: Partial<HostMatchRequest> = {}): HostRequest {
  const read = sanitizeHostRequest(request(over));
  if (read.kind !== 'ok') throw new Error(`expected an ok request, got ${read.kind}`);
  return read.request;
}

/** A load reading: `matches` running, the whole server's tick p95 at `p95`. */
function loadOf(matches: number, p95 = 1, over: Partial<LinkLoad> = {}): LinkLoad {
  return {
    matches,
    players: 0,
    load: { p50: p95, p95, max: p95, samples: 600 },
    ...over,
  };
}

/** A logger that keeps what it is told. */
function recorder(): { log: Logger; lines: Array<{ event: string; fields: LogFields }> } {
  const lines: Array<{ event: string; fields: LogFields }> = [];
  const keep = (event: string, fields: LogFields = {}): void => void lines.push({ event, fields });
  return { log: { info: keep, warn: keep, error: keep, debug: keep }, lines };
}

interface LinkOver {
  capacity?: number;
  load?: () => LinkLoad;
  roomTick?: () => Timings;
  log?: Logger;
  loadLogEveryMs?: number;
  name?: string;
}

const links: Link[] = [];
function link(port: FakePort, maker: FakeMaker, over: LinkOver = {}): Link {
  const l = startLink({
    port,
    maker,
    log: over.log ?? quiet,
    ...WHO,
    region: 'us',
    name: over.name,
    build: 'abc123',
    version: '9.9.9',
    capacity: over.capacity ?? 8,
    load: over.load ?? (() => loadOf(0)),
    roomTick: over.roomTick ?? (() => ({ p50: 1, p95: 2, max: 3 })),
    announceEveryMs: 10_000,
    loadLogEveryMs: over.loadLogEveryMs,
    retryDelayMs: 5,
  });
  links.push(l);
  return l;
}
afterEach(async () => {
  await Promise.all(links.splice(0).map((l) => l.stop().catch(() => undefined)));
});

function openFor(port: FakePort, id: string): void {
  port.open.add(LINK_KEYS.hostOpen(id));
}

// --- the request ---------------------------------------------------------------

describe('reading a "host this match" request', () => {
  it('sanitizes every captain field with the arena\'s own sanitizers', () => {
    const read = sanitizeHostRequest(
      request({
        expectedCaptains: 1,
        captains: [{ name: '  ‮A VERY LONG CALLSIGN INDEED​ ', cls: 'not-a-hull', horn: 'nope', shift: 'nope' }],
      }),
    );
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    const [captain] = read.request.captains;
    expect(captain.options.name).not.toMatch(/\p{C}/u);
    expect(Array.from(captain.options.name ?? '').length).toBeLessThanOrEqual(NAME_MAX);
    expect(captain.options.cls).not.toBe('not-a-hull');
    expect(captain.options.horn).not.toBe('nope');
    expect(captain.shift).toBe(DEFAULT_SHIFT);
    // The shift is NOT among the options a seat carries.
    expect(captain.options).not.toHaveProperty('shift');
  });

  it('refuses a request it can answer but not host', () => {
    const bad: Array<Partial<HostMatchRequest> | Record<string, unknown>> = [
      { v: LINK_VERSION + 1 },
      { captains: [] },
      { captains: Array.from({ length: CONFIG.map.playerCap + 1 }, () => request().captains[0]) },
      { expectedCaptains: 5 },
      { mode: 'ranked' },
      { mode: 'soloVsAi' }, // two captains
      { captains: ['ADA', 'BOB'] },
    ];
    for (const over of bad) {
      expect(sanitizeHostRequest({ ...request(), ...over })).toEqual({ kind: 'refused', id: 'req-1', metaId: 'meta-a' });
    }
  });

  it('keeps a valid bot tier and drops anything else, never refusing the request over it', () => {
    for (const tier of BOT_DIFFICULTIES) expect(okRequest({ botDifficulty: tier }).botDifficulty).toBe(tier);
    for (const junk of [undefined, 'insane', 'HARD', 3, null, { tier: 'easy' }]) {
      const read = sanitizeHostRequest({ ...request(), botDifficulty: junk });
      expect(read.kind, String(junk)).toBe('ok');
      if (read.kind === 'ok') expect(read.request.botDifficulty, String(junk)).toBeUndefined();
    }
  });

  it('a private lobby\'s bot list keeps one bot per entry, in order (an unknown tier is the default), never refusing the request over it', () => {
    const tiers = [...BOT_DIFFICULTIES];
    const D = DEFAULT_BOT_DIFFICULTY;
    expect(okRequest({ mode: 'private', botTiers: tiers }).botTiers).toEqual(tiers);
    const read = sanitizeHostRequest({ ...request({ mode: 'private' }), botTiers: ['insane', tiers[0], 3, null, tiers[1]] });
    expect(read.kind === 'ok' && read.request.botTiers).toEqual([D, tiers[0], D, D, tiers[1]]);
    expect(okRequest({ mode: 'private', botTiers: ['insane'] as never }).botTiers).toEqual([D]);
    for (const junk of [[], 'easy', 3, null, { 0: tiers[0] }]) {
      const r = sanitizeHostRequest({ ...request({ mode: 'private' }), botTiers: junk });
      expect(r.kind, String(junk)).toBe('ok');
      if (r.kind === 'ok') expect(r.request.botTiers, JSON.stringify(junk)).toBeUndefined();
    }
  });

  it('a bot list is trimmed to the berths the captains leave', () => {
    const many = Array.from({ length: CONFIG.map.playerCap + 4 }, (_, i) => BOT_DIFFICULTIES[i % BOT_DIFFICULTIES.length]);
    const listed = okRequest({ mode: 'private', botTiers: many }).botTiers ?? [];
    expect(listed).toEqual(many.slice(0, CONFIG.map.playerCap - request().captains.length));
  });

  it('a bot list on any mode but private is dropped', () => {
    const tiers = [...BOT_DIFFICULTIES];
    expect(okRequest({ mode: 'standard', botTiers: tiers }).botTiers).toBeUndefined();
    const solo: Partial<HostMatchRequest> = { mode: 'soloVsAi', expectedCaptains: 1, captains: [request().captains[0]] };
    expect(okRequest({ ...solo, botTiers: tiers }).botTiers).toBeUndefined();
  });

  it('cannot even answer a request with no usable id or asker', () => {
    for (const raw of [undefined, null, 'text', [], { ...request(), id: 'has space' }, { ...request(), metaId: '../x' }, { ...request(), id: undefined }]) {
      expect(sanitizeHostRequest(raw)).toEqual({ kind: 'unreadable' });
    }
  });
});

describe('the trusted options path', () => {
  const TIERS = [...BOT_DIFFICULTIES];
  const PRIVATE: Partial<HostMatchRequest> = { mode: 'private', botTiers: TIERS, mapSeed: 4242 };

  it('admits the bot list, the private mode and the map seed under the link ticket — with no dev options', () => {
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(createOptionsFor(okRequest(PRIVATE)), false);
    expect(sanitized).toMatchObject({ botTiers: TIERS, mode: 'private', mapSeed: 4242, expectedCaptains: 2 });
    expect(sanitized.botFill).toBeUndefined();
    expect(rejectedKeys).toEqual([]);
  });

  it('the queue\'s bot fill still reaches its arena under the ticket', () => {
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(createOptionsFor(okRequest({ botFill: true })), false);
    expect(sanitized).toMatchObject({ botFill: true, expectedCaptains: 2 });
    expect(sanitized.mode).toBeUndefined();
    expect(rejectedKeys).toEqual([]);
  });

  it('the same keys WITHOUT the ticket are stripped and reported, as from any client', () => {
    const { linkTicket: _ticket, ...bag } = createOptionsFor(okRequest(PRIVATE));
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(bag, false);
    expect(sanitized.botTiers).toBeUndefined();
    expect(sanitized.mode).toBeUndefined();
    expect(sanitized.mapSeed).toBeUndefined();
    expect(rejectedKeys).toEqual(expect.arrayContaining(['botTiers', 'mode', 'mapSeed']));
  });

  it('a guessed ticket is not the ticket, and is reported', () => {
    const bag: RoomOptions = { ...createOptionsFor(okRequest(PRIVATE)), linkTicket: 'guess' };
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(bag, false);
    expect(sanitized.botTiers).toBeUndefined();
    expect(rejectedKeys).toContain('linkTicket');
  });

  it('trusted values are still sanitized, and the dev-only overrides stay closed', () => {
    const bag = {
      ...createOptionsFor(okRequest({ mapSeed: -5 })),
      expectedCaptains: 10_000,
      matchOverride: { sandbox: true },
      zoneOverride: {},
    } as RoomOptions;
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(bag, false);
    expect(sanitized.mapSeed).toBeUndefined();
    expect(sanitized.expectedCaptains).toBe(CONFIG.map.playerCap);
    expect(sanitized.matchOverride).toBeUndefined();
    expect(rejectedKeys).toEqual(expect.arrayContaining(['matchOverride', 'zoneOverride']));
  });

  it('never echoes the ticket into the sanitized bag', () => {
    const { sanitized } = sanitizeRoomOptions(createOptionsFor(okRequest()), false);
    expect(JSON.stringify(sanitized)).not.toContain(linkTicket());
  });

  it('a solo request\'s bot tier reaches the arena under the ticket; no other mode passes one on', () => {
    const solo: Partial<HostMatchRequest> = { mode: 'soloVsAi', expectedCaptains: 1, captains: [request().captains[0]] };
    for (const tier of BOT_DIFFICULTIES) {
      const { sanitized, rejectedKeys } = sanitizeRoomOptions(createOptionsFor(okRequest({ ...solo, botDifficulty: tier })), false);
      expect(sanitized.botDifficulty).toBe(tier);
      expect(rejectedKeys).toEqual([]);
    }
    expect(sanitizeRoomOptions(createOptionsFor(okRequest(solo)), false).sanitized.botDifficulty).toBeUndefined();
    for (const mode of ['standard', 'private'] as const) {
      const bag = createOptionsFor(okRequest({ mode, botFill: true, botDifficulty: BOT_DIFFICULTIES[0] }));
      expect(bag, mode).not.toHaveProperty('botDifficulty');
    }
  });

  it('solo vs AI is the arena\'s own solo room', () => {
    const solo = okRequest({ mode: 'soloVsAi', expectedCaptains: 1, captains: [request().captains[0]] });
    expect(sanitizeRoomOptions(createOptionsFor(solo), false).sanitized.solo).toBe(true);
  });
});

// --- hosting -------------------------------------------------------------------

describe('hosting a match', () => {
  it('creates one arena and reserves a seat per captain; the shift rides auth, never options', async () => {
    const maker = new FakeMaker();
    const reply = await hostMatch(okRequest(), maker, WHO);
    expect(maker.created).toHaveLength(1);
    expect(reply.ok).toBe(true);
    if (!reply.ok) return;
    expect(reply.seats).toHaveLength(2);
    const [seats] = maker.reserved;
    expect(seats.map((s) => s.auth.shift)).toEqual(request().captains.map((c) => c.shift));
    for (const s of seats) expect(s.options).not.toHaveProperty('shift');
    // Each seat names this server, and each captain gets a different session.
    expect(reply.seats.every((s) => s?.publicAddress === WHO.address)).toBe(true);
    expect(new Set(reply.seats.map((s) => s?.sessionId)).size).toBe(2);
  });

  it('a seat the arena refused is null in its captain\'s slot', async () => {
    const maker = new FakeMaker();
    maker.refuseSeats = [1];
    const reply = await hostMatch(okRequest(), maker, WHO);
    expect(reply.ok && reply.seats.map((s) => s !== null)).toEqual([true, false]);
  });

  it('a create that throws is a refusal, never a rejection', async () => {
    const maker = new FakeMaker();
    maker.failCreate = true;
    expect(await hostMatch(okRequest(), maker, WHO)).toMatchObject({ ok: false, reason: 'failed' });
  });

  it('a reservation that throws is a refusal, and the arena already made is ended', async () => {
    const maker = new FakeMaker();
    maker.failReserve = true;
    expect(await hostMatch(okRequest(), maker, WHO)).toMatchObject({ ok: false, reason: 'failed' });
    expect(maker.disposed).toEqual(['room-1']);
  });
});

describe('one arena per request id', () => {
  it('a request delivered twice creates ONE arena and is answered twice with the same reply', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker);
    openFor(port, 'req-1');
    const raw = JSON.stringify(request());
    await Promise.all([l.handleRequest(raw), l.handleRequest(raw)]);
    await l.handleRequest(raw);
    expect(maker.created).toHaveLength(1);
    expect(port.replies).toHaveLength(3);
    expect(port.replies[1].reply).toEqual(port.replies[0].reply);
    expect(port.replies[2].reply).toEqual(port.replies[0].reply);
    expect(port.replies[0].listKey).toBe(LINK_KEYS.hostReplies('meta-a'));
  });

  it('a different id is a different match', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker);
    openFor(port, 'req-1');
    openFor(port, 'req-2');
    await l.handleRequest(JSON.stringify(request()));
    await l.handleRequest(JSON.stringify(request({ id: 'req-2' })));
    expect(maker.created).toHaveLength(2);
  });

  it('the ledger forgets old answers and stays bounded', () => {
    let now = 0;
    const ledger = new HostLedger<number>(() => now);
    let runs = 0;
    const work = (): Promise<number> => Promise.resolve(++runs);
    void ledger.once('a', work);
    void ledger.once('a', work);
    expect(runs).toBe(1);
    now += 10 * 60_000;
    void ledger.once('b', work);
    expect(ledger.size).toBe(1);
    for (let i = 0; i < 5000; i++) void ledger.once(`id-${i}`, work);
    expect(ledger.size).toBeLessThan(5000);
  });
});

describe('a request past its deadline', () => {
  it('creates no arena and sends no reply', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker);
    // The asker's open key is gone: it stopped waiting.
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.created).toHaveLength(0);
    expect(port.replies).toHaveLength(0);
    // ...and it stays dropped if the same id turns up again after the key is back.
    openFor(port, 'req-1');
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.created).toHaveLength(0);
  });
});

describe('the start check reads how long the asker will still wait', () => {
  // The least key life a request may be started with: the asker's key goes
  // `replyTripMs` before its wait ends.
  const NEED = LINK_TIMING.hostTimeoutMs - LINK_TIMING.hostStartByMs - LINK_TIMING.replyTripMs;

  it('starts a request whose key still has a little more life than an arena needs', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker);
    openFor(port, 'req-1');
    port.left.set(LINK_KEYS.hostOpen('req-1'), NEED + 50);
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.created).toHaveLength(1);
    expect(port.replies[0].reply).toMatchObject({ ok: true, id: 'req-1' });
  });

  it('starts an ask made with the whole start-by window still ahead of it', async () => {
    // What a second ask sees: the key's life is the asker's remaining wait less
    // the reply's trip, so needing the trip on top would refuse every one.
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker);
    openFor(port, 'req-1');
    port.left.set(LINK_KEYS.hostOpen('req-1'), LINK_TIMING.hostTimeoutMs - LINK_TIMING.hostStartByMs - LINK_TIMING.replyTripMs);
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.created).toHaveLength(1);
  });

  it('drops one whose key has clearly less left, key still there, and says how late', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const { log, lines } = recorder();
    const l = link(port, maker, { log });
    openFor(port, 'req-1');
    port.left.set(LINK_KEYS.hostOpen('req-1'), NEED - 250);
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.created).toHaveLength(0);
    expect(port.replies).toHaveLength(0);
    const stale = lines.filter((x) => x.event === 'link.host.stale');
    expect(stale).toHaveLength(1);
    expect(stale[0].fields).toMatchObject({ requestId: 'req-1', leftMs: NEED - 250, needMs: NEED, limitMs: LINK_TIMING.hostTimeoutMs });
    expect(stale[0].fields).toHaveProperty('elapsedMs');
  });
});

describe('an arena that took a while to make', () => {
  /** A link whose clock the test moves; the create takes `createMs` of it. */
  function slowCreate(createMs: number, keyGone: boolean) {
    const port = new FakePort();
    const maker = new FakeMaker();
    const { log, lines } = recorder();
    let now = 1000;
    const l = startLink({
      port, maker, log, ...WHO, region: 'us', build: 'abc123', version: '9.9.9', capacity: 8,
      load: () => loadOf(0), roomTick: () => ({ p50: 1, p95: 2, max: 3 }),
      announceEveryMs: 10_000, retryDelayMs: 5, now: () => now,
    });
    links.push(l);
    openFor(port, 'req-1');
    maker.duringCreate = () => {
      now += createMs;
      if (keyGone) port.open.delete(LINK_KEYS.hostOpen('req-1'));
    };
    return { port, maker, lines, l };
  }

  it('finished inside the asker\'s wait — past the start-by mark — is answered with its seats', async () => {
    const createMs = LINK_TIMING.hostStartByMs + 500;
    expect(createMs).toBeLessThan(LINK_TIMING.hostTimeoutMs - LINK_TIMING.replyTripMs);
    const { port, maker, l } = slowCreate(createMs, false);
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.disposed).toEqual([]);
    expect(port.replies[0].reply).toMatchObject({ ok: true, id: 'req-1' });
  });

  it('finished after the wait is disposed, and the line says how long it took against the limit', async () => {
    const createMs = LINK_TIMING.hostTimeoutMs + 500;
    const { port, maker, lines, l } = slowCreate(createMs, true);
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.disposed).toEqual(['room-1']);
    expect(port.replies).toHaveLength(0);
    const late = lines.filter((x) => x.event === 'link.host.late');
    expect(late).toHaveLength(1);
    expect(late[0].fields).toMatchObject({ requestId: 'req-1', createMs, elapsedMs: createMs, limitMs: LINK_TIMING.hostTimeoutMs });
  });

  it('a Redis failure in that check is logged as a failed check, not as late', async () => {
    const { port, maker, lines, l } = slowCreate(10, false);
    const during = maker.duringCreate;
    maker.duringCreate = () => {
      during();
      port.checkDown = true;
    };
    await l.handleRequest(JSON.stringify(request()));
    expect(lines.filter((x) => x.event === 'link.host.late')).toHaveLength(0);
    const failed = lines.filter((x) => x.event === 'link.host.checkFailed');
    expect(failed).toHaveLength(1);
    expect(failed[0].fields).toMatchObject({ requestId: 'req-1', message: 'redis is down' });
    // The reply would most likely fail too: the arena is ended all the same.
    expect(maker.disposed).toEqual(['room-1']);
  });
});

describe('a reply that cannot be sent', () => {
  it('leaves a line that names the request', async () => {
    const port = new FakePort();
    const { log, lines } = recorder();
    const l = link(port, new FakeMaker(), { log });
    openFor(port, 'req-1');
    port.reply = () => Promise.reject(new Error('redis is down'));
    await l.handleRequest(JSON.stringify(request()));
    const failed = lines.filter((x) => x.event === 'link.host.failed');
    expect(failed).toHaveLength(1);
    expect(failed[0].fields).toMatchObject({ requestId: 'req-1', message: 'redis is down' });
  });
});

describe('a request whose asker gave up while the arena was being made', () => {
  it('is not answered with seats: the arena is disposed at once and its place freed', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const { log, lines } = recorder();
    const l = link(port, maker, { log });
    openFor(port, 'req-1');
    // The Meta API's bounded wait ends while the create is still running.
    maker.duringCreate = () => port.open.delete(LINK_KEYS.hostOpen('req-1'));
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.created).toHaveLength(1);
    expect(maker.disposed).toEqual(['room-1']);
    expect(port.replies).toHaveLength(0);
    // One line, counts only.
    const late = lines.filter((x) => x.event === 'link.host.late');
    expect(late).toHaveLength(1);
    expect(JSON.stringify(late[0].fields)).not.toMatch(/ADA|BOB|session/);
  });

  it('an asker still waiting is answered as ever, and nothing is disposed', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker);
    openFor(port, 'req-1');
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.disposed).toEqual([]);
    expect(port.replies[0].reply).toMatchObject({ ok: true, id: 'req-1' });
  });
});

describe('a stopping server', () => {
  it('answers a request that reached its list after it stopped taking new ones with `stopping`, never silence', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker);
    openFor(port, 'req-1');
    const stopped = l.stop();
    // Sent by a Meta API copy that has not yet seen the withdrawal.
    port.pending.push(JSON.stringify(request()));
    await stopped;
    expect(maker.created).toHaveLength(0);
    expect(port.replies.map((r) => r.reply)).toEqual([expect.objectContaining({ ok: false, reason: 'stopping', id: 'req-1' })]);
  });
});

describe('refusals', () => {
  it('refuses when it is at capacity, creating nothing', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker, { capacity: 2, load: () => loadOf(2) });
    openFor(port, 'req-1');
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.created).toHaveLength(0);
    expect(port.replies[0].reply).toMatchObject({ ok: false, reason: 'full', id: 'req-1' });
  });

  it('answers a malformed request as a bad request, and drops an unaddressed one', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker);
    const { log, lines } = recorder();
    const noisy = link(port, maker, { log });
    await noisy.handleRequest(JSON.stringify(request({ id: 'req-bad', captains: [] })));
    expect(lines.filter((x) => x.event === 'link.host.badRequest').map((x) => x.fields)).toEqual([{ requestId: 'req-bad', metaId: 'meta-a' }]);
    port.replies.length = 0;
    await l.handleRequest(JSON.stringify(request({ captains: [] })));
    await l.handleRequest('{not json');
    await l.handleRequest(JSON.stringify({ hello: 'there' }));
    expect(maker.created).toHaveLength(0);
    expect(port.replies.map((r) => r.reply)).toEqual([expect.objectContaining({ ok: false, reason: 'bad-request' })]);
  });
});

// --- announce ------------------------------------------------------------------

describe('the announcement', () => {
  it('carries the server\'s identity and counts, with an expiry — and nothing else', async () => {
    const port = new FakePort();
    const l = link(port, new FakeMaker(), {
      load: () => ({ matches: 3, players: 40, load: { p50: 11, p95: 14, max: 26, samples: 900 } }),
      roomTick: () => ({ p50: 4, p95: 9, max: 21 }),
    });
    await l.announceOnce();
    const last = port.announced[port.announced.length - 1];
    expect(last.key).toBe(LINK_KEYS.server('gs1'));
    expect(last.ttlMs).toBeGreaterThan(0);
    const a = JSON.parse(last.json) as GameServerAnnouncement;
    expect(a).toMatchObject({ id: 'gs1', address: WHO.address, region: 'us', build: 'abc123', capacity: 8, matches: 3, players: 40 });
    // Counts and timings only: the whole key set, so a per-ship field or a
    // callsign cannot ride in unnoticed.
    expect(Object.keys(a).sort()).toEqual(
      ['address', 'build', 'capacity', 'id', 'load', 'matches', 'modes', 'open', 'players', 'pv', 'region', 'tick', 'v', 'version'].sort(),
    );
    expect(Object.keys(a.tick).sort()).toEqual(['max', 'p50', 'p95']);
    // The whole server's tick, and the gate — no sample count, no dev marker.
    expect(a.load).toEqual({ p50: 11, p95: 14, max: 26 });
    expect(a.open).toBe(true);
  });

  it('carries the server\'s name when it has one (the site\'s server list shows it)', async () => {
    const port = new FakePort();
    const name = 'Somewhere';
    await link(port, new FakeMaker(), { name }).announceOnce();
    const a = JSON.parse(port.announced[port.announced.length - 1].json) as GameServerAnnouncement;
    expect(a.name).toBe(name);
  });

  it('never reads one match\'s step on the beat — that figure grows with the matches; the minute\'s reading rides along', async () => {
    const port = new FakePort();
    let reads = 0;
    const l = link(port, new FakeMaker(), {
      roomTick: () => {
        reads++;
        return { p50: 4, p95: 9, max: 21 };
      },
    });
    const atStart = reads;
    for (let i = 0; i < 5; i++) await l.announceOnce();
    expect(reads).toBe(atStart);
    const a = JSON.parse(port.announced[port.announced.length - 1].json) as GameServerAnnouncement;
    expect(a.tick).toEqual({ p50: 4, p95: 9, max: 21 });
  });

  it('a stop withdraws it at once', async () => {
    const port = new FakePort();
    const l = link(port, new FakeMaker());
    await l.stop();
    expect(port.withdrawn).toEqual([LINK_KEYS.server('gs1')]);
  });
});

// --- results and outages ---------------------------------------------------------

const record = (matchId: string): MatchRecord =>
  ({ matchId, mode: 'standard', durationS: 120, participants: [{}, {}, {}] }) as unknown as MatchRecord;

async function settle(): Promise<void> {
  await new Promise((r) => setTimeout(r, 20));
}

describe('the match record over the link', () => {
  it('goes out with a counts-only header beside the record', async () => {
    const port = new FakePort();
    const l = link(port, new FakeMaker());
    await l.sendRecord(record('m1'));
    await settle();
    expect(port.results).toHaveLength(1);
    expect(port.results[0]).toMatchObject({ serverId: 'gs1', matchId: 'm1', mode: 'standard', participants: 3, durationS: 120 });
  });

  it('createAccountWriter hands records to the sink it is given, and to nothing without one', async () => {
    const got: MatchRecord[] = [];
    const writer = createAccountWriter(async (r) => void got.push(r));
    expect(writer).toBeInstanceOf(SinkWriter);
    await writer.recordMatch(record('m1'));
    await writer.flush();
    expect(got.map((r) => r.matchId)).toEqual(['m1']);
    expect(createAccountWriter()).toBeInstanceOf(NullWriter);
  });
});

describe('a Redis failure never reaches a match', () => {
  it('nothing the link does throws or rejects while Redis is down', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker);
    port.down = true;
    await expect(l.announceOnce()).resolves.toBeUndefined();
    await expect(l.handleRequest(JSON.stringify(request()))).resolves.toBeUndefined();
    // The hand-over the tick makes: it resolves, the record waits.
    await expect(l.sendRecord(record('m1'))).resolves.toBeUndefined();
    await expect(l.sendRecord(record('m2'))).resolves.toBeUndefined();
    await settle();
    expect(port.results).toHaveLength(0);
    expect(maker.created).toHaveLength(0);
  });

  it('records held through an outage are sent, in order and once, when Redis is back', async () => {
    const port = new FakePort();
    const l = link(port, new FakeMaker());
    port.down = true;
    await l.sendRecord(record('m1'));
    await l.sendRecord(record('m2'));
    await settle();
    port.down = false;
    await l.announceOnce();
    await l.announceOnce();
    expect(port.results.map((r) => r.matchId)).toEqual(['m1', 'm2']);
  });

  it('the writer the room calls never rejects on a down link', async () => {
    const port = new FakePort();
    const l = link(port, new FakeMaker());
    port.down = true;
    const writer = createAccountWriter(l.sendRecord);
    await expect(writer.recordMatch(record('m1'))).resolves.toBeUndefined();
    await expect(writer.flush()).resolves.toBeUndefined();
  });
});

// --- the hard cap and the admission gate (epic-13 amendment 15) -------------------

const OVER = ADMISSION_GATE.closeAboveMs + 1;
const UNDER = ADMISSION_GATE.reopenBelowMs - 1;
const BETWEEN = (ADMISSION_GATE.closeAboveMs + ADMISSION_GATE.reopenBelowMs) / 2;

function lastAnnounced(port: FakePort): GameServerAnnouncement {
  return JSON.parse(port.announced[port.announced.length - 1].json) as GameServerAnnouncement;
}

/** Ask the link to host a fresh request; the reply it gave. */
async function ask(l: Link, port: FakePort, id: string): Promise<HostMatchReply | undefined> {
  openFor(port, id);
  const before = port.replies.length;
  await l.handleRequest(JSON.stringify(request({ id })));
  return port.replies[before]?.reply;
}

describe('the hard cap under a burst', () => {
  it('N concurrent requests create exactly `capacity` arenas; the rest are refused full', async () => {
    const CAPACITY = 3;
    const ASKED = 10;
    const port = new FakePort();
    const maker = new FakeMaker();
    // An arena takes a while to build, and counts as live once it exists.
    let mostLive = 0;
    const create = maker.create.bind(maker);
    maker.create = async (options) => {
      await new Promise((r) => setTimeout(r, 15));
      const arena = await create(options);
      mostLive = Math.max(mostLive, maker.created.length);
      return arena;
    };
    const l = link(port, maker, { capacity: CAPACITY, load: () => loadOf(maker.created.length) });
    const ids = Array.from({ length: ASKED }, (_v, i) => `burst-${i}`);
    for (const id of ids) openFor(port, id);
    await Promise.all(ids.map((id) => l.handleRequest(JSON.stringify(request({ id })))));
    expect(maker.created).toHaveLength(CAPACITY);
    expect(mostLive).toBe(CAPACITY);
    const replies = port.replies.map((r) => r.reply);
    expect(replies).toHaveLength(ASKED);
    expect(replies.filter((r) => r.ok)).toHaveLength(CAPACITY);
    expect(replies.filter((r) => !r.ok && r.reason === 'full')).toHaveLength(ASKED - CAPACITY);
    // ...and it stays full afterwards.
    expect(await ask(l, port, 'late')).toMatchObject({ ok: false, reason: 'full' });
    expect(maker.created).toHaveLength(CAPACITY);
  });

  it('a create that fails gives its place back', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker, { capacity: 1, load: () => loadOf(maker.created.length) });
    maker.failCreate = true;
    expect(await ask(l, port, 'a')).toMatchObject({ ok: false, reason: 'failed' });
    maker.failCreate = false;
    expect(await ask(l, port, 'b')).toMatchObject({ ok: true });
  });
});

describe('the admission gate on the link', () => {
  it('over the line: announces closed and refuses a new match as `closed`, creating nothing', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    let p95 = OVER;
    const l = link(port, maker, { load: () => loadOf(2, p95) });
    await l.announceOnce();
    expect(lastAnnounced(port)).toMatchObject({ open: false, matches: 2 });
    expect(await ask(l, port, 'a')).toMatchObject({ ok: false, reason: 'closed', id: 'a' });
    expect(maker.created).toHaveLength(0);

    // Between the lines it stays shut...
    p95 = BETWEEN;
    await l.announceOnce();
    expect(lastAnnounced(port).open).toBe(false);
    expect(await ask(l, port, 'b')).toMatchObject({ ok: false, reason: 'closed' });

    // ...and under the lower line it reopens and hosts again.
    p95 = UNDER;
    await l.announceOnce();
    expect(lastAnnounced(port).open).toBe(true);
    expect(await ask(l, port, 'c')).toMatchObject({ ok: true });
    expect(maker.created).toHaveLength(1);

    // Back between the lines, an OPEN gate stays open.
    p95 = BETWEEN;
    await l.announceOnce();
    expect(lastAnnounced(port).open).toBe(true);
    expect(await ask(l, port, 'd')).toMatchObject({ ok: true });
  });

  it('a server with no match is open, whatever its last minute still holds', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    let matches = 2;
    const l = link(port, maker, { load: () => loadOf(matches, OVER) });
    await l.announceOnce();
    expect(lastAnnounced(port).open).toBe(false);
    matches = 0;
    await l.announceOnce();
    expect(lastAnnounced(port).open).toBe(true);
    expect(await ask(l, port, 'a')).toMatchObject({ ok: true });
  });

  it('the dev override shuts an empty server too', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const forced = (p95: number): LinkLoad => loadOf(0, p95, { load: { p50: p95, p95, max: p95, samples: 1, forced: true } });
    let load = forced(OVER);
    const l = link(port, maker, { load: () => load });
    await l.announceOnce();
    expect(lastAnnounced(port)).toMatchObject({ open: false, load: { p50: OVER, p95: OVER, max: OVER } });
    expect(await ask(l, port, 'a')).toMatchObject({ ok: false, reason: 'closed' });
    load = loadOf(0);
    await l.announceOnce();
    expect(lastAnnounced(port).open).toBe(true);
  });

  it('a full server still says `full` and a stopping one `stopping`, gate shut or not', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker, { capacity: 2, load: () => loadOf(2, OVER) });
    await l.announceOnce();
    expect(await ask(l, port, 'a')).toMatchObject({ ok: false, reason: 'full' });
    await l.stop();
    expect(await ask(l, port, 'b')).toMatchObject({ ok: false, reason: 'stopping' });
    expect(maker.created).toHaveLength(0);
  });

  it('logs each change of state once, and each refusal — counts and timings only', async () => {
    const port = new FakePort();
    const { log, lines } = recorder();
    let p95 = OVER;
    const l = link(port, new FakeMaker(), { capacity: 5, log, load: () => loadOf(2, p95) });
    await l.announceOnce();
    await l.announceOnce();
    await ask(l, port, 'a');
    p95 = UNDER;
    await l.announceOnce();
    const of = (event: string): LogFields[] => lines.filter((x) => x.event === event).map((x) => x.fields);
    expect(of('link.gate')).toEqual([
      { state: 'closed', p95: OVER, matches: 2, capacity: 5 },
      { state: 'open', p95: UNDER, matches: 2, capacity: 5 },
    ]);
    expect(of('link.host.refused')).toEqual([{ requestId: 'a', reason: 'closed', matches: 2, capacity: 5 }]);
  });
});

describe('the load line in the log', () => {
  it('carries the ops numbers, periodically, and stops with the link', async () => {
    const port = new FakePort();
    const { log, lines } = recorder();
    const l = link(port, new FakeMaker(), { capacity: 5, log, loadLogEveryMs: 5, load: () => loadOf(2, 7, { players: 9 }) });
    await new Promise((r) => setTimeout(r, 30));
    const loads = lines.filter((x) => x.event === 'link.load');
    expect(loads.length).toBeGreaterThan(0);
    expect(loads[0].fields).toEqual({
      matches: 2,
      capacity: 5,
      players: 9,
      open: true,
      tick: { p50: 1, p95: 2, max: 3 },
      load: { p50: 7, p95: 7, max: 7 },
    });
    await l.stop();
    const after = lines.filter((x) => x.event === 'link.load').length;
    await new Promise((r) => setTimeout(r, 30));
    expect(lines.filter((x) => x.event === 'link.load')).toHaveLength(after);
  });
});

// --- settings and CORS -----------------------------------------------------------

describe('the game server\'s settings', () => {
  it('with no REDIS_URL there is no link, and nothing is required', () => {
    const r = parseServerSettings({});
    expect(r.ok && r.settings.link).toBeUndefined();
    expect(r.ok && r.settings.portalOrigins).toEqual([]);
  });

  it('on the link, an address and a capacity are required', () => {
    const base = { REDIS_URL: 'redis://redis:6379' };
    expect(parseServerSettings(base).ok).toBe(false);
    expect(parseServerSettings({ ...base, HC_PUBLIC_ADDRESS: 'game.test:2567' }).ok).toBe(false);
    expect(parseServerSettings({ ...base, HC_PUBLIC_ADDRESS: 'game.test:2567', HC_CAPACITY: '0' }).ok).toBe(false);
    const ok = parseServerSettings({ ...base, HC_PUBLIC_ADDRESS: 'game.test:2567', HC_CAPACITY: '6', HC_REGION: 'eu' });
    expect(ok.ok && ok.settings).toMatchObject({ publicAddress: 'game.test:2567', region: 'eu', link: { capacity: 6 } });
  });

  it("reads its name: HC_SERVER_NAME, else Render's service name; unset or blank is none", () => {
    const [own, render] = ['Somewhere', 'render-service'];
    const r = parseServerSettings({ HC_SERVER_NAME: ` ${own} `, RENDER_SERVICE_NAME: render });
    expect(r.ok && r.settings.name).toBe(own);
    const fallback = parseServerSettings({ HC_SERVER_NAME: '  ', RENDER_SERVICE_NAME: render });
    expect(fallback.ok && fallback.settings.name).toBe(render);
    for (const env of [{}, { HC_SERVER_NAME: '  ' }]) {
      const none = parseServerSettings(env);
      expect(none.ok && none.settings.name).toBeUndefined();
    }
  });

  it("takes Render's hostname when no address is given, and refuses one with a scheme", () => {
    const r = parseServerSettings({ RENDER_EXTERNAL_HOSTNAME: 'game.onrender.com' });
    expect(r.ok && r.settings.publicAddress).toBe('game.onrender.com');
    expect(parseServerSettings({ HC_PUBLIC_ADDRESS: 'https://game.test' }).ok).toBe(false);
    expect(parseServerSettings({ HC_PORTAL_ORIGIN: 'https://portal.test/path' }).ok).toBe(false);
  });
});

describe("the game server's CORS", () => {
  const PORTAL = 'https://portal.test';
  it('names the Portal origin back and gives every other origin nothing', () => {
    expect(corsHeadersFor(PORTAL, [PORTAL])['Access-Control-Allow-Origin']).toBe(PORTAL);
    for (const origin of ['https://evil.test', `${PORTAL}.evil.test`, 'http://portal.test', null]) {
      expect(corsHeadersFor(origin, [PORTAL])).toEqual({});
    }
    expect(corsHeadersFor(PORTAL, [])).toEqual({});
  });
});
