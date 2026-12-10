// THE SETUP BUTTON'S HULL SILHOUETTES (Story 13.4, T2) — BUILD TIME ONLY.
//
// Each ship's traced outline is the game's own: `hullSilhouette()` (the four
// traced hulls of `shared/src/sim/hullOutlines.ts`, scaled to the class's
// real length and beam), with a dot for each main-battery turret at its
// station. It is written into the served HTML as an inline `<svg>` per ship,
// so the browser loads nothing to draw it and the page's script can switch
// ships by attribute (see `site/frame.ts`).
//
// Like the picked mock (setup-button-options.html, option B), every hull is
// drawn in ONE frame sized for the longest and widest of the four, so the
// silhouettes keep their true relative sizes; `preserveAspectRatio` centers
// each one in its 56 × 16 box. Hull in `currentColor` (the button sets
// `color-phosphor`); the turret dots in `color-line-1`.
//
// Imports VALUES from `@salvo/shared`, so it must never be imported by the
// browser bundle (`site/main.ts` and what it reaches): it is only for the page
// builder that runs at build time.

import { CONFIG, hullSilhouette, type ShipClassId } from '@salvo/shared';
import { SHIPS } from './links.js';

/** Turret dot radius as a fraction of the hull's beam (the mock's 0.17). */
const TURRET_R = 0.17;

const fmt = (n: number): string => (Math.round(n * 100) / 100).toString();

/** The shared frame every hull is drawn in: [x, y, w, h]. */
function frame(): readonly [number, number, number, number] {
  const ids = SHIPS.map((s) => s.id);
  const maxL = Math.max(...ids.map((id) => CONFIG.shipClasses[id].hull.length));
  const maxB = Math.max(...ids.map((id) => CONFIG.shipClasses[id].hull.beam));
  return [-maxL / 2 - 2, -maxB / 2 - 1, maxL + 4, maxB + 2];
}

/** One ship's silhouette as an inline, decorative `<svg>`; `data-hull` names
 *  its class. Bow to the right (the outline's +x). */
export function hullSvg(id: ShipClassId): string {
  const cls = CONFIG.shipClasses[id];
  const pts = hullSilhouette(id)
    .map((p) => `${fmt(p.x)},${fmt(-p.y)}`)
    .join(' ');
  const r = fmt(cls.hull.beam * TURRET_R);
  // A turret's station is a fraction of length FROM THE BOW; the outline's
  // origin is the hull's centre with the bow at +x.
  const dots = cls.battery.turrets
    .map((t) => `<circle cx="${fmt((0.5 - t.frac) * cls.hull.length)}" cy="0" r="${r}"></circle>`)
    .join('');
  return (
    `<svg class="hull" data-hull="${id}" viewBox="${frame().map(fmt).join(' ')}" ` +
    `preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">` +
    `<polygon points="${pts}" fill="currentColor"></polygon><g class="turrets">${dots}</g></svg>`
  );
}
