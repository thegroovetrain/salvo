// Records sent whole, once: the tick's events and denied presses.
//
// An event is one varint — its kind code in the low five bits, its flag bits
// above — then its fields in spec order. A flag bit says an optional field is
// present, or that an event time differs from the frame's (else it is left
// out and read back as the frame's `t`).
//
// A radar blip's coverage mask is the bulk of the fogged event bytes, so it
// has its own form: one byte holding w and h, then one BIT per cell. Any blip
// that does not fit that form (the type allows it) goes out field by field
// instead — nothing is ever cut to fit.

import type { DropRoll } from '../sim/drops.js';
import type { DeniedView, GameEvent } from '../types.js';
import { readScalar, writeScalar, type DecCtx, type EncCtx, type Rec } from './fields.js';
import { DENIED_SPEC, EVENT_SPECS, T, layout, type EventKind, type Layout } from './schema.js';

const KIND_BITS = 5;
const KIND_SPAN = 2 ** KIND_BITS;
const KINDS = Object.keys(EVENT_SPECS) as EventKind[];
const LAYOUTS: Layout[] = KINDS.map((k) => layout(EVENT_SPECS[k], false));
const CODE_OF = new Map<string, number>(KINDS.map((k, i) => [k, i]));
const DENIED = layout(DENIED_SPEC, false);
if (KINDS.length > KIND_SPAN) throw new Error('wire: too many event kinds for the kind code');

/** Packed form limits: w in the high four bits (1..15; 0 marks the long form), h - 1 in the low four. */
const MAX_PACKED_W = 15;
const MAX_PACKED_H = 16;

function isInt32(v: unknown): boolean {
  return typeof v === 'number' && (v | 0) === v && !Object.is(v, -0);
}

function inRange(v: unknown, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max;
}

/** True when `bits` is exactly what the rasterizer makes for a w x h rect: right length, int32 words, nothing set past the last cell. */
function packable(w: unknown, h: unknown, bits: readonly unknown[]): boolean {
  if (!inRange(w, MAX_PACKED_W) || !inRange(h, MAX_PACKED_H)) return false;
  const cells = w * h;
  if (bits.length !== Math.ceil(cells / 32)) return false;
  for (const word of bits) if (!isInt32(word)) return false;
  const used = cells % 32;
  return used === 0 || (bits[bits.length - 1] as number) >>> used === 0;
}

function writeBits(c: EncCtx, o: Rec): void {
  const bits = o.bits;
  if (!Array.isArray(bits)) throw new Error('wire: expected an array');
  if (!packable(o.w, o.h, bits)) {
    c.w.u8(0);
    c.w.num(o.w);
    c.w.num(o.h);
    c.w.uvar(bits.length);
    for (const word of bits) c.w.num(word);
    return;
  }
  const w = o.w as number;
  const h = o.h as number;
  c.w.u8((w << 4) | (h - 1));
  const bytes = Math.ceil((w * h) / 8);
  for (let b = 0; b < bytes; b += 1) c.w.u8((bits[b >> 2] >>> ((b & 3) * 8)) & 0xff);
}

function readLongBits(c: DecCtx, o: Rec): void {
  o.w = c.r.num();
  o.h = c.r.num();
  const n = c.r.uvar();
  if (n > c.r.left) throw new Error('wire: truncated');
  const bits: number[] = [];
  for (let i = 0; i < n; i += 1) bits.push(c.r.num());
  o.bits = bits;
}

function readBits(c: DecCtx, o: Rec): void {
  const head = c.r.u8();
  if (head === 0) {
    readLongBits(c, o);
    return;
  }
  const w = head >> 4;
  const h = (head & 15) + 1;
  if (w === 0) throw new Error('wire: bad blip');
  const cells = w * h;
  const bits: number[] = new Array<number>(Math.ceil(cells / 32)).fill(0);
  const bytes = Math.ceil(cells / 8);
  for (let b = 0; b < bytes; b += 1) bits[b >> 2] |= c.r.u8() << ((b & 3) * 8);
  o.w = w;
  o.h = h;
  o.bits = bits;
}

function writeRolls(c: EncCtx, v: unknown): void {
  if (!Array.isArray(v)) throw new Error('wire: expected an array');
  c.w.uvar(v.length);
  for (const roll of v as readonly unknown[]) {
    if (!Array.isArray(roll) || roll.length !== 2) throw new Error('wire: bad grant');
    c.strs.write(c.w, roll[0]);
    c.w.num(roll[1]);
  }
}

function readRolls(c: DecCtx): DropRoll[] {
  const n = c.r.uvar();
  if (n > c.r.left) throw new Error('wire: truncated');
  const out: DropRoll[] = [];
  for (let i = 0; i < n; i += 1) {
    // Typed as the tuple: an element added to DropRoll stops compiling here.
    const roll: DropRoll = [c.strs.read(c.r) as DropRoll[0], c.r.num()];
    out.push(roll);
  }
  return out;
}

/** The flag bits of `o`: optional fields present, event times that are not the frame's. */
function flagsOf(c: EncCtx, L: Layout, o: Rec): number {
  let flags = 0;
  for (let j = 0; j < L.flagged.length; j += 1) {
    const i = L.flagged[j];
    const v = o[L.names[i]];
    const set = L.types[i] === T.TIME && !L.optional[i] ? !Object.is(v, c.t) : v !== undefined;
    if (set) flags |= 1 << j;
  }
  return flags;
}

function writeWhole(c: EncCtx, L: Layout, o: Rec, flags: number): void {
  for (let i = 0; i < L.n; i += 1) {
    const type = L.types[i];
    if (type === T.DIM || (L.flag[i] >= 0 && ((flags >>> L.flag[i]) & 1) === 0)) continue;
    const v = o[L.names[i]];
    if (v === undefined) throw new Error(`wire: ${L.names[i]} is missing`);
    if (type < T.COMPOSITE) writeScalar(c, type, v);
    else if (type === T.BITS) writeBits(c, o);
    else writeRolls(c, v);
  }
}

function readWhole(c: DecCtx, L: Layout, flags: number, o: Rec): void {
  if (flags >= 2 ** L.flagged.length) throw new Error('wire: bad flags');
  for (let i = 0; i < L.n; i += 1) {
    const type = L.types[i];
    if (type === T.DIM) continue;
    if (L.flag[i] >= 0 && ((flags >>> L.flag[i]) & 1) === 0) {
      if (!L.optional[i]) o[L.names[i]] = c.t;
    } else if (type < T.COMPOSITE) o[L.names[i]] = readScalar(c, type);
    else if (type === T.BITS) readBits(c, o);
    else o[L.names[i]] = readRolls(c);
  }
}

/** Bytes per section, for the size probe. Not used in play. */
export type WireTally = Record<string, number>;

export function writeEvents(c: EncCtx, events: readonly GameEvent[], tally: WireTally | null): void {
  let from = c.w.pos;
  c.w.uvar(events.length);
  for (const e of events) {
    const code = CODE_OF.get(e.k);
    if (code === undefined) throw new Error(`wire: unknown event ${String(e.k)}`);
    const L = LAYOUTS[code];
    const o = e as unknown as Rec;
    const flags = flagsOf(c, L, o);
    c.w.uvar(flags * KIND_SPAN + code);
    writeWhole(c, L, o, flags);
    if (tally !== null) tally[`events.${e.k}`] = (tally[`events.${e.k}`] ?? 0) + c.w.pos - from;
    from = c.w.pos;
  }
}

export function readEvents(c: DecCtx): GameEvent[] {
  const n = c.r.uvar();
  if (n > c.r.left) throw new Error('wire: truncated');
  const out: GameEvent[] = [];
  for (let i = 0; i < n; i += 1) {
    const head = c.r.uvar();
    const code = head % KIND_SPAN;
    if (code >= KINDS.length) throw new Error('wire: unknown event');
    const o: Rec = { k: KINDS[code] };
    readWhole(c, LAYOUTS[code], (head - code) / KIND_SPAN, o);
    out.push(o as unknown as GameEvent);
  }
  return out;
}

export function writeDenied(c: EncCtx, rows: readonly DeniedView[]): void {
  c.w.uvar(rows.length);
  for (const row of rows) {
    const o = row as unknown as Rec;
    const flags = flagsOf(c, DENIED, o);
    c.w.uvar(flags);
    writeWhole(c, DENIED, o, flags);
  }
}

export function readDenied(c: DecCtx): DeniedView[] {
  const n = c.r.uvar();
  if (n > c.r.left) throw new Error('wire: truncated');
  const out: DeniedView[] = [];
  for (let i = 0; i < n; i += 1) {
    const o: Rec = {};
    readWhole(c, DENIED, c.r.uvar(), o);
    out.push(o as unknown as DeniedView);
  }
  return out;
}
