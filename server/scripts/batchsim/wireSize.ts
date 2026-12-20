// Wire-size probe (epic-14 amendment 3) — a DIAGNOSTIC, never a verdict.
//
// One offline bot match on one map seed: 1 idle captain + bots, stepped the way
// a room steps. For four bot OBSERVERS it builds, every active tick, the frame
// a human in that seat would be sent (fogged while afloat, spectator once
// sunk), and measures that frame two ways:
//
//   MessagePack — `getMessageBytes.raw(ROOM_DATA, 'f', frame)`: the bytes
//                 Colyseus put on the socket before PROTOCOL_VERSION 127.
//   binary      — `FrameEncoder.encode(frame)` (one encoder per observer, as a
//                 room keeps one per client) inside the same Colyseus framing
//                 (`ROOM_DATA_BYTES`), so both sizes are whole socket messages.
//
// It prints sizes (mean / p50 / p95 / max), mean encode and decode time, where
// the binary bytes go, the same comparison for inputs (each observer's live
// `ship.input`, one per tick), and how many frames or inputs did NOT decode
// back to exactly what was encoded. That count must be 0: the probe exits 1
// otherwise.
//
// The microseconds compare two formats ON ONE MACHINE, under tsx, and say
// nothing about a host. Each operation is timed on its own (the exactness
// comparison is outside every timer) and the first frames only warm the JIT.
// Sizes and the exactness count are deterministic per (seed, seconds).
//
// Run through ../wireSize.mjs (the HC_DEV_OPTIONS gate + tsx bootstrap).

import { performance } from 'node:perf_hooks';
import { getMessageBytes, Protocol } from '@colyseus/core';
import { unpack } from 'msgpackr';
import {
  CONFIG,
  FrameDecoder,
  FrameEncoder,
  MSG,
  decodeInput,
  encodeInput,
  zoneGroups,
  type FrameMsg,
  type InputMsg,
  type WireTally,
} from '@salvo/shared';
import { World } from '../../src/game/world.js';
import { Match, type MatchHooks } from '../../src/game/match.js';
import { buildFrame, DropSendLedger } from '../../src/game/frames.js';

const OBSERVERS = 4;
/** Frames per observer that run untimed first. */
const WARMUP_FRAMES = 400;
/** Colyseus framing around a payload: the protocol byte and the message type. */
const HEADER_BYTES = getMessageBytes.raw(Protocol.ROOM_DATA, MSG.frame).byteLength;

interface Args {
  seed: number;
  seconds: number;
}

function numArg(argv: readonly string[], flag: string, fallback: number): number {
  const i = argv.indexOf(flag);
  if (i < 0) return fallback;
  const v = Number(argv[i + 1]);
  if (!Number.isFinite(v) || v <= 0) throw new Error(`wireSize: ${flag} needs a positive number`);
  return v;
}

function parseArgs(argv: readonly string[]): Args {
  // Capped: this is one match, never a batch sim.
  return { seed: numArg(argv, '--seed', 7), seconds: Math.min(900, numArg(argv, '--seconds', 600)) };
}

/** A running list of samples with the summary the report prints. */
class Samples {
  private readonly xs: number[] = [];

  add(x: number): void {
    this.xs.push(x);
  }

  get count(): number {
    return this.xs.length;
  }

  mean(): number {
    let s = 0;
    for (const x of this.xs) s += x;
    return this.xs.length > 0 ? s / this.xs.length : 0;
  }

  line(): string {
    const sorted = [...this.xs].sort((a, b) => a - b);
    const q = (p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
    return `mean ${this.mean().toFixed(1).padStart(7)}  p50 ${String(q(0.5)).padStart(5)}  p95 ${String(q(0.95)).padStart(5)}  max ${String(q(1)).padStart(5)}`;
  }
}

/** Everything measured for one kind of frame (fogged or spectator). */
class Side {
  readonly packed = new Samples();
  readonly binary = new Samples();
  readonly packUs = new Samples();
  readonly encodeUs = new Samples();
  readonly unpackUs = new Samples();
  readonly decodeUs = new Samples();
  readonly tally: WireTally = {};
}

/** Deep equality to the last bit: -0 is not 0, NaN is NaN, and a key holding undefined is an absent key. */
function exact(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return Object.is(a, b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const keys = Object.keys(ra).filter((k) => ra[k] !== undefined);
  if (keys.length !== Object.keys(rb).filter((k) => rb[k] !== undefined).length) return false;
  return keys.every((k) => k in rb && exact(ra[k], rb[k]));
}

/** The exactly-once reveal books a ship carries (world.ts ShipRecord). */
interface Books {
  seenBallistics: Set<string>;
  torpDirs: Map<string, number>;
}

/** One observed seat: what a room keeps per client, plus the probe's own books for it. */
class Observer {
  readonly encoder = new FrameEncoder();
  readonly decoder = new FrameDecoder();
  /** A second encoder fed the same frames, only to count bytes per section: counting costs time, so the timed one does none. */
  readonly counter = new FrameEncoder();
  readonly books: Books = { seenBallistics: new Set(), torpDirs: new Map() };
  frames = 0;

  constructor(readonly id: string) {}
}

function hooks(): MatchHooks {
  return { lock: () => {}, unlock: () => {}, broadcastResults: () => {}, requeue: () => {}, disconnect: () => {} };
}

function buildWorld(seed: number): { world: World; match: Match; observers: Observer[] } {
  const zoneSeeds = Array.from({ length: zoneGroups(CONFIG.zone) }, (_, i) => (seed * 7919 + i * 104729) >>> 0);
  const world = new World(seed, CONFIG.map.playerCap, CONFIG.zone, {
    zoneSeeds,
    pseudonymSeed: 0x51ed270b,
    dispersionKey: new Uint8Array(32).fill(7),
  });
  const match = new Match(world, { countdownMs: 1000, resultsMs: 1000, joinWindowMs: 0, minHumans: 1 }, hooks());
  // A session-id-shaped captain, so the roster holds one id that is not `bot-N`.
  world.addShip('Ab3dE6gH9', 'CAP-01', 'captain', undefined, undefined, undefined);
  for (let i = 1; i < CONFIG.map.playerCap; i += 1) world.addBot(undefined, undefined);
  match.notifyRosterChanged();
  const observers = [...world.ships.keys()].slice(1, 1 + OBSERVERS).map((id) => new Observer(id));
  return { world, match, observers };
}

/**
 * The frame a human in this bot's seat would be sent.
 *
 * A ship's reveal books make each shell and torpedo reveal arrive exactly
 * once. The bot's brain already observed this tick (inside `world.step()`)
 * and spent them, so a plain `buildFrame` here would carry no reveals at all.
 * The probe keeps its own books per observer and swaps them in for the call.
 */
function frameFor(world: World, match: Match, ledger: DropSendLedger, o: Observer): FrameMsg {
  const ship = world.ships.get(o.id) as unknown as Books | undefined;
  if (ship === undefined) return buildFrame(world, o.id, match.phase, ledger.memoFor(o.id));
  const spent: Books = { seenBallistics: ship.seenBallistics, torpDirs: ship.torpDirs };
  ship.seenBallistics = o.books.seenBallistics;
  ship.torpDirs = o.books.torpDirs;
  try {
    return buildFrame(world, o.id, match.phase, ledger.memoFor(o.id));
  } finally {
    ship.seenBallistics = spent.seenBallistics;
    ship.torpDirs = spent.torpDirs;
  }
}

/** Both formats for one frame. Returns false when the binary one did not come back exact. */
function measureFrame(o: Observer, side: Side, f: FrameMsg): boolean {
  o.counter.tally = side.tally;
  o.counter.encode(f);
  const t0 = performance.now();
  const packed = getMessageBytes.raw(Protocol.ROOM_DATA, MSG.frame, f);
  const t1 = performance.now();
  const bytes = o.encoder.encode(f);
  const framed = getMessageBytes.raw(Protocol.ROOM_DATA_BYTES, MSG.frame, undefined, bytes);
  const t2 = performance.now();
  unpack(packed.subarray(HEADER_BYTES));
  const t3 = performance.now();
  const back = o.decoder.decode(framed.subarray(HEADER_BYTES));
  const t4 = performance.now();
  side.packed.add(packed.byteLength);
  side.binary.add(framed.byteLength);
  o.frames += 1;
  if (o.frames > WARMUP_FRAMES) {
    side.packUs.add((t1 - t0) * 1000);
    side.encodeUs.add((t2 - t1) * 1000);
    side.unpackUs.add((t3 - t2) * 1000);
    side.decodeUs.add((t4 - t3) * 1000);
  }
  return exact(back, f);
}

interface InputSide {
  packed: Samples;
  binary: Samples;
  inexact: number;
}

function measureInput(side: InputSide, input: InputMsg): void {
  const bytes = encodeInput(input);
  side.packed.add(getMessageBytes.raw(Protocol.ROOM_DATA, MSG.input, input).byteLength);
  side.binary.add(getMessageBytes.raw(Protocol.ROOM_DATA_BYTES, MSG.input, undefined, bytes).byteLength);
  if (!exact(decodeInput(bytes), input)) side.inexact += 1;
}

function percent(part: number, whole: number): string {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : 'n/a';
}

function reportSide(name: string, side: Side): void {
  if (side.packed.count === 0) {
    console.log(`${name}: no frames`);
    return;
  }
  console.log(`${name}: ${side.packed.count} frames`);
  console.log(`  MessagePack bytes  ${side.packed.line()}`);
  console.log(`  binary bytes       ${side.binary.line()}   = ${percent(side.binary.mean(), side.packed.mean())} of MessagePack`);
  console.log(`  encode µs (mean)   MessagePack ${side.packUs.mean().toFixed(2)}  binary ${side.encodeUs.mean().toFixed(2)}`);
  console.log(`  decode µs (mean)   MessagePack ${side.unpackUs.mean().toFixed(2)}  binary ${side.decodeUs.mean().toFixed(2)}`);
  const parts = Object.entries(side.tally).sort((a, b) => b[1] - a[1]);
  const shown = parts.map(([k, v]) => `${k} ${(v / side.packed.count).toFixed(1)}`);
  console.log(`  binary bytes/frame by section (payload, before the ${HEADER_BYTES}-byte framing):`);
  for (let i = 0; i < shown.length; i += 6) console.log(`    ${shown.slice(i, i + 6).join('  ')}`);
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const { world, match, observers } = buildWorld(args.seed);
  const ledger = new DropSendLedger();
  const fogged = new Side();
  const spectator = new Side();
  const inputs: InputSide = { packed: new Samples(), binary: new Samples(), inexact: 0 };
  let inexact = 0;
  const ticks = Math.ceil((args.seconds * 1000) / CONFIG.tick.simDtMs);
  for (let i = 0; i < ticks && match.phase !== 'finished'; i += 1) {
    world.step();
    match.update();
    if (match.phase !== 'active') continue;
    for (const o of observers) {
      const f = frameFor(world, match, ledger, o);
      if (!measureFrame(o, f.spec === true ? spectator : fogged, f)) inexact += 1;
      const ship = world.ships.get(o.id);
      if (ship !== undefined) measureInput(inputs, ship.input);
    }
  }
  console.log(`wireSize: seed ${args.seed}, ${OBSERVERS} observers, ${(world.now / 1000).toFixed(0)} s of match, phase at end: ${match.phase}`);
  reportSide('fogged', fogged);
  reportSide('spectator', spectator);
  console.log(`inputs: ${inputs.packed.count}`);
  console.log(`  MessagePack bytes  ${inputs.packed.line()}`);
  console.log(`  binary bytes       ${inputs.binary.line()}   = ${percent(inputs.binary.mean(), inputs.packed.mean())} of MessagePack`);
  console.log(`not exact after decode: ${inexact} frames, ${inputs.inexact} inputs`);
  if (inexact > 0 || inputs.inexact > 0) process.exit(1);
}

main();
