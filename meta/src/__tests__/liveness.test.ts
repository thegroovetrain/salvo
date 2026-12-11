// THE LIVE COUNTS (Story 6.6; moved to the Meta API by Story 13.3, AC 11): the
// pure fold and its I/O matrix, the `?c=` validator, the home viewers counted
// across copies, the short cache, and the open route. No Redis and no
// game server — the fold takes plain inputs, and two apps share one set of
// fakes exactly as two copies share one Redis.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameServerAnnouncement, LivenessPayload } from '@salvo/shared';
import { createApp } from '../app.js';
import {
  LIVENESS_CACHE_MS,
  LIVENESS_READ_TIMEOUT_MS,
  LiveCounts,
  PRESENCE_TTL_MS,
  foldLiveness,
  homeViewers,
  viewerIdOf,
  type LivenessSources,
  type QueueBlock,
  type ServerCounts,
} from '../liveness.js';
import { FakeCounters } from './fakeCounters.js';
import { announcement } from './fakeLink.js';
import { FakeClock } from './fakeQueue.js';

const NOW = 1_700_000_000_000;

const QUEUE: QueueBlock = { pooled: 0, min: 2, cap: 20, deadlineAt: null };

function server(over: Partial<ServerCounts> = {}): ServerCounts {
  return {
    region: 'us',
    address: 'game-1.test:2567',
    matches: 0,
    players: 0,
    modes: { standard: { players: 0, games: 0 }, soloVsAi: { players: 0, games: 0 } },
    ...over,
  };
}

function sources(over: Partial<LivenessSources> = {}): LivenessSources {
  return { servers: [], queue: { ...QUEUE }, lobbyCaptains: 0, ...over };
}

describe('foldLiveness — the I/O matrix', () => {
  it('sums match humans and queued captains into playersOnline and counts each match as a live game', () => {
    const p = foldLiveness(
      sources({
        servers: [server({ matches: 2, players: 15, modes: { standard: { players: 15, games: 2 }, soloVsAi: { players: 0, games: 0 } } })],
        queue: { ...QUEUE, pooled: 3 },
      }),
      NOW,
    );
    expect(p.playersOnline).toBe(18);
    expect(p.liveGames).toBe(2);
    expect(p.queue?.pooled).toBe(3);
    expect(p.modes.standard).toEqual({ players: 15, games: 2 });
    expect(p.serverNow).toBe(NOW);
  });

  it('an empty stack renders an honest zero, with a queue block — never a null', () => {
    const p = foldLiveness(sources(), NOW);
    expect(p).toEqual({
      playersOnline: 0,
      liveGames: 0,
      queue: QUEUE,
      modes: { standard: { players: 0, games: 0 }, soloVsAi: { players: 0, games: 0 } },
      serverNow: NOW,
      servers: [],
    } satisfies LivenessPayload);
  });

  it('carries the queue’s own block verbatim: the arm minimum, the cap, and the ABSOLUTE deadline', () => {
    const armed: QueueBlock = { pooled: 4, min: 1, cap: 16, deadlineAt: NOW + 42_000 };
    expect(foldLiveness(sources({ queue: armed }), NOW).queue).toEqual(armed);
    // A deadline in the past is reported as it is: the fold never invents one.
    const passed: QueueBlock = { ...armed, deadlineAt: NOW - 5 };
    expect(foldLiveness(sources({ queue: passed }), NOW).queue?.deadlineAt).toBe(NOW - 5);
    // Unarmed: no countdown that cannot fire is published.
    expect(foldLiveness(sources({ queue: { ...armed, deadlineAt: null } }), NOW).queue?.deadlineAt).toBeNull();
  });

  it('adds every game server up: the globals are the sum and the split is per mode', () => {
    const p = foldLiveness(
      sources({
        servers: [
          server({ matches: 3, players: 9, modes: { standard: { players: 7, games: 1 }, soloVsAi: { players: 2, games: 2 } } }),
          server({ matches: 5, players: 5, modes: { standard: { players: 0, games: 0 }, soloVsAi: { players: 5, games: 5 } } }),
        ],
      }),
      NOW,
    );
    expect(p.playersOnline).toBe(14);
    expect(p.liveGames).toBe(8);
    expect(p.modes).toEqual({ standard: { players: 7, games: 1 }, soloVsAi: { players: 7, games: 7 } });
  });

  it('counts a match in ANY phase: a server announcing matches with nobody aboard still has live games', () => {
    const p = foldLiveness(sources({ servers: [server({ matches: 2 })] }), NOW);
    expect(p.liveGames).toBe(2);
    expect(p.playersOnline).toBe(0);
  });

  it('a private match is a live game and its captains are online, in neither operator bucket', () => {
    // The server's totals include its private match; its split does not.
    const p = foldLiveness(
      sources({
        servers: [server({ matches: 2, players: 6, modes: { standard: { players: 4, games: 1 }, soloVsAi: { players: 0, games: 0 } } })],
      }),
      NOW,
    );
    expect(p.liveGames).toBe(2);
    expect(p.playersOnline).toBe(6);
    expect(p.modes.standard.games + p.modes.soloVsAi.games).toBe(1);
  });

  it('lobby captains count toward playersOnline and never as a live game or in a bucket', () => {
    const p = foldLiveness(sources({ lobbyCaptains: 3 }), NOW);
    expect(p.playersOnline).toBe(3);
    expect(p.liveGames).toBe(0);
    expect(p.modes).toEqual({ standard: { players: 0, games: 0 }, soloVsAi: { players: 0, games: 0 } });
  });

  it('queued captains are in neither operator bucket, and the queue is never a live game', () => {
    const p = foldLiveness(sources({ queue: { ...QUEUE, pooled: 7 } }), NOW);
    expect(p.playersOnline).toBe(7);
    expect(p.liveGames).toBe(0);
    expect(p.modes.standard.players + p.modes.soloVsAi.players).toBe(0);
  });

  it('is pure: the same input twice gives an equal payload and mutates nothing', () => {
    const input = sources({ servers: [server({ matches: 1, players: 2 })], queue: { ...QUEUE, pooled: 1 }, lobbyCaptains: 1 });
    const before = structuredClone(input);
    const a = foldLiveness(input, NOW, 2);
    const b = foldLiveness(input, NOW, 2);
    expect(a).toEqual(b);
    expect(input).toEqual(before);
    // A FRESH queue object each fold: nothing the caller holds is handed out.
    expect(a.queue).not.toBe(input.queue);
    expect(a.queue).not.toBe(b.queue);
  });
});

describe('foldLiveness — the public server rows', () => {
  it('one online row per fresh announcement, carrying its address', () => {
    const p = foldLiveness(
      sources({ servers: [server({ region: 'us', address: 'a.test:1' }), server({ region: 'eu', address: 'b.test:2' })] }),
      NOW,
    );
    expect(p.servers).toHaveLength(2);
    expect(p.servers.every((row) => row.status === 'online')).toBe(true);
    expect(p.servers.map((row) => row.address).sort()).toEqual(['a.test:1', 'b.test:2']);
  });

  it('a server alone in its region is named by the region; two sharing one are numbered by sorted address', () => {
    const lone = foldLiveness(sources({ servers: [server({ region: 'us', address: 'a.test' })] }), NOW);
    expect(lone.servers.map((row) => row.name)).toEqual(['US']);

    const pair = [server({ region: 'us', address: 'z.test' }), server({ region: 'us', address: 'a.test' })];
    const shared = foldLiveness(sources({ servers: pair }), NOW);
    const [first, second] = shared.servers;
    expect(first.name).not.toBe(second.name);
    expect(first.name.startsWith('US ')).toBe(true);
    expect(second.name.startsWith('US ')).toBe(true);
    // The number follows the address, not the announcement order.
    expect(foldLiveness(sources({ servers: [...pair].reverse() }), NOW).servers).toEqual(shared.servers);
  });

  it('the order is stable: the same servers in any order give the same rows', () => {
    const list = [server({ region: 'us', address: 'b' }), server({ region: 'eu', address: 'c' }), server({ region: 'us', address: 'a' })];
    const a = foldLiveness(sources({ servers: list }), NOW).servers;
    const b = foldLiveness(sources({ servers: [...list].reverse() }), NOW).servers;
    expect(a).toEqual(b);
  });

  it('several live announcements from one address are ONE row (an old and a new instance during a deploy)', () => {
    const p = foldLiveness(
      sources({ servers: [server({ address: 'a.test:1', matches: 1 }), server({ address: 'a.test:1', matches: 2 })] }),
      NOW,
    );
    expect(p.servers).toHaveLength(1);
    expect(p.servers[0].address).toBe('a.test:1');
    // Both instances' matches still count: each runs its own.
    expect(p.liveGames).toBe(3);
  });

  it('a server is named by its own name when it announces one, else by its region', () => {
    const name = 'Somewhere';
    const named = foldLiveness(sources({ servers: [server({ region: 'us', name, address: 'a.test' })] }), NOW);
    expect(named.servers.map((row) => row.name)).toEqual([name]);
    const bare = foldLiveness(sources({ servers: [server({ region: 'us', address: 'a.test' })] }), NOW);
    expect(bare.servers.map((row) => row.name)).toEqual(['US']);
  });

  it('two different servers sharing a name are numbered; one server in two instances is not', () => {
    const name = 'Somewhere';
    const pair = foldLiveness(
      sources({ servers: [server({ name, address: 'z.test' }), server({ name, address: 'a.test' })] }),
      NOW,
    );
    const names = pair.servers.map((row) => row.name);
    expect(new Set(names).size).toBe(2);
    expect(names.every((n) => n.startsWith(`${name} `) && n !== name)).toBe(true);
    const twins = foldLiveness(sources({ servers: [server({ name, address: 'a.test' }), server({ name, address: 'a.test' })] }), NOW);
    expect(twins.servers.map((row) => row.name)).toEqual([name]);
  });

  it('during a rollout a named announcement beats the region fallback from the same address, in either order', () => {
    // Sorts after the upper-cased region, so a smallest-label pick would lose it.
    const name = 'zz-named';
    const named = server({ name, address: 'a.test:1' });
    const bare = server({ address: 'a.test:1' });
    for (const servers of [[named, bare], [bare, named]]) {
      expect(foldLiveness(sources({ servers }), NOW).servers.map((row) => row.name)).toEqual([name]);
    }
    // Two named instances disagreeing: the same pick whatever the order.
    const other = server({ name: 'aa-named', address: 'a.test:1' });
    const a = foldLiveness(sources({ servers: [named, other] }), NOW).servers;
    const b = foldLiveness(sources({ servers: [other, named] }), NOW).servers;
    expect(a).toHaveLength(1);
    expect(a).toEqual(b);
  });

  it('addresses differing only in case are one server, shown as registered', () => {
    const name = 'Somewhere';
    const p = foldLiveness(sources({ servers: [server({ name, address: 'Game.Test:1' }), server({ name, address: 'game.test:1' })] }), NOW);
    expect(p.servers).toHaveLength(1);
    expect(['Game.Test:1', 'game.test:1']).toContain(p.servers[0].address);
    const one = foldLiveness(sources({ servers: [server({ name, address: 'Game.Test:1' })] }), NOW);
    expect(one.servers[0].address).toBe('Game.Test:1');
  });

  it('a row carries exactly a name, a status and an address — no ops figure leaks', () => {
    const full = announcement({ region: 'us', address: 'game-1.test:2567', matches: 3, players: 9 });
    const p = foldLiveness(sources({ servers: [full] }), NOW);
    expect(p.servers).toHaveLength(1);
    expect(Object.keys(p.servers[0]).sort()).toEqual(['address', 'name', 'status']);
  });
});

describe('foldLiveness — a malformed number never poisons the payload', () => {
  const bad = [Number.NaN, Number.POSITIVE_INFINITY, undefined, 'lots', null] as unknown as number[];

  it('treats a non-finite or missing count as 0 rather than a NaN in the register', () => {
    for (const v of bad) {
      const p = foldLiveness(
        sources({
          servers: [server({ matches: v, players: v }), server({ matches: 1, players: 4 })],
          lobbyCaptains: v,
          queue: { ...QUEUE, pooled: v },
        }),
        NOW,
        v,
      );
      expect(p.playersOnline).toBe(4);
      expect(p.liveGames).toBe(1);
    }
  });

  it('never reports a negative population', () => {
    const p = foldLiveness(sources({ servers: [server({ matches: -3, players: -9 })], lobbyCaptains: -2 }), NOW, -5);
    expect(p.playersOnline).toBe(0);
    expect(p.liveGames).toBe(0);
  });

  it('a server with no split still counts in the globals', () => {
    const noSplit = { matches: 2, players: 3 } as unknown as ServerCounts;
    const p = foldLiveness(sources({ servers: [noSplit] }), NOW);
    expect(p.playersOnline).toBe(3);
    expect(p.liveGames).toBe(2);
    expect(p.modes).toEqual({ standard: { players: 0, games: 0 }, soloVsAi: { players: 0, games: 0 } });
    expect(p.servers).toEqual([]);
  });
});

describe('foldLiveness — the home-screen term is an input, never a side effect', () => {
  it('adds home viewers to playersOnline and to NOTHING else', () => {
    const base = sources({ servers: [server({ matches: 1, players: 4, modes: { standard: { players: 4, games: 1 }, soloVsAi: { players: 0, games: 0 } } })] });
    const without = foldLiveness(base, NOW);
    const withViewers = foldLiveness(base, NOW, 6);
    expect(withViewers.playersOnline).toBe(without.playersOnline + 6);
    expect({ ...withViewers, playersOnline: 0 }).toEqual({ ...without, playersOnline: 0 });
  });

  it('counts viewers on a completely empty stack — the launch-day case', () => {
    expect(foldLiveness(sources(), NOW, 1).playersOnline).toBe(1);
  });

  it('defaults to 0', () => {
    expect(foldLiveness(sources(), NOW).playersOnline).toBe(0);
  });
});

describe('viewerIdOf — strict validation of ?c=', () => {
  it('accepts the shapes a client actually mints', () => {
    for (const id of ['3f2b1c9e-8a7d-4e6f-9b0a-1c2d3e4f5a6b', 'a1b2c3d4e5f60718293a4b5c6d7e8f90', 'AbC_dEf-123456']) {
      expect(viewerIdOf({ c: id })).toBe(id);
    }
  });

  it('treats an ABSENT c as legitimate — a smoke, a curl and an operator are not counted', () => {
    expect(viewerIdOf({})).toBeNull();
    expect(viewerIdOf(undefined)).toBeNull();
    expect(viewerIdOf(null)).toBeNull();
  });

  it('rejects out-of-bounds lengths', () => {
    expect(viewerIdOf({ c: 'short' })).toBeNull();
    expect(viewerIdOf({ c: 'x'.repeat(200) })).toBeNull();
  });

  it('rejects anything outside the URL-safe alphabet', () => {
    for (const id of ['has space 123', 'semi;colon123', 'star*glob1234', 'colon:sep1234', 'new\nline12345', 'slash/1234567']) {
      expect(viewerIdOf({ c: id })).toBeNull();
    }
  });

  it('rejects a REPEATED ?c=a&c=b, which arrives as an array', () => {
    expect(viewerIdOf({ c: ['tab-aaaaaaaa', 'tab-bbbbbbbb'] })).toBeNull();
    expect(viewerIdOf({ c: { nested: 'tab-aaaaaaaa' } })).toBeNull();
  });
});

describe('homeViewers — record, then count, across every copy', () => {
  it('degrades to 0 rather than throwing when Redis fails', async () => {
    const counters = new FakeCounters(new FakeClock());
    counters.down = true;
    expect(await homeViewers(counters, ['tab-aaaaaaaa'])).toBe(0);
  });
});

/** A LiveCounts over scripted sources, counting its reads. */
function liveWorld(clock = new FakeClock(), counters = new FakeCounters(clock), apiName?: string) {
  const w = {
    clock,
    counters,
    reads: 0,
    servers: [] as GameServerAnnouncement[],
    queue: { ...QUEUE } as QueueBlock,
    lobbies: 0,
    fail: false,
    /** When set, a registry read waits on it. */
    gate: undefined as Promise<void> | undefined,
    live: undefined as unknown as LiveCounts,
  };
  w.live = new LiveCounts({
    servers: async () => {
      w.reads++;
      if (w.gate !== undefined) await w.gate;
      if (w.fail) throw new Error('redis is down');
      return w.servers;
    },
    queue: async () => w.queue,
    lobbies: async () => w.lobbies,
    counters,
    apiName,
    now: () => clock.now,
  });
  return w;
}

describe('LiveCounts — the short cache', () => {
  it('reads the stack once and serves every poll inside the window from it', async () => {
    const w = liveWorld();
    w.servers = [announcement({ matches: 1, players: 2 })];
    await w.live.payload();
    w.servers = [announcement({ matches: 9, players: 9 })];
    w.clock.advance(LIVENESS_CACHE_MS - 1);
    const cached = await w.live.payload();
    expect(w.reads).toBe(1);
    expect(cached.liveGames).toBe(1);
  });

  it('reads again once the window has passed', async () => {
    const w = liveWorld();
    await w.live.payload();
    w.servers = [announcement({ matches: 4, players: 0 })];
    w.clock.advance(LIVENESS_CACHE_MS);
    expect((await w.live.payload()).liveGames).toBe(4);
    expect(w.reads).toBe(2);
  });

  it('re-stamps serverNow on a CACHED response — a stale clock is phantom skew', async () => {
    const w = liveWorld();
    const first = await w.live.payload();
    w.clock.advance(LIVENESS_CACHE_MS - 1);
    const second = await w.live.payload();
    expect(w.reads).toBe(1);
    expect(second.serverNow).toBe(first.serverNow + LIVENESS_CACHE_MS - 1);
  });

  it('invalidates rather than pins the cache when the clock steps backwards', async () => {
    const w = liveWorld();
    await w.live.payload();
    w.clock.advance(-60_000);
    await w.live.payload();
    expect(w.reads).toBe(2);
  });

  it('does not cache a failed read, and the next caller retries', async () => {
    const w = liveWorld();
    w.fail = true;
    await expect(w.live.payload()).rejects.toThrow();
    w.fail = false;
    expect((await w.live.payload()).liveGames).toBe(0);
    expect(w.reads).toBe(2);
  });

  it('collapses CONCURRENT pollers inside one read’s latency onto one read', async () => {
    const w = liveWorld();
    let release!: () => void;
    w.gate = new Promise<void>((r) => (release = r));
    const polls = Array.from({ length: 8 }, (_v, i) => w.live.payload(`tab-${i}aaaaaaa`));
    release();
    const payloads = await Promise.all(polls);
    expect(w.reads).toBe(1);
    // ...and every one of them was still recorded as a viewer.
    expect(Math.max(...payloads.map((p) => p.playersOnline))).toBe(8);
  });

  it('dates the cache from when the read STARTED: a reader one window later gets a real read however long the last one took', async () => {
    const w = liveWorld();
    let release!: () => void;
    w.gate = new Promise<void>((r) => (release = r));
    const slow = w.live.payload();
    const latency = Math.floor(LIVENESS_CACHE_MS / 4); // the read took this long
    w.clock.advance(latency);
    release();
    await slow;
    w.gate = undefined;
    w.clock.advance(LIVENESS_CACHE_MS - latency);
    await w.live.payload();
    expect(w.reads).toBe(2);
  });

  it('a read that hangs past the read timeout FAILS (and is not left in the air for the next caller)', async () => {
    vi.useFakeTimers();
    try {
      const w = liveWorld();
      w.gate = new Promise<void>(() => undefined); // never answers
      const hung = w.live.payload();
      const failed = expect(hung).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(LIVENESS_READ_TIMEOUT_MS);
      await failed;
      w.gate = undefined;
      expect((await w.live.payload()).liveGames).toBe(0);
      expect(w.reads).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('LiveCounts — the counts are cached, the viewer count is NOT', () => {
  it('sums every source and the home viewers into playersOnline', async () => {
    const w = liveWorld();
    w.servers = [announcement({ matches: 1, players: 4 })];
    w.queue = { ...QUEUE, pooled: 2 };
    w.lobbies = 3;
    expect((await w.live.payload('tab-aaaaaaaa')).playersOnline).toBe(10);
  });

  it('RECORDS THE HEARTBEAT ON A CACHE HIT — else a viewer silently ages out', async () => {
    const w = liveWorld();
    await w.live.payload('tab-aaaaaaaa');
    // Polls land inside warm cache windows for longer than the expiry.
    const step = LIVENESS_CACHE_MS - 1;
    for (let t = 0; t < PRESENCE_TTL_MS * 2; t += step) {
      w.clock.advance(step);
      expect((await w.live.payload('tab-aaaaaaaa')).playersOnline).toBe(1);
    }
  });

  it('a first-time visitor is in the number they are shown, even inside a warm cache', async () => {
    const w = liveWorld();
    expect((await w.live.payload('tab-aaaaaaaa')).playersOnline).toBe(1);
    expect((await w.live.payload('tab-bbbbbbbb')).playersOnline).toBe(2);
    expect(w.reads).toBe(1);
  });

  it('serves the payload with the other counts intact when the viewer count cannot be read', async () => {
    const w = liveWorld();
    w.servers = [announcement({ matches: 2, players: 5 })];
    w.counters.down = true;
    const p = await w.live.payload('tab-aaaaaaaa');
    expect(p.playersOnline).toBe(5);
    expect(p.liveGames).toBe(2);
  });

  it('TWO COPIES share one viewer count: a tab seen by one is counted by the other', async () => {
    const clock = new FakeClock();
    const counters = new FakeCounters(clock);
    const a = liveWorld(clock, counters);
    const b = liveWorld(clock, counters);
    await a.live.payload('tab-aaaaaaaa');
    await b.live.payload('tab-bbbbbbbb');
    expect((await a.live.payload()).playersOnline).toBe(2);
    expect((await b.live.payload()).playersOnline).toBe(2);
    // The same tab polling through BOTH copies is still one viewer.
    await a.live.payload('tab-bbbbbbbb');
    expect((await b.live.payload()).playersOnline).toBe(2);
    // ...and both forget a tab that stopped, at the same moment.
    clock.advance(PRESENCE_TTL_MS);
    expect((await a.live.payload()).playersOnline).toBe(0);
    expect((await b.live.payload()).playersOnline).toBe(0);
  });
});

describe('GET /liveness', () => {
  const open: Array<() => Promise<void>> = [];
  afterEach(async () => {
    await Promise.all(open.splice(0).map((close) => close()));
  });

  async function boot(w: ReturnType<typeof liveWorld>): Promise<string> {
    const app = createApp({
      build: { version: '9.9.9-test', build: 'abc123' },
      portalOrigins: ['http://portal.test'],
      live: { live: w.live },
    });
    const listening: Server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => listening.once('listening', () => r()));
    open.push(() => new Promise<void>((r) => listening.close(() => r())));
    return `http://127.0.0.1:${(listening.address() as AddressInfo).port}`;
  }

  it('serves the payload, uncacheable, and readable from the Portal’s origin', async () => {
    const w = liveWorld();
    w.servers = [announcement({ matches: 1, players: 2 })];
    const base = await boot(w);
    const res = await fetch(`${base}/liveness`, { headers: { Origin: 'http://portal.test' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBe('http://portal.test');
    const body = (await res.json()) as LivenessPayload;
    expect(Object.keys(body).sort()).toEqual(['liveGames', 'modes', 'playersOnline', 'queue', 'serverNow', 'servers']);
    expect(body.servers.map((row) => Object.keys(row).sort())).toEqual([['address', 'name', 'status']]);
    expect(body.liveGames).toBe(1);
  });

  it('carries this Meta API’s own name as apiName when it has one, and no apiName when it has none', async () => {
    const named = await boot(liveWorld(undefined, undefined, 'meta-test-name'));
    expect(((await (await fetch(`${named}/liveness`)).json()) as LivenessPayload).apiName).toBe('meta-test-name');
    const unnamed = await boot(liveWorld());
    expect(Object.keys((await (await fetch(`${unnamed}/liveness`)).json()) as LivenessPayload)).not.toContain('apiName');
  });

  it('counts a tab by its ?c= and no ?c= value can ever break the payload', async () => {
    const w = liveWorld();
    const base = await boot(w);
    expect(((await (await fetch(`${base}/liveness?c=tab-aaaaaaaa`)).json()) as LivenessPayload).playersOnline).toBe(1);
    for (const query of ['?c=', '?c=short', `?c=${'x'.repeat(500)}`, '?c=a&c=b', '?c=has%20space123', '?c[]=tab-aaaaaaaa', '?other=1']) {
      const res = await fetch(`${base}/liveness${query}`);
      expect(res.status, query).toBe(200);
      expect(((await res.json()) as LivenessPayload).playersOnline, query).toBe(1);
    }
  });

  it('answers 503, not a crash, when the counts cannot be read', async () => {
    const w = liveWorld();
    w.fail = true;
    const base = await boot(w);
    expect((await fetch(`${base}/liveness`)).status).toBe(503);
  });

  it('has no public /metrics: the operator’s numbers are behind the dev routes', async () => {
    const w = liveWorld();
    w.servers = [announcement({ id: 'gs1', matches: 2, players: 3 })];
    const base = await boot(w);
    const res = await fetch(`${base}/metrics`);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('gs1');
  });
});
