// THE DOOR (Story 13.3, AC 7), over the in-memory stand-ins: the dev key on
// every play, queue, lobby and dev route — POSTs and streams alike — and the
// per-IP create throttle, counted once for every copy. No Redis, no game
// server: two apps share one set of fakes exactly as two copies share one
// Redis.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type PlayErrorResponse } from '@salvo/shared';
import { createApp } from '../app.js';
import { COUNTER_KEYS } from '../countersPort.js';
import { createGate, resolveSoloCreateLimit, throttleAddress, forwardedEntryCount } from '../createThrottle.js';
import { bearerOf, keyDoor, keyMatches } from '../door.js';
import type { FormRequest, FormResult } from '../formMatch.js';
import { LiveCounts } from '../liveness.js';
import { LOBBY_TIMING, LobbyService } from '../lobbyService.js';
import { LobbyStreams } from '../lobbyStreams.js';
import type { Former } from '../play.js';
import { queueFillSettings } from '../queueFill.js';
import { QueueService } from '../queueService.js';
import { QueueStreams } from '../queueStreams.js';
import { FakeCounters } from './fakeCounters.js';
import { memoryLog } from './fakeLink.js';
import { FakeLobbyStore } from './fakeLobby.js';
import { FakeClock, FakePush, FakeQueueStore, seat } from './fakeQueue.js';

const KEY = 'a-dev-key-for-the-tests';
const PORTAL = 'http://portal.test';
const WINDOW = 60_000;

class SeatingFormer implements Former {
  readonly requests: FormRequest[] = [];
  async form(request: FormRequest): Promise<FormResult> {
    this.requests.push(request);
    return {
      ok: true, serverId: 'gs1', address: 'game-1.test:2567', roomId: 'room-1',
      seats: request.captains.map((_c, i) => seat(i)),
    };
  }
}

/** What every copy of one stack shares — its "Redis". */
interface Shared {
  clock: FakeClock;
  counters: FakeCounters;
  queueStore: FakeQueueStore;
  lobbyStore: FakeLobbyStore;
  push: FakePush;
  former: SeatingFormer;
}

function shared(): Shared {
  const clock = new FakeClock();
  return {
    clock,
    counters: new FakeCounters(clock),
    queueStore: new FakeQueueStore(clock),
    lobbyStore: new FakeLobbyStore(clock),
    push: new FakePush(clock),
    former: new SeatingFormer(),
  };
}

interface CopyOptions {
  devKey?: string;
  limit?: number;
  proxyHops?: number;
}

interface Copy {
  base: string;
  log: ReturnType<typeof memoryLog>;
}

const open: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((close) => close()));
});

/** One Meta API copy with EVERY route family mounted. The tickers are never
 *  started: nothing here waits on a step. */
async function bootCopy(s: Shared, o: CopyOptions = {}): Promise<Copy> {
  const log = memoryLog();
  const queue = new QueueService({
    store: s.queueStore, push: s.push, former: s.former, log, fill: queueFillSettings({ HC_QUEUE_BOT_FILL: '30' }),
  });
  const queueStreams = new QueueStreams({ store: s.queueStore, push: s.push, cfg: queue.cfg, log, heartbeatMs: 20 });
  const lobbies = new LobbyService({ store: s.lobbyStore, push: s.push, former: s.former, log });
  const lobbyStreams = new LobbyStreams({ store: s.lobbyStore, push: s.push, log, recordTtlMs: LOBBY_TIMING.recordTtlMs, heartbeatMs: 20 });
  await queueStreams.start();
  await lobbyStreams.start();
  const door = keyDoor(o.devKey);
  const admitCreate = createGate({ counters: s.counters, limit: o.limit ?? 0, log, windowMs: WINDOW });
  const servers = async () => [];
  const app = createApp({
    build: { version: '9.9.9-test', build: 'abc123' },
    portalOrigins: [PORTAL],
    proxyHops: o.proxyHops,
    play: { former: s.former, door, admitCreate },
    queue: { queue, streams: queueStreams, door },
    lobby: { lobbies, streams: lobbyStreams, door, admitCreate },
    dev: { former: s.former, door, servers, metaId: 'meta-test', queue: () => queue.liveCounts(), lobbies: () => lobbies.aboard() },
    live: {
      servers,
      live: new LiveCounts({ servers, queue: () => queue.liveCounts(), lobbies: () => lobbies.aboard(), counters: s.counters, now: () => s.clock.now }),
    },
  });
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  open.push(async () => {
    await queueStreams.stop();
    await lobbyStreams.stop();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  });
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, log };
}

const options = (name = 'ADA') => ({ pv: PROTOCOL_VERSION, name, cls: 'bismarck', horn: 'standard' });
const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });

function post(base: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function kindOf(res: Response): Promise<string> {
  return ((await res.json()) as PlayErrorResponse).kind;
}

/** Every request a browser makes before a match, as [method, path, body]. The
 *  tickets are well-formed and name nobody: past the door each is answered by
 *  its own route (a 404, a 400, a 200) — never by the door. */
const TICKET = 'x'.repeat(32);
const GATED: Array<[method: 'GET' | 'POST', path: string, body?: unknown]> = [
  ['POST', '/play/solo', options()],
  ['POST', '/queue/join', options()],
  ['POST', '/queue/leave', { ticket: TICKET }],
  ['GET', `/queue/stream?ticket=${TICKET}`],
  ['POST', '/lobby/create', options()],
  ['POST', '/lobby/join', { ...options(), code: 'ABCDEF' }],
  ['POST', '/lobby/ready', { ticket: TICKET, ready: true }],
  ['POST', '/lobby/seed', { ticket: TICKET, text: 'x' }],
  ['POST', '/lobby/botfill', { ticket: TICKET, on: true }],
  ['POST', '/lobby/start', { ticket: TICKET }],
  ['POST', '/lobby/leave', { ticket: TICKET }],
  ['GET', `/lobby/stream?ticket=${TICKET}`],
  ['GET', '/dev/servers'],
  ['GET', '/dev/queue'],
  ['GET', '/dev/lobbies'],
  ['POST', '/dev/host', { captains: 1 }],
];

function ask(base: string, [method, path, body]: (typeof GATED)[number], headers: Record<string, string> = {}): Promise<Response> {
  return method === 'GET' ? fetch(`${base}${path}`, { headers }) : post(base, path, body, headers);
}

describe('the dev key — parsing and comparing', () => {
  it('reads only a Bearer token', () => {
    expect(bearerOf(`Bearer ${KEY}`)).toBe(KEY);
    for (const header of [undefined, '', KEY, `Basic ${KEY}`, `bearer ${KEY}`, 'Bearer ', `Bearer ${KEY} extra`]) {
      expect(bearerOf(header)).toBeUndefined();
    }
  });

  it('matches the key and nothing else, whatever the candidate’s length', () => {
    expect(keyMatches(KEY, KEY)).toBe(true);
    for (const candidate of [undefined, '', KEY.slice(0, -1), `${KEY}x`, KEY.toUpperCase(), 'x'.repeat(4096)]) {
      expect(keyMatches(candidate, KEY)).toBe(false);
    }
  });
});

describe('the door, with a dev key set', () => {
  it('refuses every play, queue, lobby and dev request without the key — POSTs and streams alike', async () => {
    const copy = await bootCopy(shared(), { devKey: KEY });
    for (const request of GATED) {
      const res = await ask(copy.base, request);
      expect(res.status, request[1]).toBe(401);
      expect(await kindOf(res), request[1]).toBe('unauthorized');
    }
  });

  it('refuses a wrong key, a key in the wrong scheme and a key in the URL', async () => {
    const copy = await bootCopy(shared(), { devKey: KEY });
    for (const headers of [bearer(`${KEY}x`), bearer(''), { Authorization: KEY }, { Authorization: `Basic ${KEY}` }]) {
      expect((await post(copy.base, '/play/solo', options(), headers)).status).toBe(401);
    }
    expect((await post(copy.base, `/play/solo?key=${KEY}`, options())).status).toBe(401);
    expect((await fetch(`${copy.base}/queue/stream?ticket=${TICKET}&key=${KEY}`)).status).toBe(401);
  });

  it('lets every one of them through with the key: each is then answered by its own route', async () => {
    const copy = await bootCopy(shared(), { devKey: KEY });
    for (const request of GATED) {
      const res = await ask(copy.base, request, bearer(KEY));
      expect(res.status, request[1]).not.toBe(401);
      await res.body?.cancel();
    }
  });

  it('a refused request reaches nothing behind the door', async () => {
    const s = shared();
    const copy = await bootCopy(s, { devKey: KEY, limit: 3 });
    await post(copy.base, '/play/solo', options());
    await post(copy.base, '/queue/join', options());
    await post(copy.base, '/lobby/create', options());
    expect(s.former.requests).toHaveLength(0);
    expect(s.counters.admits).toBe(0);
    expect((await (await fetch(`${copy.base}/liveness`)).json()).playersOnline).toBe(0);
  });

  it('leaves /health, /liveness and /metrics open', async () => {
    const copy = await bootCopy(shared(), { devKey: KEY });
    for (const path of ['/health', '/liveness', '/liveness?c=tab-12345678', '/metrics']) {
      expect((await fetch(`${copy.base}${path}`)).status, path).toBe(200);
    }
  });

  it('answers a browser’s preflight without the key, so the real request can follow', async () => {
    const copy = await bootCopy(shared(), { devKey: KEY });
    const res = await fetch(`${copy.base}/queue/stream?ticket=${TICKET}`, {
      method: 'OPTIONS',
      headers: { Origin: PORTAL, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(PORTAL);
    expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('authorization');
  });

  it('a 401 still carries the CORS verdict, so the Portal’s page can read it', async () => {
    const copy = await bootCopy(shared(), { devKey: KEY });
    const res = await post(copy.base, '/play/solo', options(), { Origin: PORTAL });
    expect(res.status).toBe(401);
    expect(res.headers.get('access-control-allow-origin')).toBe(PORTAL);
  });
});

describe('the door, with no dev key', () => {
  it('is open: no request needs a key, and one sent anyway is ignored', async () => {
    const copy = await bootCopy(shared());
    for (const request of GATED) {
      const bare = await ask(copy.base, request);
      expect(bare.status, request[1]).not.toBe(401);
      await bare.body?.cancel();
    }
    expect((await post(copy.base, '/play/solo', options(), bearer('anything'))).status).toBe(200);
  });
});

describe('the create throttle — parsing and the address', () => {
  it('reads the limit: a non-negative integer is honored, 0 turns it off, anything else is the default', () => {
    const fallback = resolveSoloCreateLimit(undefined);
    expect(fallback).toBeGreaterThan(0);
    expect(resolveSoloCreateLimit('')).toBe(fallback);
    expect(resolveSoloCreateLimit('   ')).toBe(fallback);
    expect(resolveSoloCreateLimit('0')).toBe(0);
    expect(resolveSoloCreateLimit(String(fallback + 5))).toBe(fallback + 5);
    for (const junk of ['-1', '2.5', 'six', 'NaN', '1e999']) expect(resolveSoloCreateLimit(junk)).toBe(fallback);
  });

  it('keys a bucket only on something shaped like an address', () => {
    for (const ip of ['203.0.113.7', '::1', '::ffff:10.0.0.9', '2001:db8::1']) expect(throttleAddress(ip)).toBe(ip);
    for (const ip of [undefined, '', 'x', 'not an address', '1.2.3.4, 5.6.7.8', 'a'.repeat(65)]) expect(throttleAddress(ip)).toBeNull();
  });

  it('counts forwarded entries without keeping them', () => {
    expect(forwardedEntryCount(undefined)).toBe(0);
    expect(forwardedEntryCount('')).toBe(0);
    expect(forwardedEntryCount('1.1.1.1')).toBe(1);
    expect(forwardedEntryCount('1.1.1.1, 2.2.2.2')).toBe(2);
    expect(forwardedEntryCount(['1.1.1.1', '2.2.2.2, 3.3.3.3'])).toBe(3);
  });
});

describe('the create throttle', () => {
  const LIMIT = 3;
  const solo = (copy: Copy, headers: Record<string, string> = {}) => post(copy.base, '/play/solo', options(), headers);

  it('admits the limit from one address, then refuses — counted ONCE across two copies', async () => {
    const s = shared();
    const a = await bootCopy(s, { limit: LIMIT });
    const b = await bootCopy(s, { limit: LIMIT });
    const statuses: number[] = [];
    for (let i = 0; i < LIMIT; i++) statuses.push((await solo(i % 2 === 0 ? a : b)).status);
    expect(statuses).toEqual(Array.from({ length: LIMIT }, () => 200));
    for (const copy of [a, b]) {
      const refused = await solo(copy);
      expect(refused.status).toBe(429);
      expect(await kindOf(refused)).toBe('throttled');
    }
    expect(s.former.requests).toHaveLength(LIMIT);
  });

  it('rolls the window: a create is admitted again once the oldest has aged out', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: LIMIT });
    for (let i = 0; i < LIMIT; i++) {
      expect((await solo(copy)).status).toBe(200);
      s.clock.advance(1000);
    }
    expect((await solo(copy)).status).toBe(429);
    // Just short of the first admit's expiry: still full.
    s.clock.advance(WINDOW - LIMIT * 1000 - 1);
    expect((await solo(copy)).status).toBe(429);
    // The first admit is now exactly one window old: it has expired.
    s.clock.advance(1);
    expect((await solo(copy)).status).toBe(200);
    expect((await solo(copy)).status).toBe(429);
  });

  it('a refusal uses no quota: a flood cannot keep an address locked out', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: LIMIT });
    for (let i = 0; i < LIMIT; i++) await solo(copy);
    for (let i = 0; i < 20; i++) expect((await solo(copy)).status).toBe(429);
    s.clock.advance(WINDOW);
    expect((await solo(copy)).status).toBe(200);
  });

  it('a lobby create shares the solo door’s bucket', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: LIMIT });
    expect((await solo(copy)).status).toBe(200);
    for (let i = 1; i < LIMIT; i++) expect((await post(copy.base, '/lobby/create', options())).status).toBe(200);
    const lobby = await post(copy.base, '/lobby/create', options());
    expect(lobby.status).toBe(429);
    expect(await kindOf(lobby)).toBe('throttled');
    expect((await solo(copy)).status).toBe(429);
  });

  it('never meters the queue, a join by code, a stream or a lobby action', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: 1 });
    expect((await solo(copy)).status).toBe(200);
    expect((await solo(copy)).status).toBe(429);
    for (let i = 0; i < 4; i++) expect((await post(copy.base, '/queue/join', options())).status).toBe(200);
    expect((await post(copy.base, '/lobby/join', { ...options(), code: 'ABCDEF' })).status).toBe(404);
    expect((await post(copy.base, '/lobby/ready', { ticket: TICKET, ready: true })).status).toBe(404);
    expect((await fetch(`${copy.base}/queue/stream?ticket=${TICKET}`)).status).toBe(404);
    expect(s.counters.admits).toBe(2);
  });

  it('runs AFTER the protocol gate: a stale bundle is told to refresh and uses no quota', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: 1 });
    for (let i = 0; i < 5; i++) {
      const stale = await post(copy.base, '/play/solo', { ...options(), pv: PROTOCOL_VERSION + 1 });
      expect(stale.status).toBe(409);
    }
    expect((await post(copy.base, '/lobby/create', { name: 'NO-PV' })).status).toBe(409);
    expect(s.counters.admits).toBe(0);
    expect((await solo(copy)).status).toBe(200);
  });

  it('a limit of 0 turns it off and asks Redis nothing', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: 0 });
    for (let i = 0; i < 12; i++) expect((await solo(copy)).status).toBe(200);
    expect(s.counters.admits).toBe(0);
  });

  it('with Redis away a create is "could not start a match", never a pass and never a crash', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: LIMIT });
    s.counters.down = true;
    for (const path of ['/play/solo', '/lobby/create']) {
      const res = await post(copy.base, path, options());
      expect(res.status, path).toBe(503);
      expect(await kindOf(res), path).toBe('unavailable');
    }
    expect(s.former.requests).toHaveLength(0);
  });

  it('logs the bucket’s shape on the first admit and on every refusal, and nothing in between', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: 2 });
    await solo(copy);
    await solo(copy);
    await solo(copy);
    await solo(copy);
    const shape = copy.log.lines.filter((l) => l.event === 'door.throttleShape').map((l) => l.fields.verdict);
    expect(shape).toEqual(['admitted', 'refused', 'refused']);
  });
});

describe('the create throttle — whose address', () => {
  const forwarded = (value: string) => ({ 'X-Forwarded-For': value });
  const solo = (copy: Copy, headers: Record<string, string> = {}) => post(copy.base, '/play/solo', options(), headers);

  it('with no trusted proxy the header is ignored: a client cannot pick its bucket', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: 2, proxyHops: 0 });
    expect((await solo(copy, forwarded('198.51.100.1'))).status).toBe(200);
    expect((await solo(copy, forwarded('198.51.100.2'))).status).toBe(200);
    // A third "address" is the same socket: refused.
    expect((await solo(copy, forwarded('198.51.100.3'))).status).toBe(429);
    for (const forged of ['198.51.100.1', '198.51.100.2', '198.51.100.3']) {
      expect(s.counters.size(COUNTER_KEYS.createThrottle(forged))).toBe(0);
    }
  });

  it('behind one trusted proxy the bucket is the entry THE PROXY appended — a forged entry to its left changes nothing', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: 2, proxyHops: 1 });
    // The proxy appends the address it really saw; the client typed the rest.
    expect((await solo(copy, forwarded('203.0.113.7'))).status).toBe(200);
    expect((await solo(copy, forwarded('10.9.9.9, 203.0.113.7'))).status).toBe(200);
    expect((await solo(copy, forwarded('fake-1, 10.8.8.8, 203.0.113.7'))).status).toBe(429);
    expect(s.counters.size(COUNTER_KEYS.createThrottle('203.0.113.7'))).toBe(2);
    expect(s.counters.size(COUNTER_KEYS.createThrottle('10.9.9.9'))).toBe(0);
  });

  it('keeps addresses independent: a throttled neighbor never blocks you', async () => {
    const s = shared();
    const copy = await bootCopy(s, { limit: 1, proxyHops: 1 });
    expect((await solo(copy, forwarded('203.0.113.7'))).status).toBe(200);
    expect((await solo(copy, forwarded('203.0.113.7'))).status).toBe(429);
    expect((await solo(copy, forwarded('203.0.113.8'))).status).toBe(200);
  });
});
