// THE META API'S HTTP APP (Story 13.3). A plain Express app, built by a
// function so the tests mount it on an ephemeral port with no Redis at all.
// One small handler per route; each group of routes is its own router file.
//
//   GET  /health        open — the process is up, and which build it is
//   GET  /liveness      open — the live counts the home screen polls
//                       (liveness.ts)
//   /queue/*            the queue: one join for Vs AI and Casual (the kind
//                       rides the request), leave and the pushed stream
//                       (queueRoutes.ts)
//   /lobby/*            private lobbies: create, join by code, the members'
//                       actions and the pushed stream (lobbyRoutes.ts)
//   /dev/*              only under HC_DEV_OPTIONS=1 (devRoutes.ts)
//
// Those two open routes are the only ones (epic-13 amendment 14 a): there is
// no public `/metrics`. The operator's numbers are in the logs and behind the
// key-gated `/dev/servers`.
//
// THE DOOR (AC 7). Each of /queue, /lobby and /dev is mounted behind its
// `door` — the dev key (door.ts): open with no key set, `Authorization: Bearer`
// with one. /health and /liveness are never behind it.
//
// WHOSE ADDRESS A REQUEST COMES FROM. `trust proxy` is set to the EXACT number
// of proxies in front of this program (HC_PROXY_HOPS): Express then reads
// `req.ip` that many `X-Forwarded-For` entries in from the RIGHT — the entries
// our own proxies appended — and ignores everything a client typed to their
// left. With 0 (the default, and the local stack) the header is not read at
// all and `req.ip` is the socket's address.

import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { FORM_FAILED_ERROR, type PlayErrorResponse } from '@salvo/shared';
import type { BuildInfo } from './buildInfo.js';
import { corsMiddleware } from './cors.js';
import { devRouter, type DevDeps } from './devRoutes.js';
import { liveRouter, type LiveRouteDeps } from './liveness.js';
import { lobbyRouter, type LobbyRouteDeps } from './lobbyRoutes.js';
import { errorText, logError, logWarn } from './log.js';
import { queueRouter, type DoorLog, type QueueRouteDeps } from './queueRoutes.js';

export interface AppDeps {
  build: BuildInfo;
  /** EXACT origins CORS allows; none when absent. */
  portalOrigins?: readonly string[];
  /** The queue routes; absent = not mounted (a test of `/health` alone). */
  queue?: QueueRouteDeps;
  /** The lobby routes; absent = not mounted. */
  lobby?: LobbyRouteDeps;
  /** The dev-only routes; absent = not mounted. Present ONLY under
   *  HC_DEV_OPTIONS=1 (index.ts). */
  dev?: DevDeps;
  /** `/liveness`; absent = not mounted. */
  live?: LiveRouteDeps;
  /** Trusted proxies in front of this program (HC_PROXY_HOPS); 0 / absent =
   *  none, and `X-Forwarded-For` is ignored. */
  proxyHops?: number;
  /** Where a request that never reached its route is logged; stdout when
   *  absent. */
  log?: DoorLog;
}

/** A path as our own routes are written, and nothing longer: a ticket pasted
 *  into a URL must not reach the log. */
const OWN_PATH = /^\/[a-z/]{1,32}$/;

/** A body that is not JSON (or is too big) is a bad request, answered in the
 *  API's own shape rather than Express's HTML page. Anything else is a 500
 *  with no detail. Each leaves one line — the parser's own error text is not in
 *  it, because it quotes the body. */
function errorHandler(log: DoorLog) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const { status, type } = (err ?? {}) as { status?: unknown; type?: unknown };
    const path = OWN_PATH.test(req.path) ? req.path : 'other';
    if (typeof status === 'number' && status >= 400 && status < 500) {
      log.warn('door.unreadable', { path, status, type });
      const body: PlayErrorResponse = { error: FORM_FAILED_ERROR, kind: 'bad-request' };
      res.status(status).json(body);
      return;
    }
    log.error('door.error', { path, status: 500, message: errorText(err) });
    res.status(500).json({ error: 'internal error' });
  };
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  const hops = deps.proxyHops ?? 0;
  app.set('trust proxy', hops > 0 ? hops : false);
  // First, so every answer — a refusal and an error included — carries the
  // CORS verdict the Portal's browser needs to read it.
  app.use(corsMiddleware(deps.portalOrigins ?? []));

  // Answers whatever state Redis is in: it reports that the process is up and
  // which build it is, nothing that needs a round trip.
  app.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true, version: deps.build.version, build: deps.build.build });
  });

  if (deps.queue !== undefined) app.use('/queue', queueRouter(deps.queue));
  if (deps.lobby !== undefined) app.use('/lobby', lobbyRouter(deps.lobby));
  if (deps.dev !== undefined) app.use('/dev', devRouter(deps.dev));
  if (deps.live !== undefined) app.use(liveRouter(deps.live));

  app.use(errorHandler(deps.log ?? { warn: logWarn, error: logError }));
  return app;
}
