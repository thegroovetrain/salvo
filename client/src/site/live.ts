// THE SITE'S LIVE DATA (Story 13.4, T5; AC 6; spec R8): Front's "{n} online"
// and the latest `/liveness` answer the server tooltip may reuse.
//
// The bar polls (every page, amendment 29) exactly like today's game home: `net/liveness.ts`'s
// `startLivenessPoll` (same interval, timeout, strict parse and this tab's
// `?c=` presence id — Front is where a visitor stands before choosing to play,
// today's meaning of "online"). Like the home's poll it pays no attention to
// tab visibility.

import type { LivenessPayload } from '@salvo/shared';
import { fetchLiveness, startLivenessPoll, type LivenessPoll, type LivenessPollOpts } from '../net/liveness.js';
import { pickTagline } from '../ui/taglines.js';
import { FRONT } from './copy.js';
import { paintServerHealth, serverButton } from './serverHealth.js';
import type { StopPage } from './starters.js';

/** How old a remembered answer may be and still stand in for a fresh read. */
const FRESH_MS = 10_000;

// THE ONE LATEST READ (review fix, amendment 36). The bar's poll and the
// tooltip's own read both land here. Each read takes a ticket when it STARTS;
// a result whose ticket is older than the newest accepted one is dropped (a
// slow read must not paint over a newer one). Every accepted result goes to
// every listener at once — the icon's tint, the live count and, when open,
// the tooltip's rows — so they never disagree. Pings are not reads: they keep
// their own cycle.
let issued = 0;
let accepted = 0;
let latest: { payload: LivenessPayload; at: number } | null = null;
const listeners = new Set<(payload: LivenessPayload | null) => void>();

/** A ticket for a read that is starting now. */
export function livenessTicket(): number {
  return ++issued;
}

/** Offer a read's result (null = the read failed). Accepted — remembered and
 *  sent to every listener — only when no newer read has been accepted. */
export function acceptLiveness(ticket: number, payload: LivenessPayload | null, now = Date.now()): boolean {
  if (ticket <= accepted) return false;
  accepted = ticket;
  latest = payload === null ? null : { payload, at: now };
  for (const listener of [...listeners]) listener(payload);
  return true;
}

/** Hear every accepted result. Returns the unsubscribe. */
export function onLiveness(listener: (payload: LivenessPayload | null) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Remember an answer as the newest read (a failed read forgets the last one). */
export function rememberLiveness(payload: LivenessPayload | null, now = Date.now()): void {
  acceptLiveness(livenessTicket(), payload, now);
}

/** The last answer if it is still fresh, else null. */
export function freshLiveness(now = Date.now()): LivenessPayload | null {
  return latest !== null && now - latest.at <= FRESH_MS ? latest.payload : null;
}

/** The live count's text: the number, or the unknown mark. */
export function onlineText(payload: LivenessPayload | null): string {
  return payload === null ? FRONT.onlineUnknown : String(payload.playersOnline);
}

/** Front's starter: write a random tagline from the game's pool into its
 *  reserved line (Eric 2026-12-10, amendment 25). */
export function startFront(main: HTMLElement): StopPage {
  const tagline = main.querySelector<HTMLElement>('#front-tagline');
  if (tagline !== null) tagline.textContent = pickTagline();
  return () => {};
}

/** The top bar's "{n} online" (Eric 2026-12-10, amendment 29: in the bar
 *  between the wordmark and the setup button, so on every page): poll
 *  `/liveness` for as long as the page lives (the bar is never swapped) and
 *  write the count into `#live-count` ("—" until a count arrives and whenever a
 *  read fails). Every accepted read — this poll's or the tooltip's — writes
 *  the count and tints the server icon (amendment 36), the tooltip open or not. */
export function startLiveCount(bar: HTMLElement, pollOpts: LivenessPollOpts = {}): StopPage {
  const el = bar.querySelector<HTMLElement>('#live-count');
  const icon = serverButton(bar);
  const unlisten = onLiveness((payload) => {
    paintServerHealth(icon, payload);
    if (el !== null) el.textContent = onlineText(payload);
  });
  // The poll is self-chained (one read at a time), so the ticket taken as a
  // read starts is the one its answer is offered under.
  const cancel = new AbortController();
  const fetchOnce = pollOpts.fetchOnce ?? ((): Promise<LivenessPayload | null> => fetchLiveness(pollOpts.timeoutMs, cancel.signal, pollOpts.countMe ?? true));
  let ticket = 0;
  const poll: LivenessPoll = startLivenessPoll((payload) => void acceptLiveness(ticket, payload), {
    ...pollOpts,
    fetchOnce: () => {
      ticket = livenessTicket();
      return fetchOnce();
    },
  });
  return () => {
    poll.stop();
    cancel.abort();
    unlisten();
  };
}
