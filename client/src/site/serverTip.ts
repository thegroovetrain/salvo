// THE SERVER TOOLTIP (Story 13.4, T5; AC 6; server-status.md; spec R5). The
// served markup is the icon and an empty tooltip (CSS shows it on hover and
// focus with scripting off). This adds:
//   - open while hovered or focused, or pinned by a click (Enter / Space): a
//     click pins it, a click on a pinned tip closes it; Esc closes it (focus
//     stays); a click outside unpins; `aria-expanded` / `aria-controls`;
//   - while open, one row per game server from `/liveness` (Front's last answer
//     when it is under ten seconds old, else one read that claims no presence:
//     only Front counts a viewer, spec R8): name · status · ping;
//   - the ping: the round trip of the server's public `/health`, median of
//     three, "—" when any try fails or takes over two seconds; re-measured
//     every five seconds while open, never while closed.
// The tooltip has a fixed width and the ping column a reserved one, so nothing
// resizes as pings arrive.

import type { LivenessPayload, LivenessServer } from '@salvo/shared';
import { fetchLiveness } from '../net/liveness.js';
import { PING_UNKNOWN, SERVER_STATUS, SERVER_UNREADABLE } from './copy.js';
import { freshLiveness } from './live.js';
import { listen } from './listen.js';

const PING_TRIES = 3;
const PING_LIMIT_MS = 2000;
const PING_EVERY_MS = 5000;

/** The game server's public health URL, by the page's own scheme (an https
 *  page can only fetch https). */
export function healthUrl(address: string): string {
  const secure = typeof location !== 'undefined' && location.protocol === 'https:';
  return `${secure ? 'https' : 'http'}://${address.replace(/\/+$/, '')}/health`;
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

/** The median of three round trips, rounded; null when any try fails. */
export async function measurePing(address: string, deps: PingDeps, cancel: AbortSignal): Promise<number | null> {
  const samples: number[] = [];
  for (let i = 0; i < PING_TRIES; i++) {
    const ms = await pingOnce(healthUrl(address), deps, cancel);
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

function serverRow(s: LivenessServer): HTMLElement {
  const row = document.createElement('div');
  row.className = 'tip-row';
  const status = span('tip-status');
  status.dataset.status = s.status;
  status.append(span('tip-dot'), document.createTextNode(SERVER_STATUS[s.status]));
  row.append(span('tip-name', s.name), status, span('tip-ping', PING_UNKNOWN));
  return row;
}

/** Fill the rows: one per server, or the one "cannot be read" row. Returns
 *  each server's ping cell with its address. */
export function renderServerRows(rows: HTMLElement, payload: LivenessPayload | null): { cell: HTMLElement; address: string }[] {
  const servers = payload?.servers ?? [];
  if (servers.length === 0) {
    const row = document.createElement('div');
    row.className = 'tip-row tip-unreadable';
    row.append(span('tip-name', SERVER_UNREADABLE));
    rows.replaceChildren(row);
    return [];
  }
  const els = servers.map(serverRow);
  rows.replaceChildren(...els);
  return els.map((row, i) => ({ cell: row.querySelector<HTMLElement>('.tip-ping') as HTMLElement, address: servers[i].address }));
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

/** Wire the tooltip. Returns its teardown. */
export function startServerTip(els: ServerTipEls, deps: ServerTipDeps = {}): () => void {
  const read = deps.readLiveness ?? ((c: AbortSignal) => fetchLiveness(undefined, c, false));
  const ping: PingDeps = deps.ping ?? { fetchImpl: (...a) => fetch(...a), now: () => performance.now() };
  let open = false;
  let session: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const pingRound = async (cells: { cell: HTMLElement; address: string }[], signal: AbortSignal): Promise<void> => {
    await Promise.all(
      cells.map(async ({ cell, address }) => {
        const ms = await measurePing(address, ping, signal);
        if (!signal.aborted) cell.textContent = pingText(ms);
      }),
    );
    if (!signal.aborted) timer = setTimeout(() => void pingRound(cells, signal), PING_EVERY_MS);
  };

  const fill = async (signal: AbortSignal): Promise<void> => {
    const payload = freshLiveness() ?? (await read(signal));
    if (signal.aborted) return;
    const cells = renderServerRows(els.rows, payload);
    if (cells.length > 0) await pingRound(cells, signal);
  };

  const setOpen = (next: boolean): void => {
    if (next === open) return;
    open = next;
    els.slot.dataset.open = String(next);
    els.button.setAttribute('aria-expanded', String(next));
    session?.abort();
    if (timer !== null) clearTimeout(timer);
    timer = null;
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
  };
}
