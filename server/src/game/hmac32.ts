// THE FIRST 32 BITS OF AN HMAC-SHA256, FOR SHORT MESSAGES, CHEAPLY.
//
// The room's keyed seeds (a paint's salt, a shell's dispersion seed) are the
// first 4 bytes of HMAC-SHA256(key, a few dozen bytes), taken many times a
// tick. Node's `createHmac` builds a stream object per call and costs many
// times the hashing itself, so this computes the same 4 bytes directly: the
// two key blocks (key XOR ipad, key XOR opad) are compressed once per key,
// and one seed is then two SHA-256 compressions (FIPS 180-4, RFC 2104).
//
// IT IS THE SAME FUNCTION, BIT FOR BIT: `hmac32.test.ts` holds it to
// `createHmac('sha256', key)` over random keys and every message length it
// accepts. Nothing else is claimed for it — a caller that wants a digest, a
// long message or a comparison of secrets uses `node:crypto`.

import { createHash } from 'node:crypto';

const BLOCK = 64;
/** The longest message: it, the 0x80 pad and the 8-byte length share one block. */
export const HMAC32_MAX_BYTES = BLOCK - 9;

/** The first 32 bits of the fractional part of `x`. */
function fraction32(x: number): number {
  return ((x - Math.floor(x)) * 0x100000000) | 0;
}

function firstPrimes(n: number): number[] {
  const out: number[] = [];
  for (let c = 2; out.length < n; c++) if (out.every((p) => c % p !== 0)) out.push(c);
  return out;
}
const PRIMES = firstPrimes(BLOCK);
/** SHA-256's round constants and initial state, by their definition: the
 *  fractional bits of the primes' cube roots and square roots. */
const K = Int32Array.from(PRIMES, (p) => fraction32(Math.cbrt(p)));
const H0 = Int32Array.from(PRIMES.slice(0, 8), (p) => fraction32(Math.sqrt(p)));

const W = new Int32Array(BLOCK);

/** Expand the 16 words at the front of `W` into the 64 of one block's schedule. */
function schedule(): void {
  for (let i = 16; i < BLOCK; i++) {
    const a = W[i - 15];
    const b = W[i - 2];
    const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
    const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
    W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
  }
}

/** One SHA-256 compression of the block in `W` (its first 16 words) from state `from` into `to`. */
function compress(from: Int32Array, to: Int32Array): void {
  schedule();
  let [a, b, c, d, e, f, g, h] = [from[0], from[1], from[2], from[3], from[4], from[5], from[6], from[7]];
  for (let i = 0; i < BLOCK; i++) {
    const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const t1 = (h + s1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
    const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  to[0] = (from[0] + a) | 0;
  to[1] = (from[1] + b) | 0;
  to[2] = (from[2] + c) | 0;
  to[3] = (from[3] + d) | 0;
  to[4] = (from[4] + e) | 0;
  to[5] = (from[5] + f) | 0;
  to[6] = (from[6] + g) | 0;
  to[7] = (from[7] + h) | 0;
}

/** The state after one whole key block, every byte XORed with `pad`. */
function keyState(key: Uint8Array, pad: number): Int32Array {
  const block = new DataView(new ArrayBuffer(BLOCK));
  for (let i = 0; i < BLOCK; i++) block.setUint8(i, (key[i] ?? 0) ^ pad);
  for (let i = 0; i < 16; i++) W[i] = block.getInt32(i * 4);
  const out = new Int32Array(8);
  compress(H0, out);
  return out;
}

const STATE = new Int32Array(8);

/** HMAC-SHA256 under one key, read as its first 4 bytes (big-endian uint32). */
export class Hmac32 {
  /** The message's bytes: write them here, then call `first32(length)`. */
  readonly msg = new DataView(new ArrayBuffer(BLOCK));
  private readonly inner: Int32Array;
  private readonly outer: Int32Array;

  constructor(key: Uint8Array) {
    const k = key.length > BLOCK ? createHash('sha256').update(key).digest() : key;
    this.inner = keyState(k, 0x36);
    this.outer = keyState(k, 0x5c);
  }

  /** The first 32 bits of HMAC(key, the first `length` bytes of `msg`). Clears
   *  nothing a caller must read: it rewrites `msg` past `length` as padding. */
  first32(length: number): number {
    if (!(length >= 0 && length <= HMAC32_MAX_BYTES)) throw new Error(`Hmac32: a message of ${length} bytes`);
    const { msg } = this;
    msg.setUint8(length, 0x80);
    for (let i = length + 1; i < BLOCK; i++) msg.setUint8(i, 0);
    msg.setUint32(BLOCK - 4, (BLOCK + length) * 8);
    for (let i = 0; i < 16; i++) W[i] = msg.getInt32(i * 4);
    compress(this.inner, STATE);
    W.set(STATE); // the inner digest (32 bytes), then its own padding
    W[8] = 0x80000000 | 0;
    W.fill(0, 9, 15);
    W[15] = (BLOCK + 32) * 8;
    compress(this.outer, STATE);
    return STATE[0] >>> 0;
  }
}

const BY_KEY = new WeakMap<Uint8Array, Hmac32>();

/** The `Hmac32` of `key`, made once per key array. A key is never rewritten in place. */
export function hmac32For(key: Uint8Array): Hmac32 {
  let h = BY_KEY.get(key);
  if (h === undefined) {
    h = new Hmac32(key);
    BY_KEY.set(key, h);
  }
  return h;
}
