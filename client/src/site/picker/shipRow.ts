// THE SHIP BUTTON (Eric 2026-12-22: the Ships page is "basically the buttons
// that are in ship select"). One look and one inside for both: the ship
// picker's list row (view.ts, a <button>: hull beside name) and the Ships
// page's link (content/pages.ts, an <a>: hull over name, site/styles.ts). Pure strings, Node-safe: the page is built with it.

import type { ShipClassId } from '@salvo/shared';
import { hullBox, hullSvg } from './art.js';

/** The row's height (px, the locked mock's). */
export const SHIP_ROW_H = 72;

export const SHIP_ROW_CSS: readonly string[] = [
  '.pk-row{box-sizing:border-box;display:grid;align-items:center;' +
    'gap:var(--space-sm);padding:0 var(--space-sm);background:var(--color-field);border:1px solid var(--color-line-3);' +
    'border-radius:var(--radius-sm);color:var(--color-ink-2);font:700 var(--text-lg)/1.2 var(--font-sans);' +
    'text-align:left;cursor:pointer}',
  '.pk-plan{display:flex;align-items:center;justify-content:center}',
  '.pk-plan svg{display:block;flex:none}',
];

/** The row's fixed size at `pxPerU`: its height and its grid columns. */
export function shipRowBox(pxPerU: number): { height: number; columns: string } {
  const box = hullBox(pxPerU);
  return { height: Math.max(SHIP_ROW_H, box.h), columns: `${box.w}px minmax(0,1fr)` };
}

/** The row's inside: the hull in the box every hull fits, then the name
 *  (`nameHtml`, already escaped). */
export function shipRowInner(id: ShipClassId, nameHtml: string, pxPerU: number): string {
  const box = hullBox(pxPerU);
  return `<span class="pk-plan" style="width:${box.w}px;height:${box.h}px">${hullSvg(id, pxPerU)}</span><span>${nameHtml}</span>`;
}
