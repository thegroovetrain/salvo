// THE META API'S CORS (Story 13.3, AC 13 / AC 1(d)): EXACT origins only — the
// Portal's, from HC_PORTAL_ORIGIN. An allowed origin is named back; any other
// origin gets no allow header at all, which is what makes a browser refuse the
// answer (and, since every play request is JSON or carries Authorization, fail
// its preflight before the request is ever sent). A request with no Origin —
// a smoke, curl, a health check — is not a browser's cross-origin request and
// is simply served.

import type { NextFunction, Request, Response } from 'express';
import { TICKET_HEADER } from '@salvo/shared';

/** What the browser may send once an origin is allowed. `Authorization`
 *  carries the dev key (AC 7); TICKET_HEADER a stream's ticket. */
const ALLOW_HEADERS = `Content-Type, Authorization, ${TICKET_HEADER}`;
const ALLOW_METHODS = 'GET, POST, OPTIONS';
/** How long a browser may remember a preflight answer, seconds. */
const PREFLIGHT_MAX_AGE_S = '600';

/** The CORS headers for a request from `origin`; none for a foreign origin or
 *  for no origin at all. Pure. */
export function corsHeaders(origin: string | undefined, allowed: readonly string[]): Record<string, string> {
  if (origin === undefined || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': ALLOW_METHODS,
    'Access-Control-Allow-Headers': ALLOW_HEADERS,
    'Access-Control-Max-Age': PREFLIGHT_MAX_AGE_S,
  };
}

export function corsMiddleware(allowed: readonly string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    // The answer differs by asker, so a cache must key on it.
    res.setHeader('Vary', 'Origin');
    for (const [name, value] of Object.entries(corsHeaders(req.headers.origin, allowed))) {
      res.setHeader(name, value);
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}
