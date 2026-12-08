// THE GAME SERVER'S CORS (Story 13.3). Colyseus answers every HTTP request —
// its matchmake routes (the resume route among them) and this server's own —
// with the headers `matchMaker.controller` builds, and by default it ECHOES
// ANY ORIGIN. A game server is reached by exactly one kind of page: the
// Portal. So the echo is replaced by an exact-match allow list
// (HC_PORTAL_ORIGIN), and the default `*` is removed outright.
//
// CORS guards HTTP only; the match socket itself is reached with a seat or a
// resume token, which are the credentials.

import { matchMaker } from 'colyseus';

const ALLOW_ORIGIN = 'Access-Control-Allow-Origin';

/**
 * The origin-dependent headers for one request. An allowed origin is named
 * back exactly (with `Vary: Origin`, since the answer differs by asker);
 * anything else — a foreign origin, or none — gets no allow-origin header at
 * all, which is what makes a browser refuse the response. Pure.
 */
export function corsHeadersFor(origin: string | null, allowed: readonly string[]): Record<string, string> {
  if (origin !== null && allowed.includes(origin)) {
    return { [ALLOW_ORIGIN]: origin, Vary: 'Origin' };
  }
  return {};
}

/** Point Colyseus's CORS hook at the allow list. Called once at boot. */
export function installCors(allowed: readonly string[]): void {
  const controller = matchMaker.controller;
  // The default set carries `Access-Control-Allow-Origin: *`, merged UNDER the
  // hook's answer — so a hook that returns nothing would still leave the star.
  delete (controller.DEFAULT_CORS_HEADERS as Record<string, string>)[ALLOW_ORIGIN];
  controller.getCorsHeaders = (headers: Headers) => corsHeadersFor(headers.get('origin'), allowed);
}
