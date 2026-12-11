// THE MENU'S BEHAVIOR (main-menu.md; Eric 2026-12-10, amendment 25: a bare
// three-line icon left of the wordmark, its panel under it). With scripting
// off the stylesheet opens the panel and its levels on hover and keyboard
// focus, so every link stays reachable. Once this runs it owns the open state
// through `data-open="true" | "false"` on `#main-menu` (the panel),
// `#guide-menu` (the topics beside Guide) and `#guide-ships` (the four ships
// beside "Ships"); each opener's `aria-expanded` follows.
//
// The panel (agent defaults in the spec, not ruled):
//   - opens on a click of the menu button and closes on a second click, a
//     click outside, Esc, focus leaving it, or a pick (the page swaps under
//     the bar, which is never replaced);
//   - opened from the keyboard (Enter / Space / Down / Up on the button) it
//     focuses its first (Up: last) row.
// The levels:
//   - Guide opens its topics, and Ships its ships, on hover or keyboard focus;
//     focus leaving closes them at once, the pointer leaving after a grace
//     (`LEAVE_GRACE_MS`), so a straight move from the row to a lower item of
//     its level may cross the rows under it; the pointer coming back to the
//     row or its level within the grace keeps it open; a click on Guide is
//     its link; "Ships" is only a label (Story 13.7), a button a click leaves
//     open;
//   - in any list Up / Down move and wrap; Right on Guide / Ships opens its
//     level and focuses its first item; Left in a level closes it and goes
//     back to its row; Esc closes everything and returns focus to the button.
// The level items leave the Tab order (arrows move within them); the panel's
// three rows stay in it. The served markup carries no `aria-expanded` (with
// scripting off the stylesheet opens things and nothing would update it); this
// writes `false` at start and keeps it in step. A page swap (`SITE_SWAPPED`)
// closes everything.

import { listen, type Binding } from './listen.js';
import { SITE_SWAPPED } from './swap.js';

/** How long a level stays open after the pointer leaves its row and itself
 *  (the time to cross the rows between a row and a lower item of its level). */
export const LEAVE_GRACE_MS = 300;

export interface MenuEls {
  wrap: HTMLElement;
  button: HTMLElement;
  panel: HTMLElement;
  guide: HTMLElement;
  guideRow: HTMLElement;
  topics: HTMLElement;
  ships: HTMLElement;
  shipsRow: HTMLElement;
  shipsList: HTMLElement;
}

const IDS = {
  wrap: 'main-menu',
  button: 'menu-button',
  panel: 'main-menu-panel',
  guide: 'guide-menu',
  guideRow: 'guide-row',
  topics: 'guide-topics',
  ships: 'guide-ships',
  shipsRow: 'ships-row',
  shipsList: 'guide-ships-list',
} as const satisfies Record<keyof MenuEls, string>;

/** The menu's elements in the live document, or null if any is missing. */
export function menuEls(): MenuEls | null {
  const out: Partial<MenuEls> = {};
  for (const [k, id] of Object.entries(IDS) as [keyof MenuEls, string][]) {
    const el = document.getElementById(id);
    if (el === null) return null;
    out[k] = el;
  }
  return out as MenuEls;
}

/** The item `step` places from `current` in `items`, wrapping. */
export function stepItem(items: readonly HTMLElement[], current: Element | null, step: number): HTMLElement | undefined {
  const at = items.indexOf(current as HTMLElement);
  if (items.length === 0) return undefined;
  const from = at === -1 ? (step > 0 ? -1 : 0) : at;
  return items[(from + step + items.length) % items.length];
}

/** A list's own rows — its links, and the "Ships" label's button (Story
 *  13.7: a label that opens its level) — not those of a list nested in it. */
function linksOf(list: HTMLElement): HTMLElement[] {
  return [...list.children]
    .map((li) => li.querySelector<HTMLElement>(':scope > a, :scope > button'))
    .filter((a): a is HTMLElement => a !== null);
}

/** A level's open state: set at once, or closed after the pointer's grace
 *  (any set cancels a pending close). */
interface Level {
  set(open: boolean): void;
  closeSoon(): void;
  cancel(): void;
}

function makeLevel(li: HTMLElement, opener: HTMLElement, after: (open: boolean) => void): Level {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => {
    clearTimeout(timer);
    timer = undefined;
  };
  const set = (open: boolean): void => {
    cancel();
    li.dataset.open = String(open);
    opener.setAttribute('aria-expanded', String(open));
    after(open);
  };
  return {
    set,
    cancel,
    closeSoon(): void {
      cancel();
      timer = setTimeout(() => set(false), LEAVE_GRACE_MS);
    },
  };
}

/** The ships level is lifted out of the topics list's clip (`.pop-lift`,
 *  styles.ts), so it no longer moves when that list scrolls: shift it by the
 *  list's scroll so it stays level with the Ships row. */
function followTopicsScroll(els: MenuEls): void {
  const lift = els.ships.querySelector<HTMLElement>('.pop-lift');
  lift?.style.setProperty('--lift-y', `${-els.topics.scrollTop}px`);
}

/** The menu's parts and its three open states. */
interface Menu {
  els: MenuEls;
  rows: HTMLElement[];
  topics: HTMLElement[];
  shipItems: HTMLElement[];
  guideLevel: Level;
  shipsLevel: Level;
  isOpen(): boolean;
  setOpen(open: boolean): void;
  setGuide(open: boolean): void;
  setShips(open: boolean): void;
}

function makeMenu(els: MenuEls): Menu {
  const list = els.panel.querySelector<HTMLElement>(':scope > ul');
  const shipsLevel = makeLevel(els.ships, els.shipsRow, (open) => {
    if (open) followTopicsScroll(els);
  });
  const guideLevel = makeLevel(els.guide, els.guideRow, (open) => {
    if (!open) shipsLevel.set(false);
  });
  return {
    els,
    rows: list === null ? [] : linksOf(list),
    topics: linksOf(els.topics),
    shipItems: linksOf(els.shipsList),
    guideLevel,
    shipsLevel,
    isOpen: () => els.wrap.dataset.open === 'true',
    setShips: shipsLevel.set,
    setGuide: guideLevel.set,
    setOpen(open: boolean): void {
      els.wrap.dataset.open = String(open);
      els.button.setAttribute('aria-expanded', String(open));
      if (!open) guideLevel.set(false);
    },
  };
}

/** The list the focused item belongs to. */
function listOf(m: Menu, el: HTMLElement): HTMLElement[] | null {
  for (const items of [m.rows, m.topics, m.shipItems]) if (items.includes(el)) return items;
  return null;
}

/** Right on Guide / Ships opens its level and focuses its first item. */
function openLevel(m: Menu, el: HTMLElement): void {
  if (el === m.els.guideRow) {
    m.setGuide(true);
    m.topics[0]?.focus();
  } else if (el === m.els.shipsRow) {
    m.setShips(true);
    m.shipItems[0]?.focus();
  }
}

/** Left in a level closes it and goes back to the row that opened it. */
function closeLevel(m: Menu, el: HTMLElement): void {
  if (m.shipItems.includes(el)) {
    m.setShips(false);
    m.els.shipsRow.focus();
  } else if (m.topics.includes(el)) {
    m.setGuide(false);
    m.els.guideRow.focus();
  }
}

/** Down / Up on the button opens the panel and focuses its first / last row
 *  (Enter and Space arrive as a click). */
function onButtonKey(m: Menu, ev: KeyboardEvent): void {
  if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
  ev.preventDefault();
  m.setOpen(true);
  (ev.key === 'ArrowUp' ? m.rows[m.rows.length - 1] : m.rows[0])?.focus();
}

const ITEM_KEYS: Readonly<Record<string, (m: Menu, el: HTMLElement, items: HTMLElement[]) => void>> = {
  ArrowDown: (_m, el, items) => stepItem(items, el, 1)?.focus(),
  ArrowUp: (_m, el, items) => stepItem(items, el, -1)?.focus(),
  ArrowRight: (m, el) => openLevel(m, el),
  ArrowLeft: (m, el) => closeLevel(m, el),
};

function onMenuKey(m: Menu, ev: KeyboardEvent): void {
  const el = ev.target as HTMLElement;
  if (el === m.els.button) return onButtonKey(m, ev);
  const act = ITEM_KEYS[ev.key];
  const items = listOf(m, el);
  if (act === undefined || items === null) return;
  ev.preventDefault();
  act(m, el, items);
}

/** Esc anywhere while the panel is open closes it; focus inside it goes back
 *  to the button. */
function onDocKey(m: Menu, ev: KeyboardEvent): void {
  if (ev.key !== 'Escape' || !m.isOpen()) return;
  const inside = m.els.wrap.contains(document.activeElement);
  m.setOpen(false);
  if (inside) m.els.button.focus();
}

/** The button: a click toggles; opened from the keyboard (a click with no
 *  pointer, `detail` 0) the first row takes focus. */
function onButtonClick(m: Menu, ev: MouseEvent): void {
  const open = !m.isOpen();
  m.setOpen(open);
  if (open && ev.detail === 0) m.rows[0]?.focus();
}

/** Hover and focus open a level. Focus leaving closes it at once; the pointer
 *  leaving (the row and the level, which is inside the row's item) closes it
 *  after the grace, and coming back to either within it keeps it open. Focus
 *  moving within the level's own item (row → its items and back) is not a
 *  leave or an arrival. */
function levelBindings(li: HTMLElement, level: Level): Binding[] {
  const fromOutside = (ev: Event): boolean => !li.contains((ev as FocusEvent).relatedTarget as Node | null);
  return [
    [li, 'pointerenter', () => level.set(true)],
    [li, 'pointerleave', () => level.closeSoon()],
    [li, 'focusin', (ev) => fromOutside(ev) && level.set(true)],
    [li, 'focusout', (ev) => fromOutside(ev) && level.set(false)],
  ];
}

/** Focus leaving the menu closes it — but not a blur a press inside it caused
 *  (Safari does not focus a clicked link: a press on a row blurs to the body,
 *  and closing there would hide the row before its click). The press is over
 *  at the pointer's release. */
function focusLeaveBindings(m: Menu): Binding[] {
  const { wrap } = m.els;
  let pressInside = false;
  const press = (): void => {
    pressInside = true;
  };
  const release = (): void => {
    pressInside = false;
  };
  const leaves = (ev: Event): boolean => !wrap.contains((ev as FocusEvent).relatedTarget as Node | null);
  return [
    [wrap, 'pointerdown', press],
    [document, 'pointerup', release],
    [document, 'pointercancel', release],
    [wrap, 'focusout', (ev) => !pressInside && leaves(ev) && m.setOpen(false)],
  ];
}

/** A pick closes the menu (the link navigates). Focus on the picked row goes
 *  to the button first, never left inside the hidden panel (the swap then
 *  moves it to the new page's heading). */
function onPick(m: Menu, ev: Event): void {
  if ((ev.target as Element).closest('a[href]') === null) return;
  if (m.els.wrap.contains(document.activeElement)) m.els.button.focus();
  m.setOpen(false);
}

/** Wire the menu. Returns its teardown. */
export function startMenu(els: MenuEls): () => void {
  const m = makeMenu(els);
  const onOutside = (ev: Event): void => {
    if (m.isOpen() && !els.wrap.contains(ev.target as Node | null)) m.setOpen(false);
  };
  for (const a of [...m.topics, ...m.shipItems]) a.tabIndex = -1;
  m.setOpen(false);
  const off = listen([
    // A press on the button never moves focus (browsers that do not focus a
    // clicked button would otherwise read it as focus leaving the menu, and
    // the click would reopen what the leave just closed).
    [els.button, 'mousedown', (ev) => ev.preventDefault()],
    [els.button, 'click', (ev) => onButtonClick(m, ev as MouseEvent)],
    [els.panel, 'click', (ev) => onPick(m, ev)],
    [els.wrap, 'keydown', (ev) => onMenuKey(m, ev as KeyboardEvent)],
    ...focusLeaveBindings(m),
    [document, 'pointerdown', onOutside],
    [document, 'keydown', (ev) => onDocKey(m, ev as KeyboardEvent)],
    [document, SITE_SWAPPED, () => m.setOpen(false)],
    [els.topics, 'scroll', () => followTopicsScroll(els)],
    ...levelBindings(els.guide, m.guideLevel),
    ...levelBindings(els.ships, m.shipsLevel),
  ]);
  return () => {
    off();
    m.guideLevel.cancel();
    m.shipsLevel.cancel();
  };
}

/** Front's see-through bar turns solid once the page is scrolled off its top
 *  (1.1-front.md § Page States, "Scrolled"): `data-scrolled` on the bar. The
 *  rule only paints on Front; the bar is never swapped, so this runs once, and
 *  reads the position again when a swap commits (its scroll restored or reset).
 *  Returns its teardown. */
export function startBarScroll(bar: HTMLElement): () => void {
  const update = (): void => {
    bar.toggleAttribute('data-scrolled', window.scrollY > 0);
  };
  update();
  window.addEventListener('scroll', update, { passive: true });
  document.addEventListener(SITE_SWAPPED, update);
  return () => {
    window.removeEventListener('scroll', update);
    document.removeEventListener(SITE_SWAPPED, update);
  };
}
