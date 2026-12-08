import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '@colyseus/tools';
import { monitor } from '@colyseus/monitor';
import { playground } from '@colyseus/playground';
import { createRouter } from 'colyseus';
import express, { type Request, type Response } from 'express';
import { ArenaRoom } from './rooms/ArenaRoom.js';
import { StandardQueueRoom } from './rooms/StandardQueueRoom.js';
import { LobbyRoom } from './rooms/LobbyRoom.js';
import { metricsEndpoint } from './metrics.js';
import { livenessEndpoint } from './liveness.js';
import { lobbyResolveEndpoint } from './lobbyResolve.js';
import { noIndexEnabled, robotsTagMiddleware } from './robots.js';
import {
  GATE_PATH,
  gateEnabled,
  handleGateSubmit,
  stagingGateMiddleware,
} from './stagingGate.js';
import { logInfo } from './log.js';
import { createAccountWriter, setAccountWriter, setGameVersion } from './game/accountWriter.js';
import { installCors } from './cors.js';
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
// the metrics/liveness wiring, with the build stamp every record carries.
setAccountWriter(createAccountWriter());
setGameVersion(pkg.version);

export default config({
  // A SEAT NAMES ITS GAME SERVER (Story 13.3): with `publicAddress` set, every
  // seat Colyseus builds carries it, and the SDK's `consumeSeatReservation`
  // connects to `<publicAddress>/<processId>/<roomId>` — which is how a browser
  // handed a seat by the Meta API reaches the right server. A bare host[:port],
  // no scheme. Undefined on a stand-alone server (the SDK then uses the address
  // it already has).
  options: { publicAddress: settings.publicAddress },

  // Typed HTTP routes (Colyseus 0.18): served alongside the default
  // matchmaking routes. `/metrics` returns the process-local ops snapshot;
  // `/liveness` (Story 6.6) returns the DRIVER-backed, cross-process,
  // player-facing snapshot the home screen polls. The two numbers differ on
  // purpose — see the note at the top of metrics.ts.
  //
  // ONE `createRouter` CALL CARRYING BOTH ENDPOINTS, never `metricsRoutes
  // .extend({...})`. Both build a router that serves both paths, but only the
  // object handed to `config({ routes })` here becomes the server's OWN router
  // — and that is what `@colyseus/playground` reads to list the server's routes
  // (`Server.current?.router?.endpoints`, @colyseus/playground 0.18.4
  // build/index.mjs:101). Under 0.17 the same rule had a different mechanism:
  // core's `createRouter` assigned a module-level `__globalEndpoints` that the
  // playground read, `.extend()` never touched it, and the endpoint added
  // second (/liveness) was invisible in the dev playground while working
  // perfectly over HTTP. 0.18 DELETED `__globalEndpoints` outright
  // (@colyseus/core 0.18.13 build/router/index.mjs:79-92 — `createRouter` now
  // only wraps better-call's factory with an openapi/onError default), so the
  // invariant is restated rather than retired: both endpoints must live on the
  // SAME router object, and colyseus018.test.ts / liveness.test.ts pin it.
  //
  // `metricsEndpoint` itself is untouched — same object, same path, same
  // method, same handler — and metrics.ts still exports its own `metricsRoutes`
  // for anything that wants the ops route standalone.
  //
  // `/lobby/resolve` (cycle 167, private lobbies) joins them on the SAME router
  // for the same reason: it turns a typed join code into a roomId.
  routes: createRouter({
    getMetrics: metricsEndpoint,
    getLiveness: livenessEndpoint,
    getLobbyResolve: lobbyResolveEndpoint,
  }),

  initializeGameServer: (gameServer) => {
    // Colyseus echoes ANY origin by default; only the Portal's may read this
    // server's HTTP answers (Story 13.3 — cors.ts).
    installCors(settings.portalOrigins);
    // 'queue' is the ONLY door a production client knocks on (Story 6.1): it
    // pools captains and reserves them a seat in an arena it creates through
    // the matchmaker. 'arena' stays defined because that is what the queue
    // creates — but its own public door is closed in ArenaRoom.static onAuth
    // unless HC_DEV_OPTIONS=1 (smokes still join it directly).
    gameServer.define('queue', StandardQueueRoom);
    gameServer.define('arena', ArenaRoom);
    // The private lobby (cycle 167): the third door. It forms its arena the
    // way the queue does — through the matchmaker, never a room handle.
    gameServer.define('lobby', LobbyRoom);
  },

  initializeExpress: (app) => {
    app.get('/health', (_req: Request, res: Response) => {
      res.json({ ok: true, version: pkg.version, region: settings.region, build: settings.build });
    });

    if (!isProd) {
      app.use('/playground', playground());
      app.use('/monitor', monitor());
    } else {
      // INSIDE the prod branch, immediately before the static mount, and both
      // halves of that placement are load-bearing.
      //
      // BEFORE static, because the layer that serves the pages must be the one
      // the header is already set for. INSIDE the prod branch, because the
      // client is the only thing here worth de-indexing and it exists only in
      // this branch — and because a path-less `app.use` registers a layer that
      // matches '/', which is exactly what @colyseus/core's `expressRootRoute`
      // looks for when deciding whether to add its own `GET /` fallback
      // (core/build/router/index.mjs:18-27). Mounting this at the top of
      // initializeExpress would therefore suppress that fallback and 404 the
      // root in NON-prod, where no static mount exists to serve it. In prod,
      // express.static already sets that flag, so this adds nothing new.
      //
      // Only mounted on a host that opted in with HC_NOINDEX=1 — the staging
      // service in render.yaml. Production leaves it unset and never mounts it.
      //
      // LOGGED EITHER WAY, because the only symptom of this silently failing is
      // a staging page turning up in search weeks later. One line in the deploy
      // log makes "is this host protected?" answerable without a live request,
      // and it is the ops-surface habit log.ts/metrics.ts/liveness.ts already
      // set. The env value is deliberately NOT logged — only the decision.
      const noIndex = noIndexEnabled();
      logInfo('robots.noindex', { enabled: noIndex });
      if (noIndex) {
        app.use(robotsTagMiddleware);
      }

      // THE STAGING PASSWORD, page half (cycle 127). Ahead of express.static so
      // nothing is served without the cookie, and the POST route is registered
      // FIRST so it stays reachable to someone who does not have one yet.
      // The GAME half of the same secret lives in both rooms' static onAuth —
      // an Express-only gate would leave matchmaking and the socket open, since
      // neither ever enters Express. See stagingGate.ts.
      //
      // Inert unless HC_STAGING_KEY is set, which only the staging service
      // does, so production adds no route, no middleware and no per-request
      // work. Logged either way, like the noindex decision above.
      const gated = gateEnabled();
      logInfo('stagingGate', { enabled: gated });
      if (gated) {
        app.post(GATE_PATH, express.urlencoded({ extended: false }), handleGateSubmit);
        app.use(stagingGateMiddleware);
      }

      // In production the game server IS the web server: Vite only exists in
      // dev, so the built client must be served from here or the site 404s.
      // express.static also serves index.html at '/'; no catch-all route, so
      // Colyseus's own matchmaking endpoints are never shadowed. The client's
      // same-origin wss fallback (client connection.ts) pairs with this.
      app.use(express.static(resolve(__dirname, '../../client/dist')));
    }
  },
});
