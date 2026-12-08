// THE META API'S HTTP APP (Story 13.3). A plain Express app, built by a
// function so the tests mount it on an ephemeral port with no Redis at all.
// One small handler per route; each group of routes is its own router file.
//
//   GET  /health        open — the process is up, and which build it is
//   POST /play/solo     Solo vs AI: a seat on a game server (play.ts)
//   /queue/*            the standard queue: join, leave and the pushed stream
//                       (queueRoutes.ts)
//   /lobby/*            private lobbies: create, join by code, the members'
//                       actions and the pushed stream (lobbyRoutes.ts)
//   /dev/*              only under HC_DEV_OPTIONS=1 (devRoutes.ts)
//
// Liveness and metrics join it in their own task.

import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { FORM_FAILED_ERROR, type PlayErrorResponse } from '@salvo/shared';
import type { BuildInfo } from './buildInfo.js';
import { corsMiddleware } from './cors.js';
import { devRouter, type DevDeps } from './devRoutes.js';
import { lobbyRouter, type LobbyRouteDeps } from './lobbyRoutes.js';
import { playRouter, type PlayDeps } from './play.js';
import { queueRouter, type QueueRouteDeps } from './queueRoutes.js';

export interface AppDeps {
  build: BuildInfo;
  /** EXACT origins CORS allows; none when absent. */
  portalOrigins?: readonly string[];
  /** The play routes; absent = not mounted (a test of `/health` alone). */
  play?: PlayDeps;
  /** The queue routes; absent = not mounted. */
  queue?: QueueRouteDeps;
  /** The lobby routes; absent = not mounted. */
  lobby?: LobbyRouteDeps;
  /** The dev-only routes; absent = not mounted. Present ONLY under
   *  HC_DEV_OPTIONS=1 (index.ts). */
  dev?: DevDeps;
}

/** A body that is not JSON (or is too big) is a bad request, answered in the
 *  API's own shape rather than Express's HTML page. Anything else is a 500
 *  with no detail. */
function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    const body: PlayErrorResponse = { error: FORM_FAILED_ERROR, kind: 'bad-request' };
    res.status(status).json(body);
    return;
  }
  res.status(500).json({ error: 'internal error' });
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  // First, so every answer — a refusal and an error included — carries the
  // CORS verdict the Portal's browser needs to read it.
  app.use(corsMiddleware(deps.portalOrigins ?? []));

  // Answers whatever state Redis is in: it reports that the process is up and
  // which build it is, nothing that needs a round trip.
  app.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true, version: deps.build.version, build: deps.build.build });
  });

  if (deps.play !== undefined) app.use('/play', playRouter(deps.play));
  if (deps.queue !== undefined) app.use('/queue', queueRouter(deps.queue));
  if (deps.lobby !== undefined) app.use('/lobby', lobbyRouter(deps.lobby));
  if (deps.dev !== undefined) app.use('/dev', devRouter(deps.dev));

  app.use(errorHandler);
  return app;
}
