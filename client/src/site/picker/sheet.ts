// THE SHIP PICKER'S NUMBERS (Story 13.5; 1.1-front.md § Ship picker, the Ship
// stat block component). Pure: every number the picker prints comes from the
// game's own functions, never typed here.
//
//   - the five stats: `effectiveStats` of the bare ship (no cards, no bonus
//     points), read in `INDEX_IDS` order (Armor, Power, Reload, Engines, Intel);
//   - Turrets: `turretMounts` + `turretStation`, sorted bow to stern by station
//     (bow = +x in the hull frame) and grouped by each mount's `facing`, in the
//     order the groups first appear; inside a group, one "n × guns" per gun
//     count in the order it first appears ("2 × 2"; mixed "1 × 3, 1 × 2");
//   - Damage: the main battery's per-shell damage through `shownDamage` at
//     THIS SHIP's POWER (the game's own gate curve, the ship's Power against
//     an Armor 100 hull; main guns have no tier Power — Eric 2026-12-11,
//     amendment 46), as a percent of the ship's `maxHp`, one decimal.

import {
  CONFIG,
  INDEX_IDS,
  SHIP_CLASS_IDS,
  effectiveStats,
  turretMounts,
  turretStation,
  type IndexId,
  type ShipClassId,
  type TurretFacing,
} from '@salvo/shared';
import { shownDamage } from '../../util/shownDamage.js';
import { SHIPS } from '../links.js';

/** The table's stat labels (draft words, 1.1-front.md). */
const STAT_LABELS: Readonly<Record<IndexId, string>> = {
  armor: 'Armor',
  power: 'Power',
  reload: 'Reload',
  engines: 'Engines',
  intel: 'Intel',
};

/** A placement group's row label (draft words). A new placement is one line. */
const PLACEMENT_LABELS: Readonly<Record<TurretFacing, string>> = {
  fwd: 'Fore',
  aft: 'Aft',
};

export interface StatRow {
  id: IndexId;
  label: string;
  value: number;
}

export interface TurretGroup {
  facing: TurretFacing;
  label: string;
  /** Each turret's gun count, bow to stern. */
  guns: number[];
  /** "2 × 2", or "1 × 3, 1 × 2" for mixed gun counts. */
  counts: string;
}

export interface ShipSheet {
  id: ShipClassId;
  name: string;
  stats: StatRow[];
  turrets: TurretGroup[];
  /** Damage per shell, % of the hull, one decimal ("2.7"). */
  damagePct: string;
}

/** The ship's site name (`SHIPS`), else its id. */
export function shipName(id: ShipClassId): string {
  return SHIPS.find((s) => s.id === id)?.name ?? id;
}

/** The five stats of the bare ship, from `effectiveStats`. */
export function statRows(id: ShipClassId): StatRow[] {
  const stats = effectiveStats(CONFIG.shipClasses[id]);
  return INDEX_IDS.map((k) => ({ id: k, label: STAT_LABELS[k], value: stats[k] }));
}

/** The mount indices of a hull, bow to stern by station. */
export function bowToStern(id: ShipClassId): number[] {
  const n = turretMounts(id).length;
  return Array.from({ length: n }, (_, i) => i).sort((a, b) => turretStation(id, b).x - turretStation(id, a).x);
}

/** "n × guns" per gun count, in first-appearance order. */
function countsText(guns: readonly number[]): string {
  const tally = new Map<number, number>();
  for (const g of guns) tally.set(g, (tally.get(g) ?? 0) + 1);
  return [...tally].map(([g, n]) => `${n} × ${g}`).join(', ');
}

/** One row per placement group, bow to stern. */
export function turretGroups(id: ShipClassId): TurretGroup[] {
  const mounts = turretMounts(id);
  const guns = new Map<TurretFacing, number[]>();
  for (const i of bowToStern(id)) {
    const m = mounts[i];
    guns.set(m.facing, [...(guns.get(m.facing) ?? []), m.guns]);
  }
  return [...guns].map(([facing, g]) => ({ facing, label: PLACEMENT_LABELS[facing], guns: g, counts: countsText(g) }));
}

/** Damage per main-battery shell, % of the hull, at THIS SHIP's Power vs
 *  Armor 100 (Eric 2026-12-11, epic-13 amendment 46: a ship's turrets are
 *  rated at its own Power; only pickup weapons are rated at Power 100). */
export function damagePercent(id: ShipClassId): number {
  const stats = effectiveStats(CONFIG.shipClasses[id]);
  return (shownDamage(stats.equipment.mainBattery.damage, stats.power) / stats.maxHp) * 100;
}

/** The most placement groups any ship has: the table is laid out for it. */
export function maxTurretGroups(): number {
  return Math.max(...SHIP_CLASS_IDS.map((id) => turretGroups(id).length));
}

export function shipSheet(id: ShipClassId): ShipSheet {
  return {
    id,
    name: shipName(id),
    stats: statRows(id),
    turrets: turretGroups(id),
    damagePct: damagePercent(id).toFixed(1),
  };
}
