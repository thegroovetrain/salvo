// The binary game frame (server -> client, 20 times a second).
//
// One FrameEncoder per client on the server, one FrameDecoder per connection
// on the client. Between them: the frame `buildFrame` made, exactly — the
// same numbers to the last bit, the same strings, the same order, the same
// optional keys present or absent. (A key holding `undefined` — `you:
// undefined` for a seat with no ship — comes back as an absent key, which
// `toEqual` cannot tell apart.)
//
// What makes it small: the client already holds most of a frame. Both sides
// keep the last own ship, the rows of every list and a string table, and a
// message says only what is different. What makes that safe:
//
//   * IDEMPOTENT. A part left out means "as before"; a part sent is its new
//     value in full, never an amount to add. A message decoded twice gives
//     the same frame and leaves the decoder as it was.
//   * KEYFRAMES. The first message after construction or `reset()` carries
//     everything and tells the decoder to forget what it held. The server
//     resets a client's encoder on join, on reconnect and after any tick it
//     did not send.
//   * A one-byte message counter, so a decoder that missed a message throws
//     instead of quietly painting stale rows.
//
// Layout of one message:
//
//   flags      varint, one bit per section below (FLAG)
//   counter    one byte
//   tick, ackSeq                    counts
//   [keyframe] ms per tick, ms per level     (so the decoder needs no CONFIG)
//   [t]        only when it is not tick x ms-per-tick
//   [you]      changed fields of the own ship       (record.ts)
//   [contacts] [mines] [litZones] [burnZones] [foulZones] [clouds] [drops]
//              each a list channel                  (channel.ts)
//   [events]   count, then each event whole         (events.ts)
//   [denied]   count, then each row whole

import { CONFIG } from '../constants.js';
import type {
  BurnZoneView,
  CloudView,
  Contact,
  DropView,
  FoulZoneView,
  FrameMsg,
  LitZoneView,
  MineView,
  OwnShip,
} from '../types.js';
import { Reader, Writer } from './bytes.js';
import { ChannelIn, ChannelOut } from './channel.js';
import { readDenied, readEvents, writeDenied, writeEvents, type WireTally } from './events.js';
import type { DecCtx, EncCtx, Rec } from './fields.js';
import { HeldStore, buildRecord, readRecord, writeRecord } from './record.js';
import {
  BURN_SPEC,
  CLOUD_SPEC,
  CONTACT_SPEC,
  DROP_SPEC,
  FOUL_SPEC,
  LIT_SPEC,
  MINE_SPEC,
  OWN_SPEC,
  layout,
} from './schema.js';
import { StringsIn, StringsOut } from './strings.js';

// The low seven bits are the ones most frames set, so the flags are usually one byte.
const FLAG = {
  YOU: 1 << 0, // the frame has `you`
  YOU_CHANGED: 1 << 1, // ... and its changes follow
  CONTACTS: 1 << 2,
  EVENTS: 1 << 3,
  MINES: 1 << 4,
  SPEC: 1 << 5,
  DROPS: 1 << 6, // the frame has `drops`; its channel always follows
  KEY: 1 << 7,
  TIME: 1 << 8,
  LIT: 1 << 9,
  BURN: 1 << 10,
  FOUL: 1 << 11,
  CLOUDS: 1 << 12,
  DENIED: 1 << 13,
} as const;
const FLAG_LIMIT = 1 << 14;

const OWN = layout(OWN_SPEC, true);
const CONTACT = layout(CONTACT_SPEC, true);
const MINE = layout(MINE_SPEC, true);
const LIT = layout(LIT_SPEC, true);
const BURN = layout(BURN_SPEC, true);
const FOUL = layout(FOUL_SPEC, true);
const CLOUD = layout(CLOUD_SPEC, true);
const DROP = layout(DROP_SPEC, true);

/** The optional zone-like lists, in wire order, with their flag. */
const ZONES = [
  ['litZones', FLAG.LIT, LIT],
  ['burnZones', FLAG.BURN, BURN],
  ['foulZones', FLAG.FOUL, FOUL],
  ['clouds', FLAG.CLOUDS, CLOUD],
] as const;

function blank(): unknown[] {
  return new Array<unknown>(OWN.n).fill(undefined);
}

export class FrameEncoder {
  /** Size probe only: set to an object and every encode adds its bytes per section to it. Counting costs more than encoding: leave it null in play. */
  tally: WireTally | null = null;

  private readonly w = new Writer(2048);
  private readonly ctx: EncCtx = {
    w: this.w,
    strs: new StringsOut(),
    t: 0,
    xpDiv: CONFIG.xp.levelMs,
    changed: [],
    vecs: [],
  };
  private readonly you = new HeldStore(OWN.n);
  private youHeld = false;
  private readonly contacts = new ChannelOut(CONTACT, true);
  private readonly mines = new ChannelOut(MINE, true);
  private readonly zones = ZONES.map(([, , L]) => new ChannelOut(L, false));
  private readonly drops = new ChannelOut(DROP, true);
  private key = true;
  private counter = 0;
  private mark = 0;

  /** Forget what the client holds: the next message is a keyframe. */
  reset(): void {
    this.key = true;
    this.counter = 0;
    this.ctx.strs.reset();
    this.you.blank(0);
    this.youHeld = false;
    this.contacts.reset();
    this.mines.reset();
    for (const z of this.zones) z.reset();
    this.drops.reset();
  }

  /**
   * One frame as bytes. The array is the caller's own (copied out of the
   * scratch buffer), so it stays valid after the next encode. If anything
   * throws, the encoder resets itself — the next message is a keyframe — and
   * rethrows.
   */
  encode(f: FrameMsg): Uint8Array {
    try {
      return this.run(f);
    } catch (e) {
      this.reset();
      throw e;
    }
  }

  private run(f: FrameMsg): Uint8Array {
    const { w, ctx } = this;
    // Two bytes held back for the flags, known only once every section has been tried.
    w.pos = 2;
    this.mark = 2;
    let flags = this.header(f) | this.own(f.you);
    if (this.contacts.write(ctx, f.contacts)) flags |= FLAG.CONTACTS;
    this.section('contacts');
    if (this.mines.write(ctx, f.mines)) flags |= FLAG.MINES;
    this.section('mines');
    flags |= this.lists(f) | this.tail(f);
    this.key = false;
    this.counter = (this.counter + 1) & 0xff;
    return this.finish(flags);
  }

  private header(f: FrameMsg): number {
    const { w, ctx } = this;
    let flags = this.key ? FLAG.KEY : 0;
    w.u8(this.counter);
    w.count(f.tick);
    w.count(f.ackSeq);
    if (this.key) {
      w.num(CONFIG.tick.simDtMs);
      w.num(ctx.xpDiv);
    }
    if (!Object.is(f.t, f.tick * CONFIG.tick.simDtMs)) {
      flags |= FLAG.TIME;
      w.num(f.t);
    }
    ctx.t = f.t;
    if (f.spec !== undefined) {
      if (f.spec !== true) throw new Error('wire: spec must be true or absent');
      flags |= FLAG.SPEC;
    }
    this.section('header');
    return flags;
  }

  private own(you: OwnShip | undefined): number {
    if (you === undefined) {
      // No own ship this frame: the client drops its copy too, so one that comes back is sent whole.
      if (this.youHeld) this.you.blank(0);
      this.youHeld = false;
      return 0;
    }
    this.youHeld = true;
    const changed = writeRecord(this.ctx, OWN, you as unknown as Rec, this.you, 0);
    this.section('you');
    return changed ? FLAG.YOU | FLAG.YOU_CHANGED : FLAG.YOU;
  }

  private lists(f: FrameMsg): number {
    let flags = 0;
    for (let i = 0; i < ZONES.length; i += 1) {
      const [name, flag] = ZONES[i];
      if (this.zones[i].write(this.ctx, f[name])) flags |= flag;
      this.section(name === 'clouds' ? 'clouds' : 'zones');
    }
    // An absent `drops` is "no change since the last list sent": nothing is written, nothing is forgotten.
    if (f.drops !== undefined) {
      flags |= FLAG.DROPS;
      this.drops.write(this.ctx, f.drops, true);
      this.section('drops');
    }
    return flags;
  }

  private tail(f: FrameMsg): number {
    let flags = 0;
    if (!Array.isArray(f.events)) throw new Error('wire: expected an array');
    if (f.events.length > 0) {
      flags |= FLAG.EVENTS;
      writeEvents(this.ctx, f.events, this.tally);
      this.mark = this.w.pos;
    }
    if (f.denied !== undefined) {
      flags |= FLAG.DENIED;
      writeDenied(this.ctx, f.denied);
      this.section('denied');
    }
    return flags;
  }

  /** Puts the flags in the bytes held back for them: one byte when they fit, else two. */
  private finish(flags: number): Uint8Array {
    const { w } = this;
    let start = 1;
    if (flags < 0x80) {
      w.buf[1] = flags;
    } else {
      start = 0;
      w.buf[0] = (flags & 0x7f) | 0x80;
      w.buf[1] = flags >> 7;
    }
    if (this.tally !== null) this.tally.header = (this.tally.header ?? 0) + 2 - start;
    return w.buf.slice(start, w.pos);
  }

  private section(name: string): void {
    if (this.tally !== null) this.tally[name] = (this.tally[name] ?? 0) + this.w.pos - this.mark;
    this.mark = this.w.pos;
  }
}

/** Every key of FrameMsg, each possibly undefined: a key added to FrameMsg stops compiling where this is built. */
type FrameParts = { [K in keyof Required<FrameMsg>]: FrameMsg[K] };

function frameOf(parts: FrameParts): FrameMsg {
  const out: Rec = {};
  for (const key in parts) {
    const v = parts[key as keyof FrameParts];
    if (v !== undefined) out[key] = v;
  }
  return out as unknown as FrameMsg;
}

export class FrameDecoder {
  private readonly r = new Reader();
  private readonly ctx: DecCtx = { r: this.r, strs: new StringsIn(), t: 0, xpDiv: 1 };
  private readonly you = blank();
  private youHeld = false;
  private readonly contacts = new ChannelIn(CONTACT, true);
  private readonly mines = new ChannelIn(MINE, true);
  private readonly zones = ZONES.map(([, , L]) => new ChannelIn(L, false));
  private readonly drops = new ChannelIn(DROP, true);
  private synced = false;
  private counter = 0;
  private tickMs = 0;

  /**
   * One message back into its frame. `bytes` may be a view into a larger
   * buffer. The frame is a fresh object graph every time: keep it, change it,
   * nothing held here is touched.
   *
   * Throws a plain Error on a truncated or malformed message, on a first
   * message that is not a keyframe, and on a missed message. After a throw
   * the held state may be half-updated, so every message is refused until
   * the next keyframe.
   */
  decode(bytes: Uint8Array): FrameMsg {
    const synced = this.synced;
    this.synced = false;
    const f = this.run(bytes, synced);
    this.synced = true;
    return f;
  }

  private run(bytes: Uint8Array, synced: boolean): FrameMsg {
    const { r, ctx } = this;
    r.reset(bytes);
    const flags = r.uvar();
    if (flags >= FLAG_LIMIT) throw new Error('wire: bad flags');
    this.follow(flags, r.u8(), synced);
    const tick = r.count();
    const ackSeq = r.count();
    const t = this.time(flags, tick);
    const you = this.own(flags);
    this.lists(flags);
    const events = flags & FLAG.EVENTS ? readEvents(ctx) : [];
    const denied = flags & FLAG.DENIED ? readDenied(ctx) : undefined;
    if (r.left !== 0) throw new Error('wire: trailing bytes');
    return frameOf({
      t,
      tick,
      ackSeq,
      you,
      contacts: this.contacts.build() as unknown as Contact[],
      events,
      mines: this.mines.build() as unknown as MineView[],
      litZones: this.zones[0].build() as LitZoneView[] | undefined,
      burnZones: this.zones[1].build() as BurnZoneView[] | undefined,
      foulZones: this.zones[2].build() as FoulZoneView[] | undefined,
      clouds: this.zones[3].build() as CloudView[] | undefined,
      drops: flags & FLAG.DROPS ? (this.drops.build() as unknown as DropView[]) : undefined,
      denied,
      spec: flags & FLAG.SPEC ? true : undefined,
    });
  }

  private time(flags: number, tick: number): number {
    const { r, ctx } = this;
    if (flags & FLAG.KEY) {
      this.tickMs = r.num();
      ctx.xpDiv = r.num();
    }
    ctx.t = flags & FLAG.TIME ? r.num() : tick * this.tickMs;
    return ctx.t;
  }

  private lists(flags: number): void {
    const { ctx } = this;
    if (flags & FLAG.CONTACTS) this.contacts.read(ctx);
    if (flags & FLAG.MINES) this.mines.read(ctx);
    for (let i = 0; i < ZONES.length; i += 1) if (flags & ZONES[i][1]) this.zones[i].read(ctx);
    if (flags & FLAG.DROPS) this.drops.read(ctx);
  }

  /** A keyframe starts over; anything else must be the message after the last one applied (or that one again). */
  private follow(flags: number, counter: number, synced: boolean): void {
    if (flags & FLAG.KEY) {
      this.ctx.strs.reset();
      this.you.fill(undefined);
      this.youHeld = false;
      this.contacts.reset();
      this.mines.reset();
      for (const z of this.zones) z.reset();
      this.drops.reset();
    } else if (!synced) {
      throw new Error('wire: keyframe needed');
    } else if (counter !== this.counter && counter !== ((this.counter + 1) & 0xff)) {
      throw new Error('wire: missed a message');
    }
    this.counter = counter;
  }

  private own(flags: number): OwnShip | undefined {
    if ((flags & FLAG.YOU) === 0) {
      if (flags & FLAG.YOU_CHANGED) throw new Error('wire: bad flags');
      if (this.youHeld) this.you.fill(undefined);
      this.youHeld = false;
      return undefined;
    }
    if (flags & FLAG.YOU_CHANGED) readRecord(this.ctx, OWN, this.you, !this.youHeld);
    else if (!this.youHeld) throw new Error('wire: own ship never sent');
    this.youHeld = true;
    return buildRecord(OWN, this.you) as unknown as OwnShip;
  }
}

export type { WireTally };
