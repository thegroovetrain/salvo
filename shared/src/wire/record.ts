// A HELD record: own ship, or one row of a list (a contact, a mine, a zone).
//
// Both sides keep the last value of every field. A message carries a change
// mask and, for each field in it, the new value WHOLE — never a difference —
// so applying the same message twice changes nothing the second time.
//
// Mask layout: bit i = field i (in spec order) has a new value; bit n = a
// second varint follows naming the optional fields that are now absent.
//
// Held values: the value itself for simple forms; for the composite forms a
// private copy in the flat shape the comparisons want. Neither side ever
// keeps a reference into a frame.
//
// The ENCODER compares every field of every row of every list, every tick,
// against memory it last touched a whole sim step ago. So it keeps what it
// holds packed (HeldStore): all numbers of a list in one Float64Array, the
// rest in one array beside it. The decoder only touches what a message
// names and keeps a plain array per record.

import type { IndexBonus } from '../sim/stats.js';
import type { SecondariesHeat } from '../sim/secondaries.js';
import { readScalar, writeScalar, type DecCtx, type EncCtx, type Rec, type VecHeld } from './fields.js';
import { MASK_HALF_BITS, T, type Layout } from './schema.js';
import { readVec, vecChanged, writeVec } from './vecWire.js';

const HALF = 2 ** MASK_HALF_BITS;

function strList(v: unknown): readonly unknown[] {
  if (!Array.isArray(v)) throw new Error('wire: expected an array');
  return v as readonly unknown[];
}

function sameStrings(v: unknown, held: readonly unknown[] | undefined): boolean {
  const a = strList(v);
  if (held === undefined || held.length !== a.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== held[i]) return false;
  return true;
}

/** Held bonus: `[key, count, key, count, ...]` in the object's own key order. An `undefined` entry counts as absent. */
function sameBonus(v: IndexBonus, held: readonly unknown[] | undefined): boolean {
  if (held === undefined) return false;
  let at = 0;
  for (const key in v) {
    const n = v[key as keyof IndexBonus];
    if (n === undefined) continue;
    if (held[at] !== key || !Object.is(held[at + 1], n)) return false;
    at += 2;
  }
  return at === held.length;
}

function compositeChanged(c: EncCtx, L: Layout, i: number, v: unknown, held: unknown): boolean {
  switch (L.types[i]) {
    case T.STRS:
      return !sameStrings(v, held as unknown[] | undefined);
    case T.SEC:
      return !Object.is((v as SecondariesHeat).heat, held);
    case T.IB:
      return !sameBonus(v as IndexBonus, held as unknown[] | undefined);
    default:
      return vecChanged(c, L.vecs[i]!, i, v, held as VecHeld | undefined);
  }
}

function writeStrings(c: EncCtx, v: unknown): unknown[] {
  const a = strList(v);
  c.w.uvar(a.length);
  for (const s of a) c.strs.write(c.w, s);
  return a.slice();
}

function writeBonus(c: EncCtx, v: IndexBonus): unknown[] {
  const flat: unknown[] = [];
  for (const key in v) {
    const n = v[key as keyof IndexBonus];
    if (n !== undefined) flat.push(key, n);
  }
  c.w.uvar(flat.length / 2);
  for (let i = 0; i < flat.length; i += 2) {
    c.strs.write(c.w, flat[i]);
    c.w.num(flat[i + 1]);
  }
  return flat;
}

/** Writes field i's new value and returns what to hold for it. */
function writeField(c: EncCtx, L: Layout, i: number, v: unknown, held: unknown): unknown {
  const type = L.types[i];
  if (type < T.COMPOSITE) {
    writeScalar(c, type, v);
    return v;
  }
  if (type === T.STRS) return writeStrings(c, v);
  if (type === T.IB) return writeBonus(c, v as IndexBonus);
  if (type === T.VEC) return writeVec(c, L.vecs[i]!, i, held as VecHeld | undefined);
  const heat = (v as SecondariesHeat).heat;
  c.w.num(heat);
  return heat;
}

/**
 * What an encoder holds for every record of one layout: record `r` owns
 * entries `r * n` to `r * n + n - 1` of both arrays. `refs[k]` is undefined
 * while field k is not held; for a number it is `true` and the number is in
 * `nums[k]`; for anything else it is the held value.
 */
export class HeldStore {
  nums: Float64Array;
  refs: unknown[] = [];

  constructor(
    private readonly n: number,
    records = 1,
  ) {
    this.nums = new Float64Array(n * records);
    this.refs.length = n * records;
  }

  /** Makes record `r` blank (growing the store to reach it): nothing held, so its next write is whole. */
  blank(r: number): void {
    const from = r * this.n;
    if (from + this.n > this.nums.length) {
      const next = new Float64Array(Math.max(this.nums.length * 2, from + this.n));
      next.set(this.nums);
      this.nums = next;
    }
    for (let k = from; k < from + this.n; k += 1) this.refs[k] = undefined;
  }
}

/** An absent field: fine for an optional (a clear bit if it was held), an error otherwise. */
function clearBit(L: Layout, i: number, refs: unknown[], k: number): number {
  if (!L.optional[i]) throw new Error(`wire: ${L.names[i]} is missing`);
  if (refs[k] === undefined) return 0;
  refs[k] = undefined;
  return 1 << L.flag[i];
}

function fieldChanged(c: EncCtx, L: Layout, i: number, v: unknown, held: HeldStore, k: number): boolean {
  const type = L.types[i];
  if (type < T.TEXT) return !Object.is(v, held.nums[k]) || held.refs[k] === undefined;
  return type < T.COMPOSITE ? v !== held.refs[k] : compositeChanged(c, L, i, v, held.refs[k]);
}

/**
 * Writes what changed in `o` against record `r` of `held`, and updates it.
 * Writes nothing and returns false when nothing changed. A blank record
 * makes every present field "changed": that is a whole record.
 */
export function writeRecord(c: EncCtx, L: Layout, o: Rec, held: HeldStore, r: number): boolean {
  const changed = c.changed;
  const base = r * L.n;
  let count = 0;
  let lo = 0;
  let hi = 0;
  let cleared = 0;
  for (let i = 0; i < L.n; i += 1) {
    const v = o[L.names[i]];
    if (v === undefined) {
      cleared |= clearBit(L, i, held.refs, base + i);
    } else if (fieldChanged(c, L, i, v, held, base + i)) {
      changed[count++] = i;
      if (i < MASK_HALF_BITS) lo |= 1 << i;
      else hi |= 1 << (i - MASK_HALF_BITS);
    }
  }
  if (count === 0 && cleared === 0) return false;
  c.w.uvar(maskOf(L, lo, hi, cleared !== 0));
  if (cleared !== 0) c.w.uvar(cleared);
  for (let j = 0; j < count; j += 1) {
    const i = changed[j];
    const v = o[L.names[i]];
    if (L.types[i] < T.TEXT) {
      writeScalar(c, L.types[i], v);
      held.nums[base + i] = v as number;
      held.refs[base + i] = true;
    } else {
      held.refs[base + i] = writeField(c, L, i, v, held.refs[base + i]);
    }
  }
  return true;
}

function maskOf(L: Layout, lo: number, hi: number, clears: boolean): number {
  if (!clears) return hi * HALF + lo;
  return L.n < MASK_HALF_BITS ? hi * HALF + (lo | (1 << L.n)) : (hi | (1 << (L.n - MASK_HALF_BITS))) * HALF + lo;
}

function readStrings(c: DecCtx): string[] {
  const n = c.r.uvar();
  if (n > c.r.left) throw new Error('wire: truncated');
  const out: string[] = [];
  for (let i = 0; i < n; i += 1) out.push(c.strs.read(c.r));
  return out;
}

function readBonus(c: DecCtx): unknown[] {
  const n = c.r.uvar();
  if (n > c.r.left) throw new Error('wire: truncated');
  const flat: unknown[] = [];
  for (let i = 0; i < n; i += 1) flat.push(c.strs.read(c.r), c.r.num());
  return flat;
}

function readField(c: DecCtx, L: Layout, i: number, held: unknown): unknown {
  const type = L.types[i];
  if (type < T.COMPOSITE) return readScalar(c, type);
  if (type === T.STRS) return readStrings(c);
  if (type === T.IB) return readBonus(c);
  if (type === T.VEC) return readVec(c, L.vecs[i]!, held as VecHeld | undefined);
  return c.r.num();
}

function hasBit(lo: number, hi: number, i: number): boolean {
  return ((i < MASK_HALF_BITS ? lo >>> i : hi >>> (i - MASK_HALF_BITS)) & 1) === 1;
}

function readClears(c: DecCtx, L: Layout, held: unknown[]): void {
  const cleared = c.r.uvar();
  if (cleared === 0 || cleared >= 2 ** L.flagged.length) throw new Error('wire: bad clear mask');
  for (let j = 0; j < L.flagged.length; j += 1) if ((cleared >>> j) & 1) held[L.flagged[j]] = undefined;
}

/**
 * Applies one record's changes to `held`. `whole` says the record is new to
 * the client (held is blank): every required field must then be in the mask.
 */
export function readRecord(c: DecCtx, L: Layout, held: unknown[], whole: boolean): void {
  const mask = c.r.uvar();
  if (mask === 0 || mask >= 2 ** (L.n + 1)) throw new Error('wire: bad change mask');
  const lo = mask % HALF;
  const hi = (mask - lo) / HALF;
  if (hasBit(lo, hi, L.n)) readClears(c, L, held);
  for (let i = 0; i < L.n; i += 1) {
    if (hasBit(lo, hi, i)) held[i] = readField(c, L, i, held[i]);
    else if (whole && !L.optional[i]) throw new Error(`wire: ${L.names[i]} is missing`);
  }
}

function buildBonus(flat: readonly unknown[]): Rec {
  const out: Rec = {};
  for (let i = 0; i < flat.length; i += 2) out[flat[i] as string] = flat[i + 1];
  return out;
}

function buildComposite(L: Layout, i: number, held: unknown): unknown {
  const type = L.types[i];
  if (type === T.STRS) return (held as unknown[]).slice();
  if (type === T.IB) return buildBonus(held as unknown[]);
  if (type === T.VEC) return L.vecs[i]!.build((held as VecHeld).shape, (held as VecHeld).leaves);
  const sec: Required<SecondariesHeat> = { heat: held as number };
  return sec;
}

/** A fresh object from the held values: the caller may keep or change it freely. */
export function buildRecord(L: Layout, held: readonly unknown[]): Rec {
  const out: Rec = {};
  for (let i = 0; i < L.n; i += 1) {
    const h = held[i];
    if (h !== undefined) out[L.names[i]] = L.types[i] < T.COMPOSITE ? h : buildComposite(L, i, h);
  }
  return out;
}
