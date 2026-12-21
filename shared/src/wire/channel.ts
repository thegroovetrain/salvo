// A LIST CHANNEL: contacts, mines, the three zone kinds, clouds, crates.
//
// Most rows of these lists do not change from one tick to the next, and most
// ticks the list has the same rows in the same order. So each row lives in a
// numbered SLOT that both sides hold, and a message carries:
//
//   head byte    bit 0: the order follows; bit 1: the list's key is absent
//   rows         for each new or changed row: varint (slot * 2 + isNew) + 1,
//                then the record's changes (record.ts); a 0 ends the rows
//   order        when bit 0: a count, then the slot of each row, first to last
//
// Everything is absolute: a row names its slot, the order is the whole order.
// Decoding a message twice writes the same values into the same slots.
//
// Slot numbers are handed out by the encoder, lowest free first, and say
// nothing but "the n-th row this client is holding". A slot is freed the
// moment its row leaves the list, so both sides hold at most the largest list
// ever sent, however long the match. A row that comes back is sent whole.
//
// Rows are matched to slots by `id`, but only as a way to find what to compare
// with: the wire never depends on ids being unique.

import type { DecCtx, EncCtx, Rec } from './fields.js';
import { HeldStore, buildRecord, readRecord, writeRecord } from './record.js';
import type { Layout } from './schema.js';

const HAS_ORDER = 1;
const ABSENT = 2;
/** More slots than any list could fill; a bound on what a bad message can make the client allocate. */
const MAX_SLOTS = 65536;

export class ChannelOut {
  private readonly held: HeldStore;
  /** Per slot: the id of the row it holds. */
  private ids: unknown[] = [];
  private slotCount = 0;
  private free: number[] = [];
  /** The order last sent: every slot in use, first row to last. */
  private order: number[] = [];
  private present: boolean;
  /** Per slot: the pass that last matched it. */
  private seen: number[] = [];
  private pass = 0;
  private readonly next: number[] = [];
  private readonly byId = new Map<unknown, number>();

  /**
   * `always`: the list's key is in every frame (contacts, mines) or its
   * absence is handled by the caller (crates), so it starts out as an empty
   * list rather than as no list.
   */
  constructor(
    private readonly L: Layout,
    private readonly always: boolean,
  ) {
    this.present = always;
    this.held = new HeldStore(L.n, 8);
  }

  reset(): void {
    this.ids = [];
    this.slotCount = 0;
    this.free = [];
    this.order = [];
    this.seen = [];
    this.byId.clear(); // a throw mid-match leaves it filled
    this.present = this.always;
  }

  /**
   * Writes the channel if anything changed for the client; false (nothing
   * written) otherwise. `force` writes it even then, as an empty change.
   */
  write(c: EncCtx, rows: readonly unknown[] | undefined, force = false): boolean {
    if (rows === undefined) return this.writeAbsent(c);
    if (!Array.isArray(rows)) throw new Error('wire: expected an array');
    const start = c.w.pos;
    c.w.u8(0);
    const fresh = this.match(rows as readonly Rec[]);
    this.release();
    this.writeRows(c, rows as readonly Rec[], fresh);
    c.w.u8(0);
    const reordered = !this.present || !this.sameOrder();
    if (!reordered && !force && c.w.pos === start + 2) {
      c.w.pos = start;
      return false;
    }
    if (reordered) this.writeOrder(c, start);
    return true;
  }

  private writeAbsent(c: EncCtx): boolean {
    if (!this.present) return false;
    this.reset();
    this.present = false;
    c.w.u8(ABSENT);
    return true;
  }

  /**
   * Pairs each row with the slot holding its id (-1 = none yet) and returns
   * how many are new. Most ticks every row sits where it sat last tick, so
   * the same position is tried first and nothing is looked up.
   */
  private match(rows: readonly Rec[]): number {
    this.pass += 1;
    const { next, order } = this;
    next.length = rows.length;
    let i = 0;
    for (; i < rows.length && i < order.length; i += 1) {
      const slot = order[i];
      if (this.ids[slot] !== rows[i].id) break;
      this.seen[slot] = this.pass;
      next[i] = slot;
    }
    return i < rows.length ? this.matchMoved(rows, i) : 0;
  }

  /** The list changed from row `from` on: find the rest by id among the slots not yet paired. */
  private matchMoved(rows: readonly Rec[], from: number): number {
    const { next, byId } = this;
    for (const slot of this.order) if (this.seen[slot] !== this.pass) byId.set(this.ids[slot], slot);
    let fresh = 0;
    for (let i = from; i < rows.length; i += 1) {
      const slot = byId.get(rows[i].id);
      if (slot !== undefined && this.seen[slot] !== this.pass) {
        this.seen[slot] = this.pass;
        next[i] = slot;
      } else {
        next[i] = -1;
        fresh += 1;
      }
    }
    byId.clear();
    return fresh;
  }

  /** Frees the slots of rows that left the list. */
  private release(): void {
    for (const slot of this.order) {
      if (this.seen[slot] === this.pass) continue;
      this.ids[slot] = undefined;
      this.free.push(slot);
    }
  }

  private claim(id: unknown): number {
    const slot = this.free.length > 0 ? (this.free.pop() as number) : this.slotCount++;
    this.held.blank(slot);
    this.ids[slot] = id;
    this.seen[slot] = this.pass;
    return slot;
  }

  private writeRows(c: EncCtx, rows: readonly Rec[], fresh: number): void {
    const next = this.next;
    // Lowest free slot first keeps the numbers small (and one byte).
    if (fresh > 0 && this.free.length > 1) this.free.sort((a, b) => b - a);
    for (let i = 0; i < rows.length; i += 1) {
      const isNew = next[i] < 0;
      if (isNew) next[i] = this.claim(rows[i].id);
      const at = c.w.pos;
      c.w.uvar(next[i] * 2 + (isNew ? 1 : 0) + 1);
      if (!writeRecord(c, this.L, rows[i], this.held, next[i])) c.w.pos = at;
    }
  }

  private sameOrder(): boolean {
    const next = this.next;
    if (next.length !== this.order.length) return false;
    for (let i = 0; i < next.length; i += 1) if (next[i] !== this.order[i]) return false;
    return true;
  }

  private writeOrder(c: EncCtx, start: number): void {
    c.w.buf[start] = HAS_ORDER;
    c.w.uvar(this.next.length);
    for (const slot of this.next) c.w.uvar(slot);
    this.order = this.next.slice();
    this.present = true;
  }
}

export class ChannelIn {
  private slots: (unknown[] | undefined)[] = [];
  private order: number[] = [];
  private present: boolean;

  constructor(
    private readonly L: Layout,
    private readonly always: boolean,
  ) {
    this.present = always;
  }

  reset(): void {
    this.slots = [];
    this.order = [];
    this.present = this.always;
  }

  read(c: DecCtx): void {
    const head = c.r.u8();
    if (head === ABSENT) {
      this.reset();
      this.present = false;
      return;
    }
    if (head > HAS_ORDER) throw new Error('wire: bad list head');
    for (let entry = c.r.uvar(); entry !== 0; entry = c.r.uvar()) this.readRow(c, entry - 1);
    if (head === HAS_ORDER) this.readOrder(c);
    else if (!this.present) throw new Error('wire: list rows without a list');
  }

  private readRow(c: DecCtx, entry: number): void {
    const isNew = entry % 2 === 1;
    const slot = (entry - (isNew ? 1 : 0)) / 2;
    if (slot >= MAX_SLOTS) throw new Error('wire: bad slot');
    let held = this.slots[slot];
    if (isNew) {
      held = new Array<unknown>(this.L.n).fill(undefined);
      this.slots[slot] = held;
    }
    if (held === undefined) throw new Error('wire: change to a row never sent');
    readRecord(c, this.L, held, isNew);
  }

  private readOrder(c: DecCtx): void {
    const n = c.r.uvar();
    if (n > c.r.left) throw new Error('wire: truncated');
    const order: number[] = [];
    for (let i = 0; i < n; i += 1) {
      const slot = c.r.uvar();
      if (this.slots[slot] === undefined) throw new Error('wire: order names an empty slot');
      order.push(slot);
    }
    this.order = order;
    this.present = true;
  }

  /** The list as fresh rows, or undefined when its key is absent. */
  build(): Rec[] | undefined {
    if (!this.present) return undefined;
    const out: Rec[] = [];
    for (const slot of this.order) out.push(buildRecord(this.L, this.slots[slot] as unknown[]));
    return out;
  }
}
