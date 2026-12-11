// THE SITE'S LIVE DATA (Story 13.4, T5; AC 6; spec R8): Front's "{n} online"
// and the latest `/liveness` answer the server tooltip may reuse.
//
// The bar polls (every page, amendment 29) exactly like today's game home: `net/liveness.ts`'s
// `startLivenessPoll` (same interval, timeout, strict parse and this tab's
// `?c=` presence id — Front is where a visitor stands before choosing to play,
// today's meaning of "online"). Like the home's poll it pays no attention to
// tab visibility.

import type { LivenessPayload } from '@salvo/shared';
import { startLivenessPoll, type LivenessPoll, type LivenessPollOpts } from '../net/liveness.js';
import { pickTagline } from '../ui/taglines.js';
import { FRONT } from './copy.js';
import { paintServerHealth, serverButton } from './serverHealth.js';
import type { StopPage } from './starters.js';

/** How old a remembered answer may be and still stand in for a fresh read. */
const FRESH_MS = 10_000;

let latest: { payload: LivenessPayload; at: number } | null = null;

/** Remember an answer (a failed read forgets the last one). */
export function rememberLiveness(payload: LivenessPayload | null, now = Date.now()): void {
  latest = payload === null ? null : { payload, at: now };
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
 *  read fails). The same read tints the server icon (amendment 36), whether
 *  its tooltip is open or not. */
export function startLiveCount(bar: HTMLElement, pollOpts: LivenessPollOpts = {}): StopPage {
  const el = bar.querySelector<HTMLElement>('#live-count');
  const icon = serverButton(bar);
  const poll: LivenessPoll = startLivenessPoll((payload) => {
    rememberLiveness(payload);
    paintServerHealth(icon, payload);
    if (el !== null) el.textContent = onlineText(payload);
  }, pollOpts);
  return () => poll.stop();
}
