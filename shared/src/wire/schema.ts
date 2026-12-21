// What is on the wire, field by field.
//
// Each wire type has one table here naming every field and how it is carried.
// The tables are checked against the types in `types.ts` (`satisfies`): a
// field added to OwnShip, Contact, a row type, a GameEvent or DeniedView, or a
// new event kind, does not compile until it has a line here. A field of a
// type the codec has no form for does not compile at all.
//
// THE ORDER OF THE LINES IS THE WIRE ORDER (mask bits and field order), and
// the order of EVENT_SPECS is the event kind code. Changing either is a wire
// change: bump PROTOCOL_VERSION.

import type { IndexBonus } from '../sim/stats.js';
import type { DropRoll } from '../sim/drops.js';
import type { LauncherState } from '../sim/launchers.js';
import type { RackState } from '../sim/racks.js';
import type { SecondariesHeat } from '../sim/secondaries.js';
import type { TurretState } from '../sim/turrets.js';
import type {
  BurnZoneView,
  CloudView,
  Contact,
  DeniedView,
  DropView,
  FoulZoneView,
  GameEvent,
  LitZoneView,
  MineView,
  OwnShip,
  WeaponAmmo,
} from '../types.js';
import { VEC_KINDS, type VecKind, type VecName } from './vectors.js';

/**
 * Field forms. Below TEXT the value is a number (the encoder holds those in
 * one Float64Array); below COMPOSITE a held value is the value itself.
 */
export const T = {
  F64: 0, // raw 64-bit float
  NUM: 1, // tagged number
  XP: 2, // a level fraction: whole milliseconds when that is exact
  TIME: 3, // an event time: left out when it is the frame's own
  DIM: 4, // a blip's w / h: carried by its `bits`
  TEXT: 5,
  STR: 5, // string table
  ID: 6, // string table, numbers cut out first
  BOOL: 7,
  TRUE: 8, // an optional that is only ever `true`: its presence is the value
  COMPOSITE: 9,
  STRS: 9, // string[]
  IB: 10, // IndexBonus
  SEC: 11, // SecondariesHeat
  VEC: 12, // a flattened array (vectors.ts)
  BITS: 13, // a blip's coverage mask, with its w and h
  ROLLS: 14, // a crate's grants
} as const;

const CODES = {
  f64: T.F64,
  num: T.NUM,
  str: T.STR,
  id: T.ID,
  bool: T.BOOL,
  true: T.TRUE,
  xp: T.XP,
  time: T.TIME,
  dim: T.DIM,
  strs: T.STRS,
  ib: T.IB,
  sec: T.SEC,
  bits: T.BITS,
  rolls: T.ROLLS,
} as const;

/** The forms a field of type V may take. `never` (no form) is a compile error at the table. */
type FormOf<V> = [V] extends [true]
  ? 'true'
  : [V] extends [boolean]
    ? 'bool'
    : [V] extends [string]
      ? 'str' | 'id'
      : [V] extends [number]
        ? 'num' | 'f64' | 'xp' | 'time' | 'dim'
        : [V] extends [readonly string[]]
          ? 'strs'
          : [V] extends [readonly number[]]
            ? 'nums' | 'bits'
            : FormOfRows<V>;

type FormOfRows<V> = [V] extends [readonly TurretState[]]
  ? 'turrets'
  : [V] extends [readonly LauncherState[]]
    ? 'launchers'
    : [V] extends [readonly RackState[]]
      ? 'racks'
      : [V] extends [readonly (WeaponAmmo | null)[]]
        ? 'ammo'
        : [V] extends [SecondariesHeat]
          ? 'sec'
          : [V] extends [IndexBonus]
            ? 'ib'
            : [V] extends [readonly DropRoll[]]
              ? 'rolls'
              : never;

/** One line per field of T; an optional field's form ends in `?`. */
export type Spec<R> = {
  [K in keyof R]-?: undefined extends R[K] ? `${FormOf<Exclude<R[K], undefined>>}?` : FormOf<R[K]>;
};

/** A spec compiled for the codec's loops. */
export interface Layout {
  readonly n: number;
  readonly names: readonly string[];
  readonly types: readonly number[];
  readonly vecs: readonly (VecKind | undefined)[];
  /** Per field: its flag bit (an optional, or an event time), or -1. */
  readonly flag: readonly number[];
  /** Per flag bit: the field it belongs to. */
  readonly flagged: readonly number[];
  readonly optional: readonly boolean[];
}

/** A change mask is held as two halves so 32-bit operators are always safe. */
export const MASK_HALF_BITS = 26;
const MAX_FIELDS = 2 * MASK_HALF_BITS - 1;

function formOf(text: string): { type: number; vec?: VecKind } {
  if (text in VEC_KINDS) return { type: T.VEC, vec: VEC_KINDS[text as VecName] };
  if (text in CODES) return { type: CODES[text as keyof typeof CODES] };
  throw new Error(`wire: unknown form ${text}`);
}

/** Forms only a held record (own ship, a list row) can carry, and forms only a one-off record (an event) can. */
const HELD_ONLY: readonly number[] = [T.XP, T.STRS, T.IB, T.SEC, T.VEC];
const ONCE_ONLY: readonly number[] = [T.TIME, T.DIM, T.BITS, T.ROLLS];

/**
 * Compiles a spec. `held` records are sent as changes against what the client
 * already has; the others are sent whole each time. Throws at load on a form
 * the chosen mode cannot carry, so a wrong line fails every test at once.
 */
export function layout(spec: Readonly<Record<string, string>>, held: boolean): Layout {
  const names = Object.keys(spec);
  if (names.length > MAX_FIELDS) throw new Error('wire: too many fields for one mask');
  const banned = held ? ONCE_ONLY : HELD_ONLY;
  const types: number[] = [];
  const vecs: (VecKind | undefined)[] = [];
  const flag: number[] = [];
  const flagged: number[] = [];
  const optional: boolean[] = [];
  names.forEach((name, i) => {
    const text = spec[name];
    const opt = text.endsWith('?');
    const form = formOf(opt ? text.slice(0, -1) : text);
    types.push(form.type);
    vecs.push(form.vec);
    optional.push(opt);
    if (banned.includes(form.type)) throw new Error(`wire: ${name} cannot be ${text} here`);
    const flags = opt || form.type === T.TIME;
    flag.push(flags ? flagged.length : -1);
    if (flags) flagged.push(i);
  });
  if (flagged.length > MASK_HALF_BITS) throw new Error('wire: too many optional fields');
  return { n: names.length, names, types, vecs, flag, flagged, optional };
}

// Own ship: what changes most ticks sits in the first seven bits, so the mask is usually one byte.
export const OWN_SPEC = {
  x: 'f64',
  y: 'f64',
  sweep: 'f64',
  xp: 'xp',
  heading: 'f64',
  speed: 'num',
  turrets: 'turrets',
  ammo: 'ammo',
  sec: 'sec',
  launchers: 'launchers?',
  racks: 'racks?',
  hp: 'num',
  repairHp: 'num',
  boostUntil: 'num',
  id: 'id',
  alive: 'bool',
  cls: 'str',
  shift: 'str',
  pts: 'num',
  offer: 'strs',
  rd: 'bool',
  ib: 'ib',
  cards: 'strs',
  lvl: 'num',
  slowedUntil: 'num?',
  slowFactor: 'num?',
  fouledUntil: 'num?',
  dazzledUntil: 'num?',
  sinkingUntil: 'num?',
  hunkerUntil: 'num?',
  repairReadyAt: 'num?',
  smokeReadyAt: 'num?',
  draft: 'num?',
} as const satisfies Spec<OwnShip>;

export const CONTACT_SPEC = {
  x: 'f64',
  y: 'f64',
  heading: 'f64',
  speed: 'num',
  tu: 'nums?',
  lu: 'nums?',
  id: 'id',
  cls: 'str',
  hb: 'num?',
} as const satisfies Spec<Contact>;

export const MINE_SPEC = {
  id: 'id',
  x: 'f64',
  y: 'f64',
  own: 'bool',
  by: 'id',
  c: 'str?',
} as const satisfies Spec<MineView>;

const ZONE_SPEC = { id: 'id', x: 'f64', y: 'f64', r: 'num', until: 'num', by: 'id' } as const;
export const LIT_SPEC = ZONE_SPEC satisfies Spec<LitZoneView>;
export const BURN_SPEC = ZONE_SPEC satisfies Spec<BurnZoneView>;
export const FOUL_SPEC = ZONE_SPEC satisfies Spec<FoulZoneView>;

export const CLOUD_SPEC = {
  id: 'id',
  x: 'f64',
  y: 'f64',
  t0: 'num',
  lifeMs: 'num',
  r0: 'num',
  r1: 'num',
} as const satisfies Spec<CloudView>;

export const DROP_SPEC = { id: 'id', x: 'num', y: 'num', c: 'str' } as const satisfies Spec<DropView>;

export const DENIED_SPEC = {
  slot: 'num',
  reason: 'str',
  seq: 'num',
  act: 'num?',
} as const satisfies Spec<DeniedView>;

/** The event whose `k` may be K (`shell` and `torp` share one type). */
type EventOf<K> = GameEvent extends infer E ? (E extends { k: infer EK } ? (K extends EK ? E : never) : never) : never;

const BALLISTIC = { id: 'id', x: 'f64', y: 'f64', vx: 'f64', vy: 'f64', t: 'time', w: 'str?' } as const;
const AT_POINT = { id: 'id', x: 'f64', y: 'f64' } as const;
const WHO = { id: 'id' } as const;

/** Kind code = position in this table. */
export const EVENT_SPECS = {
  blip: { t: 'time', gx: 'num', gy: 'num', w: 'dim', h: 'dim', bits: 'bits' },
  wk: { t: 'time', a: 'num', gx: 'num', gy: 'num', w: 'dim', h: 'dim', bits: 'bits' },
  shell: BALLISTIC,
  torp: BALLISTIC,
  torpU: { id: 'id', x: 'f64', y: 'f64', vx: 'f64', vy: 'f64', t: 'time' },
  boom: { id: 'id?', hit: 'id?', x: 'f64', y: 'f64' },
  burst: { id: 'id', x: 'f64', y: 'f64', f: 'true?', r: 'num?' },
  dmg: { id: 'id', amount: 'num', hp: 'num' },
  sunk: { id: 'id', by: 'id?', seen: 'true?', bty: 'str?' },
  spawn: AT_POINT,
  pt: WHO,
  bn: { id: 'id', boon: 'str' },
  heal: WHO,
  dp: { id: 'id', t: 'time', g: 'rolls' },
  sp: AT_POINT,
  hc: AT_POINT,
  mz: { x: 'f64', y: 'f64' },
  sm: { x: 'f64', y: 'f64', tier: 'num' },
  fh: { h: 'str', self: 'true?', b: 'f64?', v: 'num?', x: 'f64?', y: 'f64?', id: 'id?' },
} as const satisfies { [K in GameEvent['k']]: Spec<Omit<EventOf<K>, 'k'>> };

export type EventKind = keyof typeof EVENT_SPECS;
