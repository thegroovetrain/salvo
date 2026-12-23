// THE GAME'S NUMBERS IN A CONTENT PAGE (Story 13.7, AC 4–6; epic-13 amendment
// 51 (3): "The game's numbers enter through placeholders the build expands;
// never typed"). What each placeholder of `render.ts` draws, from the game's
// own functions:
//
//   ::: entry <lineId>   a card line: its glyph and name, the Markdown inside,
//                        and the line's table (`how-to-play/weaponTables.ts`,
//                        the same rows the refit card prints);
//   {{ship <classId>}}   the ship stat block (the ship picker's hull, shape and
//                        table: `site/picker/sheet.ts` + `art.ts`);
//   {{km <name>}}        a named distance from CONFIG, through the one km printer;
//   [[KEY]]              a key cap.
//
// Pure (strings in, HTML out), Node-safe, build time only.

import type { CommunityLink, CommunityService } from '../ui/communityLinks.js';
import { CATALOG, CONFIG, DEFAULT_CLASS_ID, SHIP_CLASS_IDS, effectiveStats, tierTargetOf, type ShipClassId } from '@salvo/shared';
import { equipmentGlyphSvgMarkup } from '../glyphs/equipmentGlyphs.js';
import { escapeHtml } from '../seo/escape.js';
import { abilityTable, shipUpgradeTable, tierDamage, tierTable, TABLE_HULLS, type StatTable } from '../how-to-play/weaponTables.js';
import { GUIDE } from '../site/copy.js';
import { hullSvg, panelPxPerU, shapeSvg } from '../site/picker/art.js';
import { shipName, shipSheet } from '../site/picker/sheet.js';
import { statTableHtml } from '../site/picker/statBlock.js';
import { ABILITY_LADDERS, boonName } from '../ui/boonCopy.js';
import { kmWithUnit } from '../util/kmText.js';

/** The entry glyph (2.3-guide § entries: the game's own icon at 28 px). */
const GLYPH_PX = 28;

/** The ship page's hull box (2.3-guide § Ship page: full content width, 150
 *  tall); the drawing scales down to the column (`max-width: 100%`). */
const HULL_W = 760;
const HULL_H = 150;

/** The ship page's stat table (2.3-guide: 280 wide), rows as the picker's. */
const SHIP_TABLE = { tableW: 280, rowH: 28 } as const;

/**
 * THE NAMED DISTANCES `{{km <name>}}` may print — each one a CONFIG reach, so
 * a retune moves the sentence. A new name is one line here.
 */
const DISTANCES: Readonly<Record<string, () => number>> = {
  sight: () => CONFIG.vision.sight,
  hullSight: () => CONFIG.vision.hullSight,
  radar: () => CONFIG.vision.radar,
  torpedoSight: () => CONFIG.vision.torpedoSight,
  mineSight: () => CONFIG.vision.mineSight,
};

/** The distance names, for an error message. */
export function distanceNames(): string[] {
  return Object.keys(DISTANCES);
}

export function isDistanceName(name: string): boolean {
  return Object.hasOwn(DISTANCES, name);
}

export function isCardLine(id: string): boolean {
  return Object.hasOwn(CATALOG, id);
}

export function isShipId(id: string): id is ShipClassId {
  return (SHIP_CLASS_IDS as readonly string[]).includes(id);
}

/** `{{km name}}`: the distance with its unit. */
export function kmPlaceholder(name: string): string {
  const read = DISTANCES[name];
  if (read === undefined) throw new Error(`unknown distance "${name}" (known: ${distanceNames().join(', ')})`);
  return escapeHtml(kmWithUnit(read()));
}

/** `[[KEY]]`: a key cap. */
export function keyCap(key: string): string {
  return `<kbd>${escapeHtml(key)}</kbd>`;
}

/** "LIGHT TORPEDO" → "Light Torpedo" (the guide prints names in title case). */
export function titleCase(text: string): string {
  return text.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (_m, pre: string, c: string) => pre + c.toUpperCase());
}

/**
 * A card line's table, by what the line is: a weapon's tiers, a C / V
 * ability's ladder, a ship stat's ladder (one row per ship), or none (an
 * add-on changes one count, which its sentence says).
 */
export function entryTable(lineId: string): StatTable | null {
  const line = CATALOG[lineId];
  if (line === undefined) throw new Error(`unknown card line "${lineId}"`);
  if (line.kind === 'addon') return null;
  if (line.kind === 'ladder' && Object.hasOwn(ABILITY_LADDERS, lineId)) return splitGrowth(abilityTable(lineId));
  if (line.kind === 'ladder' && tierTargetOf(line) === undefined) {
    const t = shipUpgradeTable(lineId);
    // A ship ladder's rows are the hulls: their site names (as the picker's).
    return { ...t, rows: t.rows.map((r, i) => ({ ...r, label: shipName(TABLE_HULLS[i]) })) };
  }
  return inHullShares(lineId, tierTable(lineId));
}

/** A growth cell, "0.55 → 1.1 km": its start, its end, its unit. */
const GROWTH_RE = /^([\d.]+) → ([\d.]+)( \S+)$/;

/** A row of growths (the smoke cloud's) as two rows, its start and its end: a
 *  tier column is too narrow for both (Eric 2026-12-22). The game's tooltip
 *  keeps the one row. */
function splitGrowth(table: StatTable): StatTable {
  const rows = table.rows.flatMap((r) => {
    const cells = r.values.map((v) => GROWTH_RE.exec(v));
    if (!cells.every((c) => c !== null)) return [r];
    return [
      { ...r, label: GUIDE.growthStart, values: cells.map((c) => c[1] + c[3]) },
      { ...r, label: GUIDE.growthEnd, values: cells.map((c) => c[2] + c[3]) },
    ];
  });
  return { ...table, rows };
}

/** A share of a hull: one decimal for a hit, two for a burn per second. */
function share(hp: number, maxHp: number, digits: number): string {
  return ((hp / maxHp) * 100).toFixed(digits);
}

/**
 * Damage as a share of a hull (Eric 2026-12-07, 2.3-guide § entries: "a
 * percent of a 1000 hp hull, for a Power 100 attacker against an Armor 100
 * target", tier Power included): the row whose cells are the line's own
 * per-tier damage (`tierDamage`, the same folds) prints as "10.0%", and a burn
 * row ("10 hp/s") as "1.00%/s".
 */
function inHullShares(lineId: string, table: StatTable): StatTable {
  const dmg = tierDamage(lineId);
  const maxHp = effectiveStats(CONFIG.shipClasses[DEFAULT_CLASS_ID]).maxHp;
  const hits = dmg?.damage.map(String);
  const rows = table.rows.map((r) => {
    if (dmg !== undefined && r.values.every((v, i) => v === hits?.[i])) {
      return { ...r, values: dmg.damage.map((d) => `${share(d, dmg.maxHp, 1)}%`) };
    }
    if (r.values.every((v) => / hp\/s$/.test(v))) return { ...r, values: r.values.map((v) => `${share(parseFloat(v), maxHp, 2)} %/s`) };
    return r;
  });
  return { ...table, rows };
}

/** A unit every cell of a row ends with after a space (" s", " km",
 *  " rad/s"), or undefined. */
function sharedUnit(values: readonly string[]): string | undefined {
  const units = values.map((v) => /^[-+]?[\d.]+ ([^\d\s][^\s]*)$/.exec(v)?.[1]);
  const first = units[0];
  return first !== undefined && units.every((u) => u === first) ? first : undefined;
}

/**
 * A row with its shared unit moved into its label ("Run (km)" over bare
 * numbers): a tier column at 1366 is about 64 px, and "14.0 km" or
 * "0.5 rad/s" at the 14 px floor does not fit in it (Story 13.7, the agent's
 * fit default, flagged to Eric).
 */
function unitInLabel(row: StatTable['rows'][number]): { label: string; values: readonly string[] } {
  const unit = sharedUnit(row.values);
  const label = titleCaseLabel(row.label);
  if (unit === undefined) return { label, values: row.values };
  return { label: `${label} (${unit === 'S' ? 's' : unit})`, values: row.values.map((v) => v.slice(0, -(unit.length + 1))) };
}

/** A table: header row (first cell empty), then the row label and one value
 *  per column. Fixed layout (the stylesheet gives every table the same
 *  column widths). */
export function tierTableHtml(table: StatTable): string {
  const head = `<thead><tr><th></th>${table.columns.map((c) => `<th scope="col">${escapeHtml(c)}</th>`).join('')}</tr></thead>`;
  const rows = table.rows
    .map(unitInLabel)
    .map((r) => `<tr><th scope="row">${escapeHtml(r.label)}</th>${r.values.map((v) => `<td>${escapeHtml(v)}</td>`).join('')}</tr>`)
    .join('');
  return `<table class="tier-table">${head}<tbody>${rows}</tbody></table>`;
}

/** A row label in title case, unless it is already mixed case (a ship name). */
function titleCaseLabel(label: string): string {
  return label === label.toUpperCase() ? titleCase(label) : label;
}

/** The opening of an entry band: its glyph and name at heading `level`, then
 *  the text column the Markdown inside fills. */
export function entryOpen(lineId: string, level: number): string {
  const glyph = equipmentGlyphSvgMarkup(lineId, GLYPH_PX) ?? '';
  const name = escapeHtml(titleCase(boonName(lineId)));
  return `<article class="entry" data-line="${escapeHtml(lineId)}"><div class="entry-text"><h${level} class="entry-name">${glyph}${name}</h${level}>`;
}

/** The close of an entry band: the table column (none for a line without). */
export function entryClose(lineId: string): string {
  const table = entryTable(lineId);
  return `</div>${table === null ? '' : `<div class="entry-table">${tierTableHtml(table)}</div>`}</article>`;
}

/** The opening of an upgrades box: its heading at `level`. */
export function upgradesOpen(heading: string, level: number): string {
  return `<section class="upgrades"><h${level} class="upgrades-h">${escapeHtml(heading)}</h${level}>`;
}

export const UPGRADES_CLOSE = '</section>';

/** `{{ship id}}`: the ship stat block (hull, five-point shape, stat table). */
export function shipBlock(id: ShipClassId): string {
  const sheet = shipSheet(id);
  return (
    `<div class="ship-block" data-class="${id}"><div class="ship-hull">${hullSvg(id, panelPxPerU(HULL_W, HULL_H))}</div>` +
    `<div class="ship-stats"><div class="ship-shape">${shapeSvg(sheet.name, sheet.stats)}</div>${statTableHtml(sheet, SHIP_TABLE)}</div></div>`
  );
}

/** The community links the build's settings give (`ui/communityLinks.ts`:
 *  `VITE_DISCORD_INVITE`, `VITE_SUBREDDIT`); the Vite config sets them once.
 *  None by default, so tests and an unconfigured build draw no link. */
let community: readonly CommunityLink[] = [];

/** Set the community links `{{link …}}` draws (the Vite config, at load). */
export function setCommunityLinks(links: readonly CommunityLink[]): void {
  community = links;
}

/** Whether `{{link <service>}}` names a known service. */
export function isCommunityService(id: string): id is CommunityService {
  return id === 'discord' || id === 'reddit';
}

/** `{{link service}}`: the link as its own address ("discord.gg/…"), or
 *  nothing when the build has no setting for it (Eric ruling R3). */
export function communityBlock(service: string): string {
  const link = community.find((l) => l.service === service);
  if (link === undefined) return '';
  const shown = link.href.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  return `<p class="community-link"><a href="${escapeHtml(link.href)}" rel="noopener">${escapeHtml(shown)}</a></p>`;
}
