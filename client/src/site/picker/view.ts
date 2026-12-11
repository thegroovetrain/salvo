// THE SHIP PICKER'S WINDOW (Story 13.5; 1.1-front.md § Ship picker, OBJECT ID
// `front-ship-picker`). Builds the DOM and repaints the picked ship's panel;
// behavior (picks, keys, focus, saving) is index.ts's.
//
// Layout, locked (Eric 2026-12-06): the title and X; Name · Special · Horn as
// three equal control boxes along the top; the four ships as a list on the
// left; the picked ship on the right (name, hull, five-point shape, stat
// table); Cancel + Confirm at the bottom right. Every fixed box carries its
// size inline (`SIZES`), so no ship, name or pick can resize anything.
//
// Hooks for smokes: the 1.1 OBJECT IDs as element ids; `data-class` on each
// ship row and on the detail panel; `data-stat` / `data-turrets` /
// `data-damage` on the table's value cells.

import { faChevronDown, faVolumeHigh, faXmark } from '@fortawesome/free-solid-svg-icons';
import {
  HORN_IDS,
  NAME_MAX,
  SHIFT_IDS,
  SHIP_CLASS_IDS,
  type HornId,
  type ShiftId,
  type ShipClassId,
} from '@salvo/shared';
import { gamePxPerU, hullBox, hullSvg, panelPxPerU, shapeSvg } from './art.js';
import { maxTurretGroups, shipName, shipSheet, type ShipSheet } from './sheet.js';
import { SIZES, WINDOW_HEIGHT } from './styles.js';

/** Draft words (1.1-front.md: "Words in the window are drafts"). */
const WORDS = {
  title: 'Your ship',
  name: 'Name',
  special: 'Special',
  horn: 'Horn',
  close: 'Close',
  cancel: 'Cancel',
  confirm: 'Confirm',
  turrets: 'Turrets',
  damage: 'Damage',
  ship: 'Ship',
} as const;

/** The Special names (the game's ship select names, in the site's case). */
const SPECIAL_NAMES: Readonly<Record<ShiftId, string>> = {
  boost: 'Speed Boost',
  instantReload: 'Instant Reload',
  hunker: 'Hunker',
};

/** The horn names (audio/horns.ts `HORN_NAMES`, repeated so the window does
 *  not need the audio chunk to draw). */
const HORN_NAMES: Readonly<Record<HornId, string>> = {
  standard: 'Foghorn',
  whistle: 'Whistle',
  bell: 'Bell',
  trombone: 'Sad Trombone',
};

export interface PickerEls {
  root: HTMLElement;
  win: HTMLElement;
  name: HTMLInputElement;
  count: HTMLElement;
  list: HTMLElement;
  rows: Map<ShipClassId, HTMLButtonElement>;
  special: HTMLSelectElement;
  horn: HTMLSelectElement;
  data: HTMLElement;
  close: HTMLButtonElement;
  cancel: HTMLButtonElement;
  confirm: HTMLButtonElement;
  /** The list rows' scale: the game's default camera scale when the window
   *  opened (`gamePxPerU`). */
  pxPerU: number;
}

interface IconDef {
  icon: readonly [number, number, unknown, unknown, string | readonly string[]];
}

/** A Font Awesome definition as an inline decorative `<svg>`, `px` tall. */
function icon(def: IconDef, px: number): string {
  const [w, h, , , path] = def.icon;
  const d = typeof path === 'string' ? [path] : path;
  return (
    `<svg viewBox="0 0 ${w} ${h}" width="${Math.round((px * w) / h)}" height="${px}" fill="currentColor" ` +
    `aria-hidden="true" focusable="false">${d.map((p) => `<path d="${p}"></path>`).join('')}</svg>`
  );
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Fix a box's size inline. */
function sized<T extends HTMLElement>(e: T, w: number | string | null, h: number | string | null): T {
  if (w !== null) e.style.width = typeof w === 'number' ? `${w}px` : w;
  if (h !== null) e.style.height = typeof h === 'number' ? `${h}px` : h;
  return e;
}

function button(cls: string, id: string, text: string): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  b.id = id;
  return b;
}

function head(): { head: HTMLElement; close: HTMLButtonElement } {
  const row = el('div', 'pk-head');
  const title = el('h2', 'pk-title', WORDS.title);
  title.id = 'front-ship-picker-title';
  const close = sized(button('pk-close', 'front-ship-picker-close', ''), SIZES.closeSize, SIZES.closeSize);
  close.setAttribute('aria-label', WORDS.close);
  close.innerHTML = icon(faXmark, 14);
  row.append(title, close);
  return { head: row, close };
}

function field(label: string, box: HTMLElement, forId: string): HTMLElement {
  const wrap = el('div', 'pk-field');
  const lab = el('label', 'pk-label', label);
  lab.htmlFor = forId;
  wrap.append(lab, box);
  return wrap;
}

function nameBox(): { box: HTMLElement; input: HTMLInputElement; count: HTMLElement } {
  const box = sized(el('div', 'pk-box'), SIZES.controlW, SIZES.controlH);
  const input = el('input', 'pk-name');
  input.type = 'text';
  input.id = 'front-ship-picker-name';
  input.maxLength = NAME_MAX;
  input.autocomplete = 'off';
  input.spellcheck = false;
  const count = el('span', 'pk-count');
  count.id = 'front-ship-picker-name-count';
  count.setAttribute('aria-live', 'polite');
  box.append(input, count);
  return { box, input, count };
}

function dropdown<T extends string>(id: string, ids: readonly T[], names: Readonly<Record<T, string>>, speaker: boolean) {
  const box = sized(el('div', 'pk-box pk-drop'), SIZES.controlW, SIZES.controlH);
  const select = el('select', 'pk-select');
  select.id = id;
  for (const v of ids) {
    const o = el('option', '', names[v]);
    o.value = v;
    select.appendChild(o);
  }
  box.appendChild(select);
  if (speaker) {
    box.dataset.icon = 'speaker';
    box.insertAdjacentHTML('beforeend', `<span class="pk-icon pk-spk">${icon(faVolumeHigh, 18)}</span>`);
  }
  box.insertAdjacentHTML('beforeend', `<span class="pk-icon pk-chev">${icon(faChevronDown, 12)}</span>`);
  return { box, select };
}

function shipRow(id: ShipClassId, pxPerU: number): HTMLButtonElement {
  const box = hullBox(pxPerU);
  const row = sized(button('pk-row', `front-ship-picker-ship-${id}`, ''), null, Math.max(SIZES.rowH, box.h));
  row.setAttribute('role', 'option');
  row.dataset.class = id;
  row.style.gridTemplateColumns = `${box.w}px minmax(0,1fr)`;
  row.innerHTML =
    `<span class="pk-plan" style="width:${box.w}px;height:${box.h}px">${hullSvg(id, pxPerU)}</span>` +
    `<span>${shipName(id)}</span>`;
  return row;
}

function foot(): { foot: HTMLElement; cancel: HTMLButtonElement; confirm: HTMLButtonElement } {
  const row = el('div', 'pk-foot');
  const cancel = sized(button('pk-btn pk-cancel', 'front-ship-picker-cancel', WORDS.cancel), SIZES.buttonW, SIZES.buttonH);
  const confirm = sized(button('pk-btn pk-confirm', 'front-ship-picker-confirm', WORDS.confirm), SIZES.buttonW, SIZES.buttonH);
  row.append(cancel, confirm);
  return { foot: row, cancel, confirm };
}

/** Build the window (the dim layer holding it), not yet in the document. */
export function buildPicker(): PickerEls {
  const pxPerU = gamePxPerU(window.innerWidth, window.innerHeight);
  const root = el('div', 'pk-dim');
  root.id = 'front-ship-picker-dim';
  const win = sized(el('div', 'pk-win'), SIZES.windowW, WINDOW_HEIGHT);
  win.id = 'front-ship-picker';
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-modal', 'true');
  win.setAttribute('aria-labelledby', 'front-ship-picker-title');
  const h = head();
  const nm = nameBox();
  const sp = dropdown('front-ship-picker-special', SHIFT_IDS, SPECIAL_NAMES, false);
  const hn = dropdown('front-ship-picker-horn', HORN_IDS, HORN_NAMES, true);
  const fields = el('div', 'pk-fields');
  fields.append(
    field(WORDS.name, nm.box, nm.input.id),
    field(WORDS.special, sp.box, sp.select.id),
    field(WORDS.horn, hn.box, hn.select.id),
  );
  const list = el('div', 'pk-list');
  list.id = 'front-ship-picker-ship';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', WORDS.ship);
  const rows = new Map(SHIP_CLASS_IDS.map((id) => [id, shipRow(id, pxPerU)] as const));
  list.append(...rows.values());
  const data = el('div', 'pk-data');
  data.id = 'front-ship-picker-detail';
  const main = el('div', 'pk-main');
  main.append(list, data);
  const f = foot();
  win.append(h.head, fields, main, f.foot);
  root.appendChild(win);
  return { root, win, name: nm.input, count: nm.count, list, rows, special: sp.select, horn: hn.select, data, close: h.close, cancel: f.cancel, confirm: f.confirm, pxPerU };
}

function cellRow(label: string, value: string, attr: string): string {
  return `<tr style="height:${SIZES.tableRowH}px"><th scope="row">${label}</th><td ${attr}>${value}</td></tr>`;
}

/** The stat table: five stats, Turrets (one row per placement group, padded
 *  to the most groups any ship has, so the table never changes size), Damage. */
function tableHtml(s: ShipSheet): string {
  const stats = s.stats.map((r) => cellRow(r.label, String(r.value), `data-stat="${r.id}"`)).join('');
  const groups = s.turrets.map((g) => cellRow(g.label, g.counts, `data-turrets="${g.facing}"`)).join('');
  const spare = cellRow('', '', 'data-spare').repeat(maxTurretGroups() - s.turrets.length);
  const head = `<tr class="pk-group-head" style="height:${SIZES.tableRowH}px"><th colspan="2" scope="rowgroup">${WORDS.turrets}</th></tr>`;
  const damage = cellRow(WORDS.damage, `${s.damagePct}%/shell`, 'data-damage');
  return (
    `<table class="pk-table" style="width:${SIZES.tableW}px"><tbody>${stats}${head}${groups}${spare}${damage}</tbody></table>`
  );
}

/** Repaint the detail panel and the list for ship `id`. */
export function paintShip(els: PickerEls, id: ShipClassId): void {
  for (const [cls, row] of els.rows) {
    const on = cls === id;
    row.setAttribute('aria-selected', String(on));
    row.tabIndex = on ? 0 : -1;
  }
  const s = shipSheet(id);
  els.data.dataset.class = id;
  els.data.innerHTML =
    `<h3 class="pk-ship-name">${s.name}</h3>` +
    `<div class="pk-big" style="width:${SIZES.hullW}px;height:${SIZES.hullH}px">` +
    `${hullSvg(id, panelPxPerU(SIZES.hullW, SIZES.hullH))}</div>` +
    `<div class="pk-stats">${shapeSvg(s.name, s.stats)}${tableHtml(s)}</div>`;
}

/** Repaint the callsign counter ("4/14"), in code points like `sanitizeName`. */
export function paintCount(els: PickerEls): void {
  els.count.textContent = `${[...els.name.value].length}/${NAME_MAX}`;
}
