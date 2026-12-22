// THE LOOP. One pass at a time, one map at a time:
//
//   1. look at the wanted list. An ask is there: make that map and push the
//      reply. A match is waiting, so this always comes first, and it is looked
//      at again between any two maps;
//   2. nothing asked: if the ready list is shorter than the target for the game
//      servers live now, make ONE map from a fresh random seed and append it.
//
// THE LOOK WAITS up to a second, except in the middle of filling the stock: a
// pass that just appended a map and left the list short is followed at once by
// the next. Nothing else hurries, so a stock map that will not make, or a full
// stock, costs one look a second, and a Redis failure has its own pause.
//
// ONE ASK, ONE MAP. A room that has waited long asks again with the same bytes:
// the copies still queued are dropped when the first is taken. An ask whose
// `open` key is gone, or about to go, has nobody to give a map to: nothing is
// made for it, and the asks behind it do not wait. A copy that
// comes later, with the key still there, IS made again: its first reply was
// lost.
//
// An asked-for map goes to its asker and never into the stock. Nothing here
// ever shortens the ready list: with fewer servers it simply is not refilled
// until it is short again.
//
// NOTHING ENDS THE LOOP but `stop()`. An ask that does not read is dropped with
// a line; a map that cannot be made is answered with a failure (or, for the
// stock, skipped); a Redis failure is logged once per outage and the next pass
// tries again. A map or an ask lost to an outage is harmless: a stock map is
// made anew and a room asks again.
//
// THE SEED OF A STOCKED MAP IS A SECRET until a match uses it: only an
// asked-for map's lines carry a seed.

import { randomInt } from 'node:crypto';
import {
  LINK_KEYS,
  MAP_STOCK_KEYS,
  MAP_STOCK_TIMING,
  MapGenerationError,
  encodeMapFailure,
  encodeMapReply,
  generateMapCounted,
  isLinkId,
  parseWantedMap,
  stockTarget,
  type MapEntry,
  type WantedMap,
} from '@salvo/shared';
import type { LogFields } from './log.js';
import { mapFromSeed, mapFromText, type Generate } from './makeMap.js';
import type { MapsPort } from './mapsPort.js';
import { packEntry } from './pack.js';

export interface MakerLog {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
}

export interface MakerDeps {
  port: MapsPort;
  log: MakerLog;
  /** Test seams; the defaults are the real ones. */
  generate?: Generate;
  newSeed?: () => number;
  pause?: (ms: number) => Promise<void>;
}

/** An ask whose wait ends sooner than this is not made, ms: its map would come
 *  too late. About the quickest a map is made on the map maker's half a CPU. */
const LEAST_WAIT_MS = 1000;

/** How long one look at the wanted list waits, s. */
const WANTED_WAIT_SEC = 1;
/** The pause after a Redis failure, ms. */
const RETRY_MS = 1000;

/** The ready list against its target, for the log lines. */
interface Level {
  stock: number;
  target: number;
}

type Made = { ok: true; entry: MapEntry; bytes: Uint8Array } | { ok: false; error: unknown };

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : 'unknown';
}

/** Why a STOCK map failed, without its seed: MapGenerationError's own message
 *  names it. */
function stockFailure(err: unknown): string {
  return err instanceof MapGenerationError ? `no valid map in ${err.attempts} draws` : messageOf(err);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function newRandomSeed(): number {
  return randomInt(0x1_0000_0000);
}

export class MapMaker {
  private readonly port: MapsPort;
  private readonly log: MakerLog;
  private readonly generate: Generate;
  private readonly newSeed: () => number;
  private readonly pause: (ms: number) => Promise<void>;

  private stopping = false;
  private running: Promise<void> | undefined;
  /** Undefined until Redis first answers or fails. */
  private redisUp: boolean | undefined;
  /** The last good count of live game servers. */
  private servers = 0;
  private level: Level = { stock: 0, target: stockTarget(0) };
  private filled = false;
  /** The last stock pass appended a map and left the list short: look at the
   *  wanted list without waiting. */
  private filling = false;

  constructor(deps: MakerDeps) {
    this.port = deps.port;
    this.log = deps.log;
    this.generate = deps.generate ?? generateMapCounted;
    this.newSeed = deps.newSeed ?? newRandomSeed;
    this.pause = deps.pause ?? sleep;
  }

  start(): void {
    this.running ??= this.run();
  }

  /** Resolves once the pass under way is over: at most the map being made. */
  async stop(): Promise<void> {
    this.stopping = true;
    await this.running;
  }

  private async run(): Promise<void> {
    while (!this.stopping) await this.step();
  }

  /** One pass. Never throws. */
  async step(): Promise<void> {
    try {
      const raw = await this.nextWanted();
      if (raw !== null) await this.answer(raw);
      else if (!this.stopping) await this.restock();
      // Only a WHOLE pass ends an outage: a Redis that answers reads and
      // refuses writes (out of memory) is one outage, not one per pass.
      this.redisAnswered();
    } catch (err) {
      this.redisFailed(err);
      await this.pause(RETRY_MS);
    }
  }

  private nextWanted(): Promise<string | null> {
    return this.filling
      ? this.port.takeWanted(MAP_STOCK_KEYS.wanted)
      : this.port.waitWanted(MAP_STOCK_KEYS.wanted, WANTED_WAIT_SEC);
  }

  // --- a match is waiting -----------------------------------------------------

  private async answer(raw: string): Promise<void> {
    const ask = parseWantedMap(raw);
    if (ask === undefined) {
      this.log.warn('map.wanted', { state: 'unreadable', length: raw.length });
      return;
    }
    await this.port.dropCopies(MAP_STOCK_KEYS.wanted, raw);
    if ((await this.port.openForMs(MAP_STOCK_KEYS.open(ask.id))) < LEAST_WAIT_MS) {
      this.log.info('map.wanted', { state: 'stale', id: ask.id });
      return;
    }
    const made = this.make(() => this.wantedEntry(ask));
    const from = { for: 'match', id: ask.id, serverId: ask.serverId };
    const list = MAP_STOCK_KEYS.replies(ask.serverId);
    if (!made.ok) {
      const reason = messageOf(made.error);
      this.log.warn('map.failed', { ...from, reason });
      await this.port.reply(list, encodeMapFailure(ask.id, reason), MAP_STOCK_TIMING.replyTtlMs);
      return;
    }
    await this.port.reply(list, encodeMapReply(ask.id, made.bytes), MAP_STOCK_TIMING.replyTtlMs);
    // The reply is out; a failure to read the stock must not lose its line.
    await this.readLevel().catch(() => undefined);
    const { seed, draws, buildMs } = made.entry;
    this.log.info('map.made', { ...from, seed, draws, buildMs, bytes: made.bytes.length, ...this.level });
  }

  private wantedEntry(ask: WantedMap): MapEntry {
    return ask.seedText !== undefined ? mapFromText(ask.seedText, this.generate) : mapFromSeed(ask.seed, this.generate);
  }

  // --- the stock --------------------------------------------------------------

  private async restock(): Promise<void> {
    this.filling = false; // until this pass has appended a map
    await this.readLevel();
    if (this.level.stock >= this.level.target) return;
    const made = this.make(() => mapFromSeed(this.newSeed(), this.generate));
    if (!made.ok) {
      this.log.warn('map.failed', { for: 'stock', reason: stockFailure(made.error) });
      return;
    }
    const stock = await this.port.addReady(MAP_STOCK_KEYS.ready, made.bytes, MAP_STOCK_TIMING.readyTtlMs);
    this.level = { ...this.level, stock };
    this.filling = stock < this.level.target;
    const { draws, buildMs } = made.entry;
    this.log.info('map.made', { for: 'stock', draws, buildMs, bytes: made.bytes.length, ...this.level });
    this.noteFilled();
  }

  private async readLevel(): Promise<void> {
    await this.countServers();
    const stock = await this.port.readyCount(MAP_STOCK_KEYS.ready, MAP_STOCK_TIMING.readyTtlMs);
    this.level = { stock, target: stockTarget(this.servers) };
    this.noteFilled();
  }

  /** The game servers whose announcement still exists. Read only: tidying the
   *  index is the Meta API's. A failed count keeps the last good figure; if
   *  Redis is down the next command says so. */
  private async countServers(): Promise<void> {
    try {
      const ids = (await this.port.serverIds(LINK_KEYS.serverIndex)).filter(isLinkId);
      this.servers = await this.port.countExisting(ids.map((id) => LINK_KEYS.server(id)));
    } catch {
      // Keep this.servers.
    }
  }

  /** One line, the first time this program sees the stock at its target. */
  private noteFilled(): void {
    if (this.filled || this.level.stock < this.level.target) return;
    this.filled = true;
    this.log.info('maps.filled', { ...this.level });
  }

  // --- both -------------------------------------------------------------------

  private make(entryOf: () => MapEntry): Made {
    try {
      const entry = entryOf();
      return { ok: true, entry, bytes: packEntry(entry) };
    } catch (error) {
      return { ok: false, error };
    }
  }

  private redisAnswered(): void {
    if (this.redisUp === true) return;
    this.redisUp = true;
    this.log.info('maps.redis', { state: 'ready' });
  }

  private redisFailed(err: unknown): void {
    if (this.redisUp === false) return;
    this.redisUp = false;
    this.log.warn('maps.redis', { state: 'error', message: messageOf(err) });
  }
}
