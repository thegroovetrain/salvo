// One field on the wire: the simple forms, and the two contexts the codec
// threads through every call (no closures, no module state).

import type { Reader, Writer } from './bytes.js';
import { T } from './schema.js';
import type { StringsIn, StringsOut } from './strings.js';

export type Rec = Record<string, unknown>;

/** A flattened array as both sides hold it between frames. */
export interface VecHeld {
  shape: number[];
  leaves: number[];
}

/** Encoder scratch for one flattened field: the new value, and what differs from the held one. */
export interface VecScratch extends VecHeld {
  mask: number;
  whole: boolean;
}

export interface EncCtx {
  readonly w: Writer;
  readonly strs: StringsOut;
  /** The frame's own `t`: an event time equal to it is left out. */
  t: number;
  /** Milliseconds per level (`xp` form). */
  xpDiv: number;
  /** Scratch: the fields of the record being written that changed. */
  readonly changed: number[];
  /** Scratch per field index, for flattened fields. */
  readonly vecs: VecScratch[];
}

export interface DecCtx {
  readonly r: Reader;
  readonly strs: StringsIn;
  t: number;
  xpDiv: number;
}

const XP_LIMIT = 2 ** 50;

/**
 * `xp` is whole milliseconds over the level length. Sent as the milliseconds
 * (doubled, so the low bit is free) only when dividing gives back the very
 * same float; otherwise as 1 and then the tagged number.
 */
function writeXp(c: EncCtx, v: unknown): void {
  if (typeof v !== 'number') throw new Error(`wire: ${String(v)} is not a number`);
  const ms = Math.round(v * c.xpDiv);
  if (ms >= 0 && ms < XP_LIMIT && Object.is(ms / c.xpDiv, v) && !Object.is(v, -0)) {
    c.w.uvar(ms * 2);
  } else {
    c.w.u8(1);
    c.w.num(v);
  }
}

function readXp(c: DecCtx): number {
  const e = c.r.uvar();
  if (e % 2 === 0) return e / 2 / c.xpDiv;
  if (e !== 1) throw new Error('wire: bad xp');
  return c.r.num();
}

export function writeScalar(c: EncCtx, type: number, v: unknown): void {
  switch (type) {
    case T.F64:
      c.w.f64(v);
      break;
    case T.NUM:
    case T.TIME:
      c.w.num(v);
      break;
    case T.STR:
      c.strs.write(c.w, v);
      break;
    case T.ID:
      c.strs.writeId(c.w, v);
      break;
    case T.BOOL:
      c.w.bool(v);
      break;
    case T.XP:
      writeXp(c, v);
      break;
    case T.TRUE:
      if (v !== true) throw new Error(`wire: ${String(v)} must be true or absent`);
      break;
    default:
      throw new Error('wire: not a simple form');
  }
}

export function readScalar(c: DecCtx, type: number): unknown {
  switch (type) {
    case T.F64:
      return c.r.f64();
    case T.NUM:
    case T.TIME:
      return c.r.num();
    case T.STR:
    case T.ID:
      return c.strs.read(c.r);
    case T.BOOL:
      return c.r.bool();
    case T.XP:
      return readXp(c);
    case T.TRUE:
      return true;
    default:
      throw new Error('wire: not a simple form');
  }
}
