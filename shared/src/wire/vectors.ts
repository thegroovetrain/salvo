// Own-ship arrays, flattened so they can be compared and sent leaf by leaf.
//
// `turrets`, `ammo`, `launchers`, `racks` (and a contact's `tu` / `lu`) are
// small arrays whose numbers tick on their own: one turret reloads while the
// others sit still. Each kind is turned into a SHAPE (lengths and null slots:
// whole numbers) and a flat list of LEAVES (the numbers themselves). While
// the shape holds, only the leaves that changed are sent; when it changes,
// the whole thing is.
//
// The build functions type their rows as `Required<...>`: a field added to one
// of these row types stops compiling here until the codec carries it.

import type { WeaponAmmo } from '../types.js';
import type { LauncherState } from '../sim/launchers.js';
import type { RackState } from '../sim/racks.js';
import type { TurretState } from '../sim/turrets.js';

export interface VecKind {
  /** True when one whole number per entry follows the length in the shape. */
  readonly perEntry: boolean;
  /** Fills `shape` and `leaves` (both arrive empty). Leaves sent as raw floats come first. */
  flatten(value: unknown, shape: number[], leaves: number[]): void;
  /** How many leaves this shape holds. Throws on a shape no encoder makes. */
  count(shape: readonly number[]): number;
  /** How many leading leaves are raw 64-bit floats; the rest are tagged numbers. */
  raw(shape: readonly number[]): number;
  build(shape: readonly number[], leaves: readonly number[]): unknown;
}

function list<T>(value: unknown): readonly T[] {
  if (!Array.isArray(value)) throw new Error('wire: expected an array');
  return value as readonly T[];
}

function sum(shape: readonly number[]): number {
  let n = 0;
  for (let i = 1; i < shape.length; i += 1) n += shape[i];
  return n;
}

const none = (): number => 0;
const first = (shape: readonly number[]): number => shape[0];

/** `number[]`: the leaves are the array. */
const nums: VecKind = {
  perEntry: false,
  flatten(value, shape, leaves) {
    const a = list<number>(value);
    shape.push(a.length);
    for (const v of a) leaves.push(v);
  },
  count: first,
  raw: none,
  build: (_shape, leaves) => leaves.slice(),
};

/** `{ a, reloadMsLeft }[]`: every angle (raw), then every timer. */
const turrets: VecKind = {
  perEntry: false,
  flatten(value, shape, leaves) {
    const a = list<TurretState>(value);
    shape.push(a.length);
    for (const t of a) leaves.push(t.a);
    for (const t of a) leaves.push(t.reloadMsLeft);
  },
  count: (shape) => shape[0] * 2,
  raw: first,
  build(shape, leaves) {
    const n = shape[0];
    const out: Required<TurretState>[] = [];
    for (let i = 0; i < n; i += 1) out.push({ a: leaves[i], reloadMsLeft: leaves[n + i] });
    return out;
  },
};

/** `{ n, reloadMsLeft }[]`. */
const racks: VecKind = {
  perEntry: false,
  flatten(value, shape, leaves) {
    const a = list<RackState>(value);
    shape.push(a.length);
    for (const r of a) leaves.push(r.n, r.reloadMsLeft);
  },
  count: (shape) => shape[0] * 2,
  raw: none,
  build(shape, leaves) {
    const out: Required<RackState>[] = [];
    for (let i = 0; i < shape[0]; i += 1) out.push({ n: leaves[i * 2], reloadMsLeft: leaves[i * 2 + 1] });
    return out;
  },
};

/** `({ n, reloadMsLeft } | null)[]`: the shape marks which slots are filled. */
const ammo: VecKind = {
  perEntry: true,
  flatten(value, shape, leaves) {
    const a = list<WeaponAmmo | null>(value);
    shape.push(a.length);
    for (const s of a) {
      shape.push(s === null ? 0 : 1);
      if (s !== null) leaves.push(s.n, s.reloadMsLeft);
    }
  },
  count(shape) {
    for (let i = 1; i < shape.length; i += 1) if (shape[i] > 1) throw new Error('wire: bad ammo slot');
    return sum(shape) * 2;
  },
  raw: none,
  build(shape, leaves) {
    const out: (Required<WeaponAmmo> | null)[] = [];
    let at = 0;
    for (let i = 1; i < shape.length; i += 1) {
      if (shape[i] === 0) out.push(null);
      else {
        out.push({ n: leaves[at], reloadMsLeft: leaves[at + 1] });
        at += 2;
      }
    }
    return out;
  },
};

/** `{ a, tubes[] }[]`: the shape holds each launcher's tube count; every angle (raw), then every tube. */
const launchers: VecKind = {
  perEntry: true,
  flatten(value, shape, leaves) {
    const a = list<LauncherState>(value);
    shape.push(a.length);
    for (const l of a) {
      shape.push(list<number>(l.tubes).length);
      leaves.push(l.a);
    }
    for (const l of a) for (const t of l.tubes) leaves.push(t);
  },
  count: (shape) => shape[0] + sum(shape),
  raw: first,
  build(shape, leaves) {
    const out: Required<LauncherState>[] = [];
    let at = shape[0];
    for (let i = 0; i < shape[0]; i += 1) {
      out.push({ a: leaves[i], tubes: leaves.slice(at, at + shape[i + 1]) });
      at += shape[i + 1];
    }
    return out;
  },
};

export const VEC_KINDS = { nums, turrets, racks, ammo, launchers } as const;
export type VecName = keyof typeof VEC_KINDS;
