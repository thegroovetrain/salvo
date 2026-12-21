// The binary input (client -> server, every tick and on key edges).
//
// Stateless and self-contained: one message, one InputMsg, nothing held on
// either side. Every value round-trips exactly.
//
//   flags    one byte: `held`, `sec`, and for each of the five float fields
//            whether it is eight raw bytes (set) or a tagged number (clear).
//            The encoder picks whichever is shorter, so a throttle of 1, a
//            rudder of 0 and a `fireT` of 0 are one byte each.
//   seq, throttle, rudder, aim, fireSeq, aimDist, slot, fireT, actSeq, act,
//   hornSeq  in that order.
//
// `decodeInput` is the server's first touch of client bytes: it never throws
// and reads only the bytes it is given. It does not judge the VALUES — a NaN
// or an out-of-range slot decodes; `sanitizeInput` is still the trust boundary.

import type { InputMsg } from '../types.js';
import { Reader, Writer, isCheap } from './bytes.js';

const HELD = 1 << 0;
const SEC = 1 << 1;
const RAW_THROTTLE = 1 << 2;
const RAW_RUDDER = 1 << 3;
const RAW_AIM = 1 << 4;
const RAW_AIM_DIST = 1 << 5;
const RAW_FIRE_T = 1 << 6;
const KNOWN = (1 << 7) - 1;
/** The longest input: a flag byte, five 8-byte floats, six tagged numbers of at most 9 bytes. */
const MAX_BYTES = 1 + 5 * 8 + 6 * 9;

function rawFlag(v: unknown, flag: number): number {
  if (typeof v !== 'number') throw new Error(`wire: ${String(v)} is not a number`);
  return isCheap(v) ? 0 : flag;
}

function bit(v: unknown, flag: number): number {
  if (typeof v !== 'boolean') throw new Error(`wire: ${String(v)} is not a boolean`);
  return v ? flag : 0;
}

function writeFloat(w: Writer, flags: number, flag: number, v: number): void {
  if (flags & flag) w.f64(v);
  else w.num(v);
}

/** Throws on a field of the wrong type (never sends a guess). */
export function encodeInput(m: InputMsg): Uint8Array {
  const flags =
    bit(m.held, HELD) |
    bit(m.sec, SEC) |
    rawFlag(m.throttle, RAW_THROTTLE) |
    rawFlag(m.rudder, RAW_RUDDER) |
    rawFlag(m.aim, RAW_AIM) |
    rawFlag(m.aimDist, RAW_AIM_DIST) |
    rawFlag(m.fireT, RAW_FIRE_T);
  const w = new Writer(MAX_BYTES);
  w.u8(flags);
  w.num(m.seq);
  writeFloat(w, flags, RAW_THROTTLE, m.throttle);
  writeFloat(w, flags, RAW_RUDDER, m.rudder);
  writeFloat(w, flags, RAW_AIM, m.aim);
  w.num(m.fireSeq);
  writeFloat(w, flags, RAW_AIM_DIST, m.aimDist);
  w.num(m.slot);
  writeFloat(w, flags, RAW_FIRE_T, m.fireT);
  w.num(m.actSeq);
  w.num(m.act);
  w.num(m.hornSeq);
  return w.buf.subarray(0, w.pos);
}

function readFloat(r: Reader, flags: number, flag: number): number {
  return flags & flag ? r.f64() : r.num();
}

function read(bytes: Uint8Array): InputMsg | null {
  const r = new Reader();
  r.reset(bytes);
  const flags = r.u8();
  if (flags > KNOWN) return null;
  // Typed with every key required: a field added to InputMsg stops compiling here.
  const m: Required<InputMsg> = {
    seq: r.num(),
    throttle: readFloat(r, flags, RAW_THROTTLE),
    rudder: readFloat(r, flags, RAW_RUDDER),
    aim: readFloat(r, flags, RAW_AIM),
    fireSeq: r.num(),
    aimDist: readFloat(r, flags, RAW_AIM_DIST),
    slot: r.num(),
    fireT: readFloat(r, flags, RAW_FIRE_T),
    actSeq: r.num(),
    act: r.num(),
    hornSeq: r.num(),
    held: (flags & HELD) !== 0,
    sec: (flags & SEC) !== 0,
  };
  return r.left === 0 ? m : null;
}

/**
 * Null on anything that is not exactly one well-formed input: not bytes,
 * truncated, trailing bytes, an over-long varint, an unknown flag.
 */
export function decodeInput(bytes: unknown): InputMsg | null {
  if (!(bytes instanceof Uint8Array)) return null;
  try {
    return read(bytes);
  } catch {
    return null;
  }
}
