// THE SETTINGS WINDOW'S SHELL (Story 13.6; settings-window.md § Window and the
// Modal window component): the layer, the window, its header (title + X), the
// side tabs and one pane per tab, and the footer's two danger buttons. Built
// once per window; `index.ts` drives it.

import { ABANDON_DIALOG, CLOSE_LABEL, ROW_LABELS, WINDOW_TITLE } from './copy.js';
import { glyph, buildRow, type RowContext, type RowView } from './controls.js';
import { TAB_IDS, TAB_ROWS, tabLabel, type TabId } from './model.js';

/** Where the window opens: over a site page, or over a running match. */
export type Place = 'site' | 'match';

export interface WindowEls {
  layer: HTMLDivElement;
  win: HTMLElement;
  close: HTMLButtonElement;
  tabs: ReadonlyMap<TabId, HTMLButtonElement>;
  panes: ReadonlyMap<TabId, HTMLElement>;
  rows: readonly RowView[];
  reset: HTMLButtonElement;
  abandon: HTMLButtonElement;
  confirm: ConfirmEls;
}

/** Abandon match's confirm / deny dialog: a dim over the settings window
 *  holding one small box (epic-13 amendment 50). Hidden until asked. */
export interface ConfirmEls {
  dim: HTMLDivElement;
  box: HTMLElement;
  yes: HTMLButtonElement;
  no: HTMLButtonElement;
}

const CONFIRM_TITLE_ID = 'settings-abandon-question';

function buildConfirm(): ConfirmEls {
  const dim = document.createElement('div');
  dim.className = 'sw-confirm-dim';
  dim.hidden = true;
  const box = document.createElement('section');
  box.className = 'sw-confirm';
  box.id = 'settings-abandon-dialog';
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', CONFIRM_TITLE_ID);
  const q = document.createElement('h3');
  q.className = 'sw-confirm-q';
  q.id = CONFIRM_TITLE_ID;
  q.textContent = ABANDON_DIALOG.question;
  const row = document.createElement('div');
  row.className = 'sw-confirm-row';
  const no = button('sw-outline', 'settings-abandon-cancel');
  no.textContent = ABANDON_DIALOG.cancel;
  const yes = button('sw-danger', 'settings-abandon-confirm');
  yes.textContent = ABANDON_DIALOG.confirm;
  row.append(no, yes);
  box.append(q, row);
  dim.appendChild(box);
  return { dim, box, yes, no };
}

const CLOSE_PATH = 'M3 3l10 10M13 3L3 13';
const TITLE_ID = 'settings-header';

function button(cls: string, id: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.id = id;
  return b;
}

function head(): { head: HTMLElement; close: HTMLButtonElement } {
  const h = document.createElement('div');
  h.className = 'sw-head';
  const title = document.createElement('h2');
  title.className = 'sw-title';
  title.id = TITLE_ID;
  title.textContent = WINDOW_TITLE;
  const close = button('sw-close', 'settings-close');
  close.setAttribute('aria-label', CLOSE_LABEL);
  close.appendChild(glyph(CLOSE_PATH));
  h.append(title, close);
  return { head: h, close };
}

function tab(id: TabId): HTMLButtonElement {
  const t = button('sw-tab', `settings-tab-${id}`);
  t.setAttribute('role', 'tab');
  t.setAttribute('aria-controls', `settings-pane-${id}`);
  t.textContent = tabLabel(id);
  return t;
}

function pane(id: TabId, ctx: RowContext, rows: RowView[]): HTMLElement {
  const p = document.createElement('div');
  p.className = 'sw-pane';
  p.id = `settings-pane-${id}`;
  p.setAttribute('role', 'tabpanel');
  p.setAttribute('aria-labelledby', `settings-tab-${id}`);
  for (const m of TAB_ROWS[id]) {
    const r = buildRow(m, ctx);
    if (m.kind === 'keys') r.el.setAttribute('aria-label', ROW_LABELS.keys);
    rows.push(r);
    p.appendChild(r.el);
  }
  return p;
}

/** Build the whole window (not yet in the document). */
export function buildWindow(place: Place, ctx: RowContext): WindowEls {
  const layer = document.createElement('div');
  layer.className = 'sw-layer';
  layer.dataset.place = place;
  const win = document.createElement('div');
  win.className = 'sw-win';
  win.id = 'settings-window';
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-modal', 'true');
  win.setAttribute('aria-labelledby', TITLE_ID);
  const { head: h, close } = head();
  const body = document.createElement('div');
  body.className = 'sw-body';
  const list = document.createElement('div');
  list.className = 'sw-tabs';
  list.id = 'settings-tabs';
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-orientation', 'vertical');
  const tabs = new Map<TabId, HTMLButtonElement>();
  const panes = new Map<TabId, HTMLElement>();
  const rows: RowView[] = [];
  for (const id of TAB_IDS) {
    const t = tab(id);
    tabs.set(id, t);
    list.appendChild(t);
    panes.set(id, pane(id, ctx, rows));
  }
  body.append(list, ...panes.values());
  const foot = document.createElement('div');
  foot.className = 'sw-foot';
  const reset = button('sw-danger', 'settings-reset');
  const abandon = button('sw-danger', 'settings-abandon');
  foot.append(reset, abandon);
  win.append(h, body, foot);
  const confirm = buildConfirm();
  win.appendChild(confirm.dim); // over the window only (styles.ts CONFIRM)
  layer.appendChild(win);
  return { layer, win, close, tabs, panes, rows, reset, abandon, confirm };
}
