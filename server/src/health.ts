// THE GAME SERVER'S `/health` (Story 13.3; epic-13 amendment 14 (a)) — the
// only HTTP route of its own. Load-bearing for Render's deploy check, the
// Compose health checks and the stack smokes' build check, and (Story 13.4)
// the site's ping: the Portal's server tooltip times a browser round-trip to
// `<address>/health`, which only works because the Colyseus transport stamps
// the allow-list CORS headers (cors.ts) on EVERY HTTP answer, Express routes
// included — not just its matchmake routes.
//
// Labels only. Nothing ops-related (matches, players, tick, capacity) is
// public; those go to the logs and over the link.

import type { Application, Request, Response } from 'express';

export interface HealthInfo {
  version: string;
  region: string;
  build: string;
}

export function mountHealth(app: Application, info: HealthInfo): void {
  app.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true, version: info.version, region: info.region, build: info.build });
  });
}
