// THE GAME SERVER (Story 13.3): it hosts games and nothing else. The Meta API
// owns the door, the queue, the private lobbies, the live counts and the
// results; it asks this server — over the Redis link (index.ts) — to host a
// match, and this server answers with the seats. So the only room defined here
// is the arena, whose own public door is shut (ArenaRoom.static onAuth), and
// the only HTTP this server serves is:
//   - `/health`   `{ ok, version, region, build }`;
//   - `/metrics`  this process's own ops snapshot (metrics.ts);
//   - Colyseus's matchmake routes, of which a browser uses exactly one: the
//     resume (`/matchmake/reconnect/...`), which never calls onAuth;
//   - `/playground` and `/monitor`, OUTSIDE production only.
// No page, no queue, no lobby, no `/liveness`, no staging gate.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '@colyseus/tools';
import { createRouter } from 'colyseus';
import type { Application, Request, RequestHandler, Response } from 'express';
import { ArenaRoom } from './rooms/ArenaRoom.js';
import { metricsEndpoint } from './metrics.js';
import { createAccountWriter, setAccountWriter, setGameVersion } from './game/accountWriter.js';
import { installCors } from './cors.js';
import { ARENA_ROOM } from './linkHost.js';
import { loadServerSettings } from './serverSettings.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(
  readFileSync(resolve(__dirname, '../../package.json'), 'utf-8'),
) as { version: string };

const isProd = process.env.NODE_ENV === 'production';

// The link / address / CORS settings (Story 13.3). A malformed one exits here
// with one clear line, before anything listens.
const settings = loadServerSettings();

// THE ACCOUNT WRITER (Story 8.21): where a finished match's server-only
// MatchRecord goes. The NullWriter here; on a server that is on the link
// (REDIS_URL set) index.ts replaces it, once the link is up, with the writer
// that sends each record to the Meta API (Story 13.3). Installed at boot beside
// the metrics wiring, with the build stamp every record carries.
setAccountWriter(createAccountWriter());
setGameVersion(pkg.version);

/** The Colyseus dev tools, mounted outside production only. */
interface DevTools {
  playground: () => RequestHandler;
  monitor: () => RequestHandler;
}

/**
 * Loaded by DYNAMIC import, and only outside production, so a production
 * process never loads either package (they are dev dependencies; the
 * production image may not even carry them).
 */
async function loadDevTools(): Promise<DevTools | undefined> {
  if (isProd) return undefined;
  const [{ playground }, { monitor }] = await Promise.all([import('@colyseus/playground'), import('@colyseus/monitor')]);
  return { playground: () => playground() as RequestHandler, monitor: () => monitor() as RequestHandler };
}

const devTools = await loadDevTools();

export default config({
  // A SEAT NAMES ITS GAME SERVER (Story 13.3): with `publicAddress` set, every
  // seat Colyseus builds carries it, and the SDK's `consumeSeatReservation`
  // connects to `<publicAddress>/<processId>/<roomId>` — which is how a browser
  // handed a seat by the Meta API reaches the right server. A bare host[:port],
  // no scheme. Undefined on a stand-alone server (the SDK then uses the address
  // it already has).
  options: { publicAddress: settings.publicAddress },

  // Typed HTTP routes (Colyseus 0.18), served alongside the default
  // matchmaking routes: `/metrics`, this process's ops snapshot. Handed to
  // `config({ routes })` so it becomes the server's OWN router — the object
  // `@colyseus/playground` reads to list the server's routes
  // (`Server.current?.router?.endpoints`, @colyseus/playground 0.18.4
  // build/index.mjs:101). A route added any other way works over HTTP but is
  // missing from the dev playground.
  routes: createRouter({ getMetrics: metricsEndpoint }),

  initializeGameServer: (gameServer) => {
    // Colyseus echoes ANY origin by default; only the Portal's may read this
    // server's HTTP answers (Story 13.3 — cors.ts).
    installCors(settings.portalOrigins);
    // The arena is the only room. "Host this match" creates it through the
    // matchmaker (index.ts); its public door is shut in ArenaRoom.static
    // onAuth, except the dev door under HC_DEV_OPTIONS=1 the smokes use.
    gameServer.define(ARENA_ROOM, ArenaRoom);
  },

  initializeExpress: (app: Application) => {
    app.get('/health', (_req: Request, res: Response) => {
      res.json({ ok: true, version: pkg.version, region: settings.region, build: settings.build });
    });
    if (devTools !== undefined) {
      app.use('/playground', devTools.playground());
      app.use('/monitor', devTools.monitor());
    }
  },
});
