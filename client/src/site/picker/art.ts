// THE SHIP PICKER'S PICTURES (Story 13.5; Ship stat block § Anatomy 1–2, the
// locked ship-picker-v2 mock). Pure string builders, so the picker draws with
// no renderer: the hull is the game's own ship art (Eric 2026-12-11: "the
// actual ship graphic used in the game"), the same SVG the game's chrome uses;
// the five-point shape plots the `effectiveStats` rows the
// table prints (sheet.ts) over the dashed average ship (`CONFIG.index.base`).
//
// The shape's fills name classes the picker's stylesheet colors with site
// tokens (styles.ts); the hull carries the game's own skin colors.

import { CONFIG, SHIP_CLASS_IDS, type ShipClassId } from '@salvo/shared';
import { CLIENT_CONFIG } from '../../config.js';
import { artBox, hullArtSvg, sharedBoxPxPerU } from '../../hullArt/svgArt.js';
import type { StatRow } from './sheet.js';

/** The game's default camera scale, in CSS px per world unit: the camera's
 *  `baseZoom` (render/camera.ts `setViewport`: the viewport's short axis over
 *  `CLIENT_CONFIG.zoom.defaultSpanU`; the Pixi stage is CSS px, `resizeTo`
 *  window), so the picker shows each ship at the size it has in a match. */
export function gamePxPerU(viewW: number, viewH: number): number {
  return Math.min(viewW, viewH) / CLIENT_CONFIG.zoom.defaultSpanU;
}

/** The px box that holds EVERY hull's drawing at `pxPerU` (the longest and the
 *  widest, plus `hullArtSvg`'s half-line pad each side), so every box of a kind
 *  is the same size. */
export function hullBox(pxPerU: number): { w: number; h: number } {
  const pad = 2 * CLIENT_CONFIG.ship.art.svgHullPx;
  let w = 0;
  let h = 0;
  for (const id of SHIP_CLASS_IDS) {
    const b = artBox(id);
    w = Math.max(w, (b.maxX - b.minX) * pxPerU + pad);
    h = Math.max(h, (b.maxY - b.minY) * pxPerU + pad);
  }
  return { w: Math.ceil(w), h: Math.ceil(h) };
}

/** The detail panel's scale: ONE fit shared by the four ships into its
 *  `w` × `h` px box, so each ship is large and they keep their relative sizes. */
export function panelPxPerU(w: number, h: number): number {
  return sharedBoxPxPerU(SHIP_CLASS_IDS, w, h);
}

/** A hull from above, bow to the right: the game's own ship art (hullArt/svgArt.ts,
 *  the hull's Default skin, own-ship relation) at `pxPerU` (`gamePxPerU` in the list, `panelPxPerU` in the panel). */
export function hullSvg(id: ShipClassId, pxPerU: number): string {
  return hullArtSvg(id, 'own', { pxPerU });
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
