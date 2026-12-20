// Flattened arrays on the wire (see vectors.ts for the flattening).
//
// Head varint 0: the whole array follows — its shape, then every leaf.
// Head varint odd: the shape is unchanged and `head >> 1` is a bit mask of
// the leaves that follow. A changed leaf is sent whole, never as a difference.

import type { DecCtx, EncCtx, VecHeld, VecScratch } from './fields.js';
import type { VecKind } from './vectors.js';

/** Leaves a mask can name. A longer array is always sent whole. */
const MASK_LEAVES = 26;

function scratchFor(c: EncCtx, i: number): VecScratch {
  let s = c.vecs[i];
  if (s === undefined) {
    s = { shape: [], leaves: [], mask: 0, whole: false };
    c.vecs[i] = s;
  }
  s.shape.length = 0;
  s.leaves.length = 0;
  return s;
}

function sameShape(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/** Flattens `v` into field i's scratch and says whether it differs from `held`. */
export function vecChanged(c: EncCtx, kind: VecKind, i: number, v: unknown, held: VecHeld | undefined): boolean {
  const s = scratchFor(c, i);
  kind.flatten(v, s.shape, s.leaves);
  s.mask = 0;
  s.whole = held === undefined || !sameShape(s.shape, held.shape);
  if (s.whole) return true;
  const was = (held as VecHeld).leaves;
  for (let j = 0; j < s.leaves.length; j += 1) {
    if (Object.is(s.leaves[j], was[j])) continue;
    if (j < MASK_LEAVES) s.mask |= 1 << j;
    else s.whole = true;
  }
  return s.whole || s.mask !== 0;
}

function writeLeaf(c: EncCtx, raw: number, j: number, v: number): void {
  if (j < raw) c.w.f64(v);
  else c.w.num(v);
}

/** Writes the value `vecChanged` just flattened; returns what to hold. */
export function writeVec(c: EncCtx, kind: VecKind, i: number, held: VecHeld | undefined): VecHeld {
  const s = c.vecs[i];
  const raw = kind.raw(s.shape);
  if (s.whole) {
    c.w.u8(0);
    for (const n of s.shape) c.w.uvar(n);
    for (let j = 0; j < s.leaves.length; j += 1) writeLeaf(c, raw, j, s.leaves[j]);
    return { shape: s.shape.slice(), leaves: s.leaves.slice() };
  }
  const keep = held as VecHeld;
  c.w.uvar(s.mask * 2 + 1);
  for (let j = 0; j < s.leaves.length && j < MASK_LEAVES; j += 1) {
    if (((s.mask >>> j) & 1) === 0) continue;
    writeLeaf(c, raw, j, s.leaves[j]);
    keep.leaves[j] = s.leaves[j];
  }
  return keep;
}

function readShape(c: DecCtx, kind: VecKind): number[] {
  const n = c.r.uvar();
  if (n > c.r.left) throw new Error('wire: truncated');
  const shape = [n];
  if (kind.perEntry) for (let i = 0; i < n; i += 1) shape.push(c.r.uvar());
  return shape;
}

function readLeaf(c: DecCtx, raw: number, j: number): number {
  return j < raw ? c.r.f64() : c.r.num();
}

function readWhole(c: DecCtx, kind: VecKind): VecHeld {
  const shape = readShape(c, kind);
  const count = kind.count(shape);
  if (count > c.r.left) throw new Error('wire: truncated');
  const raw = kind.raw(shape);
  const leaves: number[] = [];
  for (let j = 0; j < count; j += 1) leaves.push(readLeaf(c, raw, j));
  return { shape, leaves };
}

export function readVec(c: DecCtx, kind: VecKind, held: VecHeld | undefined): VecHeld {
  const head = c.r.uvar();
  if (head === 0) return readWhole(c, kind);
  if (held === undefined || head % 2 === 0 || head >= 2 ** (MASK_LEAVES + 1)) throw new Error('wire: bad array change');
  const mask = (head - 1) / 2;
  if (mask >= 2 ** held.leaves.length) throw new Error('wire: bad array change');
  const raw = kind.raw(held.shape);
  for (let j = 0; j < held.leaves.length && j < MASK_LEAVES; j += 1) {
    if ((mask >>> j) & 1) held.leaves[j] = readLeaf(c, raw, j);
  }
  return held;
}
