// THE SHIP PICKER'S PICTURES (Story 13.5; Ship stat block § Anatomy 1–2, the
// locked ship-picker-v2 mock). Pure string builders, so the picker draws with
// no renderer: the hull is the game's traced outline (`hullSilhouette`) with a
// turret at each `turretStation`, its barrels toward the mount's rest bearing
// (`turretRest`); the five-point shape plots the `effectiveStats` rows the
// table prints (sheet.ts) over the dashed average ship (`CONFIG.index.base`).
//
// No color here: every fill names a class the picker's stylesheet colors with
// a site token (styles.ts), so the shape and hull follow tokens.md.

import {
  CONFIG,
  SHIP_CLASS_IDS,
  hullSilhouette,
  turretMounts,
  turretRest,
  turretStation,
  type ShipClassId,
} from '@salvo/shared';
import type { StatRow } from './sheet.js';

/** Turret radius as a fraction of the beam (the mock's 0.17; the site's
 *  setup-button silhouettes use the same). */
const TURRET_R = 0.17;
/** Barrel length, spacing and width as fractions of the turret radius (the mock's). */
const BARREL_LEN = 2.3;
const BARREL_GAP = 0.55;
const BARREL_W = 0.22;
/** The turret top's radius as a fraction of the turret radius (the mock's). */
const TURRET_TOP = 0.62;

const fmt = (n: number): string => (Math.round(n * 100) / 100).toString();

/** The one frame every hull is drawn in, so the four keep their true sizes. */
function hullFrame(): string {
  const maxL = Math.max(...SHIP_CLASS_IDS.map((id) => CONFIG.shipClasses[id].hull.length));
  const maxB = Math.max(...SHIP_CLASS_IDS.map((id) => CONFIG.shipClasses[id].hull.beam));
  return [-maxL / 2 - 2, -maxB / 2 - 1, maxL + 4, maxB + 2].map(fmt).join(' ');
}

/** One turret: barrels toward its rest bearing, the base, the top. */
function turretSvg(id: ShipClassId, i: number): string {
  const mount = turretMounts(id)[i];
  const c = turretStation(id, i);
  const r = CONFIG.shipClasses[id].hull.beam * TURRET_R;
  const dir = Math.cos(turretRest(mount)) >= 0 ? 1 : -1;
  let barrels = '';
  for (let g = 0; g < mount.guns; g++) {
    const y = fmt((g - (mount.guns - 1) / 2) * r * BARREL_GAP);
    barrels +=
      `<line class="pk-barrel" x1="${fmt(c.x)}" y1="${y}" x2="${fmt(c.x + dir * r * BARREL_LEN)}" y2="${y}" ` +
      `stroke-width="${fmt(r * BARREL_W)}" stroke-linecap="round"></line>`;
  }
  return (
    barrels +
    `<circle class="pk-turret-base" cx="${fmt(c.x)}" cy="0" r="${fmt(r)}"></circle>` +
    `<circle class="pk-turret-top" cx="${fmt(c.x)}" cy="0" r="${fmt(r * TURRET_TOP)}"></circle>`
  );
}

/** A hull from above, bow to the right, as an inline decorative `<svg>`;
 *  `guns` adds turrets and barrels (the big drawing), else the outline only
 *  (the list rows). */
export function hullSvg(id: ShipClassId, guns: boolean): string {
  const pts = hullSilhouette(id)
    .map((p) => `${fmt(p.x)},${fmt(-p.y)}`)
    .join(' ');
  const turrets = guns ? turretMounts(id).map((_, i) => turretSvg(id, i)).join('') : '';
  return (
    `<svg class="pk-hull-svg" data-hull="${id}" viewBox="${hullFrame()}" preserveAspectRatio="xMidYMid meet" ` +
    `aria-hidden="true" focusable="false"><polygon class="pk-hull" points="${pts}"></polygon>${turrets}</svg>`
  );
}

/** The shape's radius (viewBox units) at the outer ring. */
const SHAPE_R = 100;
/** The label ring, beyond the outer ring. */
const LABEL_R = 172 / 150;

/** The outer ring's value: one and a half average ships (the mock's 50/100/150). */
const outer = (): number => CONFIG.index.base * 1.5;

function point(i: number, count: number, v: number): [number, number] {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / count;
  const r = (v / outer()) * SHAPE_R;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

function polygon(values: readonly number[]): string {
  return values.map((v, i) => point(i, values.length, v).map((n) => n.toFixed(1)).join(',')).join(' ');
}

/** The five-point shape: rings at half, one and one and a half average ships
 *  (the average dashed), spokes, the ship's shape, the stat labels. */
export function shapeSvg(name: string, rows: readonly StatRow[]): string {
  const base = CONFIG.index.base;
  const n = rows.length;
  const rings = [base / 2, base, outer()]
    .map((v) => `<polygon class="${v === base ? 'pk-ring-avg' : 'pk-ring'}" points="${polygon(rows.map(() => v))}"></polygon>`)
    .join('');
  const spokes = rows
    .map((_, i) => {
      const [x, y] = point(i, n, outer());
      return `<line class="pk-ring" x1="0" y1="0" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"></line>`;
    })
    .join('');
  const labels = rows
    .map((r, i) => {
      const [x, y] = point(i, n, outer() * LABEL_R);
      return `<text class="pk-shape-label" x="${x.toFixed(1)}" y="${(y + 5).toFixed(1)}" text-anchor="middle">${r.label}</text>`;
    })
    .join('');
  const alt = `${name}: ${rows.map((r) => `${r.label} ${r.value}`).join(', ')}`;
  return (
    `<svg class="pk-shape-svg" viewBox="-150 -122 300 232" role="img" aria-label="${alt}">` +
    `${rings}${spokes}<polygon class="pk-shape" points="${polygon(rows.map((r) => r.value))}"></polygon>${labels}</svg>`
  );
}
