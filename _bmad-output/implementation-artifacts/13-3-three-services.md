---
baseline_commit: 636280ca
---
# Story 13.3: Three Services

Status: ready-for-dev

<!-- Created 2026-12-07 by gds-create-story from epics.md Story 13.3 (ACs rewritten 2026-12-02 by sprint-change-proposal-2026-12-02.md, epic-13 amendment 10). No design dependency. Build order: 13.3 → 13.4 The Site Shell → 13.5 → 13.6 → 13.7 → 13.8. -->

## Story

As the operator (Eric),
I want the Portal, the Meta API, the game server and Redis apart, built as a new dev stack beside today's production,
so that lobby traffic never touches the tick, capacity grows by adding a game server, and I can move production onto it when I choose.

Eric, 2026-12-02, verbatim: *"Our current production server is basically going to stay as-is. We're splitting into 3 services in the dev environment. … becomes a docker image that runs on a Render standard server … the database used by the meta API will be a managed Postgres. we'll have render build the images based on Dockerfiles in the repo. When the new everything is ready I will look into migrating. You don't need to worry about it."* At approval: *"Changed my mind on redis. Lets use render's option."* Correction the same day: *"Wrong: the current render file gets updated to reflect the new dev environment."* (epic-13 amendment 10)

## Scope

- **In:** one server codebase that runs as META, GAME, or every role in one process, by env; Redis presence / driver and `publicAddress` from env; the things that are per-process today and break across processes (lobby trust ticket, lobby codes, `/metrics`); a signed `POST /internal/match-result`; the dev key door replacing `stagingGate.ts`; CORS for the Portal origin; two Dockerfiles; a local split stack (Docker Compose); `render.yaml`'s dev side; the opening test; the capacity number; `docs/deploy.md`, `project-context.md`, and the CLAUDE.md Deploy edit (proposed to Eric).
- **Out:** the production `hullcracker` block and service (not one character of its settings changes); migration (Eric's); Postgres (14.1); sign-in and login tokens (14.2); the site shell, the plain frame, the client split away from `pixi.js`, and the final versioned-build layout on the Portal (13.4); the play flow (13.5); any visible UI or copy; `PROTOCOL_VERSION` (stays 117); any change to the sim, `world.ts`, `match.ts`, `frames.ts` or perception.

## The plan in plain words

Terms used below, defined once:

- **META** = the Meta API: a web server that holds no matches. It answers "where do I play?" and the live counts.
- **GAME** = a game server: holds the queue, the private lobbies and the matches.
- **Presence / driver** = Colyseus's two shared notebooks. The *driver* is the list of rooms; *presence* is how server processes message each other. Today both live in one process's memory. With Redis (Render calls its Redis "Key Value") every process reads the same notebooks.
- **Seat** = the ticket Colyseus hands a browser saying "join room R". With `publicAddress` set, the seat also names which server holds the room, and the browser connects straight there.
- **One-process mode** = today's shape: everything in one process. Production, local dev and the tests keep running it.

How it fits together (this is Colyseus's own scale-out shape; no custom routing is written):

1. The browser's Colyseus client points at META (the existing `VITE_WS_URL` build variable already does this; `wsEndpoint()` needs no change).
2. META runs Colyseus in matchmaker-only mode (`isStandaloneMatchMaker`). "Join the queue", "create a lobby", "solo vs AI" and "resume" are the existing `/matchmake/*` calls, now answered by META. This is the "play entry + region access" of the AC.
3. META picks a GAME process and asks it over Redis to create or find the room; the seat that comes back carries that GAME server's `publicAddress`; the SDK opens the WebSocket straight to it.
4. The queue forms an arena exactly as today (`formArena` → `createRoom('arena')` → seats). The arena may land on another GAME process; its seat names that process.
5. A reload resumes through META (`client.reconnect(token)` → `/matchmake/reconnect/<roomId>`), which finds the room in Redis and returns a seat for the right GAME server.
6. At match end the GAME process POSTs the `MatchRecord`, signed, to META. META logs it (14.1 will store it).

## Acceptance Criteria

### A. The opening test (first; any failure halts the story and is surfaced to Eric before more is built)

1. **Local half, before the hosted stack exists.** On the local split stack (AC 22: Redis + 2 META + 2 GAME, from the repo's Dockerfiles) a script, `server/scripts/splitSmoke.mjs`, proves and prints one PASS / FAIL line each:
   - (a) Redis carries presence and driver: a room created through META A is listed by META B's `/liveness`, and a cross-process `createRoom` + seat reservation succeeds (pub/sub).
   - (b) Matchmaker-only META across two instances: a captain who joins the queue through META A and a captain who joins through META B land in the same queue room and the same arena.
   - (c) A reconnect after reload reaches the right game server: with arenas on both GAME processes, `client.reconnect(token)` sent to either META resumes the ship on the process that holds it (`reconnectSmoke`'s forged / replayed-token refusals still hold).
   - (d) CORS: a matchmake call and `/liveness` with `Origin: <portal origin>` are answered with that exact origin and credentials allowed; a foreign origin is not allowed when `HC_PORTAL_ORIGIN` is set.
   - (e) A client built at commit X and served from the Portal's origin (a different origin from META and GAME) joins and receives frames from a server whose `/health` reports `build: X` (headless Chromium, muted, `launchMuted`).
2. **Hosted half, once the Render services exist** (they are created when this change reaches `main` — AC 24): the same script runs against the hosted stack for (a), (c), (d), (e) with Render Key Value as the Redis; (b) stays local-only (the hosted Meta API starts at one instance). Results are recorded in the spec.
3. **Capacity.** How many full 16-hull matches one Standard game server holds is measured on the hosted dev game server: `tickCost.mjs` old-vs-new locally (the per-arena cost is unchanged — AC 25), then a live load run that adds concurrent 16-hull bot-filled matches until `/metrics` tick p95 on that server passes the existing 40 ms bar (`loadTest.mjs`'s bar). The number, the method and the date are recorded in the spec and `docs/deploy.md`. A run is bounded (hard time limit) and is never more than 99 matches.
4. The story is not `done` until AC 2 and AC 3 have run. If the PR merges before the services exist, the row stays `review` and the hosted results land as the spec's last entry.

### B. One codebase, three ways to run

5. `HC_ROLE` selects the role: `meta`, `game`, or unset = every role in one process. Any other value fails the boot with a clear error. One pure module (`server/src/roles.ts`) parses env into a typed config; nothing else reads `HC_ROLE`.
6. **One-process mode is byte-for-byte today's behavior** when `HC_ROLE`, `REDIS_URL`, `HC_PUBLIC_ADDRESS`, `HC_INTERNAL_SECRET`, `HC_DEV_KEY` and `HC_PORTAL_ORIGIN` are all unset: memory presence and driver, same origin, the three rooms, every route, `express.static` of `client/dist` under `NODE_ENV=production`, `robots.ts` / `HC_NOINDEX` as built. Every existing test and smoke passes without edits other than those this story names.
7. **META** (`HC_ROLE=meta`): `isStandaloneMatchMaker: true`; the three room types are DEFINED (so `joinOrCreate` and every `static onAuth` run there) but a room is never created on META — `selectProcessIdToCreateRoom` is a project function that picks the GAME process with the fewest rooms and THROWS when none is registered (the installed default silently falls back to creating the room locally — never allowed). Routes: `/matchmake/*`, `/liveness`, `/lobby/resolve`, `/health`, `/metrics`, `POST /internal/match-result`. No `express.static`, no playground, no monitor.
8. **GAME** (`HC_ROLE=game`): the queue, lobby and arena rooms; `/health`, `/metrics` (its own process), `/matchmake/*` (Colyseus mounts it; the door of AC 15 guards it there too). No `express.static`, no playground, no monitor. `HC_REGION` (default `us`) is read once, logged at boot, and reported in `/health` and the server snapshot (AC 10). With one region, placement does not filter by it; a second region is a later story.
9. `REDIS_URL` set → `RedisPresence` + `RedisDriver` built from that URL (passed through `@colyseus/tools`' `options`); unset → memory, as today. `META` or `GAME` without `REDIS_URL` fails the boot. `HC_PUBLIC_ADDRESS` (or, when unset on Render, `RENDER_EXTERNAL_HOSTNAME`) → Colyseus `publicAddress` on GAME: a bare host, no scheme, no trailing slash; unset → same origin, as today.
10. **Counts across every server.** `/liveness` already reads the driver and presence, so with Redis it counts every server; this is proven by AC 1(a), and META carries `HC_QUEUE_BOT_FILL` so its queue minimum is right. `/metrics`: each process writes its own snapshot (rooms, players, tick p50 / p95 / max, message rate, region, build, public address) to presence every few seconds with an expiry; `/metrics` on any process returns today's fields for the whole stack (rooms and players summed; tick = the worst server's) plus a `servers` list, one entry per live process. In one-process mode the payload's existing fields are unchanged and `servers` has one entry.
11. `/health` returns `{ ok, version, role, region, build }` on every role; `build` is the commit (`RENDER_GIT_COMMIT`, else `HC_BUILD`, else `dev`). It is the Render health check path of both Docker services.

### C. What is per-process today and must not be

12. **The lobby trust ticket** (`rooms/lobbyTicket.ts`): with `HC_INTERNAL_SECRET` set, the ticket is derived from that secret (HMAC), so an arena created on another GAME process still trusts `botFill`, `mode` and `mapSeed`; unset → the per-process random ticket, as today. Without this a bot-filled queue match on a second server starts with no bots and a private lobby loses its seed — silently (the ticket fails closed). The split smoke asserts a cross-process arena has its bots.
13. **Lobby codes** (`rooms/lobby.ts` `reservedCodes`): a code is reserved through presence when presence is shared, so two GAME processes cannot mint the same code; one-process behavior unchanged.
14. **Recorded, not built:** the per-IP create throttle (`createThrottle.ts`) stays per-process, so N processes serving `/matchmake` allow N× the limit. One line in `deferred-work.md`; revisit when the Meta API runs more than one instance.

### D. The door, CORS, settlement

15. **The dev key replaces `stagingGate.ts`.** With `HC_DEV_KEY` set on a process, every room's `static onAuth` refuses a matchmake call whose bearer token is not the key (constant-time compare; `ErrorCode.AUTH_FAILED`); unset → no check. Set on META and GAME in the dev stack, so no queue, lobby or arena join passes without it on either host. A mid-match reconnect is not re-gated (the resume token is the auth), `/liveness`, `/metrics` and `/health` stay open — the staging gate's posture, unchanged. The key arrives as the Colyseus auth token (`Authorization: Bearer`, which the SDK sends when `client.auth.token` is set) — the same seat 14.2's login token will take.
16. **The browser's half** *(agent default pending Eric — see Open Questions 1)*: the client reads a key from the page URL's fragment (`#key=…`) once, stores it in `localStorage`, strips it from the address bar, and sets it as the Colyseus auth token on every `Client` it builds. No new UI and no new words: a refused join shows on the existing home notice with the server's refusal text. With no stored key nothing changes for production.
17. `stagingGate.ts`, `stagingGate.test.ts`, the `/gate` routes, the three `stagingGateError` calls and `loadTest.mjs`'s `hc_gate` cookie retire. Its `timingSafeEqual` compare moves to the new door module. `robots.ts` stays (one-process hosts still use `HC_NOINDEX`).
18. **CORS.** With `HC_PORTAL_ORIGIN` set (comma-separated exact origins), `matchMaker.controller.getCorsHeaders` allows only those origins (the exact origin echoed, never `*` — the SDK sends credentials); unset → the installed default. Covers `/matchmake/*`, `/liveness`, `/lobby/resolve`. `/internal/*` is never CORS-allowed.
19. **Settlement.** With `HC_META_URL` and `HC_INTERNAL_SECRET` set, the `AccountWriter` installed at boot (`createAccountWriter()` — the one factory) POSTs the `MatchRecord` once, as JSON, to `${HC_META_URL}/internal/match-result` with a timestamp header and an HMAC-SHA256 signature over timestamp + body; a failure is logged (`account.write.failed`, as today) and never touches the tick. META verifies the signature (constant time) and a ±5 minute timestamp window, answers 204, and logs one `match.result` line with counts only (no callsigns, no per-captain rows in the log); a bad or missing signature is 401; the route does not exist on a GAME-only process. Unset → `NullWriter`, as today. The game server opens no database connection and imports no database module.

### E. Images, the local stack, `render.yaml`

20. **Two Dockerfiles**, built by Render from the repo root as context: `docker/meta.Dockerfile` and `docker/game.Dockerfile`, from the one server codebase (multi-stage: install + build `shared` and `server`; a slim runtime with production dependencies only; `ENV NODE_ENV=production` and `HC_ROLE` set in the image; exec-form `CMD ["node", "server/dist/index.js"]` so Node receives SIGTERM; pinned Node 22 base tag; the root `package.json` present at runtime because `app.config.ts` reads the version from it). A `.dockerignore` keeps `node_modules`, `client/dist`, `_bmad-output`, `design-artifacts`, `.claude` and `.git` out of the context. `@colyseus/monitor` / `@colyseus/playground` (devDependencies imported at the top of `app.config.ts` today) are loaded only in the non-production branch so the runtime image needs no dev dependencies.
21. `@colyseus/redis-presence` and `@colyseus/redis-driver` become declared `server` dependencies (they are installed today only as transitive packages of `colyseus`). This is the story that mounts them. No `cors` package (Colyseus answers every preflight before Express).
22. **The local split stack:** `docker/compose.split.yml` — Valkey / Redis, two META, two GAME (each with its own `HC_PUBLIC_ADDRESS` `localhost:<port>`), built from the two Dockerfiles, plus a static server for a Portal build; one documented command up, one down. `matchSmoke` and `weaponsSmoke` gain a target switch (run against an already-running endpoint instead of self-booting) and pass first-try both as one process and against the split stack. `queueSmoke`, `lobbySmoke`, `reconnectSmoke`, `livenessSmoke` and `metricsSmoke` pass as one process as today.
23. **`render.yaml`:** the `hullcracker-dev` block is replaced by the new dev stack, all from `development`, region `oregon`:
    - Portal: `type: web`, `runtime: static`, builds `shared` + `client`, publishes `client/dist`, `X-Robots-Tag: noindex` on `/*`, the Meta API's public URL as `VITE_WS_URL` at build time, no GA4 / AdSense / community keys (the absence is the point, as on staging today).
    - Meta API: `runtime: docker`, `plan: standard`, `numInstances: 1`, `healthCheckPath: /health`.
    - One game server: `runtime: docker`, `plan: standard`, `numInstances: 1`, `healthCheckPath: /health`, `maxShutdownDelaySeconds: 300`, `HC_REGION: us`, `HC_QUEUE_BOT_FILL: "60"`; its own `onrender.com` hostname is its `publicAddress`. The NEVER-AUTOSCALE note carried over.
    - Key Value: `type: keyvalue`, `ipAllowList: []` (internal only), `maxmemoryPolicy: noeviction` (the default `allkeys-lru` could evict Colyseus's room list), no persistence needed.
    - `REDIS_URL` on META and GAME by `fromService … connectionString`; `HC_INTERNAL_SECRET` and `HC_DEV_KEY` generated by Render (`generateValue: true`) in one env group both services read — never typed into the file, and never an open window (a `sync: false` key is skipped by an unattended sync, which is how staging ran open at first; `render.yaml:217-227`).
    - A commented, ready-to-copy block for a second game server ("a service block + subdomain").
    - No Postgres (14.1).
    - Service names *(agent default pending Eric — Open Questions 2)*.
24. The production `hullcracker` block is unchanged (`git diff` shows no changed line inside it). The file's header notes describe the new layout, and say plainly: this file reaches Render only from `main`; the new services are created (and billed) when this change reaches `main`; Render does not delete a service dropped from a Blueprint — Eric deletes `hullcracker-dev` when ready.

### F. Records and gates

25. `tickCost.mjs` per arena is unchanged old vs new (both numbers in the PR); `PROTOCOL_VERSION` stays 117; nothing in `shared/` changes.
26. `docs/deploy.md` and `_bmad-output/project-context.md` describe the new dev environment beside today's production (roles and env table, the local split stack, the dev key and how a tester gets in, adding a game server, the capacity number, what a deploy does to live matches on a game server, the one-process mode as a supported mode). The minimal edit of CLAUDE.md's `## Deploy` section (its staging lines) is PROPOSED to Eric with AskUserQuestion, showing the exact new lines, and applied in this PR only once he OKs it. (The protection hook was removed 2026-12-07; his OK is still required.)
27. Tests follow the pyramid: unit tests on the pure functions (role parsing, the CORS decision, the signature make / verify pair, the ticket derivation, the process selector, the metrics fold); the socket smokes end to end. No test pins a string of copy, a source-text layout, or a ruled number. `robots.test.ts`'s source-text pins on `app.config.ts` are replaced by a behavior test of the mount decision, not re-based.
28. `npm run check` green once at the end; `matchSmoke` and `weaponsSmoke` first-try (AC 22); version +1 patch, amendment and cycle numbers taken at PR time after `git fetch`; both trackers stamped with one line each; `spec-13-3-three-services.md` written; rulings to `epic-13-context-amendments.md` (append-only).

## Tasks / Subtasks

- [ ] **T1. Foundations for the test** (AC 5, 9, 20, 21, 22)
  - [ ] `server/src/roles.ts`: pure env → `{ role, region, redisUrl, publicAddress, internalSecret, devKey, portalOrigins, metaUrl, build }`; boot-time validation.
  - [ ] Declare the two Redis packages in `server/package.json`; wire `presence` / `driver` / `publicAddress` / `isStandaloneMatchMaker` / `selectProcessIdToCreateRoom` through `config({ options: … })` in `app.config.ts`.
  - [ ] The two Dockerfiles, `.dockerignore`, `docker/compose.split.yml`; lazy-load monitor / playground.
- [ ] **T2. The opening test, local half** (AC 1) — write `splitSmoke.mjs`, run it. **HALT and report to Eric on any FAIL** before T3 onward.
- [ ] **T3. Cross-process correctness** (AC 12, 13, 14): ticket from the shared secret; lobby codes through presence; the `deferred-work.md` line for the throttle.
- [ ] **T4. Roles' routes** (AC 6, 7, 8, 10, 11): split `initializeExpress` by role; `/health`; the metrics snapshot + fold; META carries the queue-fill setting.
- [ ] **T5. The door and CORS** (AC 15, 16, 17, 18): new `server/src/devKey.ts`; the three `onAuth`s; client key carry; delete the staging gate and its test; `loadTest.mjs` sends the key as a bearer token.
- [ ] **T6. Settlement** (AC 19): `server/src/internal/matchResult.ts` (sign / verify / route), the HTTP `AccountWriter`.
- [ ] **T7. Smokes both ways** (AC 22): the target switch; run one-process and split.
- [ ] **T8. `render.yaml`** (AC 23, 24).
- [ ] **T9. Docs + the CLAUDE.md proposal to Eric** (AC 26); spec; amendment; trackers; version (AC 28).
- [ ] **T10. Gate** (AC 25, 27, 28): scoped tests as you go; `npm run check` once at the end; `tickCost.mjs` old vs new.
- [ ] **T11. After the services exist** (AC 2, 3, 4): hosted opening test, capacity run, record the number in the spec and `docs/deploy.md`.

## Dev Notes

### Current state of the files this story touches

| File | Today | This story | Preserve |
|---|---|---|---|
| `server/src/index.ts` | `listen(appConfig, Number(process.env.PORT) \|\| 2567)` | unchanged, or reads the port from `roles.ts` | boots from `server/` |
| `server/src/app.config.ts` | `config({...})` from `@colyseus/tools`, no `options` (so memory presence / driver, no `publicAddress`); one `createRouter({ getMetrics, getLiveness, getLobbyResolve })`; `define('queue' \| 'arena' \| 'lobby')`; `/health` → `{ ok, version }`; non-prod mounts `/playground` + `/monitor`; prod mounts `robotsTagMiddleware` (if `HC_NOINDEX=1`), the staging gate (if `HC_STAGING_KEY`), then `express.static(client/dist)`; reads the version from the ROOT `package.json`; installs the account writer at module load | `options` from `roles.ts`; routes by role; `/health` fields; gate block removed; internal route on META | ALL typed routes on ONE router object (`colyseus018.test.ts`, `liveness.test.ts` pin it); `@colyseus/tools` allows only these top-level keys: `displayLogs, options, rooms, routes, initializeTransport, initializeExpress, initializeGameServer, beforeListen` — any other key throws; tools overwrites `options.express` and `options.transport` |
| `server/src/stagingGate.ts` (+ test) | password page + `stagingGateError()` in three `onAuth`s | DELETED | move the constant-time compare first |
| `server/src/rooms/StandardQueueRoom.ts:88-103`, `LobbyRoom.ts:116-127`, `ArenaRoom.ts:210-253` | `static onAuth(_token, options, context)`: PV gate → staging gate → (lobby: create throttle; arena: solo throttle / dev-only direct door) | the staging-gate line becomes the dev-key check on `token` | the ORDER (PV gate first; arena's gate before the `solo` branch); seat reservations bypass the arena's `onAuth` — that is why the gate sits on all three doors |
| `server/src/rooms/lobbyTicket.ts:28` | `const TICKET = randomBytes(32).toString('hex')`, per process | derived from `HC_INTERNAL_SECRET` when set | fails closed; `roomOptions.ts:400-409` admits `botFill` / `mode` / `mapSeed` only with a trusted ticket |
| `server/src/rooms/lobby.ts:220` | `reservedCodes = new Set()` per process; uniqueness = driver query + this set | reserve through presence when shared | `releaseCode` on dispose |
| `server/src/rooms/formArena.ts:126-162` | `matchMaker.createRoom` → `reserveMultipleSeatsFor` → `client.send(MSG.seat, matchMaker.buildSeatReservation(arena, sessionId))`; rule D8: matchMaker APIs only, never a Room handle | no change expected — D8 is what makes it cross-process already | D8 |
| `server/src/liveness.ts` | `matchMaker.query({})` (2 s per-process cache) + presence hash `hc:liveness:home`; takes the first queue listing | no logic change expected | the fold stays pure |
| `server/src/metrics.ts:129-143, 285` | module-level registry; `matchMaker.stats.local` | snapshot to presence + fold | process-local registry stays the write side; the degraded-path test |
| `server/src/game/accountWriter.ts:58` | `createAccountWriter()` → `NullWriter` | branches to the HTTP writer | `recordMatch` never throws into the tick; `ArenaRoom.handOverRecord` (:1377-1400) untouched |
| `server/src/robots.ts` (+ test) | `HC_NOINDEX=1` → `X-Robots-Tag`; test pins `app.config.ts` source text | module unchanged; test's source pins replaced (AC 27) | one-process hosts still noindex by env |
| `client/src/net/connection.ts:165-172` | `wsEndpoint()`: `VITE_WS_URL` → dev `ws://localhost:2567` → `wss://{location.host}`; `fetch` origins are `wsEndpoint().replace(/^ws/, 'http')` | no change; `Client` construction gains the stored key | unset `VITE_WS_URL` is what lets production's one build serve its own host |
| `client/src/net/connection.ts:523, 560`, `lobby.ts:321, 374` | four `new Client(wsEndpoint())` sites | one helper builds the client and sets the auth token | resume: `sessionStorage['hullcracker.resume']` = `roomId:token`, `client.reconnect(token)` |
| `server/scripts/loadTest.mjs:205-217` | sends `hc_gate=<sha256(key)>` cookie when `HC_STAGING_KEY` is set; `HC_LOAD_TARGET` for a deployed host; p95 ≤ 40 ms bar | bearer key; concurrent-match ladder for AC 3 | evidence path `perf-gate/` |
| `server/scripts/matchSmoke.mjs` / `weaponsSmoke.mjs` | match self-boots on 2599 with `HC_DEV_OPTIONS=1`; weapons expects a server on `WS_URL=ws://localhost:2699` | match gains the target switch | scripted scenarios only, never a heuristic pilot |
| `render.yaml` | production block + `hullcracker-dev` staging block | staging block → new stack; header | production block |

### What the installed Colyseus really does (read from `node_modules`, 2026-12-07 — trust this over documentation)

Versions: `colyseus` 0.18.5, `@colyseus/core` 0.18.13, `@colyseus/tools` 0.18.3, `@colyseus/redis-presence` 0.18.4, `@colyseus/redis-driver` 0.18.2, `@colyseus/sdk` 0.18.2, `ioredis` 5.11.1 (transitive), Express 4.22.1.

- `new RedisPresence(url)` / `new RedisDriver(url)` take a URL string. Three steady Redis connections per process.
- `REDIS_URI` is read by Colyseus ONLY under `COLYSEUS_CLOUD`. On Render the two objects are constructed by us.
- `publicAddress` is written into each room's listing; `buildSeatReservation` copies it into the seat; the SDK then connects to `wss://<publicAddress>/<processId>/<roomId>` (`sdk/build/Client.mjs:274-283`). The scheme comes from the client's configured endpoint. Matchmake HTTP always goes to the configured endpoint.
- `isStandaloneMatchMaker` only skips registering the process for room creation. It does NOT prevent local creation: with no game process registered (or on a 2 s `ipc_timeout`) the default `selectProcessIdToCreateRoom` falls back to the local process (`MatchMaker.mjs:31-33, 255-261`). Hence AC 7's throwing selector.
- `static onAuth` runs on the process that serves the matchmake HTTP call and is silently SKIPPED if the room class is not defined there (`MatchMaker.mjs:509-523`). META must define all three rooms or the PV gate and the dev key stop running.
- A standalone matchmaker still needs a transport (`Server.listen` always binds one).
- Cross-process `createRoom` / `reserveSeatFor` / `remoteRoomCall` travel over presence pub/sub with a 2 s timeout (`COLYSEUS_PRESENCE_SHORT_TIMEOUT`). `matchMaker.query` on the Redis driver is global. `matchMaker.stats.fetchAll()` returns `{ processId, roomCount, ccu }` per process; `stats.getGlobalCCU()` exists.
- A crashed process's entry has no expiry; it is cleaned when another process boots or a call to it times out. The first create after a game-server crash may take 2 s.
- CORS: Colyseus answers every request (Express routes included) from `matchMaker.controller.getCorsHeaders(headers)`; the argument is a WHATWG `Headers` object, the default echoes ANY origin with credentials. The SDK sends `credentials: "include"`, so an override must return the exact origin.
- The SDK sends `Authorization: Bearer <client.auth.token>` on matchmake calls and `static onAuth(token, options, context)` receives it (`sdk/build/HTTP.mjs:144-146`, `core/build/MatchMaker.mjs:518`). Verify the exact client-side setter in the installed SDK before writing AC 16's code.
- Graceful shutdown is on by default (SIGTERM): it locks rooms and waits for every room to dispose with NO timeout, so Render's kill (`maxShutdownDelaySeconds`, max 300) ends a match that outlasts it. Document it; do not work around it.
- `@colyseus/tools` loads `/etc/environment` with OVERRIDE on import, and `.env.<NODE_ENV>` files. Check the chosen base image has no `/etc/environment` that shadows container env.
- `processId` is a new random id per boot; there is no option to set it.

### Render facts (docs read 2026-12-07; confirm the starred ones at build time)

- Removing a block does not delete the service; adding one creates it at the next sync of the Blueprint's branch (`main`). `type` and `region` cannot change after creation, and a renamed service is a NEW service — pick the names once.
- Docker: `runtime: docker`, `dockerfilePath`, `dockerContext` (default repo root — required for the npm workspaces build; do not set `rootDir`); the container must bind `0.0.0.0` on `PORT` (Render sets 10000); `NODE_ENV` is NOT set for Docker services. `RENDER_EXTERNAL_HOSTNAME` and `RENDER_GIT_COMMIT` are available at runtime; service env vars arrive as Docker build args. ★ Whether `RENDER_GIT_COMMIT` is also a build arg is undocumented — read it at runtime.
- `plan: standard` = 1 CPU / 2 GB, $25 (Render renamed plan IDs 2026-08-26; `standard` remains a supported alias, and the production block's `pro` is untouched either way).
- Every web service gets its own `onrender.com` hostname with WebSocket support; use `wss`.
- Key Value: `type: keyvalue`; `ipAllowList` required; internal URL is `redis://…:6379`, unauthenticated, same region only. ★ Plan id and price (`256mb`, about $10) and its connection limit — the two Render pages disagree; 2 META-or-GAME processes × 3 connections is far below either.
- Static site: no `plan` / `region`; `headers:` rules; ★ build-time `envVars` on a static site are not spelled out in the spec — if they do not reach the build, set `VITE_WS_URL` inline in `buildCommand`.
- ★ `fromService … property: hostport` for a web service: confirm it yields the INTERNAL address before using it for `HC_META_URL`; otherwise use the Meta API's public `https://` URL.
- `generateValue: true` generates once and keeps the value; env groups accept `value` or `generateValue` only.
- Autoscaling needs a Pro workspace; a multi-instance service is load-balanced at random with no sticky sessions — the reason a game server is one instance per service, forever.
- A deploy sends SIGTERM to the old instance 60 s after the new one is healthy, then kills it after `maxShutdownDelaySeconds`.

### What will bite

- **Staging between merges.** After this merges to `development` and before `render.yaml` reaches `main`, the old `hullcracker-dev` service keeps deploying `development` as ONE process, with the staging gate gone. It has `HC_STAGING_KEY`, not `HC_DEV_KEY`, so it runs open (still `noindex`). Say so in the PR description and the report to Eric; do not add a compatibility shim unless he asks.
- **The dev stack no longer tests production's shape** (amendment 10(e)). The one-process mode is covered only by local tests and smokes — do not let a split-only fix regress it.
- **Do not reach for a custom "play entry" endpoint.** Colyseus's matchmake routes on META are the play entry. A hand-written router would duplicate seat reservation.
- **Do not put anything slow on GAME.** The HTTP writer's POST is fire-and-forget off the tick, exactly where `recordMatch` is called today.
- **No pre-installing for Epic 14** (project rule): no Postgres client, no `@colyseus/auth` / `@colyseus/database` wiring, no login-token code. (`@colyseus/admin`, `auth` and `database` sit unused in `server/package.json` already — leave them; removing them is not this story.)
- **The versioned client** is proven here (AC 1(e)) and BUILT in 13.4. Leave the proof script; do not restructure the client build.
- **`/metrics` consumers:** `loadTest.mjs` and `metricsSmoke.mjs` read today's fields — keep their names and meanings.
- **Complexity ≤ 10** is a lint error: `initializeExpress` split by role is the place it will fire; one small function per role.
- **Local Docker.** `/usr/local/bin/docker` exists on Eric's machine. Use ports that do not collide with `:2567` / `:5173`; bring the stack down when done; never touch a server you did not start.

### Architecture compliance

- `game/world.ts` and `game/match.ts` keep zero Colyseus imports; nothing in `shared/` changes; no new wire message, so `PROTOCOL_VERSION` stays 117. If any step seems to need a wire change, stop and ask Eric.
- Everything spatial still leaves through `frames.ts`; this story adds no per-ship data to presence, the room listing or `/metrics` (counts and timings only).
- Bots still import no `world.js`.
- New server env is read in `roles.ts` only (`queueFill.ts` stays the one reader of `HC_QUEUE_BOT_FILL`).
- File names are lowerCamelCase; ~500 LOC soft cap.

### Testing (Eric's pyramid, functional style)

Unit (pure functions, contracts): role parsing incl. the failing cases; the selector (fewest rooms; throws on none; never the META process); CORS decision (allowed origin echoed exactly, foreign origin refused, unset = default); signature make / verify (tampered body, stale timestamp, wrong secret); ticket derivation (two processes with one secret agree; with none they do not); the metrics fold (sum and worst-of; an expired snapshot drops out); dev-key check (unset = open; wrong / missing = refused; compare is constant-time by construction). Integration: the HTTP writer against a stub server; the internal route's status codes. End to end: the smokes and `splitSmoke.mjs`. Never: a pinned string, a source-text pin, a wall-clock assertion, a ruled number. Every test and probe run has a hard time bound; every launched browser is muted.

### Previous story / git intelligence

- 13.1 (PR #390): build-time documents come from `client/vite.config.ts` plugins (`hc-crawlable`, `hc-adsense`); everything `seo/crawlable.ts` reaches must stay Node-safe. The Portal static build is that same `client` build — `robots.txt`, `sitemap.xml` and (with `VITE_ADSENSE_CLIENT`) `ads.txt` already land in `client/dist`.
- `playwright-core` is a client devDependency (`npx playwright-core install chromium firefox`); `client/scripts/perfLib.mjs` `launchMuted`.
- Recent commits are docs-only (PRs #399–#403: the three-services plan, the WDS site design, the 2026-12-07 correct-course). No code has moved under this story since 0.20.16.
- Create-story convention on this repo: its own branch and PR, one-line tracker stamps.

### Open Questions (for Eric; none blocks T1–T4)

1. **How a tester gets the dev key in.** The static Portal cannot run today's password page. Default written into AC 16: Eric hands out a link ending `#key=…`; the browser remembers it; no new screen. If he wants a visible key prompt instead, its look and words are his.
2. **Render service names** (they become the `onrender.com` hostnames and cannot be renamed without making new services). Default: `hullcracker-dev-portal`, `hullcracker-dev-meta`, `hullcracker-dev-game-us1`, `hullcracker-dev-kv`.
3. **Staging runs open between the two merges** (see What will bite). Default: accept it and say so.
4. **The CLAUDE.md Deploy edit** — asked at T9 with the exact lines (AC 26).

### References

- `_bmad-output/planning-artifacts/epics.md` § Epic 13 standing constraints; § Story 13.3 (2026-12-02 text)
- `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` amendments 9, 10, 11
- `_bmad-output/planning-artifacts/sprint-change-proposal-2026-12-02.md`; `sprint-change-proposal-2026-11-30.md` §3
- `_bmad-output/game-architecture.md` § Amendment 2026-12-01 — The Website and Three Services (topology, rules 1–8, the 2026-08 hosting re-check, server weight)
- `render.yaml`; `docs/deploy.md`
- Installed source cited above under `node_modules/@colyseus/{core,tools,sdk,redis-presence,redis-driver}/build/`
- Render docs: blueprint-spec, infrastructure-as-code, docker, key-value, web-services, websocket, scaling, deploys, compute-plans-update

### Project Structure Notes

- New: `server/src/roles.ts`, `server/src/devKey.ts`, `server/src/internal/matchResult.ts`, `server/scripts/splitSmoke.mjs`, `docker/meta.Dockerfile`, `docker/game.Dockerfile`, `docker/compose.split.yml`, `.dockerignore`, `_bmad-output/implementation-artifacts/spec-13-3-three-services.md`.
- Deleted: `server/src/stagingGate.ts`, `server/src/__tests__/stagingGate.test.ts`.
- `docs/codebase-map.md` is archived; do not sync it.

### Project Context Rules (from `_bmad-output/project-context.md` + CLAUDE.md)

- Eric is the requirement: no invented mechanics, copy or visible UI; ask with AskUserQuestion, in plain words.
- Halt on any error and surface it; never work around it. The opening test's halt (AC 1) is this rule.
- Branch from `development`; one PR at the end, committed and pushed continuously; never merge without Eric's explicit order.
- `render.yaml` is live config: changes go in the file, never the dashboard or API. Never touch the production block.
- The server boots from `server/`; smokes need `HC_DEV_OPTIONS=1`; `matchSmoke` / `weaponsSmoke` pass first-try before the PR.
- `npm run check` once at the end; scoped workspace tests while building; complexity ≤ 10.
- A dependency lands in the story that mounts it; frameworks stay current.
- Numbers (version, cycle, amendment) are taken at PR time after `git fetch`; amendment files are append-only; trackers get one-line stamps; the merge step stamps the row `done`.
- Tests assert contracts; a test restating a ruled number or a string is deleted, never re-based.
- Keep CLAUDE.md small: edit only what Eric OKs.
- Never launch batch sims unprompted; the capacity run is this story's AC and is bounded.
- Dev servers only in your own worktree, killed after; no performance verdict from a Vite dev build or from Eric's machine — the capacity number comes from the hosted server.

## Dev Agent Record

### Agent Model Used

### Debug Log References

### Completion Notes List

- 2026-12-07 create-story: Ultimate context engine analysis completed - comprehensive developer guide created.

### File List
