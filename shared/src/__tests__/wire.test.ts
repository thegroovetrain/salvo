// The binary frame codec (wire/frame.ts), tested as a property over seeded
// random streams of frames: whatever valid frame goes in comes out the same —
// every number to the last bit, every optional key present or absent — and
// the stream survives double decodes, resets, lost bytes and encoder errors.
//
// The generator deliberately makes frames no match would: awkward numbers
// (-0, NaN, 2^53), awkward strings (empty, a lone surrogate, twenty digits),
// duplicate ids, lists that reorder. Nothing here pins a size.
import { describe, it, expect } from 'vitest';
import {
  FrameDecoder,
  FrameEncoder,
  mulberry32,
  type CloudView,
  type Contact,
  type DeniedView,
  type DropView,
  type FrameMsg,
  type GameEvent,
  type GhostPaint,
  type LitZoneView,
  type MineView,
  type OwnShip,
  type Rng,
} from '../index.js';
import { MINE_SPEC, type Spec } from '../wire/schema.js';
import { STRING_TABLE_CAP } from '../wire/strings.js';

const ODD_NUMBERS = [
  0, -0, 1, -1, 0.5, -2.25, 1 / 3, 255, 65536, 2 ** 31, 2 ** 32 + 1, 2 ** 51, 2 ** 53, Number.MAX_SAFE_INTEGER,
  -(2 ** 40), 1e300, 5e-324, Infinity, -Infinity, NaN,
];
const ODD_STRINGS = [
  '', 'bot-3', 's12', 'sup-2-0-7', 'drp-w-4', 'Ab3dE6gH9', '007', 'm01', 'x-0', '12345678901234567890', 'a\u0000b',
  'a\u00001', '日本語', '\ud800', '🚢9',
];

function num(r: Rng): number {
  const p = r.next();
  if (p < 0.15) return r.pick(ODD_NUMBERS);
  return p < 0.6 ? r.int(0, 5000) : r.float(-4000, 4000);
}

function sid(r: Rng, prefix: string): string {
  return r.next() < 0.1 ? r.pick(ODD_STRINGS) : `${prefix}${r.int(0, 40)}`;
}

function nums(r: Rng, max: number): number[] {
  return Array.from({ length: r.int(0, max) }, () => num(r));
}

/** `value` under `key`, or no key at all. */
function maybe<K extends string, V>(r: Rng, key: K, value: () => V): { [P in K]?: V } {
  return (r.next() < 0.5 ? { [key]: value() } : {}) as { [P in K]?: V };
}

function makeYou(r: Rng): OwnShip {
  return {
    id: sid(r, 'bot-'),
    x: num(r),
    y: num(r),
    heading: num(r),
    speed: num(r),
    hp: num(r),
    alive: r.next() < 0.9,
    ammo: Array.from({ length: r.int(0, 5) }, () => (r.next() < 0.3 ? null : { n: num(r), reloadMsLeft: num(r) })),
    sweep: num(r),
    cls: r.pick(['yamato', 'bismarck', 'warspite', 'iowa'] as const),
    shift: r.pick(['boost', 'instantReload', 'hunker'] as const),
    turrets: Array.from({ length: r.int(0, 4) }, () => ({ a: num(r), reloadMsLeft: num(r) })),
    sec: { heat: num(r) },
    pts: num(r),
    offer: Array.from({ length: r.int(0, 3) }, () => sid(r, 'card')),
    rd: r.next() < 0.5,
    ib: r.next() < 0.5 ? {} : { power: r.int(1, 9), intel: num(r) },
    boostUntil: num(r),
    cards: Array.from({ length: r.int(0, 4) }, () => sid(r, 'card')),
    lvl: num(r),
    xp: r.next() < 0.7 ? r.int(0, 60000) / 60000 : num(r),
    repairHp: num(r),
    ...maybe(r, 'slowedUntil', () => num(r)),
    ...maybe(r, 'slowFactor', () => num(r)),
    ...maybe(r, 'fouledUntil', () => num(r)),
    ...maybe(r, 'dazzledUntil', () => num(r)),
    ...maybe(r, 'sinkingUntil', () => num(r)),
    ...maybe(r, 'hunkerUntil', () => num(r)),
    ...maybe(r, 'repairReadyAt', () => num(r)),
    ...maybe(r, 'smokeReadyAt', () => num(r)),
    ...maybe(r, 'draft', () => num(r)),
    ...maybe(r, 'launchers', () => Array.from({ length: r.int(0, 2) }, () => ({ a: num(r), tubes: nums(r, 3) }))),
    ...maybe(r, 'racks', () => Array.from({ length: r.int(0, 2) }, () => ({ n: num(r), reloadMsLeft: num(r) }))),
  };
}

/** A few leaves of the own ship move, as they do tick to tick; now and then the whole ship is replaced. */
function tweakYou(r: Rng, you: OwnShip): OwnShip {
  if (r.next() < 0.08) return makeYou(r);
  const next = structuredClone(you);
  next.x = num(r);
  next.sweep = num(r);
  if (next.turrets.length > 0 && r.next() < 0.7) r.pick(next.turrets).a = num(r);
  if (next.turrets.length > 0 && r.next() < 0.5) r.pick(next.turrets).reloadMsLeft = num(r);
  const slot = next.ammo.length > 0 ? r.pick(next.ammo) : null;
  if (slot !== null && r.next() < 0.5) slot.n = num(r);
  if (next.launchers !== undefined && next.launchers.length > 0 && r.next() < 0.5) r.pick(next.launchers).tubes = nums(r, 3);
  if (r.next() < 0.2) next.ib = { ...next.ib, reload: r.int(1, 9) };
  if (r.next() < 0.2) next.cards = [...next.cards, sid(r, 'card')];
  if (r.next() < 0.2) delete next.draft;
  if (r.next() < 0.2) next.hunkerUntil = num(r);
  return next;
}

const makeContact = (r: Rng): Contact => ({
  id: sid(r, 'bot-'),
  x: num(r),
  y: num(r),
  heading: num(r),
  speed: num(r),
  cls: r.pick(['yamato', 'bismarck', 'warspite', 'iowa'] as const),
  ...maybe(r, 'tu', () => nums(r, 4)),
  ...maybe(r, 'lu', () => nums(r, 2)),
  ...maybe(r, 'hb', () => r.pick([1, 2, 3, 4] as const)),
});

const makeMine = (r: Rng): MineView => ({
  id: sid(r, 'm'),
  x: num(r),
  y: num(r),
  own: r.next() < 0.5,
  by: sid(r, 'bot-'),
  ...maybe(r, 'c', () => r.pick(['naval', 'captive', 'fouling'] as const)),
});

const makeZone = (prefix: string) => (r: Rng): LitZoneView => ({
  id: sid(r, prefix),
  x: num(r),
  y: num(r),
  r: num(r),
  until: num(r),
  by: sid(r, 'bot-'),
});

const makeCloud = (r: Rng): CloudView => ({
  id: sid(r, 'cl'),
  x: num(r),
  y: num(r),
  t0: num(r),
  lifeMs: num(r),
  r0: num(r),
  r1: num(r),
});

const makeDrop = (r: Rng): DropView => ({
  id: r.next() < 0.5 ? `sup-${r.int(0, 3)}-${r.int(0, 9)}-${r.int(0, 99)}` : sid(r, 'drp-w-'),
  x: Math.fround(num(r)),
  y: num(r),
  c: r.pick(['xp', 'wreck'] as const),
});

/** Rows come and go, change in place, and now and then swap places. */
function churn<T extends object>(r: Rng, rows: T[], make: (r: Rng) => T): T[] {
  let next = rows.map((row) => (r.next() < 0.2 ? { ...make(r), id: (row as { id?: string }).id } : row)) as T[];
  if (next.length > 0 && r.next() < 0.15) next = next.filter((_, i) => i !== r.int(0, next.length - 1));
  if (next.length < 12 && r.next() < 0.25) next.splice(r.int(0, next.length), 0, make(r));
  if (next.length > 1 && r.next() < 0.1) next.reverse();
  return next;
}

/** A coverage rect: mostly what the rasterizer makes, sometimes a shape only the type allows. */
function rect(r: Rng): GhostPaint {
  const w = r.int(1, 12);
  const h = r.int(1, 12);
  const cells = w * h;
  const bits = Array.from({ length: Math.ceil(cells / 32) }, () => (r.next() * 2 ** 32) | 0);
  if (cells % 32 !== 0) bits[bits.length - 1] &= 2 ** (cells % 32) - 1;
  const base = { gx: r.int(-600, 600), gy: r.int(-600, 600), w, h, bits };
  const p = r.next();
  if (p < 0.7) return base;
  if (p < 0.8) return { ...base, w: 20, h: 3, bits: [-1, 0x0fffffff] };
  if (p < 0.9) return { ...base, bits: [...bits, num(r)] };
  return { ...base, gx: num(r), w: num(r), bits: nums(r, 3) };
}

type EventMakers = { [K in GameEvent['k']]: (r: Rng, t: number) => GameEvent };

const at = (r: Rng, t: number): number => (r.next() < 0.8 ? t : num(r));
const pos = (r: Rng): { x: number; y: number } => ({ x: num(r), y: num(r) });
const ballistic = (k: 'shell' | 'torp') => (r: Rng, t: number): GameEvent => ({
  k,
  id: sid(r, 's'),
  ...pos(r),
  vx: num(r),
  vy: num(r),
  t: at(r, t),
  ...maybe(r, 'w', () => r.pick(['cannon', 'mg', 'flak'] as const)),
});

/** One maker per event kind: a new kind does not compile until it has one. */
const EVENTS: EventMakers = {
  blip: (r, t) => ({ k: 'blip', t: at(r, t), ...rect(r) }),
  wk: (r, t) => ({ k: 'wk', t: at(r, t), a: r.int(0, 7), ...rect(r) }),
  shell: ballistic('shell'),
  torp: ballistic('torp'),
  torpU: (r, t) => ({ k: 'torpU', id: sid(r, 's'), ...pos(r), vx: num(r), vy: num(r), t: at(r, t) }),
  boom: (r) => ({ k: 'boom', ...maybe(r, 'id', () => sid(r, 's')), ...maybe(r, 'hit', () => sid(r, 'bot-')), ...pos(r) }),
  burst: (r) => ({ k: 'burst', id: sid(r, 's'), ...pos(r), ...maybe(r, 'f', () => true as const), ...maybe(r, 'r', () => num(r)) }),
  dmg: (r) => ({ k: 'dmg', id: sid(r, 'bot-'), amount: num(r), hp: num(r) }),
  sunk: (r) => ({
    k: 'sunk',
    id: sid(r, 'bot-'),
    ...maybe(r, 'by', () => sid(r, 'bot-')),
    ...maybe(r, 'seen', () => true as const),
    ...maybe(r, 'bty', () => r.pick(['v', 'k'] as const)),
  }),
  spawn: (r) => ({ k: 'spawn', id: sid(r, 'bot-'), ...pos(r) }),
  pt: (r) => ({ k: 'pt', id: sid(r, 'bot-') }),
  bn: (r) => ({ k: 'bn', id: sid(r, 'bot-'), boon: sid(r, 'card') }),
  heal: (r) => ({ k: 'heal', id: sid(r, 'bot-') }),
  dp: (r, t) => ({
    k: 'dp',
    id: sid(r, 'bot-'),
    t: at(r, t),
    g: Array.from({ length: r.int(0, 3) }, () => [r.pick(['armor', 'power', 'reload'] as const), num(r)] as const),
  }),
  sp: (r) => ({ k: 'sp', id: sid(r, 'bot-'), ...pos(r) }),
  hc: (r) => ({ k: 'hc', id: sid(r, 'bot-'), ...pos(r) }),
  mz: (r) => ({ k: 'mz', ...pos(r) }),
  sm: (r) => ({ k: 'sm', ...pos(r), tier: r.pick([1, 2] as const) }),
  fh: (r) => ({
    k: 'fh',
    h: r.pick(['standard', 'whistle', 'bell', 'trombone'] as const),
    ...maybe(r, 'self', () => true as const),
    ...maybe(r, 'b', () => num(r)),
    ...maybe(r, 'v', () => r.pick([4, 8, 12] as const)),
    ...maybe(r, 'x', () => num(r)),
    ...maybe(r, 'y', () => num(r)),
    ...maybe(r, 'id', () => sid(r, 'bot-')),
  }),
};
const KINDS = Object.keys(EVENTS) as GameEvent['k'][];

const makeDenied = (r: Rng): DeniedView => ({
  slot: r.int(0, 4),
  reason: r.pick(['out-of-arc', 'no-ammo', 'cooling', 'blocked'] as const),
  seq: num(r),
  ...maybe(r, 'act', () => r.int(0, 2)),
});

type Mode = 'fogged' | 'spectator' | 'shipless';

/**
 * `count` frames in tick order. Fogged, spectator and shipless stretches
 * follow one another; every event kind turns up (one kind per tick, in turn).
 */
function stream(seed: number, count: number): FrameMsg[] {
  const r = mulberry32(seed);
  let you = makeYou(r);
  let mode: Mode = 'fogged';
  let contacts: Contact[] = [];
  let mines: MineView[] = [];
  let drops: DropView[] = [];
  const zones = { litZones: [] as LitZoneView[], burnZones: [] as LitZoneView[], foulZones: [] as LitZoneView[] };
  let clouds: CloudView[] = [];
  const optional = <T,>(key: string, rows: T[]): Record<string, T[]> => (rows.length > 0 || r.next() < 0.2 ? { [key]: rows } : {});
  const frames: FrameMsg[] = [];
  for (let i = 0; i < count; i += 1) {
    const tick = 20 + i;
    const t = r.next() < 0.9 ? tick * 50 : num(r);
    if (r.next() < 0.06) mode = r.pick(['fogged', 'spectator', 'shipless'] as const);
    you = tweakYou(r, you);
    contacts = churn(r, contacts, makeContact);
    mines = churn(r, mines, makeMine);
    drops = churn(r, drops, makeDrop);
    zones.litZones = churn(r, zones.litZones, makeZone('z'));
    zones.burnZones = churn(r, zones.burnZones, makeZone('bz'));
    zones.foulZones = churn(r, zones.foulZones, makeZone('fz'));
    clouds = churn(r, clouds, makeCloud);
    const events = [EVENTS[KINDS[i % KINDS.length]](r, t), ...Array.from({ length: r.int(0, 3) }, () => EVENTS[r.pick(KINDS)](r, t))];
    frames.push(
      structuredClone({
        t,
        tick,
        ackSeq: r.next() < 0.9 ? tick : num(r),
        ...(mode === 'fogged' ? { you } : mode === 'shipless' ? { you: undefined } : {}),
        contacts,
        events: r.next() < 0.3 ? [] : events,
        mines,
        ...optional('litZones', zones.litZones),
        ...optional('burnZones', zones.burnZones),
        ...optional('foulZones', zones.foulZones),
        ...optional('clouds', clouds),
        ...(r.next() < 0.3 ? { drops } : {}),
        ...(mode === 'fogged' ? maybe(r, 'denied', () => Array.from({ length: r.int(0, 2) }, () => makeDenied(r))) : {}),
        ...(mode === 'spectator' ? { spec: true as const } : {}),
      }),
    );
  }
  return frames;
}

/** Deep equality that `toEqual` cannot give: -0 is not 0, and a key holding undefined is an absent key. */
function exact(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return Object.is(a, b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const keys = Object.keys(ra).filter((k) => ra[k] !== undefined);
  if (keys.length !== Object.keys(rb).filter((k) => rb[k] !== undefined).length) return false;
  return keys.every((k) => k in rb && exact(ra[k], rb[k]));
}

function expectSame(got: FrameMsg, want: FrameMsg): void {
  expect(got).toEqual(want);
  expect(exact(got, want)).toBe(true);
}

const SEEDS = [1, 2, 3, 4, 5];
const LENGTH = 300;

describe('binary frame: round trip', () => {
  it.each(SEEDS)('every frame of stream %i decodes to exactly the frame encoded', (seed) => {
    const enc = new FrameEncoder();
    const dec = new FrameDecoder();
    for (const f of stream(seed, LENGTH)) expectSame(dec.decode(enc.encode(f)), f);
  });

  it('the streams cover every event kind and every optional frame key, present and absent', () => {
    const frames = SEEDS.flatMap((seed) => stream(seed, LENGTH));
    const kinds = new Set(frames.flatMap((f) => f.events.map((e) => e.k)));
    expect([...kinds].sort()).toEqual([...KINDS].sort());
    for (const key of ['you', 'litZones', 'burnZones', 'foulZones', 'clouds', 'drops', 'denied', 'spec'] as const) {
      expect(frames.some((f) => f[key] !== undefined)).toBe(true);
      expect(frames.some((f) => f[key] === undefined)).toBe(true);
    }
    expect(frames.some((f) => f.drops !== undefined && f.drops.length === 0)).toBe(true);
  });

  it('reads a message that sits inside a larger buffer', () => {
    const enc = new FrameEncoder();
    const dec = new FrameDecoder();
    for (const f of stream(11, 40)) {
      const bytes = enc.encode(f);
      const big = new Uint8Array(bytes.length + 9).fill(0xff);
      big.set(bytes, 5);
      expectSame(dec.decode(big.subarray(5, 5 + bytes.length)), f);
    }
  });

  it('hands back a fresh frame each time: changing one does not disturb the next', () => {
    const frames = stream(12, 60);
    const enc = new FrameEncoder();
    const dec = new FrameDecoder();
    for (const f of frames) {
      const got = dec.decode(enc.encode(f));
      expectSame(got, f);
      for (const row of [...got.contacts, ...got.mines]) row.x = -12345;
      if (got.you !== undefined) {
        got.you.turrets.length = 0;
        got.you.cards.push('scribble');
      }
      got.mines.length = 0;
    }
  });

  it('keeps the encoder free of the frames it was given', () => {
    const [first, second] = stream(13, 2);
    const enc = new FrameEncoder();
    const dec = new FrameDecoder();
    const sent = structuredClone(first);
    dec.decode(enc.encode(sent));
    // The caller reuses and rewrites its objects after sending.
    for (const row of sent.mines) row.x = 777;
    if (sent.you !== undefined) sent.you.turrets.push({ a: 1, reloadMsLeft: 2 });
    expectSame(dec.decode(enc.encode(second)), second);
  });

  it('still round-trips once more distinct strings went by than the string table holds', () => {
    const enc = new FrameEncoder();
    const dec = new FrameDecoder();
    const [base] = stream(14, 1);
    const letters = (n: number): string => n.toString(26).replace(/\d/g, (d) => 'qrstuvwxyz'[Number(d)]);
    const perFrame = 500;
    for (let i = 0; i * perFrame < STRING_TABLE_CAP + perFrame * 2; i += 1) {
      const cards = Array.from({ length: perFrame }, (_, j) => letters(i * perFrame + j));
      const f: FrameMsg = { ...base, tick: base.tick + i, you: { ...makeYou(mulberry32(i)), cards } };
      expectSame(dec.decode(enc.encode(f)), f);
    }
  });
});

describe('binary frame: idempotent', () => {
  it.each(SEEDS)('stream %i: a message decoded twice gives the same frame and leaves the decoder where it was', (seed) => {
    const enc = new FrameEncoder();
    const twice = new FrameDecoder();
    const once = new FrameDecoder();
    for (const f of stream(seed, LENGTH)) {
      const bytes = enc.encode(f);
      expectSame(twice.decode(bytes), f);
      expectSame(twice.decode(bytes), f);
      // The decoder that saw every message once agrees for the rest of the stream.
      expectSame(once.decode(bytes), f);
    }
  });
});

describe('binary frame: keyframes', () => {
  it('a keyframe encoded again from its own decoded frame is the same bytes', () => {
    for (const f of stream(21, 80)) {
      const key = new FrameEncoder().encode(f);
      const again = new FrameEncoder().encode(new FrameDecoder().decode(key));
      expect(again).toEqual(key);
    }
  });

  it('after a reset the next message is a keyframe: a decoder that never saw the stream reads it', () => {
    const enc = new FrameEncoder();
    const dec = new FrameDecoder();
    const r = mulberry32(22);
    for (const f of stream(22, LENGTH)) {
      const reset = r.next() < 0.1;
      if (reset) enc.reset();
      const bytes = enc.encode(f);
      expectSame(dec.decode(bytes), f);
      if (reset) {
        expectSame(new FrameDecoder().decode(bytes), f);
        expect(bytes).toEqual(new FrameEncoder().encode(f));
      }
    }
  });

  it('a decoder refuses a first message that is not a keyframe', () => {
    const enc = new FrameEncoder();
    const [a, b] = stream(23, 2);
    enc.encode(a);
    expect(() => new FrameDecoder().decode(enc.encode(b))).toThrow(Error);
  });

  it('a decoder refuses the message after one it missed', () => {
    const enc = new FrameEncoder();
    const dec = new FrameDecoder();
    const [a, b, c] = stream(24, 3);
    dec.decode(enc.encode(a));
    enc.encode(b);
    expect(() => dec.decode(enc.encode(c))).toThrow(Error);
  });
});

describe('binary frame: damaged messages', () => {
  it('a message cut short at any byte throws, applies nothing, and the next keyframe recovers', () => {
    const frames = stream(31, 6);
    const enc = new FrameEncoder();
    const messages = frames.map((f) => enc.encode(f));
    for (let m = 0; m < messages.length; m += 1) {
      for (let cut = 0; cut < messages[m].length; cut += 1) {
        const dec = new FrameDecoder();
        for (let i = 0; i < m; i += 1) dec.decode(messages[i]);
        expect(() => dec.decode(messages[m].subarray(0, cut))).toThrow(Error);
        // Half-read state is never built on: the whole message is refused too.
        if (m > 0) expect(() => dec.decode(messages[m])).toThrow(Error);
        expectSame(dec.decode(new FrameEncoder().encode(frames[m])), frames[m]);
      }
    }
  });

  it('trailing bytes are refused', () => {
    const [f] = stream(32, 1);
    const bytes = new FrameEncoder().encode(f);
    const longer = new Uint8Array(bytes.length + 1);
    longer.set(bytes);
    expect(() => new FrameDecoder().decode(longer)).toThrow(Error);
  });

  it('random bytes never hang or crash the decoder with anything but an Error', () => {
    const r = mulberry32(33);
    for (let i = 0; i < 3000; i += 1) {
      const bytes = Uint8Array.from({ length: r.int(0, 60) }, () => r.int(0, 255));
      try {
        new FrameDecoder().decode(bytes);
      } catch (e) {
        expect(e).toBeInstanceOf(Error);
      }
    }
  });
});

describe('binary frame: encoder errors', () => {
  const broken: ((f: FrameMsg) => void)[] = [
    (f) => f.events.push({ k: 'nope' } as unknown as GameEvent),
    (f) => f.mines.push({ id: 'm1', x: 'east', y: 0, own: true, by: 'bot-1' } as unknown as MineView),
    (f) => f.contacts.push({ id: 'bot-9', x: 1, y: 2, heading: 0, cls: 'iowa' } as unknown as Contact),
    (f) => f.events.push({ k: 'burst', id: 's1', x: 0, y: 0, f: false } as unknown as GameEvent),
  ];

  it.each(broken.map((b, i) => [i, b] as const))('bad frame %i throws, and the next message is a keyframe', (_, breakIt) => {
    const frames = stream(41, 12);
    const enc = new FrameEncoder();
    const dec = new FrameDecoder();
    for (const f of frames.slice(0, 6)) dec.decode(enc.encode(f));
    const bad = structuredClone(frames[6]);
    breakIt(bad);
    expect(() => enc.encode(bad)).toThrow(Error);
    const bytes = enc.encode(frames[6]);
    expectSame(new FrameDecoder().decode(bytes), frames[6]);
    expectSame(dec.decode(bytes), frames[6]);
    for (const f of frames.slice(7)) expectSame(dec.decode(enc.encode(f)), f);
  });

  it('a throw while rows are being matched to slots leaves nothing behind for the keyframe', () => {
    const mine = (id: string): MineView => ({ id, x: 1.5, y: 2.5, own: true, by: 'bot-1' });
    const at = (tick: number, mines: MineView[]): FrameMsg => ({ t: tick * 50, tick, ackSeq: 0, contacts: [], events: [], mines });
    const enc = new FrameEncoder();
    const dec = new FrameDecoder();
    dec.decode(enc.encode(at(1, [mine('m1'), mine('m2'), mine('m3')])));
    expect(() => enc.encode(at(2, [mine('m9'), mine('m2'), null as unknown as MineView]))).toThrow(Error);
    const next = at(3, [mine('m2'), mine('m3')]);
    expectSame(dec.decode(enc.encode(next)), next);
  });
});

// The compile-time half: a spec must name every field of its type, in a form that type can take.
const { c: _c, ...mineWithoutKind } = MINE_SPEC;
void _c;
// @ts-expect-error a spec missing a field of the type does not compile
mineWithoutKind satisfies Spec<MineView>;
// @ts-expect-error a field cannot take a form its type does not have
({ ...MINE_SPEC, x: 'str' }) satisfies Spec<MineView>;
