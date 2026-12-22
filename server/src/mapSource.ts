// WHERE A MATCH'S MAP COMES FROM. A room asks its map source for a map and is
// called back; it never names Redis and never learns which source it has.
//
//   LINKED (REDIS_URL set)   the map maker's work, through Redis
//                            (shared/src/mapStock.ts is the whole contract):
//     · an unseeded match takes one FINISHED map off the ready list. An entry
//       that does not read is dropped with a warning and the next is taken;
//     · an empty list, a pinned seed or a lobby host's seed text is ASKED FOR:
//       the open key is set, the ask is pushed and pushed again — the same
//       bytes — every `askAgainMs`, and the reply comes back on this server's
//       own list. The open key is deleted the moment the reply arrives, before
//       it is unpacked, and whenever the wait ends for any other reason;
//     · no map within `giveUpMs` of the request: `map.unavailable`, and the
//       room is told so. It ends.
//     THIS SOURCE NEVER MAKES A MAP AND NEVER BUILDS A NAV GRID: the generator
//     is not imported here at all. Gunzip runs off the event loop, in ONE
//     piece (see `unpackSize`); what is left on it is one `v8.deserialize`;
//   · a wait that passes `slowMs` says so once, with the stage it is in.
//
//   LOCAL (no REDIS_URL: unit tests, the smokes that boot their own server)
//     the map is generated here, SYNCHRONOUSLY — the room is called back before
//     `request` returns, so such a room is ready when its onCreate returns,
//     exactly as it always was.
//
// A REDIS FAILURE NEVER REACHES A ROOM OR A TICK. Every Redis call is awaited
// inside a try; a failure is logged once per wait and tried again inside the
// same wait, whose one clock runs from the request.
//
// THE SEED OF A STOCKED MAP IS A SECRET until a match uses it — which is the
// moment `map.ready` is logged.

import { randomBytes, randomInt } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { deserialize } from 'node:v8';
import { gunzip } from 'node:zlib';
import {
  MAP_STOCK_KEYS,
  MAP_STOCK_TIMING,
  MAP_VERSION,
  MapGenerationError,
  generateMapCounted,
  isMapEntry,
  parseMapReply,
  resolveSeedText,
  type CountedMap,
  type GameMap,
  type MapEntry,
  type MapReply,
  type WantedMap,
} from '@salvo/shared';
import type { ReadyNav } from './game/navCache.js';
import type { Logger } from './log.js';

/** What a room asks for. */
export interface MapWant {
  /** The room's own logger: every line carries its room id and match id. */
  log: Logger;
  /** A pinned seed (the dev door, or a trusted bag). */
  mapSeed?: number;
  /** A lobby host's seed text, cleaned; wins over `mapSeed`. */
  seedText?: string;
}

/** A map a match can be built on. */
export interface ReadyMap {
  /** The seed every browser is told. */
  seed: number;
  map: GameMap;
  /** The map's nav grid and distance raster; absent = the bots' nav cache
   *  builds them on first use (the local source). */
  nav?: ReadyNav;
}

export interface MapHandlers {
  /**
   * The seed, as soon as it is known — before the map. For a seed text it is
   * the seed of the text itself, which is the map's seed unless that one map
   * cannot be made (about 1 in 3000). Called again if the seed turns out
   * different; `ready` carries the one that holds.
   */
  seed(seed: number): void;
  ready(map: ReadyMap): void;
  /** No map could be had in time: the room must end. */
  unavailable(): void;
}

export interface MapSource {
  /** Ask for a map. Returns "stop waiting": after it, no handler is called. */
  request(want: MapWant, handlers: MapHandlers): () => void;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : 'unknown';
}

function rollSeed(): number {
  return randomInt(0x1_0000_0000);
}

/** The seed a text names when its first candidate is taken: no map is made. */
export function seedOfText(text: string): number | undefined {
  return resolveSeedText(text, () => true)?.seed;
}

// --- local ----------------------------------------------------------------------

type Generate = (seed: number) => CountedMap;

/** A seed text's map: the first candidate that generates (the probe's own map
 *  is kept, never made twice). */
function localTextMap(text: string, generate: Generate): { seed: number; made: CountedMap } | undefined {
  const probe: { made?: CountedMap } = {};
  const winner = resolveSeedText(text, (seed) => {
    try {
      probe.made = generate(seed);
      return true;
    } catch (err) {
      if (err instanceof MapGenerationError) return false;
      throw err;
    }
  });
  return winner === null || probe.made === undefined ? undefined : { seed: winner.seed, made: probe.made };
}

/** The text's map, or undefined for "a random map instead" (logged). */
function localSeeded(want: MapWant, generate: Generate): { seed: number; made: CountedMap } | undefined {
  if (want.seedText === undefined || want.seedText === '') return undefined;
  try {
    return localTextMap(want.seedText, generate);
  } catch (err) {
    want.log.error('map.seedFailed', { reason: messageOf(err) });
    return undefined;
  }
}

/** The source of a server with no Redis. Synchronous. `generate` is a test seam. */
export function localMapSource(generate: Generate = generateMapCounted, newSeed: () => number = rollSeed): MapSource {
  return {
    request(want, handlers) {
      const from = performance.now();
      // A text that names no map (it failed, or is blank) leaves the pinned
      // seed, else a fresh one.
      const text = localSeeded(want, generate);
      const seed = text?.seed ?? want.mapSeed ?? newSeed();
      const made = text?.made ?? generate(seed);
      handlers.seed(seed);
      const buildMs = Math.round(performance.now() - from);
      want.log.info('map.ready', { source: 'local', seed, waitMs: 0, buildMs, draws: made.draws, unpackMs: 0 });
      handlers.ready({ seed, map: made.map });
      return () => undefined;
    },
  };
}

// --- linked ---------------------------------------------------------------------

/** The game server's end of the map stock in Redis (mapRedis.ts is the only
 *  file that names the client). Every call rejects while Redis is away. */
export interface MapStockPort {
  /** Take one finished map off the ready list; null when it is empty. */
  takeReady(listKey: string): Promise<Uint8Array | null>;
  /** "Somebody waits for this ask", for `ttlMs`. */
  openAsk(openKey: string, ttlMs: number): Promise<void>;
  /** Push an ask onto the wanted list and restart its expiry. */
  ask(listKey: string, json: string, ttlMs: number): Promise<void>;
  /** Nobody waits for this ask any more. */
  closeAsk(openKey: string): Promise<void>;
  /** Block up to `timeoutSec` for the next reply on this server's list — on a
   *  connection of its own. */
  nextReply(listKey: string, timeoutSec: number): Promise<Uint8Array | null>;
}

export interface LinkedMapDeps {
  port: MapStockPort;
  /** This game server's id: replies come back on its list. */
  serverId: string;
  /** The process's logger, for the reply loop's own lines. */
  log: Logger;
  /** Test seams; the defaults are the stock's real clocks. */
  askAgainMs?: number;
  giveUpMs?: number;
  slowMs?: number;
  retryMs?: number;
  replyWaitSec?: number;
  newSeed?: () => number;
  newId?: () => string;
}

interface Unpacked {
  entry: MapEntry;
  /** Off the event loop. */
  gunzipMs: number;
  /** ON the event loop. */
  deserializeMs: number;
}

/** The most room set aside for one entry's raw bytes, whatever the entry
 *  claims. A map is about 1.4 MB. */
const MAX_UNPACK_BYTES = 8 * 1024 * 1024;
/** The least: a damaged size must not cut the unpacking into tiny pieces. */
const MIN_UNPACK_BYTES = 256 * 1024;

/**
 * THE OUTPUT BUFFER THAT HOLDS A WHOLE ENTRY. Every time the buffer fills, the
 * unpacking waits for a turn of the event loop before it goes on. With zlib's
 * own 16 KB pieces a map needs about 88 turns, which is seconds on a busy
 * server; in one piece it needs one or two.
 *
 * A gzip's last 4 bytes are its raw size. The match keeps this buffer (the
 * map's typed arrays are views of it), so it is no larger than the entry needs.
 * The one spare byte tells zlib that the output is complete. The size is only a
 * claim: a wrong one costs a few turns or up to the cap in memory, and zlib itself
 * refuses the entry.
 */
function unpackSize(bytes: Uint8Array): number {
  if (bytes.length < 4) return MIN_UNPACK_BYTES;
  const claimed = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(bytes.length - 4, true);
  return Math.min(MAX_UNPACK_BYTES, Math.max(MIN_UNPACK_BYTES, claimed + 1));
}

function gunzipAsync(bytes: Uint8Array): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    gunzip(bytes, { chunkSize: unpackSize(bytes) }, (err, out) => (err === null ? resolve(out) : reject(err)));
  });
}

/** An entry's bytes as an entry, or undefined when they are not one of this
 *  version. Never throws. */
export async function unpackEntry(bytes: Uint8Array): Promise<Unpacked | undefined> {
  try {
    const t0 = performance.now();
    const raw = await gunzipAsync(bytes);
    const t1 = performance.now();
    const value: unknown = deserialize(raw);
    const t2 = performance.now();
    return isMapEntry(value) ? { entry: value, gunzipMs: t1 - t0, deserializeMs: t2 - t1 } : undefined;
  } catch {
    return undefined;
  }
}

/** What an ask is for: decides what a failure reply means. */
type AskKind = 'rolled' | 'pinned' | 'text';

interface Ask {
  id: string;
  kind: AskKind;
  /** The seed asked for; undefined for a text. */
  seed: number | undefined;
  /** The ask's bytes: pushed again unchanged. */
  json: string;
}

function round(ms: number): number {
  return Math.round(ms * 10) / 10;
}

const RETRY_MS = 1000;
/** A wait this long is worth a line in the log. */
const SLOW_WAIT_MS = 5000;
const REPLY_WAIT_SEC = 1;

type WaitStage = 'stock' | 'asking' | 'unpacking';

/** ONE ROOM'S WAIT for its map. */
class MapWait {
  private readonly startedAt = performance.now();
  private state: WaitStage | 'done' = 'stock';
  private ask: Ask | null = null;
  /** What was last asked for, for the give-up line. */
  private asked: number | 'text' | null = null;
  private toldSeed: number | undefined;
  private redisDown = false;
  private giveUp: ReturnType<typeof setTimeout> | undefined;
  private slow: ReturnType<typeof setTimeout> | undefined;
  private wake: (() => void) | null = null;

  constructor(
    private readonly source: LinkedMapSource,
    private readonly want: MapWant,
    private readonly handlers: MapHandlers,
  ) {}

  start(): void {
    this.giveUp = setTimeout(() => this.unavailable('timeout'), this.source.giveUpMs);
    this.slow = setTimeout(() => this.saySlow(), this.source.slowMs);
    const text = this.want.seedText ?? '';
    // A seed text or a pinned seed is always asked for: it never touches the stock.
    if (text !== '') this.beginAsk('text', undefined, text);
    else if (this.want.mapSeed !== undefined) this.beginAsk('pinned', this.want.mapSeed);
    void this.run();
  }

  /** The room stopped waiting (it was disposed): say nothing more. */
  cancel(): void {
    if (this.state !== 'done') this.end();
  }

  /** The wait is long, and this is what it is stuck on. Once per wait. */
  private saySlow(): void {
    this.want.log.warn('map.slow', { stage: this.state, waitedMs: Math.round(performance.now() - this.startedAt) });
  }

  // --- the loop -----------------------------------------------------------------

  private async run(): Promise<void> {
    while (this.state !== 'done') {
      try {
        await this.step();
        this.redisDown = false;
      } catch (err) {
        // Once per outage; the same wait goes on.
        if (!this.redisDown) this.want.log.warn('map.redis', { state: 'error', message: messageOf(err) });
        this.redisDown = true;
        await this.pause(this.source.retryMs);
      }
    }
  }

  private step(): Promise<void> {
    if (this.state === 'stock') return this.takeStock();
    if (this.state === 'asking' && this.ask !== null) return this.askOnce(this.ask);
    // Unpacking a reply (a stocked map unpacks inside takeStock): nothing to do until that settles.
    return this.pause(this.source.askAgainMs);
  }

  /** Sleep, unless something happens first. Only the loop sleeps, so there is
   *  one sleeper at most. */
  private pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  private stir(): void {
    const wake = this.wake;
    this.wake = null;
    wake?.();
  }

  // --- the stock ----------------------------------------------------------------

  private async takeStock(): Promise<void> {
    const bytes = await this.source.port.takeReady(MAP_STOCK_KEYS.ready);
    if (this.state !== 'stock') return;
    if (bytes === null) {
      this.want.log.warn('map.wait', { reason: 'stock-empty' });
      this.beginAsk('rolled', this.source.newSeed());
      return;
    }
    this.state = 'unpacking';
    const unpacked = await unpackEntry(bytes);
    if (this.state !== 'unpacking') return;
    if (unpacked === undefined) {
      this.state = 'stock';
      this.want.log.warn('map.stock', { state: 'unreadable', bytes: bytes.length });
      return; // the loop takes the next one
    }
    this.finish('stock', unpacked);
  }

  // --- asking -------------------------------------------------------------------

  private beginAsk(kind: AskKind, seed: number | undefined, seedText?: string): void {
    const id = this.source.newId();
    const base = { v: MAP_VERSION, id, serverId: this.source.serverId };
    const wanted: WantedMap = seed !== undefined ? { ...base, seed } : { ...base, seedText: seedText ?? '' };
    this.ask = { id, kind, seed, json: JSON.stringify(wanted) };
    this.asked = seed ?? 'text';
    this.state = 'asking';
    this.source.expect(id, this);
    const known = seed ?? seedOfText(seedText ?? '');
    if (known !== undefined) this.tellSeed(known);
    this.stir();
  }

  private async askOnce(ask: Ask): Promise<void> {
    const { port } = this.source;
    // The key lives as long as this wait has left, and no longer. Set with every
    // repeat: a Redis that lost its data has lost the key too, and the map maker
    // makes nothing for an ask without one.
    const left = Math.max(1, Math.ceil(this.startedAt + this.source.giveUpMs - performance.now()));
    await port.openAsk(MAP_STOCK_KEYS.open(ask.id), left);
    // The wait ended, or moved on to another ask, while the key was being set:
    // whichever landed last, it is taken back.
    if (this.ask !== ask) {
      this.closeKey(ask);
      return;
    }
    if (this.state !== 'asking') return;
    await port.ask(MAP_STOCK_KEYS.wanted, ask.json, MAP_STOCK_TIMING.wantedTtlMs);
    if (this.ask !== ask || this.state !== 'asking') return;
    await this.pause(this.source.askAgainMs);
  }

  /** Tell the room its seed, once per seed. */
  private tellSeed(seed: number): void {
    if (this.toldSeed === seed) return;
    this.toldSeed = seed;
    this.handlers.seed(seed);
  }

  /** The reply to this wait's ask (the source routes by id). */
  reply(reply: MapReply): void {
    const ask = this.ask;
    if (ask === null || ask.id !== reply.id || this.state !== 'asking') return;
    // The map maker makes nothing more for an ask whose key is gone: delete it
    // BEFORE unpacking, so a repeat still queued is not made a second time.
    this.dropAsk();
    if (!reply.ok) {
      this.failed(ask, reply.reason);
      return;
    }
    this.state = 'unpacking';
    this.stir();
    void this.unpackReply(ask, reply.entry);
  }

  private async unpackReply(ask: Ask, bytes: Uint8Array): Promise<void> {
    const unpacked = await unpackEntry(bytes);
    if (this.state !== 'unpacking') return;
    if (unpacked === undefined) {
      this.failed(ask, 'the reply does not read as a map');
      return;
    }
    if (ask.seed !== undefined && unpacked.entry.seed !== ask.seed) {
      this.failed(ask, 'the reply is the map of another seed');
      return;
    }
    this.finish('made', unpacked);
  }

  /** The map maker could not make this ask's map. */
  private failed(ask: Ask, reason: string): void {
    if (ask.kind === 'pinned') {
      // A pinned seed names ONE map: there is no other to offer.
      this.want.log.error('map.failed', { seed: ask.seed, reason });
      this.unavailable('failed');
      return;
    }
    // A seed text that cannot be made: the request's pinned seed if it has one,
    // else a random map, as the lobby always did. A rolled seed that cannot be
    // made: roll another.
    if (ask.kind === 'text') this.want.log.error('map.seedFailed', { reason });
    else this.want.log.warn('map.failed', { seed: ask.seed, reason });
    if (ask.kind === 'text' && this.want.mapSeed !== undefined) this.beginAsk('pinned', this.want.mapSeed);
    else this.beginAsk('rolled', this.source.newSeed());
  }

  /** Stop expecting the current ask's reply and delete its open key. */
  private dropAsk(): void {
    const ask = this.ask;
    if (ask === null) return;
    this.ask = null;
    this.source.forget(ask.id);
    this.closeKey(ask);
  }

  /** Best effort: the key expires with the wait anyway. */
  private closeKey(ask: Ask): void {
    void this.source.port.closeAsk(MAP_STOCK_KEYS.open(ask.id)).catch(() => undefined);
  }

  // --- the end ------------------------------------------------------------------

  private end(): void {
    this.state = 'done';
    clearTimeout(this.giveUp);
    clearTimeout(this.slow);
    this.dropAsk();
    this.stir();
  }

  private finish(source: 'stock' | 'made', unpacked: Unpacked): void {
    this.end();
    const { entry } = unpacked;
    this.want.log.info('map.ready', {
      source,
      seed: entry.seed,
      waitMs: Math.round(performance.now() - this.startedAt),
      buildMs: entry.buildMs,
      draws: entry.draws,
      unpackMs: round(unpacked.gunzipMs + unpacked.deserializeMs),
      deserializeMs: round(unpacked.deserializeMs),
    });
    this.tellSeed(entry.seed);
    this.handlers.ready({ seed: entry.seed, map: entry.map, nav: { grid: entry.navGrid, distToLand: entry.distToLand } });
  }

  private unavailable(reason: 'timeout' | 'failed'): void {
    if (this.state === 'done') return;
    this.end();
    this.want.log.error('map.unavailable', {
      reason,
      seed: this.asked,
      waitedMs: Math.round(performance.now() - this.startedAt),
      limitMs: this.source.giveUpMs,
    });
    this.handlers.unavailable();
  }
}

/** The source of a linked game server. Makes nothing itself. */
export class LinkedMapSource implements MapSource {
  readonly port: MapStockPort;
  readonly serverId: string;
  readonly askAgainMs: number;
  readonly giveUpMs: number;
  readonly slowMs: number;
  readonly retryMs: number;
  readonly newSeed: () => number;
  readonly newId: () => string;
  private readonly log: Logger;
  private readonly replyWaitSec: number;
  /** Ask id → the wait it belongs to. */
  private readonly waits = new Map<string, MapWait>();
  private looping = false;
  private repliesDown = false;

  constructor(deps: LinkedMapDeps) {
    this.port = deps.port;
    this.serverId = deps.serverId;
    this.log = deps.log;
    this.askAgainMs = deps.askAgainMs ?? MAP_STOCK_TIMING.askAgainMs;
    this.giveUpMs = deps.giveUpMs ?? MAP_STOCK_TIMING.giveUpMs;
    this.slowMs = deps.slowMs ?? SLOW_WAIT_MS;
    this.retryMs = deps.retryMs ?? RETRY_MS;
    this.replyWaitSec = deps.replyWaitSec ?? REPLY_WAIT_SEC;
    this.newSeed = deps.newSeed ?? rollSeed;
    this.newId = deps.newId ?? (() => randomBytes(12).toString('hex'));
  }

  request(want: MapWant, handlers: MapHandlers): () => void {
    const wait = new MapWait(this, want, handlers);
    wait.start();
    return () => wait.cancel();
  }

  /** A wait expects the reply to ask `id`. */
  expect(id: string, wait: MapWait): void {
    this.waits.set(id, wait);
    if (this.looping) return;
    this.looping = true;
    void this.replyLoop();
  }

  forget(id: string): void {
    this.waits.delete(id);
  }

  /** How many asks wait for a reply (inspection). */
  get waiting(): number {
    return this.waits.size;
  }

  /**
   * THE ONE REPLY LOOP of this process, on the port's own blocking connection.
   * It runs only while some room waits for a reply: an idle server asks Redis
   * for nothing.
   */
  private async replyLoop(): Promise<void> {
    const key = MAP_STOCK_KEYS.replies(this.serverId);
    while (this.waits.size > 0) {
      try {
        const bytes = await this.port.nextReply(key, this.replyWaitSec);
        this.repliesDown = false;
        if (bytes !== null) this.route(bytes);
      } catch (err) {
        if (!this.repliesDown) this.log.warn('map.replies', { state: 'failed', message: messageOf(err) });
        this.repliesDown = true;
        await new Promise((resolve) => setTimeout(resolve, this.retryMs));
      }
    }
    this.looping = false;
  }

  /** Hand a reply to the wait whose ask it answers. A reply nobody waits for —
   *  a second copy, or one for a room that is gone — is dropped. */
  private route(bytes: Uint8Array): void {
    const reply = parseMapReply(bytes);
    if (reply === undefined) {
      this.log.warn('map.replies', { state: 'unreadable', bytes: bytes.length });
      return;
    }
    this.waits.get(reply.id)?.reply(reply);
  }
}

// --- the process's source -------------------------------------------------------

let current: MapSource = localMapSource();

/** The source every arena asks. Local until a linked one is set (index.ts). */
export function getMapSource(): MapSource {
  return current;
}

export function setMapSource(source: MapSource): void {
  current = source;
}
