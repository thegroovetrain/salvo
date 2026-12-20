// Byte writer and reader for the binary wire (frames and inputs).
//
// Pure: Uint8Array + DataView only, no Node API. Little-endian throughout.
//
// Three number forms:
//   uvar  — unsigned LEB128 varint, exact for every integer up to 2^53 - 1.
//           Counts, indexes and masks: values the codec makes itself.
//   num   — a TAGGED number, for any `number` field. One varint whose low two
//           bits say what follows: 0 whole and >= 0 (value = varint >> 2),
//           1 whole and < 0, 2 a 32-bit float (only when that is exact),
//           3 a 64-bit float. Nothing is ever rounded: -0, NaN, the
//           infinities and whole numbers past 2^51 take a float form.
//   f64   — eight raw bytes, for values that are almost never whole.
//   count — for a field that is a counter in practice (tick, ackSeq) though
//           its type is only `number`: varint of value + 1, or a 0 and then
//           the tagged form for anything that is not a whole number >= 0.

const TAG_NEG = 1;
const TAG_F32 = 2;
const TAG_F64 = 3;
/** Whole numbers below this ride in the varint (value * 4 stays exact). */
const INT_LIMIT = 2 ** 51;
/** A varint of up to 2^53 - 1 never needs more than eight bytes. */
const MAX_VARINT_BYTES = 8;

/** True when the tagged form of `v` is a varint (no float bytes). */
export function isWhole(v: number): boolean {
  return Number.isInteger(v) && Math.abs(v) < INT_LIMIT && !Object.is(v, -0);
}

/** True when `v` survives a round trip through 32 bits. NaN counts: every NaN is one value in JS. */
function fitsF32(v: number): boolean {
  return Math.fround(v) === v || v !== v;
}

/** True when the tagged form of `v` is shorter than eight raw bytes. */
export function isCheap(v: number): boolean {
  return isWhole(v) || fitsF32(v);
}

export class Writer {
  buf: Uint8Array;
  pos = 0;
  private view: DataView;

  constructor(size = 1024) {
    this.buf = new Uint8Array(size);
    this.view = new DataView(this.buf.buffer);
  }

  /** Room for `n` more bytes; the buffer at least doubles when it grows. */
  private ensure(n: number): void {
    if (this.pos + n <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.pos + n));
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  u8(v: number): void {
    this.ensure(1);
    this.buf[this.pos++] = v;
  }

  uvar(v: number): void {
    if (v >= 0 && v < 0x80 && (v | 0) === v) {
      this.ensure(1);
      this.buf[this.pos++] = v;
      return;
    }
    this.uvarLong(v);
  }

  /** Arithmetic, never 32-bit shifts: a value past 2^31 must not wrap. */
  private uvarLong(v: number): void {
    if (!Number.isSafeInteger(v) || v < 0) throw new Error(`wire: ${String(v)} is not a count`);
    this.ensure(MAX_VARINT_BYTES);
    let rest = v;
    while (rest >= 0x80) {
      this.buf[this.pos++] = (rest % 0x80) | 0x80;
      rest = Math.floor(rest / 0x80);
    }
    this.buf[this.pos++] = rest;
  }

  f64(v: unknown): void {
    if (typeof v !== 'number') throw new Error(`wire: ${String(v)} is not a number`);
    this.ensure(8);
    this.view.setFloat64(this.pos, v, true);
    this.pos += 8;
  }

  num(v: unknown): void {
    if (typeof v !== 'number') throw new Error(`wire: ${String(v)} is not a number`);
    if (isWhole(v)) {
      this.uvar(v < 0 ? -v * 4 + TAG_NEG : v * 4);
    } else if (fitsF32(v)) {
      this.ensure(5);
      this.buf[this.pos++] = TAG_F32;
      this.view.setFloat32(this.pos, v, true);
      this.pos += 4;
    } else {
      this.u8(TAG_F64);
      this.f64(v);
    }
  }

  count(v: unknown): void {
    if (typeof v === 'number' && v >= 0 && isWhole(v)) {
      this.uvar(v + 1);
    } else {
      this.u8(0);
      this.num(v);
    }
  }

  bool(v: unknown): void {
    if (typeof v !== 'boolean') throw new Error(`wire: ${String(v)} is not a boolean`);
    this.u8(v ? 1 : 0);
  }
}

export class Reader {
  pos = 0;
  end = 0;
  private buf: Uint8Array = new Uint8Array(0);
  private view: DataView = new DataView(this.buf.buffer);

  /** `bytes` may be a view into a larger buffer; its own offset and length bound every read. */
  reset(bytes: Uint8Array): void {
    this.buf = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = 0;
    this.end = bytes.length;
  }

  get left(): number {
    return this.end - this.pos;
  }

  private need(n: number): void {
    if (this.pos + n > this.end) throw new Error('wire: truncated');
  }

  u8(): number {
    this.need(1);
    return this.buf[this.pos++];
  }

  uvar(): number {
    this.need(1);
    const b = this.buf[this.pos++];
    return b < 0x80 ? b : this.uvarLong(b & 0x7f);
  }

  private uvarLong(first: number): number {
    let v = first;
    let scale = 0x80;
    for (let i = 1; i < MAX_VARINT_BYTES; i += 1) {
      const b = this.u8();
      v += (b & 0x7f) * scale;
      if (b < 0x80) {
        // One value, one spelling: a padded varint is refused.
        if (b === 0 || v > Number.MAX_SAFE_INTEGER) throw new Error('wire: bad varint');
        return v;
      }
      scale *= 0x80;
    }
    throw new Error('wire: bad varint');
  }

  f64(): number {
    this.need(8);
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  num(): number {
    const v = this.uvar();
    const tag = v % 4;
    if (tag === 0) return v / 4;
    if (tag === TAG_NEG) {
      if (v === TAG_NEG) throw new Error('wire: bad number');
      return -(v - TAG_NEG) / 4;
    }
    if (v > TAG_F64) throw new Error('wire: bad number');
    if (tag === TAG_F64) return this.f64();
    this.need(4);
    const f = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return f;
  }

  count(): number {
    const v = this.uvar();
    return v === 0 ? this.num() : v - 1;
  }

  bool(): boolean {
    const b = this.u8();
    if (b > 1) throw new Error('wire: bad boolean');
    return b === 1;
  }
}
