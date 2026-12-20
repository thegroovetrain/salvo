// The per-client string table.
//
// Every string in a frame goes through here. A string is sent whole the first
// time, with the table index the encoder gave it ("index = text"), and by
// index afterwards. Indexes are handed out in order of first use BY THIS
// ENCODER, so they say nothing about the roster or about other clients, and a
// definition decoded twice lands in the same place.
//
// Ids that count upward (`s123`, `bot-4`, `sup-2-0-7`) would fill any table.
// Their whole-number runs are cut out: the table keeps the text around them
// (`s` + number, `sup-` + number + `-` + number + `-` + number) and the
// numbers follow as varints. So the table only ever holds the SHAPES of ids
// and catalog words. It is still capped; past the cap a new string is sent
// whole and not remembered.

import type { Reader, Writer } from './bytes.js';

const DEF_PLAIN = 0;
const DEF_SHAPE = 1;
const LITERAL = 2;
const FIRST_REF = 3;
/** Entries per client. Far above any real match; a bound, not a tunable. */
export const STRING_TABLE_CAP = 4096;
/** Where a number was cut out of a shape. A string holding this character is never cut. */
const GAP = '\u0000';
const GAP_CODE = 0;
/** Longest digit run taken as a number: 15 digits is below 2^53 and prints back without an exponent. */
const MAX_DIGITS = 15;

function isDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

function writeText(w: Writer, s: string): void {
  w.uvar(s.length);
  for (let i = 0; i < s.length; i += 1) w.uvar(s.charCodeAt(i));
}

/** UTF-16 code units, one varint each: one byte for ASCII, exact for every string. */
function readText(r: Reader): string {
  const n = r.uvar();
  if (n > r.left) throw new Error('wire: truncated');
  let s = '';
  for (let i = 0; i < n; i += 1) {
    const c = r.uvar();
    if (c > 0xffff) throw new Error('wire: bad text');
    s += String.fromCharCode(c);
  }
  return s;
}

/** End of the digit run that starts at `i`. */
function digitsEnd(s: string, i: number): number {
  let j = i + 1;
  while (j < s.length && isDigit(s.charCodeAt(j))) j += 1;
  return j;
}

/** Only a run that `String(Number(run))` prints back unchanged may leave the text. */
function isCanonical(s: string, i: number, j: number): boolean {
  return j - i <= MAX_DIGITS && (j - i === 1 || s.charCodeAt(i) !== 48);
}

/**
 * Cuts the whole numbers out of `s` into `nums` and returns the shape left
 * behind, or null when there is nothing to cut.
 */
function cutNumbers(s: string, nums: number[]): string | null {
  nums.length = 0;
  let shape = '';
  let from = 0;
  let i = 0;
  while (i < s.length) {
    const c = s.charCodeAt(i);
    if (c === GAP_CODE) {
      nums.length = 0;
      return null;
    }
    if (!isDigit(c)) {
      i += 1;
      continue;
    }
    const j = digitsEnd(s, i);
    if (isCanonical(s, i, j)) {
      shape += s.slice(from, i) + GAP;
      nums.push(Number(s.slice(i, j)));
      from = j;
    }
    i = j;
  }
  return nums.length === 0 ? null : shape + s.slice(from);
}

export class StringsOut {
  private plain = new Map<string, number>();
  private shapes = new Map<string, number>();
  private next = 0;
  private readonly nums: number[] = [];

  reset(): void {
    this.plain.clear();
    this.shapes.clear();
    this.next = 0;
  }

  /** A catalog word or any other string. */
  write(w: Writer, s: unknown): void {
    if (typeof s !== 'string') throw new Error(`wire: ${String(s)} is not a string`);
    const at = this.plain.get(s);
    if (at !== undefined) w.uvar(at + FIRST_REF);
    else this.writeId(w, s);
  }

  /** An id: same wire form as `write`, tried as a numbered shape first. */
  writeId(w: Writer, s: unknown): void {
    if (typeof s !== 'string') throw new Error(`wire: ${String(s)} is not a string`);
    const shape = cutNumbers(s, this.nums);
    if (shape === null) this.entry(w, this.plain, s, DEF_PLAIN, s);
    else if (this.entry(w, this.shapes, shape, DEF_SHAPE, s)) for (const n of this.nums) w.uvar(n);
  }

  /** Reference or define `key`. False when the table is full and `whole` went out as a literal. */
  private entry(w: Writer, map: Map<string, number>, key: string, def: number, whole: string): boolean {
    const at = map.get(key);
    if (at !== undefined) {
      w.uvar(at + FIRST_REF);
      return true;
    }
    if (this.next >= STRING_TABLE_CAP) {
      w.u8(LITERAL);
      writeText(w, whole);
      return false;
    }
    map.set(key, this.next);
    w.u8(def);
    w.uvar(this.next);
    writeText(w, key);
    this.next += 1;
    return true;
  }
}

export class StringsIn {
  /** Per index: the text pieces around the cut-out numbers (one piece for a plain string). */
  private table: string[][] = [];

  reset(): void {
    this.table = [];
  }

  read(r: Reader): string {
    const code = r.uvar();
    if (code === LITERAL) return readText(r);
    const parts = code < LITERAL ? this.define(r, code) : this.table[code - FIRST_REF];
    if (parts === undefined) throw new Error('wire: unknown string');
    let s = parts[0];
    for (let i = 1; i < parts.length; i += 1) s += String(r.uvar()) + parts[i];
    return s;
  }

  private define(r: Reader, code: number): string[] {
    const at = r.uvar();
    if (at >= STRING_TABLE_CAP) throw new Error('wire: bad string index');
    const text = readText(r);
    const parts = code === DEF_SHAPE ? text.split(GAP) : [text];
    this.table[at] = parts;
    return parts;
  }
}
