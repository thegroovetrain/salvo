// THE SETUP BUTTON'S SHIPS (Story 13.4, T2; Eric 2026-12-11: the game's own
// ship art, so a cosmetic shows there too) — BUILD TIME ONLY.
//
// Each ship is the game's own art (`hullArtSvg`, own relation, the hull's
// Default skin), written into the served HTML as an inline `<svg>` per ship,
// so the browser loads nothing to draw it and the page's script switches
// ships by attribute (see `site/frame.ts`). ONE scale fits all four into the
// button's art box, so the ships keep their true relative sizes; each is
// centered in the fixed box.
//
// Imports VALUES from `@salvo/shared`, so it must never be imported by the
// browser bundle (`site/main.ts` and what it reaches): it is only for the page
// builder that runs at build time.

import type { ShipClassId } from '@salvo/shared';
import { hullArtSvg, sharedBoxPxPerU } from '../hullArt/svgArt.js';
import { SHIPS } from './links.js';

/** The button's art box (px) — styles.ts `.setup-hull` holds the same. */
export const SETUP_HULL_W = 56;
export const SETUP_HULL_H = 16;
/** The hull line's screen width here (px): thinner than the menus' default,
 *  so at this size the line does not swallow the deck. */
const SETUP_HULL_PX = 1;

/** One ship as an inline, decorative `<svg>`; `data-hull` names its class.
 *  Bow to the right. */
export function hullSvg(id: ShipClassId): string {
  const pxPerU = sharedBoxPxPerU(
    SHIPS.map((s) => s.id),
    SETUP_HULL_W,
    SETUP_HULL_H,
    SETUP_HULL_PX,
  );
  return hullArtSvg(id, 'own', { pxPerU, hullPx: SETUP_HULL_PX }).replace('<svg ', '<svg class="hull" aria-hidden="true" focusable="false" ');
}
