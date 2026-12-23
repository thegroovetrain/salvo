// THE MAP STOCK — what the map maker (maps/) and the game servers exchange
// through Redis, and the names of the keys it travels under. The two are
// SEPARATE PROGRAMS: this file is the whole contract between them. Types, key
// names and pure helpers only — no Redis client, no Node API, no Colyseus.
//
//   ready     hc:maps:<v>:ready              LIST of map entries, bytes. The map
//                                            maker pushes on the right; a game
//                                            server takes one with LPOP. A map is
//                                            used once.
//   wanted    hc:maps:<v>:wanted             LIST of WantedMap, JSON. A game
//                                            server pushes one when the ready list
//                                            is empty or its match has a seed text.
//   open      hc:maps:<v>:open:<id>          "somebody still waits for ask <id>".
//                                            The asker sets it once, before its
//                                            first ask, to expire with its wait,
//                                            and deletes it when the wait ends
//                                            early. The map maker makes nothing
//                                            for an ask whose key is gone.
//   replies   hc:maps:<v>:replies:<serverId> LIST of answers for ONE game server,
//                                            bytes (the reply frame below).
//
// <v> IS MAP_VERSION, in every key: a build whose generator or entry format
// differs reads and writes other lists, and an old version's stock is never
// touched again, so its expiry clears it.
//
// AN ENTRY'S BYTES are gzip( v8.serialize( MapEntry ) ), node's own `node:zlib`
// and `node:v8`. Shared imports no Node module, so the packing lives in
// maps/src/pack.ts and the unpacking in the game server: gunzip (async, off the
// event loop), v8.deserialize, then `isMapEntry`. v8.serialize keeps every
// double exact and every typed array a typed array, and keeps the height
// raster's alias (`heightRaster.height` IS `heightRaster.pyramid[0].cells`).
//
// THE SEED OF A STOCKED MAP IS A SECRET until a match uses it: no log line says
// one.

import type { GameMap } from './sim/map.js';
import type { NavGrid } from './sim/nav.js';
import { cleanSeedText } from './sim/seedText.js';
import { isLinkId } from './link.js';

/**
 * THE IDENTITY of what the generator makes AND of the entry's own format. Bump
 * it when either changes: a seed that now gives another map, nav grid or
 * distance-to-land, a field added to or dropped from MapEntry, another packing.
 * mapStock.test.ts holds the recorded output and fails when the generator moves.
 */
export const MAP_VERSION = 1;

/** The stock's own clocks, in ms. Plumbing, not gameplay. */
export const MAP_STOCK_TIMING = {
  /** A room still waiting for its map asks again this often, with the same id
   *  and the same seed. */
  askAgainMs: 10_000,
  /** ...and gives up this long after it first asked. */
  giveUpMs: 30_000,
  /** The countdown waits this long, from a captain's boarding, for that
   *  captain's `loaded`. */
  slowCaptainMs: 15_000,
  /** The ready list's expiry. The map maker keeps refreshing it, so only a list
   *  no map maker works on any more runs out. */
  readyTtlMs: 7 * 24 * 60 * 60 * 1000,
  /** A reply nobody collected is swept after this long. */
  replyTtlMs: 60_000,
  /** The wanted list's expiry, set by the ASKER on every push: with no map
   *  maker running, asks nobody waits for any more are swept. */
  wantedTtlMs: 30_000,
} as const;

/** How many ready maps to hold for this many live game servers (Eric,
 *  2026-12-22). */
export function stockTarget(servers: number): number {
  return 10 + 10 * servers;
}

/** Every key the stock touches. Callers pass ids that satisfy
 *  `isLinkId`. */
export const MAP_STOCK_KEYS = {
  ready: `hc:maps:${MAP_VERSION}:ready`,
  wanted: `hc:maps:${MAP_VERSION}:wanted`,
  open: (id: string): string => `hc:maps:${MAP_VERSION}:open:${id}`,
  replies: (serverId: string): string => `hc:maps:${MAP_VERSION}:replies:${serverId}`,
} as const;

// --- the entry ----------------------------------------------------------------

/** ONE FINISHED MAP, everything a match reads from it. */
export interface MapEntry {
  /** MAP_VERSION of the program that made it. */
  v: number;
  /** The seed that gives this map: what the browsers are told. */
  seed: number;
  /** How many draws the generator needed. */
  draws: number;
  /** How long it took to make, ms. */
  buildMs: number;
  map: GameMap;
  /** `buildNavGrid(map)`. */
  navGrid: NavGrid;
  /** `distanceToLand(navGrid)`. */
  distToLand: Float32Array;
}

type Bag = Record<string, unknown>;

function isBag(v: unknown): v is Bag {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A map seed as every asker rolls it: a uint32. */
function isMapSeed(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffffff;
}

function isMapShape(v: unknown): boolean {
  if (!isBag(v) || typeof v.radius !== 'number' || typeof v.spawnRing !== 'number') return false;
  return Array.isArray(v.islands) && isBag(v.heightRaster) && v.heightRaster.height instanceof Uint8Array;
}

/** The nav grid and the distance raster cover the same n × n cells. */
function isNavShape(grid: unknown, dist: unknown): boolean {
  if (!isBag(grid) || !(grid.cells instanceof Uint8Array) || !(dist instanceof Float32Array)) return false;
  return typeof grid.n === 'number' && grid.cells.length === grid.n * grid.n && dist.length === grid.cells.length;
}

/** Is this unpacked value an entry of THIS version? A reader drops what is not.
 *  Pure; never throws. */
export function isMapEntry(v: unknown): v is MapEntry {
  if (!isBag(v) || v.v !== MAP_VERSION || !isMapSeed(v.seed)) return false;
  return isMapShape(v.map) && isNavShape(v.navGrid, v.distToLand);
}

// --- the ask ------------------------------------------------------------------

/**
 * "MAKE ME THIS MAP" — a game server to the map maker. It names its seed: an
 * unseeded match rolls one before it asks, so asking twice gives the same map.
 * A lobby host's seed TEXT travels as text and the map maker resolves it
 * (`resolveSeedText`); the reply's entry says which seed it became.
 */
export type WantedMap = {
  v: number;
  /** Unique per match; the reply carries it. An ask repeated is the SAME bytes,
   *  so the map maker can clear the copies still queued when it takes one. */
  id: string;
  /** The asking game server; the reply goes to its list. */
  serverId: string;
} & ({ seed: number; seedText?: undefined } | { seedText: string; seed?: undefined });

/** What an ask wants: a seed OR a text that is not blank, never both. */
function wantedWhat(b: Bag): { seed: number } | { seedText: string } | undefined {
  if (b.seed !== undefined && b.seedText !== undefined) return undefined;
  if (isMapSeed(b.seed)) return { seed: b.seed };
  const seedText = cleanSeedText(b.seedText);
  return seedText === null || seedText === '' ? undefined : { seedText };
}

/** An ask off the wanted list, or undefined when it is not one. Pure; never
 *  throws. */
export function parseWantedMap(raw: string): WantedMap | undefined {
  let b: unknown;
  try {
    b = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isBag(b) || b.v !== MAP_VERSION || !isLinkId(b.id) || !isLinkId(b.serverId)) return undefined;
  const what = wantedWhat(b);
  return what === undefined ? undefined : { v: MAP_VERSION, id: b.id, serverId: b.serverId, ...what };
}

// --- the reply ----------------------------------------------------------------
//
//   byte 0        1 = a map, 2 = no map
//   byte 1        n, the length of the id
//   bytes 2..n+1  the id of the ask, ASCII
//   the rest      a map: the entry's bytes, as in the ready list
//                 no map: the reason, ASCII, for the log
//
// The id is in the clear, so a game server routes a reply to the room that
// waits for it — or drops one nobody waits for — without unpacking it.

const REPLY_MAP = 1;
const REPLY_FAILED = 2;
const REPLY_REASON_MAX = 200;

/** A reply, routed but not unpacked. `entry` is a view of the bytes given. */
export type MapReply =
  | { id: string; ok: true; entry: Uint8Array }
  | { id: string; ok: false; reason: string };

function writeAscii(out: Uint8Array, at: number, text: string): void {
  for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
}

function readAscii(bytes: Uint8Array, from: number, to: number): string {
  let text = '';
  for (let i = from; i < to; i++) text += String.fromCharCode(bytes[i]);
  return text;
}

/** The frame with its header written and `bodyLength` bytes left for the body. */
function replyFrame(kind: number, id: string, bodyLength: number): { frame: Uint8Array; bodyAt: number } {
  if (!isLinkId(id)) throw new RangeError('a map reply needs the id of its ask');
  const bodyAt = 2 + id.length;
  const frame = new Uint8Array(bodyAt + bodyLength);
  frame[0] = kind;
  frame[1] = id.length;
  writeAscii(frame, 2, id);
  return { frame, bodyAt };
}

/** "Here is your map": the entry's bytes with the ask's id in front. */
export function encodeMapReply(id: string, entry: Uint8Array): Uint8Array {
  const { frame, bodyAt } = replyFrame(REPLY_MAP, id, entry.length);
  frame.set(entry, bodyAt);
  return frame;
}

/** "That map could not be made", and why, for the log. */
export function encodeMapFailure(id: string, reason: string): Uint8Array {
  const text = reason.replace(/[^\x20-\x7e]/g, '?').slice(0, REPLY_REASON_MAX);
  const { frame, bodyAt } = replyFrame(REPLY_FAILED, id, text.length);
  writeAscii(frame, bodyAt, text);
  return frame;
}

/** A reply off the list, or undefined when it is not one. Reads the header
 *  only: the entry is still packed. Pure; never throws. */
export function parseMapReply(bytes: Uint8Array): MapReply | undefined {
  if (bytes.length < 2) return undefined;
  const bodyAt = 2 + bytes[1];
  if (bytes.length < bodyAt) return undefined;
  const id = readAscii(bytes, 2, bodyAt);
  if (!isLinkId(id)) return undefined;
  if (bytes[0] === REPLY_MAP) return { id, ok: true, entry: bytes.subarray(bodyAt) };
  if (bytes[0] === REPLY_FAILED) return { id, ok: false, reason: readAscii(bytes, bodyAt, bytes.length) };
  return undefined;
}
