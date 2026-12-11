// THE SERVER TOOLTIP (Story 13.4, T5; AC 6; server-status.md; spec R5). The
// served markup is the icon and an empty tooltip (CSS shows it on hover and
// focus with scripting off). This adds:
//   - open while hovered or focused, or pinned by a click (Enter / Space): a
//     click pins it, a click on a pinned tip closes it; Esc closes it (focus
//     stays); a click outside unpins; `aria-expanded` / `aria-controls`;
//   - while open, the API row (the Meta API itself, amendment 36: Online when
//     the `/liveness` answer it shows was read, Down when the read failed),
//     then one row per game server from `/liveness` (the bar's last answer
//     when it is under ten seconds old, else one read that claims no presence:
//     only Front counts a viewer, spec R8): name · status · ping;
//   - the ping: the round trip of the server's public `/health` (the Meta
//     API's own `/health` for the API row), median of three, "—" when any try
//     fails or takes over two seconds; re-measured every five seconds while
//     open, never while closed.
//   - every read goes through the one latest read (live.ts): the bar's poll
//     and this tooltip's own read, newest wins; each accepted read re-draws
//     the open rows and tints the icon (serverHealth.ts) together, so they
//     never disagree. A re-draw keeps each row's last ping; pings keep their
//     own five-second cycle.
// The tooltip has a fixed width and the ping column a reserved one, so nothing
// resizes as pings arrive.

import type { LivenessPayload, LivenessServer } from '@salvo/shared';
import { fetchLiveness } from '../net/liveness.js';
import { metaUrl } from '../net/meta.js';
import { API_ROW_NAME, PING_UNKNOWN, SERVER_STATUS, SERVER_UNREADABLE } from './copy.js';
import { acceptLiveness, freshLiveness, livenessTicket, onLiveness } from './live.js';
import { listen } from './listen.js';
import { paintServerHealth } from './serverHealth.js';

const PING_TRIES = 3;
const PING_LIMIT_MS = 2000;
const PING_EVERY_MS = 5000;

/** The game server's public health URL, by the page's own scheme (an https
 *  page can only fetch https). */
export function healthUrl(address: string): string {
  const secure = typeof location !== 'undefined' && location.protocol === 'https:';
  return `${secure ? 'https' : 'http'}://${address.replace(/\/+$/, '')}/health`;
}

/** The Meta API's health URL, or null when the build names no Meta API. */
function metaHealthUrl(): string | null {
  try {
    return `${metaUrl()}/health`;
  } catch {
    return null;
  }
}

export interface PingDeps {
  fetchImpl: typeof fetch;
  now: () => number;
}

/** One round trip in ms, or null (failed, refused, or over the limit). */
async function pingOnce(url: string, deps: PingDeps, cancel: AbortSignal): Promise<number | null> {
  const ctrl = new AbortController();
  const abort = (): void => ctrl.abort();
  cancel.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, PING_LIMIT_MS);
  try {
    const t0 = deps.now();
    const res = await deps.fetchImpl(url, { cache: 'no-store', mode: 'cors', signal: ctrl.signal });
    const ms = deps.now() - t0;
    return res.ok && ms <= PING_LIMIT_MS ? ms : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    cancel.removeEventListener('abort', abort);
  }
}

/** The median of three round trips to a health URL, rounded; null when any
 *  try fails (or there is no URL to time). */
export async function measurePing(url: string | null, deps: PingDeps, cancel: AbortSignal): Promise<number | null> {
  if (url === null) return null;
  const samples: number[] = [];
  for (let i = 0; i < PING_TRIES; i++) {
    const ms = await pingOnce(url, deps, cancel);
    if (ms === null) return null;
    samples.push(ms);
  }
  samples.sort((a, b) => a - b);
  return Math.round(samples[Math.floor(PING_TRIES / 2)]);
}

/** The ping column's text. */
export function pingText(ms: number | null): string {
  return ms === null ? PING_UNKNOWN : `${ms} ms`;
}

function span(cls: string, text = ''): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = cls;
  el.textContent = text;
  return el;
}

/** A ping cell and the health URL it times (null = nothing to time: "—"). */
export interface PingCell {
  cell: HTMLElement;
  url: string | null;
}

function statusRow(name: string, status: LivenessServer['status'], url: string | null): { row: HTMLElement; ping: PingCell } {
  const row = document.createElement('div');
  row.className = 'tip-row';
  const state = span('tip-status');
  state.dataset.status = status;
  state.append(span('tip-dot'), document.createTextNode(SERVER_STATUS[status]));
  const cell = span('tip-ping', PING_UNKNOWN);
  row.append(span('tip-name', name), state, cell);
  return { row, ping: { cell, url } };
}

/** Fill the rows: the API row first (Online when `payload` was read, Down when
 *  the read failed), then one per game server, or the one "cannot be read"
 *  row when none is listed. Returns each row's ping cell with what it times. */
export function renderServerRows(rows: HTMLElement, payload: LivenessPayload | null, apiHealth: string | null): PingCell[] {
  const api = statusRow(API_ROW_NAME, payload === null ? 'down' : 'online', apiHealth);
  const servers = payload?.servers ?? [];
  if (servers.length === 0) {
    const row = document.createElement('div');
    row.className = 'tip-row tip-unreadable';
    row.append(span('tip-name', SERVER_UNREADABLE));
    rows.replaceChildren(api.row, row);
    return [api.ping];
  }
  const els = servers.map((s) => statusRow(s.name, s.status, healthUrl(s.address)));
  rows.replaceChildren(api.row, ...els.map((e) => e.row));
  return [api.ping, ...els.map((e) => e.ping)];
}

export interface ServerTipEls {
  slot: HTMLElement;
  button: HTMLElement;
  tip: HTMLElement;
  rows: HTMLElement;
}

export interface ServerTipDeps {
  /** One read of `/liveness`. Injected in tests. */
  readLiveness?: (cancel: AbortSignal) => Promise<LivenessPayload | null>;
  ping?: PingDeps;
  /** The Meta API's health URL (the API row's ping); null = "—". Defaults to
   *  the build's Meta API. */
  apiHealth?: string | null;
}

/** The tooltip's elements in the live document, or null if any is missing. */
export function serverTipEls(): ServerTipEls | null {
  const get = (id: string): HTMLElement | null => document.getElementById(id);
  const [slot, button, tip, rows] = [get('server-slot'), get('server-button'), get('server-tip'), get('server-rows')];
  return slot && button && tip && rows ? { slot, button, tip, rows } : null;
}

/**
 * What opens and closes the tooltip. Two sources: transient (the pointer over
 * it, or focus within it) and pinned (a click — Enter / Space on the button
 * are clicks). Visible = pinned || transient, unless dismissed (a click that
 * unpins, or Esc, which leaves focus where it is); a dismissal lasts until the
 * pointer and focus have both left. A click outside unpins. Returns the
 * unbinding.
 */
function listenOpenSources(els: ServerTipEls, setOpen: (open: boolean) => void): () => void {
  const view = { hover: false, focus: false, pinned: false, dismissed: false };
  let shown = false;
  const set = (patch: Partial<typeof view>): void => {
    Object.assign(view, patch);
    const transient = view.hover || view.focus;
    if (!transient) view.dismissed = false;
    shown = !view.dismissed && (view.pinned || transient);
    setOpen(shown);
  };
  const onClick = (): void => set(view.pinned ? { pinned: false, dismissed: true } : { pinned: true, dismissed: false });
  const onFocusOut = (ev: Event): void => {
    if (!els.slot.contains((ev as FocusEvent).relatedTarget as Node | null)) set({ focus: false });
  };
  const onOutside = (ev: Event): void => {
    if (view.pinned && !els.slot.contains(ev.target as Node | null)) set({ pinned: false });
  };
  const onKey = (ev: Event): void => {
    if ((ev as KeyboardEvent).key === 'Escape' && shown) set({ pinned: false, dismissed: true });
  };
  return listen([
    [els.slot, 'pointerenter', () => set({ hover: true })],
    [els.slot, 'pointerleave', () => set({ hover: false })],
    [els.slot, 'focusin', () => set({ focus: true })],
    [els.slot, 'focusout', onFocusOut],
    [els.button, 'click', onClick],
    [document, 'pointerdown', onOutside],
    [document, 'keydown', onKey],
  ]);
}

/** The rows on screen and their pings: `render` draws an accepted read
 *  keeping each row's last ping; `round` pings every row's health URL, then
 *  again every five seconds until the signal aborts; `stop` clears the timer
 *  and forgets the pings (a new opening starts from "—"). */
interface TipRows {
  render(payload: LivenessPayload | null): void;
  round(signal: AbortSignal): Promise<void>;
  stop(): void;
}

function tipRows(els: ServerTipEls, ping: PingDeps, apiHealth: string | null): TipRows {
  let cells: PingCell[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const pings = new Map<string, number | null>();
  const paintPing = (url: string): void => {
    for (const c of cells) if (c.url === url) c.cell.textContent = pingText(pings.get(url) ?? null);
  };
  const round = async (signal: AbortSignal): Promise<void> => {
    const urls = [...new Set(cells.map((c) => c.url).filter((u): u is string => u !== null))];
    await Promise.all(
      urls.map(async (url) => {
        const ms = await measurePing(url, ping, signal);
        if (signal.aborted) return;
        pings.set(url, ms);
        paintPing(url);
      }),
    );
    if (!signal.aborted) timer = setTimeout(() => void round(signal), PING_EVERY_MS);
  };
  return {
    render(payload) {
      paintServerHealth(els.button, payload);
      cells = renderServerRows(els.rows, payload, apiHealth);
      for (const url of pings.keys()) paintPing(url);
    },
    round,
    stop() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pings.clear();
    },
  };
}

/** Wire the tooltip. Returns its teardown. */
export function startServerTip(els: ServerTipEls, deps: ServerTipDeps = {}): () => void {
  const read = deps.readLiveness ?? ((c: AbortSignal) => fetchLiveness(undefined, c, false));
  const ping: PingDeps = deps.ping ?? { fetchImpl: (...a) => fetch(...a), now: () => performance.now() };
  const rows = tipRows(els, ping, deps.apiHealth !== undefined ? deps.apiHealth : metaHealthUrl());
  let open = false;
  let session: AbortController | null = null;

  /** On opening: draw the fresh read, else read once through the one latest
   *  read (live.ts) — a newer read that lands first wins, and draws itself. */
  const fill = async (signal: AbortSignal): Promise<void> => {
    const fresh = freshLiveness();
    if (fresh !== null) {
      rows.render(fresh);
    } else {
      const ticket = livenessTicket();
      const payload = await read(signal);
      if (signal.aborted) return;
      acceptLiveness(ticket, payload);
    }
    await rows.round(signal);
  };

  const unhear = onLiveness((payload) => {
    if (open) rows.render(payload);
  });

  const setOpen = (next: boolean): void => {
    if (next === open) return;
    open = next;
    els.slot.dataset.open = String(next);
    els.button.setAttribute('aria-expanded', String(next));
    session?.abort();
    rows.stop();
    session = next ? new AbortController() : null;
    if (session !== null) void fill(session.signal);
  };

  els.button.setAttribute('aria-controls', els.tip.id);
  els.button.setAttribute('aria-expanded', 'false');
  els.slot.dataset.open = 'false';
  const unlisten = listenOpenSources(els, setOpen);
  return () => {
    setOpen(false);
    unlisten();
    unhear();
  };
}
