// The game server's own measurements (metrics.ts): the pure percentile math,
// the per-room step ring, the register / unregister lifecycle, the players
// count, and THE WHOLE SERVER'S TICK — every room's steps inside one tick
// period added up, over a rolling minute — which is what the admission gate
// reads (epic-13 amendment 15). There is no HTTP route to test: `/metrics` is
// gone (amendment 14 (a)).
//
// `matchMaker.stats.local` is a mutable-let export we cannot reassign from a
// test, so we mock `colyseus` with importActual + a controllable stats getter.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CONFIG } from '@salvo/shared';

const { fakeStats } = vi.hoisted(() => ({
  fakeStats: { mode: 'ok' as 'ok' | 'throw', local: { roomCount: 0, ccu: 0 } },
}));

vi.mock('colyseus', async (importActual) => {
  const actual = await importActual<typeof import('colyseus')>();
  return {
    ...actual,
    matchMaker: {
      ...actual.matchMaker,
      stats: {
        get local() {
          if (fakeStats.mode === 'throw') throw new Error('matchMaker unavailable');
          return fakeStats.local;
        },
      },
    },
  };
});

import {
  SERVER_LOAD_PERIODS,
  arenaCount,
  registerRoom,
  resetMetrics,
  roomTick,
  serverLoad,
  setDevTickOverride,
  localPlayers,
  nearestRank,
  computeTickPercentiles,
  round2,
  __setNowSource,
} from '../metrics.js';

const PERIOD = CONFIG.tick.simDtMs;
/** Where the hand-moved clock starts: well past zero, so "a minute ago" is a
 *  real period and not a negative one. */
const START = 10 * SERVER_LOAD_PERIODS;

let clock = 0;
const atPeriod = (n: number, offsetMs = 0): void => {
  clock = n * PERIOD + offsetMs;
};

beforeEach(() => {
  resetMetrics();
  atPeriod(START);
  __setNowSource(() => clock);
  fakeStats.mode = 'ok';
  fakeStats.local = { roomCount: 0, ccu: 0 };
});

describe('round2', () => {
  it('rounds to two decimals', () => {
    expect(round2(1.23456)).toBe(1.23);
    expect(round2(1.235)).toBe(1.24);
    expect(round2(4)).toBe(4);
  });
});

describe('nearestRank percentiles', () => {
  it('returns 0 for an empty array', () => {
    expect(nearestRank([], 50)).toBe(0);
    expect(nearestRank([], 95)).toBe(0);
  });

  it('handles a single sample', () => {
    expect(nearestRank([7], 50)).toBe(7);
    expect(nearestRank([7], 95)).toBe(7);
    expect(nearestRank([7], 100)).toBe(7);
  });

  it('uses nearest-rank on a known distribution 1..10', () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    // p50: ceil(0.5*10)=5 -> index 4 -> value 5
    expect(nearestRank(sorted, 50)).toBe(5);
    // p95: ceil(0.95*10)=10 -> index 9 -> value 10
    expect(nearestRank(sorted, 95)).toBe(10);
    // p100 -> value 10
    expect(nearestRank(sorted, 100)).toBe(10);
  });

  it('rounds rank up (p50 of 3 samples is the 2nd)', () => {
    // ceil(0.5*3)=2 -> index 1
    expect(nearestRank([10, 20, 30], 50)).toBe(20);
  });
});

describe('computeTickPercentiles', () => {
  it('is all zeros with a zero sample count when empty', () => {
    expect(computeTickPercentiles([])).toEqual({ p50: 0, p95: 0, max: 0, samples: 0 });
  });

  it('rounds ms to two decimals and reports sample count + max', () => {
    const out = computeTickPercentiles([1.111, 2.222, 3.333, 4.444]);
    expect(out.samples).toBe(4);
    expect(out.max).toBe(4.44);
    // sorts internally regardless of input order
    const shuffled = computeTickPercentiles([3.333, 1.111, 4.444, 2.222]);
    expect(shuffled).toEqual(out);
  });
});

describe("one room's step ring", () => {
  it('is bounded: past its capacity the newest samples replace the oldest', () => {
    const room = registerRoom('r1');
    // Fill until the count stops growing — that is the ring's capacity.
    let cap = 0;
    for (let i = 1; i <= 100_000; i++) {
      room.recordTick(1);
      const n = roomTick().samples;
      if (n === cap) break;
      cap = n;
    }
    expect(cap).toBeGreaterThan(0);
    expect(cap).toBeLessThan(100_000);
    // A whole ring of newer, larger values pushes every old one out.
    for (let i = 0; i < cap; i++) room.recordTick(500 + i);
    const tick = roomTick();
    expect(tick.samples).toBe(cap);
    expect(tick.max).toBe(500 + cap - 1);
    expect(tick.p50).toBeGreaterThanOrEqual(500);
  });

  it('combines samples across all registered rooms', () => {
    const a = registerRoom('a');
    const b = registerRoom('b');
    a.recordTick(10);
    a.recordTick(20);
    b.recordTick(30);
    b.recordTick(40);
    // combined sorted [10,20,30,40]: p50 is the 2nd, p95 the 4th
    expect(roomTick()).toEqual({ p50: 20, p95: 40, max: 40, samples: 4 });
  });
});

describe('register / unregister lifecycle', () => {
  it("counts the arenas registered, and removes a room's samples on unregister", () => {
    const a = registerRoom('a');
    const b = registerRoom('b');
    expect(arenaCount()).toBe(2);
    a.recordTick(10);
    b.recordTick(20);
    a.unregister();
    expect(arenaCount()).toBe(1);
    expect(roomTick()).toMatchObject({ samples: 1, max: 20 });
  });

  it('unregister is a no-op after the id was re-registered', () => {
    const first = registerRoom('a');
    first.recordTick(10);
    const second = registerRoom('a'); // re-register resets samples
    second.recordTick(99);
    first.unregister(); // stale handle must not evict the live room
    expect(arenaCount()).toBe(1);
    expect(roomTick()).toMatchObject({ samples: 1, max: 99 });
  });
});

describe('localPlayers', () => {
  it('reads the connection count from matchMaker.stats.local', () => {
    fakeStats.local = { roomCount: 3, ccu: 7 };
    expect(localPlayers()).toBe(7);
  });

  it('answers zero, never throws, when the matchmaker is unavailable', () => {
    fakeStats.mode = 'throw';
    expect(localPlayers()).toBe(0);
  });
});

describe("the whole server's tick", () => {
  it('an idle server reads no samples', () => {
    expect(serverLoad()).toEqual({ p50: 0, p95: 0, max: 0, samples: 0 });
  });

  it('ADDS UP the steps of every room that land in one tick period', () => {
    const a = registerRoom('a');
    const b = registerRoom('b');
    const c = registerRoom('c');
    atPeriod(START, 1);
    a.recordTick(4);
    atPeriod(START, PERIOD / 4);
    b.recordTick(5);
    atPeriod(START, PERIOD / 2);
    c.recordTick(6);
    atPeriod(START + 1);
    const load = serverLoad();
    expect(load.samples).toBe(1);
    expect(load.max).toBe(15);
    // ...while one match's step is still one match's step.
    expect(roomTick().max).toBe(6);
  });

  it('keeps separate periods separate', () => {
    const a = registerRoom('a');
    const b = registerRoom('b');
    atPeriod(START);
    a.recordTick(2);
    b.recordTick(3);
    atPeriod(START + 1);
    a.recordTick(10);
    b.recordTick(20);
    atPeriod(START + 2);
    a.recordTick(1);
    atPeriod(START + 3);
    // Three periods: 5, 30 and 1.
    expect(serverLoad()).toEqual({ p50: 5, p95: 30, max: 30, samples: 3 });
  });

  it('leaves out the period still being filled until it is over', () => {
    const a = registerRoom('a');
    atPeriod(START);
    a.recordTick(7);
    expect(serverLoad().samples).toBe(0);
    atPeriod(START + 1);
    expect(serverLoad()).toMatchObject({ samples: 1, max: 7 });
  });

  it('ages out what is older than the window, so the figure recovers once load drops', () => {
    const a = registerRoom('a');
    // A heavy stretch...
    for (let i = 0; i < 100; i++) {
      atPeriod(START + i);
      a.recordTick(80);
    }
    // ...then a light one, long enough to push the heavy one out of the window.
    for (let i = 100; i < 100 + SERVER_LOAD_PERIODS; i++) {
      atPeriod(START + i);
      a.recordTick(2);
    }
    atPeriod(START + 100 + SERVER_LOAD_PERIODS);
    expect(serverLoad()).toEqual({ p50: 2, p95: 2, max: 2, samples: SERVER_LOAD_PERIODS });
  });

  it('a server that stops stepping reads idle once its last minute has passed', () => {
    const a = registerRoom('a');
    for (let i = 0; i < 40; i++) {
      atPeriod(START + i);
      a.recordTick(80);
    }
    atPeriod(START + 40);
    expect(serverLoad().samples).toBe(40);
    // Nothing more is recorded: only the clock moves.
    atPeriod(START + 20 + SERVER_LOAD_PERIODS);
    expect(serverLoad().samples).toBe(20);
    atPeriod(START + 40 + SERVER_LOAD_PERIODS);
    expect(serverLoad()).toEqual({ p50: 0, p95: 0, max: 0, samples: 0 });
  });

  it('wraps past its capacity: only the newest window of periods is ever read', () => {
    const a = registerRoom('a');
    const total = SERVER_LOAD_PERIODS * 2 + 37;
    // Each period's sum is its own ordinal, so the survivors are known.
    for (let i = 0; i < total; i++) {
      atPeriod(START + i);
      a.recordTick(i + 1);
    }
    atPeriod(START + total);
    const survivors = Array.from({ length: SERVER_LOAD_PERIODS }, (_v, k) => total - SERVER_LOAD_PERIODS + 1 + k);
    expect(serverLoad()).toEqual(computeTickPercentiles(survivors));
  });

  it("survives a room leaving: the period sums are the server's, not a room's", () => {
    const a = registerRoom('a');
    atPeriod(START);
    a.recordTick(9);
    a.unregister();
    atPeriod(START + 1);
    expect(serverLoad()).toMatchObject({ samples: 1, max: 9 });
  });

  it('resetMetrics() clears it', () => {
    const a = registerRoom('a');
    atPeriod(START);
    a.recordTick(9);
    atPeriod(START + 1);
    resetMetrics();
    expect(serverLoad().samples).toBe(0);
  });
});

describe('the dev tick override', () => {
  it('replaces the figure — p50 = p95 = max, marked forced — until it is cleared', () => {
    const a = registerRoom('a');
    atPeriod(START);
    a.recordTick(3);
    atPeriod(START + 1);
    setDevTickOverride(44);
    expect(serverLoad()).toEqual({ p50: 44, p95: 44, max: 44, samples: 1, forced: true });
    setDevTickOverride(null);
    expect(serverLoad()).toEqual({ p50: 3, p95: 3, max: 3, samples: 1 });
  });

  it('stands on a server that has measured nothing, and resetMetrics() clears it', () => {
    setDevTickOverride(12);
    expect(serverLoad()).toMatchObject({ p95: 12, forced: true });
    resetMetrics();
    expect(serverLoad().samples).toBe(0);
  });
});
