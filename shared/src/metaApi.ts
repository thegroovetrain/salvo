// THE META API'S HTTP SHAPES (Story 13.3, AC 18) — what the browser and the
// Meta API say to each other. Types only. The queue's and the lobby's shapes
// join this file with their routes.

import type { LinkSeat } from './link.js';

/** `POST /play/solo` (and, later, every route that ends in a seat): the seat
 *  the game server issued. It names the game server; the browser connects
 *  straight to it. */
export interface PlaySeatResponse {
  seat: LinkSeat;
}

/**
 * Why a play request was refused.
 *   version      the bundle's protocol version is not this stack's — refresh
 *   unavailable  no match could be formed
 *   bad-request  the body was not a play request at all
 */
export type PlayErrorKind = 'version' | 'unavailable' | 'bad-request';

/** The body of every refused play request. `error` is the sentence the old
 *  doors already used for the same refusal. */
export interface PlayErrorResponse {
  error: string;
  kind: PlayErrorKind;
}
