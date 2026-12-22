// The loop against Redis in memory and a generator that costs nothing: asks
// before stock, what refills it and what never touches it, and that nothing —
// a bad ask, a map that cannot be made, a Redis outage — ends it.

import { deserialize } from 'node:v8';
import { gunzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAP_STOCK_KEYS,
  MAP_STOCK_TIMING,
  MapGenerationError,
  isMapEntry,
  stockTarget,
  type CountedMap,
  type MapEntry,
} from '@salvo/shared';
import type { LogFields } from '../log.js';
import { MapMaker } from '../maker.js';
import { FakePort } from './fakePort.js';

const STOCK_SEED = 987_654_321;

interface Line {
  level: 'info' | 'warn';
  event: string;
  fields: LogFields;
}

/** A tiny ocean with no island: real enough for the nav grid. */
function tinyMap(): CountedMap {
  const height = new Uint8Array(4);
  const raster = { n: 2, cell: 1, x0: 0, y0: 0, seaLevel: 0, peak: 1, height, pyramid: [{ n: 2, cells: height }] };
  return { map: { radius: 200, spawnRing: 100, islands: [], heightRaster: raster }, draws: 1 };
}

let port: FakePort;
let lines: Line[];
let seeds: number[];
/** Runs inside the generator, before it answers: the middle of a map. */
let during: (seed: number) => void;
/** The pauses the loop took after a Redis failure. */
let pauses: number;
let maker: MapMaker;

function build(): MapMaker {
  return new MapMaker({
    port,
    log: {
      info: (event, fields = {}) => void lines.push({ level: 'info', event, fields }),
      warn: (event, fields = {}) => void lines.push({ level: 'warn', event, fields }),
    },
    generate: (seed) => {
      seeds.push(seed);
      during(seed);
      return tinyMap();
    },
    newSeed: () => STOCK_SEED,
    pause: async () => void (pauses += 1),
  });
}

beforeEach(() => {
  port = new FakePort();
  lines = [];
  seeds = [];
  pauses = 0;
  during = () => undefined;
  maker = build();
});

async function steps(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await maker.step();
}

/** Passes until one adds nothing to the ready list. */
async function fill(): Promise<void> {
  let before = -1;
  while (port.ready.length !== before) {
    before = port.ready.length;
    await maker.step();
  }
}

const linesOf = (event: string): Line[] => lines.filter((l) => l.event === event);

function entryIn(bytes: Uint8Array): MapEntry {
  const entry: unknown = deserialize(gunzipSync(bytes));
  if (!isMapEntry(entry)) throw new Error('not a map entry');
  return entry;
}

function answered(id: string, serverId = 'gs1'): MapEntry {
  const reply = port.replies(serverId).find((r) => r.id === id);
  if (reply === undefined || !reply.ok) throw new Error(`no map for ${id}`);
  return entryIn(reply.entry);
}

describe('the stock', () => {
  it('fills one map a pass up to the target and stops there', async () => {
    await maker.step();
    expect(port.ready.length).toBe(1);
    await fill();
    expect(port.ready.length).toBe(stockTarget(0));
    await steps(3);
    expect(port.ready.length).toBe(stockTarget(0));
  });

  it('refills what a game server took', async () => {
    await fill();
    const full = port.ready.length;
    port.take();
    port.take();
    await fill();
    expect(port.ready.length).toBe(full);
  });

  it('grows with the live game servers and is never shortened when they go', async () => {
    port.setServers('gs1', 'gs2');
    await fill();
    const most = port.ready.length;
    expect(most).toBe(stockTarget(2));
    port.setServers('gs1');
    await steps(3);
    expect(port.ready.length).toBe(most);
    expect(port.index.size).toBe(2); // the index is read, never tidied
  });

  it('keeps the last good count when the count fails', async () => {
    port.setServers('gs1');
    await fill();
    port.countDown = true;
    port.take();
    await fill();
    expect(port.ready.length).toBe(stockTarget(1));
    expect(linesOf('maps.redis').filter((l) => l.level === 'warn')).toEqual([]);
  });

  it('restarts the list expiry on a pass that adds nothing', async () => {
    await fill();
    port.expiries.clear();
    await maker.step();
    expect(port.expiries.get(MAP_STOCK_KEYS.ready)).toBe(MAP_STOCK_TIMING.readyTtlMs);
  });

  it('holds readable entries, and says once that it is filled', async () => {
    await fill();
    port.take();
    await fill();
    for (const bytes of port.ready) expect(entryIn(bytes).seed).toBe(STOCK_SEED);
    expect(linesOf('maps.filled').length).toBe(1);
  });
});

describe('an asked-for map', () => {
  it('comes before the stock, goes to its asker alone, and leaves the stock as it was', async () => {
    port.setServers('gs1', 'gs2');
    port.ask('room-1', { seed: 7 }, 'gs2');
    port.ask('room-2', { seed: 8 }, 'gs1');
    await steps(2);
    expect(answered('room-1', 'gs2').seed).toBe(7);
    expect(answered('room-2', 'gs1').seed).toBe(8);
    expect(port.ready.length).toBe(0);
    expect(port.expiries.get(MAP_STOCK_KEYS.replies('gs1'))).toBe(MAP_STOCK_TIMING.replyTtlMs);
  });

  it('that arrives while a stock map is being made is the next one made', async () => {
    during = (seed) => {
      if (seed === STOCK_SEED && seeds.length === 2) port.ask('room-1', { seed: 7 });
    };
    await steps(4);
    expect(seeds).toEqual([STOCK_SEED, STOCK_SEED, 7, STOCK_SEED]);
    expect(answered('room-1').seed).toBe(7);
  });

  it('asked again while still queued is made once, and other asks keep their place', async () => {
    port.ask('room-1', { seedText: 'bänanas' });
    port.ask('room-2', { seed: 8 });
    port.ask('room-1', { seedText: 'bänanas' });
    port.ask('room-3', { seed: 9 });
    port.ask('room-1', { seedText: 'bänanas' });
    await steps(3);
    expect(port.replies().map((r) => r.id)).toEqual(['room-1', 'room-2', 'room-3']);
    expect(port.wanted).toEqual([]);
  });

  it('asked again after its reply, by a room still waiting, is made again: the reply was lost', async () => {
    port.ask('room-1', { seed: 7 });
    await maker.step();
    port.ask('room-1', { seed: 7 });
    await maker.step();
    expect(port.replies().map((r) => r.ok && entryIn(r.entry).seed)).toEqual([7, 7]);
  });

  it('that nobody waits for any more is skipped with one line, and the next is made', async () => {
    port.ask('room-1', { seed: 7 });
    port.ask('room-1', { seed: 7 });
    port.stopWaiting('room-1');
    port.ask('room-2', { seed: 8 });
    await steps(2);
    expect(seeds).toEqual([8]);
    expect(port.replies().map((r) => r.id)).toEqual(['room-2']);
    expect(linesOf('map.wanted')).toEqual([{ level: 'info', event: 'map.wanted', fields: { state: 'stale', id: 'room-1' } }]);
  });

  it('whose wait is all but over is not made: the ask behind it is', async () => {
    port.ask('room-1', { seed: 7 });
    port.left.set(MAP_STOCK_KEYS.open('room-1'), 50);
    port.ask('room-2', { seed: 8 });
    await steps(2);
    expect(seeds).toEqual([8]);
    expect(port.replies().map((r) => r.id)).toEqual(['room-2']);
  });

  it('that cannot be made is answered with a failure and the loop goes on', async () => {
    during = (seed) => {
      if (seed === 7) throw new Error('boom');
    };
    port.ask('room-1', { seed: 7 });
    port.ask('room-2', { seed: 8 });
    await steps(2);
    expect(port.replies()[0]).toMatchObject({ id: 'room-1', ok: false });
    expect(answered('room-2').seed).toBe(8);
    expect(linesOf('map.failed').map((l) => l.fields.id)).toEqual(['room-1']);
  });

  it('that does not read is logged and dropped', async () => {
    port.wanted.push('not json', JSON.stringify({ id: 'room-1' }));
    port.ask('room-2', { seed: 8 });
    await steps(3);
    expect(linesOf('map.wanted').length).toBe(2);
    expect(port.replies().map((r) => r.id)).toEqual(['room-2']);
  });
});

describe('the look at the wanted list', () => {
  it('does not wait while the stock fills, and waits once it is full', async () => {
    await fill();
    port.looks.length = 0;
    await steps(3);
    expect(port.looks).toEqual(['waiting', 'waiting', 'waiting']);
    port.take();
    port.take();
    port.looks.length = 0;
    await steps(3);
    expect(port.looks).toEqual(['waiting', 'at once', 'waiting']);
  });

  it('waits after a stock map that could not be made: no busy loop', async () => {
    await steps(2); // filling: the next look is at once
    during = () => {
      throw new Error('boom');
    };
    port.looks.length = 0;
    await steps(4);
    expect(port.looks).toEqual(['at once', 'waiting', 'waiting', 'waiting']);
  });

  it('is followed by a pause on every pass a Redis failure ends, filling or not', async () => {
    await steps(2);
    port.down = true;
    await steps(3);
    expect(pauses).toBe(3);
    port.down = false;
    port.full = true; // reads answer, the append does not
    await steps(3);
    expect(pauses).toBe(6);
  });
});

describe('the seed of a stocked map', () => {
  it('is in no line, made or failed; an asked-for one is', async () => {
    port.ask('room-1', { seed: 7 });
    await fill();
    during = (seed) => {
      throw new MapGenerationError(seed, 3);
    };
    port.take();
    await maker.step();
    expect(linesOf('map.failed').length).toBe(1);
    expect(JSON.stringify(lines)).not.toContain(String(STOCK_SEED));
    expect(linesOf('map.made').find((l) => l.fields.for === 'match')?.fields.seed).toBe(7);
  });
});

describe('a Redis outage', () => {
  const states = (): unknown[] => linesOf('maps.redis').map((l) => l.fields.state);

  it('at boot and later: one line each time it goes and comes back, and the work resumes', async () => {
    port.down = true;
    await steps(3);
    expect(states()).toEqual(['error']);
    expect(seeds).toEqual([]);
    port.down = false;
    await fill();
    expect(port.ready.length).toBe(stockTarget(0));
    port.down = true;
    await steps(3);
    port.down = false;
    port.ask('room-1', { seed: 7 });
    await steps(1);
    expect(answered('room-1').seed).toBe(7);
    expect(states()).toEqual(['error', 'ready', 'error', 'ready']);
  });

  it('that only refuses writes is one outage too', async () => {
    port.full = true;
    await steps(4);
    expect(states()).toEqual(['error']);
    port.full = false;
    await steps(1);
    expect(port.ready.length).toBe(1);
    expect(states()).toEqual(['error', 'ready']);
  });

  it('in the middle of a map loses that map and nothing else', async () => {
    during = () => {
      port.down = true;
    };
    await maker.step();
    during = () => undefined;
    port.down = false;
    await fill();
    expect(port.ready.length).toBe(stockTarget(0));
  });
});

describe('start and stop', () => {
  it('runs passes until told to stop, and stop waits for the one under way', async () => {
    const enough = new Promise<void>((resolve) => {
      during = () => {
        if (seeds.length === 3) resolve();
      };
    });
    maker.start();
    await enough;
    await maker.stop();
    const made = port.ready.length;
    expect(made).toBeGreaterThanOrEqual(3);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(port.ready.length).toBe(made);
  });
});
