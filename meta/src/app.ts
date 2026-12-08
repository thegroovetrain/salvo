// THE META API'S HTTP APP (Story 13.3). A plain Express app, built by a
// function so the tests mount it on an ephemeral port with no Redis at all.
// T1 serves only `GET /health`; the door, queue, lobbies, liveness and metrics
// join it in later tasks, one small handler per route.

import express, { type Express, type Request, type Response } from 'express';
import type { BuildInfo } from './buildInfo.js';

export interface AppDeps {
  build: BuildInfo;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');

  // Answers whatever state Redis is in: it reports that the process is up and
  // which build it is, nothing that needs a round trip.
  app.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true, version: deps.build.version, build: deps.build.build });
  });

  return app;
}
