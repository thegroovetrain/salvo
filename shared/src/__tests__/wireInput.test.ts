// The binary input codec (wire/input.ts): every value survives exactly, and
// the decoder — the server's first touch of client bytes — answers anything
// that is not one well-formed input with null, never a throw.
import { describe, it, expect } from 'vitest';
import { decodeInput, encodeInput, mulberry32, type InputMsg, type Rng } from '../index.js';

const ODD_NUMBERS = [
  0, -0, 1, -1, 0.5, -0.25, 1 / 3, Math.PI, 2 ** 31, 2 ** 32 + 1, 2 ** 51, 2 ** 53, Number.MAX_SAFE_INTEGER, -(2 ** 40),
  1e300, 5e-324, Infinity, -Infinity, NaN,
];

function num(r: Rng): number {
  const p = r.next();
  if (p < 0.2) return r.pick(ODD_NUMBERS);
  return p < 0.6 ? r.int(0, 100000) : r.float(-7, 7);
}

function input(r: Rng): InputMsg {
  return {
    seq: num(r),
    throttle: num(r),
    rudder: num(r),
    aim: num(r),
    fireSeq: num(r),
    aimDist: num(r),
    slot: num(r),
    fireT: num(r),
    actSeq: num(r),
    act: num(r),
    hornSeq: num(r),
    held: r.next() < 0.5,
    sec: r.next() < 0.5,
  };
}

/** Field by field with Object.is: -0 stays -0, NaN stays NaN. */
function expectSame(got: InputMsg | null, want: InputMsg): void {
  expect(got).toEqual(want);
  const g = got as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(want)) expect(Object.is(g[key], value)).toBe(true);
}

describe('binary input', () => {
  it('round-trips every field exactly', () => {
    const r = mulberry32(1);
    for (let i = 0; i < 5000; i += 1) {
      const m = input(r);
      expectSame(decodeInput(encodeInput(m)), m);
    }
  });

  it('reads an input that sits inside a larger buffer', () => {
    const m = input(mulberry32(2));
    const bytes = encodeInput(m);
    const big = new Uint8Array(bytes.length + 7).fill(0xff);
    big.set(bytes, 3);
    expectSame(decodeInput(big.subarray(3, 3 + bytes.length)), m);
  });

  it('answers null to an input cut short at any byte, and to one with a byte too many', () => {
    const r = mulberry32(3);
    for (let i = 0; i < 200; i += 1) {
      const bytes = encodeInput(input(r));
      for (let cut = 0; cut < bytes.length; cut += 1) expect(decodeInput(bytes.subarray(0, cut))).toBeNull();
      const longer = new Uint8Array(bytes.length + 1);
      longer.set(bytes);
      expect(decodeInput(longer)).toBeNull();
    }
  });

  it('answers null to anything that is not bytes', () => {
    const bytes = encodeInput(input(mulberry32(4)));
    for (const raw of [null, undefined, 7, 'input', {}, [...bytes], bytes.buffer, { seq: 1 }]) {
      expect(decodeInput(raw)).toBeNull();
    }
  });

  it('never throws on random bytes, and what it accepts is a whole input', () => {
    const r = mulberry32(5);
    const keys = Object.keys(input(r)).sort();
    for (let i = 0; i < 20000; i += 1) {
      const bytes = Uint8Array.from({ length: r.int(0, 40) }, () => r.int(0, 255));
      const m = decodeInput(bytes);
      if (m !== null) expect(Object.keys(m).sort()).toEqual(keys);
    }
  });

  it('answers null to a varint spelled longer than it needs to be', () => {
    const neutral: InputMsg = { ...input(mulberry32(6)), seq: 5 };
    const bytes = encodeInput(neutral);
    // `seq` is the second byte (5 as a tagged whole number); pad it with a continuation byte.
    const padded = Uint8Array.from([bytes[0], bytes[1] | 0x80, 0x00, ...bytes.subarray(2)]);
    expect(decodeInput(padded)).toBeNull();
  });

  it('refuses to encode a field of the wrong type instead of guessing', () => {
    const m = input(mulberry32(7));
    expect(() => encodeInput({ ...m, held: 1 as unknown as boolean })).toThrow(Error);
    expect(() => encodeInput({ ...m, aim: '1' as unknown as number })).toThrow(Error);
    expect(() => encodeInput({ ...m, seq: undefined as unknown as number })).toThrow(Error);
  });
});
