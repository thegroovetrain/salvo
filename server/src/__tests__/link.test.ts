// The game server's side of the link (Story 13.3, AC 16): the announcement,
// "host this match" (sanitizing, the trusted options path, one arena per
// request id, the stale-request drop), the record hand-over, and that a Redis
// failure never throws out of the link. No Redis and no Colyseus process: the
// link runs against an in-memory port and a recording matchmaker.
import { afterEach, describe, expect, it } from 'vitest';
import {
  CONFIG,
  DEFAULT_SHIFT,
  LINK_KEYS,
  LINK_VERSION,
  NAME_MAX,
  SHIFT_IDS,
  type GameServerAnnouncement,
  type HostMatchReply,
  type HostMatchRequest,
  type MatchResultEnvelope,
} from '@salvo/shared';
import { corsHeadersFor } from '../cors.js';
import { SinkWriter, createAccountWriter, NullWriter } from '../game/accountWriter.js';
import type { MatchRecord } from '../game/matchRecord.js';
import { startLink, type Link, type LinkLoad } from '../link.js';
import {
  HostLedger,
  createOptionsFor,
  hostMatch,
  sanitizeHostRequest,
  type ArenaMaker,
  type HostRequest,
} from '../linkHost.js';
import type { LinkPort } from '../linkRedis.js';
import type { Logger } from '../log.js';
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
  nextRequest(): Promise<string | null> {
    // The request loop idles; the tests drive `handleRequest` directly.
    return new Promise((resolve) => setTimeout(() => resolve(null), 5));
  }
  async isOpen(openKey: string): Promise<boolean> {
    this.check();
    return this.open.has(openKey);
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
  private n = 0;

  async create(options: RoomOptions): Promise<{ roomId: string }> {
    if (this.failCreate) throw new Error('create failed');
    this.created.push(options);
    return { roomId: `room-${this.created.length}` };
  }
  async reserve(_arena: { roomId: string }, seats: Reserved[]): Promise<boolean[]> {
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

const links: Link[] = [];
function link(port: FakePort, maker: FakeMaker, over: { capacity?: number; load?: () => LinkLoad } = {}): Link {
  const l = startLink({
    port,
    maker,
    log: quiet,
    ...WHO,
    region: 'us',
    build: 'abc123',
    version: '9.9.9',
    capacity: over.capacity ?? 8,
    load: over.load ?? (() => ({ matches: 0, players: 0, tick: { p50: 1, p95: 2, max: 3 } })),
    announceEveryMs: 10_000,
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

  it('cannot even answer a request with no usable id or asker', () => {
    for (const raw of [undefined, null, 'text', [], { ...request(), id: 'has space' }, { ...request(), metaId: '../x' }, { ...request(), id: undefined }]) {
      expect(sanitizeHostRequest(raw)).toEqual({ kind: 'unreadable' });
    }
  });
});

describe('the trusted options path', () => {
  const PRIVATE = { mode: 'private', botFill: true, mapSeed: 4242 } as const;

  it('admits bot fill, the private mode and the map seed under the link ticket — with no dev options', () => {
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(createOptionsFor(okRequest(PRIVATE)), false);
    expect(sanitized).toMatchObject({ botFill: true, mode: 'private', mapSeed: 4242, expectedCaptains: 2 });
    expect(rejectedKeys).toEqual([]);
  });

  it('the same keys WITHOUT the ticket are stripped and reported, as from any client', () => {
    const { linkTicket: _ticket, ...bag } = createOptionsFor(okRequest(PRIVATE));
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(bag, false);
    expect(sanitized.botFill).toBeUndefined();
    expect(sanitized.mode).toBeUndefined();
    expect(sanitized.mapSeed).toBeUndefined();
    expect(rejectedKeys).toEqual(expect.arrayContaining(['botFill', 'mode', 'mapSeed']));
  });

  it('a guessed ticket is not the ticket, and is reported', () => {
    const bag: RoomOptions = { ...createOptionsFor(okRequest(PRIVATE)), linkTicket: 'guess' };
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(bag, false);
    expect(sanitized.botFill).toBeUndefined();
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

describe('refusals', () => {
  it('refuses when it is at capacity, creating nothing', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker, { capacity: 2, load: () => ({ matches: 2, players: 9, tick: { p50: 0, p95: 0, max: 0 } }) });
    openFor(port, 'req-1');
    await l.handleRequest(JSON.stringify(request()));
    expect(maker.created).toHaveLength(0);
    expect(port.replies[0].reply).toMatchObject({ ok: false, reason: 'full', id: 'req-1' });
  });

  it('answers a malformed request as a bad request, and drops an unaddressed one', async () => {
    const port = new FakePort();
    const maker = new FakeMaker();
    const l = link(port, maker);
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
    const l = link(port, new FakeMaker(), { load: () => ({ matches: 3, players: 40, tick: { p50: 4, p95: 9, max: 21 } }) });
    await l.announceOnce();
    const last = port.announced[port.announced.length - 1];
    expect(last.key).toBe(LINK_KEYS.server('gs1'));
    expect(last.ttlMs).toBeGreaterThan(0);
    const a = JSON.parse(last.json) as GameServerAnnouncement;
    expect(a).toMatchObject({ id: 'gs1', address: WHO.address, region: 'us', build: 'abc123', capacity: 8, matches: 3, players: 40 });
    // Counts and timings only: the whole key set, so a per-ship field or a
    // callsign cannot ride in unnoticed.
    expect(Object.keys(a).sort()).toEqual(
      ['address', 'build', 'capacity', 'id', 'matches', 'modes', 'players', 'pv', 'region', 'tick', 'v', 'version'].sort(),
    );
    expect(Object.keys(a.tick).sort()).toEqual(['max', 'p50', 'p95']);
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
