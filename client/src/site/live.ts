// THE SITE'S LIVE DATA (Story 13.4, T5; AC 6; spec R8): the bar's "{n} online"
// and the latest pushed `/liveness` payload the server tooltip draws from.
//
// The bar holds ONE live stream for the page's life (every page, amendment 29;
// pushed, never polled — amendment 37): `net/liveness.ts`'s
// `startLivenessStream`, with this tab's `?c=` presence id — the open stream is
// the visitor's presence in "online". A tab hidden for 5 minutes lets go of
// it, and it reopens as soon as the tab is visible again.

import type { LivenessPayload } from '@salvo/shared';
import { startLivenessStream, type LivenessStream } from '../net/liveness.js';
import { pickTagline } from '../ui/taglines.js';
import { API_ROW_NAME, FRONT } from './copy.js';
import { paintServerHealth, serverButton } from './serverHealth.js';
import type { StopPage } from './starters.js';

// THE ONE LATEST READ (review fix, amendment 36). Every pushed payload — and a
// dropped stream, as null — lands here. Each takes a ticket; a result whose
// ticket is older than the newest accepted one is dropped. Every accepted
// result goes to every listener at once — the icon's tint, the live count and,
// when open, the tooltip's rows — so they never disagree.
let issued = 0;
let accepted = 0;
let latest: LivenessPayload | null = null;
const listeners = new Set<(payload: LivenessPayload | null) => void>();
/** The Meta API's name from the newest accepted read that carried one — kept
 *  through a failed read for the rest of the page's life (amendment 36 (b)). */
let knownApiName: string | null = null;

/** A ticket for a read that is starting now. */
export function livenessTicket(): number {
  return ++issued;
}

/** Offer a read's result (null = the read failed). Accepted — remembered and
 *  sent to every listener — only when no newer read has been accepted. */
export function acceptLiveness(ticket: number, payload: LivenessPayload | null): boolean {
  if (ticket <= accepted) return false;
  accepted = ticket;
  latest = payload;
  if (payload?.apiName !== undefined) knownApiName = payload.apiName;
  for (const listener of [...listeners]) listener(payload);
  return true;
}

/** Hear every accepted result. Returns the unsubscribe. */
export function onLiveness(listener: (payload: LivenessPayload | null) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Remember an answer as the newest read (a failed read forgets the last one). */
export function rememberLiveness(payload: LivenessPayload | null): void {
  acceptLiveness(livenessTicket(), payload);
}

/** The server tooltip's API row name (amendment 36 (b)): a read's own
 *  `apiName`; when the read failed, the last name known this page-life; else
 *  the plain fallback. */
export function apiRowName(payload: LivenessPayload | null): string {
  if (payload !== null) return payload.apiName ?? API_ROW_NAME;
  return knownApiName ?? API_ROW_NAME;
}

/** Forget the known API name (a fresh page-life; tests). */
export function forgetApiName(): void {
  knownApiName = null;
}

/** The newest accepted payload; null before the first or after a failed read
 *  (the stream keeps it current: no age limit). */
export function latestLiveness(): LivenessPayload | null {
  return latest;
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

/** Opens the live stream: each pushed payload (null = the stream dropped). */
export type OpenLiveStream = (onLiveness: (payload: LivenessPayload | null) => void) => LivenessStream;

/** The top bar's "{n} online" (Eric 2026-12-10, amendment 29: in the bar's
 *  play block, so on every page): hold the live stream for as long as the page
 *  lives (the bar is never swapped) and write the count into `#live-count` ("—"
 *  until a count arrives and while the stream is down). Every accepted payload
 *  writes the count and tints the server icon (amendment 36), the tooltip open
 *  or not. `open` is injected in tests. */
export function startLiveCount(bar: HTMLElement, open: OpenLiveStream = (on) => startLivenessStream(on)): StopPage {
  const el = bar.querySelector<HTMLElement>('#live-count');
  const icon = serverButton(bar);
  const unlisten = onLiveness((payload) => {
    paintServerHealth(icon, payload);
    if (el !== null) el.textContent = onlineText(payload);
  });
  const stream = open((payload) => void acceptLiveness(livenessTicket(), payload));
  return () => {
    stream.stop();
    unlisten();
  };
}
