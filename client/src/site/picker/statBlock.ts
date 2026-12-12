// THE SHIP STAT TABLE, ONE BUILDER FOR TWO PLACES (Story 13.7, AC 6): the ship
// picker's detail panel (Story 13.5) and the guide's ship pages draw the same
// table from the same function, so the two never disagree (Ship stat block
// component). Pure strings; the numbers are `sheet.ts`'s.
//
// The five stats, then Turrets (one row per placement group, padded to the
// most groups any ship has, so the table never changes size between ships),
// then Damage per shell.

import { maxTurretGroups, type ShipSheet } from './sheet.js';

/** Draft words (1.1-front.md: "Words in the window are drafts"). */
export const STAT_TABLE_WORDS = {
  turrets: 'Turrets',
  damage: 'Damage',
} as const;

/** The table's fixed box: its width and its one row height (px). */
export interface StatTableSize {
  tableW: number;
  rowH: number;
}

function cellRow(label: string, value: string, attr: string, rowH: number): string {
  return `<tr style="height:${rowH}px"><th scope="row">${label}</th><td ${attr}>${value}</td></tr>`;
}

/** The stat table (`pk-table`, styled by `STAT_BLOCK_CSS`). */
export function statTableHtml(s: ShipSheet, size: StatTableSize): string {
  const row = (label: string, value: string, attr: string): string => cellRow(label, value, attr, size.rowH);
  const stats = s.stats.map((r) => row(r.label, String(r.value), `data-stat="${r.id}"`)).join('');
  const groups = s.turrets.map((g) => row(g.label, g.counts, `data-turrets="${g.facing}"`)).join('');
  const spare = row('', '', 'data-spare').repeat(maxTurretGroups() - s.turrets.length);
  const head =
    `<tr class="pk-group-head" style="height:${size.rowH}px"><th colspan="2" scope="rowgroup">${STAT_TABLE_WORDS.turrets}</th></tr>`;
  const damage = row(STAT_TABLE_WORDS.damage, `${s.damagePct}%/shell`, 'data-damage');
  return `<table class="pk-table" style="width:${size.tableW}px"><tbody>${stats}${head}${groups}${spare}${damage}</tbody></table>`;
}

/** The five-point shape's and the table's rules, shared by the picker's lazy
 *  stylesheet and the site stylesheet (the guide's ship pages). */
export const STAT_BLOCK_CSS: readonly string[] = [
  '.pk-shape-svg{display:block;width:100%;height:auto;overflow:visible}',
  '.pk-ring{fill:none;stroke:var(--color-line-2);stroke-width:1}',
  '.pk-ring-avg{fill:none;stroke:var(--color-line-3);stroke-width:1.5;stroke-dasharray:4 4}',
  '.pk-shape{fill:var(--tint-shape);stroke:var(--color-phosphor);stroke-width:2.5}',
  '.pk-shape-label{fill:var(--color-ink-2);font-family:var(--font-sans);font-weight:600;font-size:15px}',
  '.pk-table{justify-self:end;border-collapse:collapse;table-layout:fixed;font-size:var(--text-md)}',
  '.pk-table th,.pk-table td{padding:0;vertical-align:middle}',
  '.pk-table th[scope="row"]{text-align:left;font-weight:600;color:var(--color-ink-2)}',
  '.pk-table td{text-align:right;font-family:var(--font-mono);font-weight:500;font-variant-numeric:tabular-nums;' +
    'color:var(--color-ink);white-space:nowrap}',
  '.pk-table .pk-group-head th{text-align:left;font-weight:700;color:var(--color-ink);border-top:1px solid var(--color-line-2)}',
];
