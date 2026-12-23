// WHERE A MATCH'S MAP COMES FROM (mapSource.ts): the linked source against an
// in-memory stock — taking a finished map, asking for one, the repeat, the
// give-up, failures and a Redis outage — and the local source. Then the two
// properties the whole plan rests on: a linked game server never runs the
// generator or the nav-grid build, and a match on a map that arrived finished
// plays exactly as one that built everything itself.
//
// `@salvo/shared` is wrapped so the generator and the nav-grid build are SPIES
// over the real functions: the suite makes its entries with them, then counts
// the calls a linked server makes.
import { serialize } from 'node:v8';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@salvo/shared', async (importOriginal) => {
  const real = await importOriginal<typeof import('@salvo/shared')>();
  return {
    ...real,
    generateMap: vi.fn(real.generateMap),
    generateMapCounted: vi.fn(real.generateMapCounted),
    buildNavGrid: vi.fn(real.buildNavGrid),
    distanceToLand: vi.fn(real.distanceToLand),
  };
});

import {
  CONFIG,
  MAP_STOCK_KEYS,
  MAP_VERSION,
  MapGenerationError,
  buildNavGrid,
  distanceToLand,
  encodeMapFailure,
  encodeMapReply,
  generateMap,
  generateMapCounted,
  hashSeedText,
  parseWantedMap,
  resolveSeedText,
  type MapEntry,
  type WantedMap,
} from '@salvo/shared';
import { ClientState } from 'colyseus';
import { navCacheFor, supplyNav } from '../game/navCache.js';
import { World } from '../game/world.js';
import type { LogFields, Logger } from '../log.js';
import {
  LinkedMapSource,
  getMapSource,
  localMapSource,
  setMapSource,
  unpackEntry,
  type MapSource,
  type MapStockPort,
  type ReadyMap,
} from '../mapSource.js';
import { ArenaRoom } from '../rooms/ArenaRoom.js';
import { linkTicket } from '../rooms/linkTicket.js';
import type { RoomOptions } from '../rooms/roomOptions.js';

const SERVER = 'gs1';
const SEED = 20261222;
const REPLIES = MAP_STOCK_KEYS.replies(SERVER);

function entryOf(seed: number): MapEntry {
  const made = generateMapCounted(seed);
  const navGrid = buildNavGrid(made.map);
  return { v: MAP_VERSION, seed, draws: made.draws, buildMs: 7, map: made.map, navGrid, distToLand: distanceToLand(navGrid) };
}

const pack = (entry: unknown): Uint8Array => gzipSync(serialize(entry));

/** One real entry for the whole file: making a map is the slow part. */
let ENTRY: MapEntry;
let PACKED: Uint8Array;
beforeAll(() => {
  ENTRY = entryOf(SEED);
  PACKED = pack(ENTRY);
});

const spies = [generateMap, generateMapCounted, buildNavGrid, distanceToLand].map((f) => vi.mocked(f));
const generatorCalls = (): number => spies.reduce((n, spy) => n + spy.mock.calls.length, 0);

// --- stand-ins ---------------------------------------------------------------

/** The stock, in memory. `ops` is every call in order. */
class FakeStock implements MapStockPort {
  ready: Uint8Array[] = [];
  open = new Set<string>();
  ttl = new Map<string, number>();
  asks: string[] = [];
  replies: Uint8Array[] = [];
  ops: string[] = [];
  /** Every call fails while true. */
  down = false;
  /** Called with each ask as it lands (a test's map maker). */
  onAsk: (ask: WantedMap) => void = () => undefined;

  private check(): void {
    if (this.down) throw new Error('redis is down');
  }
  async takeReady(): Promise<Uint8Array | null> {
    this.check();
    this.ops.push('take');
    return this.ready.shift() ?? null;
  }
  async openAsk(openKey: string, ttlMs: number): Promise<void> {
    this.check();
    this.ops.push(`open ${openKey}`);
    this.open.add(openKey);
    this.ttl.set(openKey, ttlMs);
  }
  async ask(_list: string, json: string): Promise<void> {
    this.check();
    this.ops.push('ask');
    this.asks.push(json);
    const ask = parseWantedMap(json);
    if (ask !== undefined) this.onAsk(ask);
  }
  async closeAsk(openKey: string): Promise<void> {
    this.check();
    this.ops.push(`close ${openKey}`);
    this.open.delete(openKey);
  }
  nextReply(listKey: string): Promise<Uint8Array | null> {
    if (this.down) return Promise.reject(new Error('redis is down'));
    expect(listKey).toBe(REPLIES);
    const next = this.replies.shift();
    if (next !== undefined) return Promise.resolve(next);
    return new Promise((resolve) => setTimeout(() => resolve(null), 2));
  }
}

function recorder(): { log: Logger; lines: Array<{ level: string; event: string; fields: LogFields }> } {
  const lines: Array<{ level: string; event: string; fields: LogFields }> = [];
  const keep = (level: string) => (event: string, fields: LogFields = {}): void => void lines.push({ level, event, fields });
  return { log: { info: keep('info'), warn: keep('warn'), error: keep('error'), debug: keep('debug') }, lines };
}

interface Outcome {
  seeds: number[];
  ready: ReadyMap | null;
  unavailable: boolean;
  cancel: () => void;
  lines: Array<{ level: string; event: string; fields: LogFields }>;
  done: Promise<void>;
}

/** Ask `source` for a map and collect everything it says. */
function ask(source: MapSource, want: { mapSeed?: number; seedText?: string } = {}): Outcome {
  const { log, lines } = recorder();
  let settle: () => void = () => undefined;
  const out: Outcome = {
    seeds: [], ready: null, unavailable: false, cancel: () => undefined, lines,
    done: new Promise<void>((resolve) => { settle = resolve; }),
  };
  out.cancel = source.request({ log, ...want }, {
    seed: (seed) => void out.seeds.push(seed),
    ready: (map) => { out.ready = map; settle(); },
    unavailable: () => { out.unavailable = true; settle(); },
  });
  return out;
}

const SEEDS = [111, 222, 333, 444];
/** Deep equality that compares a typed array as bytes: the matcher's own walk of
 *  the rasters, element by element, takes minutes on a busy machine. */
function sameValue(a: unknown, b: unknown): boolean {
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b) || a.constructor !== b.constructor) return false;
    return Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return Object.is(a, b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** A wait no test should reach unless it is the give-up it is testing: a busy
 *  machine must not turn a slow unpack into a give-up. */
const LONG_WAIT_MS = 20000;

function linked(port: FakeStock, over: { giveUpMs?: number; askAgainMs?: number; slowMs?: number } = {}): LinkedMapSource {
  let n = 0;
  let id = 0;
  return new LinkedMapSource({
    port, serverId: SERVER, log: recorder().log,
    askAgainMs: over.askAgainMs ?? 20, giveUpMs: over.giveUpMs ?? LONG_WAIT_MS, slowMs: over.slowMs, retryMs: 5, replyWaitSec: 0.01,
    newSeed: () => SEEDS[n++ % SEEDS.length],
    newId: () => `ask-${++id}`,
  });
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (cond()) return;
    await sleep(2);
  }
  throw new Error(`timed out: ${label}`);
}
const events = (out: Outcome, event: string): LogFields[] => out.lines.filter((l) => l.event === event).map((l) => l.fields);

/** The entry a reply carries for `ask`: the file's one map, under the asked seed. */
function replyFor(ask: WantedMap): Uint8Array {
  return encodeMapReply(ask.id, pack({ ...ENTRY, seed: ask.seed ?? hashSeedText(ask.seedText ?? '') }));
}

// --- the linked source ---------------------------------------------------------

describe('a linked server takes a finished map from the stock', () => {
  it('an unseeded match gets the next one, with its nav data, and says so once', async () => {
    const port = new FakeStock();
    port.ready.push(PACKED);
    const out = ask(linked(port));
    await out.done;
    expect(out.ready?.seed).toBe(SEED);
    expect(out.ready?.map.islands.length).toBe(ENTRY.map.islands.length);
    expect(out.ready?.nav?.grid.cells).toEqual(ENTRY.navGrid.cells);
    expect(out.ready?.nav?.distToLand).toEqual(ENTRY.distToLand);
    expect(port.asks).toEqual([]); // nothing was asked for
    const ready = events(out, 'map.ready');
    expect(ready).toHaveLength(1);
    expect(ready[0]).toMatchObject({ source: 'stock', seed: SEED, draws: ENTRY.draws, buildMs: ENTRY.buildMs });
    expect(ready[0]).toHaveProperty('waitMs');
    expect(ready[0]).toHaveProperty('unpackMs');
  });

  it('an entry that does not read is dropped with a warning and the next one is taken', async () => {
    const port = new FakeStock();
    port.ready.push(new Uint8Array([1, 2, 3]), pack({ ...ENTRY, v: MAP_VERSION + 1 }), pack({ hello: 'there' }), PACKED);
    const out = ask(linked(port));
    await out.done;
    expect(out.ready?.seed).toBe(SEED);
    expect(events(out, 'map.stock')).toHaveLength(3);
    expect(out.lines.filter((l) => l.event === 'map.stock').every((l) => l.level === 'warn')).toBe(true);
    expect(port.asks).toEqual([]);
  });

  it('the bytes of an entry unpack to what was packed, typed arrays and all', async () => {
    const unpacked = await unpackEntry(PACKED);
    expect(unpacked?.entry.map.heightRaster.height).toBeInstanceOf(Uint8Array);
    expect(sameValue(unpacked?.entry, ENTRY)).toBe(true);
  });

  it('unpacks in one piece: a busy event loop costs it a few turns, not one for every 16 KB', async () => {
    const pieces = serialize(ENTRY).length / (16 * 1024);
    let turns = 0;
    let unpacking = true;
    // Every turn of the loop is busy for 20 ms, as on an overloaded server:
    // time enough for the unpacking to fill whatever buffer it has.
    const spin = (): void => {
      if (!unpacking) return;
      turns++;
      const end = performance.now() + 20;
      while (performance.now() < end);
      setImmediate(spin);
    };
    setImmediate(spin);
    const unpacked = await unpackEntry(PACKED);
    unpacking = false;
    expect(unpacked?.entry.seed).toBe(SEED);
    expect(pieces).toBeGreaterThan(40); // the map is large enough to tell the two apart
    expect(turns).toBeLessThan(pieces / 4);
  });

  it('bytes that are not a whole entry are undefined, never a throw, whatever size they claim', async () => {
    const claiming = (size: number): Uint8Array => {
      const bytes = Buffer.from(PACKED);
      bytes.writeUInt32LE(size, bytes.length - 4);
      return bytes;
    };
    const bad = [
      new Uint8Array(0), new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3, 4, 5]),
      PACKED.slice(0, PACKED.length / 2), claiming(0), claiming(0xffff_ffff),
    ];
    for (const bytes of bad) expect(await unpackEntry(bytes)).toBeUndefined();
  });
});

describe('an empty stock: the room asks for a map', () => {
  it('rolls a seed, tells it at once, sets the open key BEFORE the ask, and installs the reply', async () => {
    const port = new FakeStock();
    port.onAsk = (a) => void port.replies.push(replyFor(a));
    const out = ask(linked(port));
    await out.done;
    expect(out.seeds[0]).toBe(SEEDS[0]);
    expect(out.ready?.seed).toBe(SEEDS[0]);
    const wanted = parseWantedMap(port.asks[0]);
    expect(wanted).toMatchObject({ id: 'ask-1', serverId: SERVER, seed: SEEDS[0] });
    const key = MAP_STOCK_KEYS.open('ask-1');
    expect(port.ops.indexOf(`open ${key}`)).toBeGreaterThan(-1);
    expect(port.ops.indexOf(`open ${key}`)).toBeLessThan(port.ops.indexOf('ask'));
    // The wait is over: nobody waits for that ask any more.
    expect(port.open.has(key)).toBe(false);
    expect(events(out, 'map.wait')).toHaveLength(1);
    expect(out.lines.find((l) => l.event === 'map.wait')?.level).toBe('warn');
    expect(events(out, 'map.ready')[0]).toMatchObject({ source: 'made', seed: SEEDS[0] });
  });

  it('asks again with the SAME bytes while it waits, and the key lives no longer than the wait', async () => {
    const port = new FakeStock();
    const source = linked(port, { askAgainMs: 10, giveUpMs: LONG_WAIT_MS });
    const out = ask(source);
    await until(() => port.asks.length >= 3, 'three asks');
    expect(new Set(port.asks).size).toBe(1);
    const ttl = port.ttl.get(MAP_STOCK_KEYS.open('ask-1')) ?? 0;
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(LONG_WAIT_MS);
    out.cancel();
  });

  it('sets the open key again with a repeat: a Redis that lost its data mid-wait still gets the map made', async () => {
    const port = new FakeStock();
    const out = ask(linked(port, { askAgainMs: 10, giveUpMs: LONG_WAIT_MS }));
    await until(() => port.asks.length >= 1, 'the ask');
    port.open.clear();
    port.asks.length = 0;
    await until(() => port.asks.length >= 1, 'the repeat');
    expect(port.open.has(MAP_STOCK_KEYS.open('ask-1'))).toBe(true);
    out.cancel();
  });

  it('the open key is deleted when the reply arrives, before it is unpacked', async () => {
    const port = new FakeStock();
    const out = ask(linked(port));
    await until(() => port.asks.length >= 1, 'the ask');
    const key = MAP_STOCK_KEYS.open('ask-1');
    expect(port.open.has(key)).toBe(true);
    const hadMapAtClose: boolean[] = [];
    const close = port.closeAsk.bind(port);
    port.closeAsk = (openKey) => {
      hadMapAtClose.push(out.ready !== null);
      return close(openKey);
    };
    port.replies.push(replyFor(parseWantedMap(port.asks[0])!));
    await out.done;
    expect(hadMapAtClose).toEqual([false]);
    expect(port.open.has(key)).toBe(false);
    expect(out.ready?.seed).toBe(SEEDS[0]);
  });

  it('a second reply to the same ask, and a reply nobody asked for, are dropped quietly', async () => {
    const port = new FakeStock();
    const source = linked(port);
    const first = ask(source);
    const second = ask(source); // still waiting, so the reply loop keeps reading
    await until(() => new Set(port.asks).size === 2, 'both asks');
    const [a, b] = [...new Set(port.asks)].map((json) => parseWantedMap(json)!);
    port.replies.push(encodeMapReply('who-asked', PACKED), replyFor(a), replyFor(a), encodeMapFailure(a.id, 'again'));
    await first.done;
    await until(() => port.replies.length === 0, 'the list read to its end');
    await sleep(20);
    expect(first.ready?.seed).toBe(a.seed);
    expect(events(first, 'map.ready')).toHaveLength(1);
    expect(first.lines.filter((l) => l.level === 'error')).toEqual([]);
    expect(first.seeds).toEqual([a.seed]); // the stray failure rolled nothing
    expect(second.ready).toBeNull();
    port.replies.push(replyFor(b));
    await second.done;
    expect(second.ready?.seed).toBe(b.seed);
    await until(() => source.waiting === 0, 'nobody waiting');
  });

  it('a pinned seed is asked for and never touches the stock', async () => {
    const port = new FakeStock();
    port.ready.push(PACKED);
    port.onAsk = (a) => void port.replies.push(replyFor(a));
    const out = ask(linked(port), { mapSeed: 4242 });
    expect(out.seeds).toEqual([4242]); // known before any reply
    await out.done;
    expect(out.ready?.seed).toBe(4242);
    expect(port.ready).toHaveLength(1);
    expect(port.ops).not.toContain('take');
    expect(events(out, 'map.wait')).toEqual([]);
  });
});

describe('a seed text', () => {
  it('travels as text, the browsers are told the text’s own seed meanwhile, and the stock is untouched', async () => {
    const port = new FakeStock();
    port.ready.push(PACKED);
    port.onAsk = (a) => void port.replies.push(replyFor(a));
    const out = ask(linked(port), { seedText: 'bananas' });
    expect(out.seeds).toEqual([hashSeedText('bananas')]);
    await out.done;
    expect(parseWantedMap(port.asks[0])).toMatchObject({ seedText: 'bananas' });
    expect(port.asks[0]).not.toContain('"seed"');
    expect(port.ready).toHaveLength(1);
    expect(out.ready?.seed).toBe(hashSeedText('bananas'));
  });

  it('the reply’s seed is the one that holds when the map maker had to move on to the next candidate', async () => {
    const port = new FakeStock();
    const winner = hashSeedText('bananas0');
    port.onAsk = (a) => void port.replies.push(encodeMapReply(a.id, pack({ ...ENTRY, seed: winner })));
    const out = ask(linked(port), { seedText: 'bananas' });
    await out.done;
    expect(out.ready?.seed).toBe(winner);
    expect(out.seeds).toEqual([hashSeedText('bananas'), winner]);
  });

  it('that cannot be made means a random map instead, logged as an error', async () => {
    const port = new FakeStock();
    port.onAsk = (a) => void port.replies.push(a.seedText !== undefined ? encodeMapFailure(a.id, 'no generating seed') : replyFor(a));
    const out = ask(linked(port), { seedText: 'bananas' });
    await out.done;
    expect(out.ready?.seed).toBe(SEEDS[0]);
    expect(out.unavailable).toBe(false);
    const failed = out.lines.filter((l) => l.event === 'map.seedFailed');
    expect(failed).toHaveLength(1);
    expect(failed[0].level).toBe('error');
    expect(failed[0].fields).toMatchObject({ reason: 'no generating seed' });
    // The second ask is a new one, for a seed.
    const second = parseWantedMap(port.asks[port.asks.length - 1]);
    expect(second).toMatchObject({ seed: SEEDS[0] });
    expect(second?.id).not.toBe(parseWantedMap(port.asks[0])?.id);
    expect(port.open.size).toBe(0);
  });
});

describe('a rolled seed the map maker could not make', () => {
  it('is rolled again and asked again inside the same wait', async () => {
    const port = new FakeStock();
    port.onAsk = (a) => void port.replies.push(a.seed === SEEDS[0] ? encodeMapFailure(a.id, 'no valid map') : replyFor(a));
    const out = ask(linked(port));
    await out.done;
    expect(out.ready?.seed).toBe(SEEDS[1]);
    expect(out.seeds).toEqual([SEEDS[0], SEEDS[1]]);
    expect(events(out, 'map.failed')).toEqual([{ seed: SEEDS[0], reason: 'no valid map' }]);
    expect(port.open.size).toBe(0);
  });
});

describe('a wait that is slow', () => {
  const slow = (out: Outcome): Outcome['lines'] => out.lines.filter((l) => l.event === 'map.slow');

  it('is logged once, as a warning, with how long and that it is asking', async () => {
    const port = new FakeStock();
    const out = ask(linked(port, { slowMs: 30, askAgainMs: 10 }));
    await until(() => slow(out).length > 0, 'the slow line');
    await sleep(80); // more than twice as long again
    expect(slow(out)).toHaveLength(1);
    expect(slow(out)[0].level).toBe('warn');
    expect(slow(out)[0].fields).toMatchObject({ stage: 'asking' });
    expect(slow(out)[0].fields.waitedMs).toBeGreaterThanOrEqual(25);
    out.cancel();
  });

  it('names the stock while the take does not come back', async () => {
    const port = new FakeStock();
    port.takeReady = () => new Promise(() => undefined);
    const out = ask(linked(port, { slowMs: 10 }));
    await until(() => slow(out).length > 0, 'the slow line');
    expect(slow(out)[0].fields).toMatchObject({ stage: 'stock' });
    out.cancel();
  });

  it('names the unpacking, for a stocked map and for a reply', async () => {
    // Fake time runs out between two turns of the event loop, after the bytes
    // are handed over: the unpacked map needs a turn to come back.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const stocked = new FakeStock();
      stocked.ready.push(PACKED);
      const fromStock = ask(linked(stocked, { slowMs: 50 }));
      for (let i = 0; i < 20; i++) await Promise.resolve();
      vi.advanceTimersByTime(50);
      await fromStock.done;
      expect(slow(fromStock).map((l) => l.fields.stage)).toEqual(['unpacking']);

      const asked = new FakeStock();
      asked.onAsk = (a) => void asked.replies.push(replyFor(a));
      asked.nextReply = () => new Promise((resolve) => setImmediate(() => resolve(asked.replies.shift() ?? null)));
      const close = asked.closeAsk.bind(asked);
      asked.closeAsk = (key) => {
        queueMicrotask(() => vi.advanceTimersByTime(50));
        return close(key);
      };
      const fromReply = ask(linked(asked, { slowMs: 50 }));
      await fromReply.done;
      expect(slow(fromReply).map((l) => l.fields.stage)).toEqual(['unpacking']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says nothing when the map comes in time, or the room is gone', async () => {
    const port = new FakeStock();
    port.ready.push(PACKED);
    const source = linked(port, { slowMs: 1000 });
    const served = ask(source);
    await served.done;
    const gone = ask(source);
    gone.cancel();
    await sleep(1100);
    expect(slow(served)).toEqual([]);
    expect(slow(gone)).toEqual([]);
  });
});

describe('no map in time', () => {
  it('the room is told to end, with one error line that says what was waited for and for how long', async () => {
    const port = new FakeStock();
    const out = ask(linked(port, { giveUpMs: 60, askAgainMs: 15 }));
    await out.done;
    expect(out.unavailable).toBe(true);
    expect(out.ready).toBeNull();
    const lines = out.lines.filter((l) => l.event === 'map.unavailable');
    expect(lines).toHaveLength(1);
    expect(lines[0].level).toBe('error');
    expect(lines[0].fields).toMatchObject({ seed: SEEDS[0], limitMs: 60 });
    expect(lines[0].fields.waitedMs).toBeGreaterThanOrEqual(55);
    await until(() => port.open.size === 0, 'the open key deleted');
    // ...and it stops asking.
    const asked = port.asks.length;
    await sleep(40);
    expect(port.asks.length).toBe(asked);
  });

  it('a seed text that never came back is named as text, never printed', async () => {
    const port = new FakeStock();
    const out = ask(linked(port, { giveUpMs: 40 }), { seedText: 'bananas' });
    await out.done;
    expect(events(out, 'map.unavailable')[0]).toMatchObject({ seed: 'text' });
    expect(JSON.stringify(out.lines)).not.toContain('bananas');
  });

  it('a map that arrives after the room stopped waiting reaches nobody', async () => {
    const port = new FakeStock();
    const out = ask(linked(port));
    await until(() => port.asks.length >= 1, 'the ask');
    out.cancel();
    port.replies.push(replyFor(parseWantedMap(port.asks[0])!));
    await sleep(40);
    expect(out.ready).toBeNull();
    expect(out.unavailable).toBe(false);
    expect(port.open.size).toBe(0);
  });
});

describe('a Redis failure in the middle of a wait', () => {
  it('is logged once, tried again inside the same wait, and never throws', async () => {
    const port = new FakeStock();
    port.down = true;
    port.onAsk = (a) => void port.replies.push(replyFor(a));
    const out = ask(linked(port));
    await sleep(40); // several failed tries
    expect(out.ready).toBeNull();
    port.down = false;
    await out.done;
    expect(out.ready?.seed).toBe(SEEDS[0]);
    const redis = out.lines.filter((l) => l.event === 'map.redis');
    expect(redis).toHaveLength(1);
    expect(redis[0].fields).toMatchObject({ state: 'error', message: 'redis is down' });
  });

  it('a Redis that never comes back ends in the give-up, not in a throw', async () => {
    const port = new FakeStock();
    port.down = true;
    const out = ask(linked(port, { giveUpMs: 50 }));
    await out.done;
    expect(out.unavailable).toBe(true);
    expect(events(out, 'map.redis')).toHaveLength(1);
    expect(events(out, 'map.unavailable')[0]).toMatchObject({ seed: null });
  });
});

// --- the local source ----------------------------------------------------------

describe('a server with no Redis makes its own map, at once', () => {
  it('answers before `request` returns', () => {
    const fast = vi.fn((seed: number) => ({ map: ENTRY.map, draws: seed === 5 ? 1 : 2 }));
    const out = ask(localMapSource(fast), { mapSeed: 5 });
    expect(out.ready).toMatchObject({ seed: 5, map: ENTRY.map });
    expect(out.ready?.nav).toBeUndefined();
    expect(events(out, 'map.ready')[0]).toMatchObject({ source: 'local', seed: 5, draws: 1 });
    expect(fast).toHaveBeenCalledTimes(1);
  });

  it('a seed text names the first candidate whose map generates — never made twice', () => {
    const refused = [hashSeedText('bananas'), hashSeedText('bananas0')];
    const generate = vi.fn((seed: number) => {
      if (refused.includes(seed)) throw new MapGenerationError(seed, 1);
      return { map: ENTRY.map, draws: 1 };
    });
    const out = ask(localMapSource(generate), { seedText: 'bananas' });
    expect(out.ready?.seed).toBe(hashSeedText('bananas1'));
    expect(out.ready?.seed).toBe(resolveSeedText('bananas', (seed) => !refused.includes(seed))?.seed);
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it('a seed text that cannot be resolved is logged and the match gets a random map', () => {
    const generate = vi.fn((seed: number) => {
      if (seed !== 99) throw new Error('the generator broke');
      return { map: ENTRY.map, draws: 1 };
    });
    const out = ask(localMapSource(generate, () => 99), { seedText: 'bananas' });
    expect(out.ready?.seed).toBe(99);
    const failed = out.lines.filter((l) => l.event === 'map.seedFailed');
    expect(failed).toHaveLength(1);
    expect(failed[0].level).toBe('error');
  });
});

// --- what the plan rests on -----------------------------------------------------

interface FakeClient {
  sessionId: string;
  state: ClientState;
  send: ReturnType<typeof vi.fn>;
  sendBytes: ReturnType<typeof vi.fn>;
  leave: ReturnType<typeof vi.fn>;
}

interface BareRoom {
  world: World;
  clients: FakeClient[];
  onCreate(options?: RoomOptions): void;
  onJoin(client: FakeClient, options?: unknown): void;
  update(dtMs: number): void;
  onDispose(): void;
}

function bareRoom(): BareRoom {
  const r = new ArenaRoom() as unknown as BareRoom & Record<string, unknown>;
  r.lock = vi.fn(() => Promise.resolve());
  r.unlock = vi.fn(() => Promise.resolve());
  r.disconnect = vi.fn(() => Promise.resolve());
  r.broadcast = vi.fn();
  r.onMessage = vi.fn();
  r.onMessageBytes = vi.fn();
  r.setTimestep = vi.fn();
  r.clock = { setInterval: vi.fn(), setTimeout: vi.fn() };
  r.clients = [];
  return r;
}

describe('a linked game server never makes a map', () => {
  let before: MapSource;
  beforeEach(() => {
    before = getMapSource();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    setMapSource(before);
    vi.restoreAllMocks();
  });

  it('a bot match hosted from the stock, joined and run, calls neither the generator nor the nav-grid build', async () => {
    const port = new FakeStock();
    port.ready.push(PACKED);
    setMapSource(linked(port));
    for (const spy of spies) spy.mockClear();

    const room = bareRoom();
    room.onCreate({ linkTicket: linkTicket(), solo: true });
    expect(room.world).toBeUndefined(); // the room exists before its map
    await until(() => room.world !== undefined, 'the map installed');
    const client: FakeClient = { sessionId: 'alice', state: ClientState.JOINED, send: vi.fn(), sendBytes: vi.fn(), leave: vi.fn() };
    room.clients.push(client);
    room.onJoin(client, {});
    // Long enough for every bot to have thought, routed and steered.
    for (let i = 0; i < 400; i++) room.update(CONFIG.tick.simDtMs);
    expect(room.world.ships.size).toBe(CONFIG.map.playerCap);
    expect(room.world.tick).toBeGreaterThan(300);
    expect(generatorCalls()).toBe(0);
    room.onDispose();
  }, 60_000);

  it('an asked-for map (the stock was empty) is no different', async () => {
    const port = new FakeStock();
    port.onAsk = (a) => void port.replies.push(encodeMapReply(a.id, PACKED));
    const source = new LinkedMapSource({
      port, serverId: SERVER, log: recorder().log, askAgainMs: 20, giveUpMs: 2000, retryMs: 5, newSeed: () => SEED, newId: () => 'ask-x',
    });
    setMapSource(source);
    for (const spy of spies) spy.mockClear();
    const room = bareRoom();
    room.onCreate({ linkTicket: linkTicket(), solo: true });
    await until(() => room.world !== undefined, 'the map installed');
    for (let i = 0; i < 100; i++) room.update(CONFIG.tick.simDtMs);
    expect(generatorCalls()).toBe(0);
    room.onDispose();
  }, 60_000);
});

describe('a match on a map that arrived finished plays as one that built its own', () => {
  /** Twelve bots on the open sea with the storm running, for `ticks`. */
  function sail(w: World, ticks: number): string {
    for (let i = 0; i < CONFIG.map.playerCap; i++) w.addBot(undefined, undefined);
    w.startZone();
    for (let i = 0; i < ticks; i++) w.step();
    return JSON.stringify([...w.ships.values()].map((s) => [s.id, s.state.x, s.state.y, s.state.heading, s.hp]));
  }

  it('the same seed gives the same bot routing, tick for tick — and the supplied nav data is what the bots read', async () => {
    const unpacked = await unpackEntry(PACKED);
    if (unpacked === undefined) throw new Error('the entry does not unpack');
    const { entry } = unpacked;

    const built = new World(SEED);
    const supplied = new World(SEED, CONFIG.zone, { map: entry.map, nav: { grid: entry.navGrid, distToLand: entry.distToLand } });
    for (const spy of spies) spy.mockClear();
    expect(supplied.nav.grid).toBe(entry.navGrid);
    expect(supplied.nav.distToLand).toBe(entry.distToLand);
    const a = sail(supplied, 600);
    expect(generatorCalls()).toBe(0); // nothing was built for the supplied one
    const b = sail(built, 600);
    expect(vi.mocked(buildNavGrid)).toHaveBeenCalled(); // the control: bots do need a grid
    expect(a).toBe(b);
  }, 120_000);

  it('the searches read the raster that came with the map, not one they make', () => {
    const map = generateMap(SEED);
    const ring = { cx: 0, cy: 0, r: 1500 };
    const field = (raster: (real: Float32Array) => Float32Array): string => {
      const grid = buildNavGrid(map);
      const nav = supplyNav(map, { grid, distToLand: raster(distanceToLand(grid)) });
      return JSON.stringify([...nav.fieldFor(ring).dist.filter((_d, i) => i % 97 === 0)]);
    };
    // A raster that calls every cell shore costs every step the shore penalty.
    expect(field((real) => real.map(() => 0))).not.toBe(field((real) => real));
  });

  it('a fixture that edits the islands of a supplied map still gets a fresh grid', () => {
    const map = generateMap(SEED);
    const grid = buildNavGrid(map);
    const w = new World(SEED, CONFIG.zone, { map, nav: { grid, distToLand: distanceToLand(grid) } });
    expect(navCacheFor(w.map).grid).toBe(grid);
    w.map.islands.length = 0;
    const rebuilt = navCacheFor(w.map).grid;
    expect(rebuilt).not.toBe(grid);
    expect(rebuilt.cells.some((c, i) => c !== grid.cells[i])).toBe(true);
  });
});
