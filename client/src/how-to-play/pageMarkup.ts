// THE HOW-TO-PLAY PAGE, AS ITS ONE BUILD STRING (Story 7.3; Story 13.1;
// Story 13.4: re-hosted in the website's plain frame).
//
// The page's text column — title, copy, keycaps, every derived stat table and
// every glyph — built ONCE, at build time: `seo/crawlable.ts` writes it into
// `dist/how-to-play/index.html` inside the site frame (`site/document.ts`), so
// the served HTML IS the page. No script builds or restyles it.
//
// Story 13.4 moved it off the game's page chrome onto the site's: plain
// semantic elements (h1, section > h2, p, h3, table, kbd) styled by the site
// stylesheet (`site/styles.ts`, the plain frame's text rules). THE TEXT IS
// UNCHANGED; the old "BACK TO PORT" link and its ESC binding retired with the
// chrome (the top bar replaces them). The Guide replaces this page in 13.7.
//
// Pure and Node-safe: copy, the stat-table data (`weaponTables.ts`, derived
// from `effectiveStats`, the sim's one stat function, so the page can never
// disagree with the refit card) and the glyph data (`glyphs/equipmentGlyphs.ts`).
//
// KEYS RENDER AS KEYCAPS, NOT AS TEXT (Eric ruling 2026-08-19).

import { escapeHtml } from '../seo/escape.js';
import {
  HOWTO_FOOTER_LEAD,
  HOWTO_FOOTER_LINK,
  HOWTO_FOOTER_TAIL,
  HOWTO_SECTIONS,
  HOWTO_TITLE,
  type HowToEntry,
  type HowToSection,
} from './copy.js';
import { abilityTable, shipUpgradeTable, tierTable, type StatTable } from './weaponTables.js';
import { CLIENT_CONFIG } from '../config.js';
import { equipmentGlyphSvgMarkup } from '../glyphs/equipmentGlyphs.js';
import type { KeyBinding } from '../ui/pageMarkup.js';

/** An entry's derived table, or null (`'none'`: a one-off card has no table). */
function entryTable(entry: HowToEntry): StatTable | null {
  switch (entry.table) {
    case 'tier':
      return tierTable(entry.lineId);
    case 'shipUpgrade':
      return shipUpgradeTable(entry.lineId);
    case 'ability':
      return abilityTable(entry.lineId);
    case 'none':
      return null;
  }
}

/**
 * The glyph id an entry draws — its LINE id, the SAME id the refit card feeds
 * `equipmentGlyphSvg`. The one glyph lookup answers every card line since
 * cycle 162, so there is nothing to map.
 */
export function entryGlyphId(entry: HowToEntry): string | null {
  return entry.lineId;
}

const p = (text: string): string => `<p>${escapeHtml(text)}</p>`;

/** An entry's name with its glyph (phosphor via `currentColor`) before it. */
function entryName(entry: HowToEntry): string {
  const id = entryGlyphId(entry);
  const svg = id === null ? null : equipmentGlyphSvgMarkup(id, CLIENT_CONFIG.page.glyph);
  return `<h3 class="entry">${svg ?? ''}${escapeHtml(entry.name)}</h3>`;
}

/** The controls table: one row per binding, its keycaps then what they do. */
function keyTable(rows: readonly KeyBinding[]): string {
  const tr = (row: KeyBinding): string =>
    `<tr><td class="keys-caps">${row.keys.map((k) => `<kbd>${escapeHtml(k)}</kbd>`).join('')}</td>` +
    `<td>${escapeHtml(row.action)}</td></tr>`;
  return `<table class="keys"><tbody>${rows.map(tr).join('')}</tbody></table>`;
}

/** A stat table: a header row of column labels (skipped when every label is
 *  blank), then the row label and one value per column. */
function statTable(table: StatTable): string {
  const th = (text: string, scope: 'row' | 'col'): string =>
    text === '' ? '<th></th>' : `<th scope="${scope}">${escapeHtml(text)}</th>`;
  const head = table.columns.some((c) => c.length > 0)
    ? `<thead><tr><th></th>${table.columns.map((c) => th(c, 'col')).join('')}</tr></thead>`
    : '';
  const rows = table.rows
    .map((r) => `<tr>${th(r.label, 'row')}${r.values.map((v) => `<td>${escapeHtml(v)}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="table-wrap"><table class="stats">${head}<tbody>${rows}</tbody></table></div>`;
}

/** One entry → its name line, its description, then its stat table. */
function entryBlocks(entry: HowToEntry): string {
  const table = entryTable(entry);
  return entryName(entry) + p(entry.description) + (table === null ? '' : statTable(table));
}

/** One copy section → one block: prose, keycaps, entries, closing prose. */
function sectionBlock(section: HowToSection): string {
  const parts = [`<h2>${escapeHtml(section.heading)}</h2>`, ...(section.paragraphs ?? []).map(p)];
  if (section.keys !== undefined) parts.push(keyTable(section.keys));
  for (const entry of section.entries ?? []) parts.push(entryBlocks(entry));
  parts.push(...(section.tail ?? []).map(p));
  return `<section>${parts.join('')}</section>`;
}

/** The closing line, the one place this page links onward. */
function footerBlock(): string {
  const link = `<a href="${escapeHtml(CLIENT_CONFIG.consent.policyHref)}">${escapeHtml(HOWTO_FOOTER_LINK)}</a>`;
  return `<p>${escapeHtml(HOWTO_FOOTER_LEAD)}${link}${escapeHtml(HOWTO_FOOTER_TAIL)}</p>`;
}

/** The How-to-Play page's text column, as served: its H1, then every section. */
export function howToPlayMarkup(): string {
  return `<h1 class="h-page">${escapeHtml(HOWTO_TITLE)}</h1>${HOWTO_SECTIONS.map(sectionBlock).join('')}${footerBlock()}`;
}
