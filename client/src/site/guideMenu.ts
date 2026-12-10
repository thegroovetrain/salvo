// THE GUIDE DROPDOWN'S BEHAVIOR (Story 13.4, T2; main-menu.md). With scripting
// off the stylesheet opens it on hover and keyboard focus. Once this runs it
// owns the open state through `data-open="true" | "false"` on `#guide-menu`
// (the topics) and `#guide-ships` (the four ships beside "Ships"):
//   - hover or focus onto Guide opens it; the pointer leaving, focus leaving,
//     Esc or a pick closes it; `aria-expanded` on the toggle follows;
//   - on the toggle, Down / Enter / Space open it and focus the first topic
//     (Up: the last);
//   - in a list, Up / Down move and wrap; Right on "Ships" opens the ships and
//     focuses the first; Left in the ships goes back to "Ships"; Esc closes
//     everything and returns focus to the toggle.
// The menu items leave the Tab order (arrows move within the menu); a click on
// "Guide" itself is its link.

import { listen } from './listen.js';

export interface GuideEls {
  menu: HTMLElement;
  toggle: HTMLElement;
  topics: HTMLElement;
  ships: HTMLElement;
  shipsList: HTMLElement;
}

/** The dropdown's elements in the live document, or null if any is missing. */
export function guideEls(): GuideEls | null {
  const get = (id: string): HTMLElement | null => document.getElementById(id);
  const [menu, toggle, topics, ships, shipsList] = ['guide-menu', 'guide-toggle', 'guide-topics', 'guide-ships', 'guide-ships-list'].map(get);
  return menu && toggle && topics && ships && shipsList ? { menu, toggle, topics, ships, shipsList } : null;
}

/** A list's own items (not those of a list nested in it). */
function itemsOf(list: HTMLElement): HTMLElement[] {
  return [...list.children].map((li) => li.querySelector<HTMLElement>(':scope > [role="menuitem"]')).filter((a): a is HTMLElement => a !== null);
}

/** The item `step` places from `current` in `items`, wrapping. */
export function stepItem(items: readonly HTMLElement[], current: Element | null, step: number): HTMLElement | undefined {
  const at = items.indexOf(current as HTMLElement);
  if (items.length === 0) return undefined;
  const from = at === -1 ? (step > 0 ? -1 : 0) : at;
  return items[(from + step + items.length) % items.length];
}

const OPEN_KEYS = new Set(['ArrowDown', 'Enter', ' ', 'ArrowUp']);

/** The dropdown's parts and its two open states. */
interface Menu {
  els: GuideEls;
  topics: HTMLElement[];
  shipItems: HTMLElement[];
  shipsItem: HTMLElement | null;
  setOpen(open: boolean): void;
  setShips(open: boolean): void;
}

function makeMenu(els: GuideEls): Menu {
  const setShips = (open: boolean): void => {
    els.ships.dataset.open = String(open);
  };
  return {
    els,
    topics: itemsOf(els.topics),
    shipItems: itemsOf(els.shipsList),
    shipsItem: els.ships.querySelector<HTMLElement>(':scope > [role="menuitem"]'),
    setShips,
    setOpen(open: boolean): void {
      els.menu.dataset.open = String(open);
      els.toggle.setAttribute('aria-expanded', String(open));
      if (!open) setShips(false);
    },
  };
}

/** Down / Enter / Space (or Up) on the toggle: open, focus the first (last). */
function onToggleKey(m: Menu, ev: KeyboardEvent): void {
  if (!OPEN_KEYS.has(ev.key)) return;
  ev.preventDefault();
  m.setOpen(true);
  (ev.key === 'ArrowUp' ? m.topics[m.topics.length - 1] : m.topics[0])?.focus();
}

/** Up / Down within the list the focused item belongs to. */
function move(m: Menu, ev: KeyboardEvent, step: number): void {
  const inShips = m.shipItems.includes(ev.target as HTMLElement);
  const next = stepItem(inShips ? m.shipItems : m.topics, ev.target as Element, step);
  if (!inShips) m.setShips(false);
  next?.focus();
}

/** Right on "Ships" opens the ships; Left in the ships goes back. */
function sideways(m: Menu, ev: KeyboardEvent, right: boolean): void {
  if (right && ev.target === m.shipsItem) {
    m.setShips(true);
    m.shipItems[0]?.focus();
  } else if (!right && m.shipItems.includes(ev.target as HTMLElement)) {
    m.setShips(false);
    m.shipsItem?.focus();
  }
}

const ITEM_KEYS: Readonly<Record<string, (m: Menu, ev: KeyboardEvent) => void>> = {
  ArrowDown: (m, ev) => move(m, ev, 1),
  ArrowUp: (m, ev) => move(m, ev, -1),
  ArrowRight: (m, ev) => sideways(m, ev, true),
  ArrowLeft: (m, ev) => sideways(m, ev, false),
};

function onMenuKey(m: Menu, ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    if (m.els.menu.dataset.open !== 'true') return;
    m.setOpen(false);
    m.els.toggle.focus();
    return;
  }
  if (ev.target === m.els.toggle) return onToggleKey(m, ev);
  const act = ITEM_KEYS[ev.key];
  if (act === undefined || !(ev.target as Element).matches('[role="menuitem"]')) return;
  ev.preventDefault();
  act(m, ev);
}

/** Wire the dropdown. Returns its teardown. */
export function startGuideMenu(els: GuideEls): () => void {
  const m = makeMenu(els);
  const outside = (ev: Event): boolean => !els.menu.contains((ev as FocusEvent).relatedTarget as Node | null);
  const onPick = (ev: Event): void => {
    if ((ev.target as Element).closest('[role="menuitem"]') !== null) m.setOpen(false); // the link navigates
  };
  for (const a of [...m.topics, ...m.shipItems]) a.tabIndex = -1;
  m.setOpen(false);
  return listen([
    [els.menu, 'pointerenter', () => m.setOpen(true)],
    [els.menu, 'pointerleave', () => m.setOpen(false)],
    [els.ships, 'pointerenter', () => m.setShips(true)],
    [els.ships, 'pointerleave', () => m.setShips(false)],
    [els.menu, 'focusin', (ev) => outside(ev) && m.setOpen(true)],
    [els.menu, 'focusout', (ev) => outside(ev) && m.setOpen(false)],
    [els.menu, 'keydown', (ev) => onMenuKey(m, ev as KeyboardEvent)],
    [els.menu, 'click', onPick],
  ]);
}
