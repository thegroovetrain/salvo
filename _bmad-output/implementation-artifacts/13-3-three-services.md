---
baseline_commit: 636280ca
---
# Story 13.3: Three Services

Status: review

<!-- Created 2026-12-07 by gds-create-story; rewritten three times that sitting and once on 2026-12-08, each time on Eric's ruling (epic-13 amendment 12 (a)–(j)). This file is built from Eric's quoted words. The agent-written passages that contradicted him were removed from epics.md, game-architecture.md and the Epic 13 rulings file on 2026-12-08. -->

## Story

As the operator (Eric),
I want the app split into three services with three separate concerns — the Web Portal, the Meta API / Matchmaking, and the Game Servers —
so that each does one job, a game server only ever hosts games, and capacity grows by adding game servers.

## Eric's words (the spec)

- 2026-12-01: *"It seems I need 3 separate services. 1) Static Client & Web Portal … 2) Meta and Platform API … stateless HTTP/rest service backed by postgres/redis. Can scale on its own horizontally via render automatically if needed. 3) Real-time game servers … spun up per region (in this case, just US right now)"*
- 2026-12-02: *"We're splitting into 3 services in the dev environment. 1) Portal - becomes a render static site 2) Meta API/Matchmaking Redis - becomes a docker image that runs on a Render standard server … 3) Game Server - becomes a docker image that runs on a render standard server. the database used by the meta API will be a managed Postgres. we'll have render build the images based on Dockerfiles in the repo."* — *"Changed my mind on redis. Lets use render's option."* — *"the current render file gets updated to reflect the new dev environment."*
- 2026-12-07: *"WE. ARE. SPLITTING. THIS. APP. INTO. SEPARATE. SERVICES. WITH. SEPARATE. CONCERNS."* — *"I DO NOT WANT THE MONOLITH ANYMORE."* — the single `npm run dev` that runs the whole stack *"is going bye bye. Forever."* — *"Jujst do compose. I need this easily runnable locally for dev purposes."* — *"Production is fucking frozen. This needs to work LOCALLY, then we get my render dev environment set up, then by the time this goes to production we are ready to swap servers."*
- 2026-12-08: *"Each game server is just the game server, it does not get its own queue, it does not get its own whatever, it just hosts games. We are linking them through redis."* — *"We are splitting into three services with three separate concerns: The Web Portal (a static site), The Meta API/Matchmaking (two things: a web app and redis), and Game Servers (there could eventually be more than one... this is JUST THE GAME SERVER. THATS IT. IT HAS NO OTHER CONCERNS.)"*

## The three services

| Service | Where | Its concern | Never |
|---|---|---|---|
| **Web Portal** | `client/` → Render Static Site | the pages and the game client | any server code |
| **Meta API / Matchmaking** | `meta/` (NEW package, own Dockerfile) — a web app + Redis | everything before and around a match: the door, the queue, private lobbies, forming a match and choosing the game server for it, the live counts, taking match results | run a match; hold a tick |
| **Game server** | `server/` (own Dockerfile), one or more | host games: it is told "run this match for these captains", runs it, reports the result | a queue, a lobby, a public "let me in" door, a page, a database |

**Linked through Redis.** The Meta API and the game servers talk only through Redis: each game server announces itself and how busy it is; the Meta API sends "host this match" to one of them and gets the seats back; the game server sends the match result back the same way. A game server exposes one thing to the browser: the match's WebSocket.

How a captain reaches a match:

1. The browser tells the Meta API it wants to play (queue, solo vs AI, or a lobby). The Meta API holds the queue and the lobbies — their state lives in Redis.
2. When a match is ready, the Meta API picks a game server and tells it, through Redis, to host the match for those captains. The game server creates the match and answers with a seat for each captain.
3. The Meta API hands each browser its seat. The seat names the game server; the browser connects straight to it and plays.
4. A reload goes straight back to that game server (the browser remembers its address beside the resume token).
5. At match end the game server sends the result to the Meta API through Redis.

**The agent's reading where Eric's words stop — NOT ruled; see Open Questions:**

- *"stateless HTTP/rest service"* is taken literally: the Meta API holds no WebSocket. The browser asks it for the queue's and lobby's live numbers about once a second (today's queue already updates once a second).
- The game server keeps using Colyseus for the match's own socket, seats and resume. The Meta API does not use Colyseus at all.

**Size, stated plainly:** this is a large story. The queue and the private lobby are Colyseus rooms inside the game server today; they are rebuilt as Meta API routes over Redis, and the client's queue and lobby networking is rewritten to match. Their decision logic (`queue.ts`, `queueFill.ts`, `lobby.ts`) is already pure and moves as it is.

## Order (Eric's)

1. **Local.** Everything runs and passes on the Compose stack.
2. **The Render dev environment**, set up with Eric once local works.
3. **Production swaps** when this goes to production — Eric's step. Production is frozen until then: nothing here is merged to `main`, and no all-in-one code is kept alive for it.

## Scope

- **In:** the `meta/` package (door, queue, lobbies, match forming, server choice, live counts, results intake); the game server reduced to hosting games (queue room, lobby room, page-serving, public matchmake door, `/liveness`, `/lobby/resolve`, the staging gate all removed from it); the Redis link; the client's queue / lobby / play networking against the Meta API; Dockerfiles; the Compose stack; `render.yaml`'s dev side; the opening test; the capacity number; docs.
- **Out:** production and `main`; Postgres (14.1); sign-in (14.2); the site shell and client split from `pixi.js` (13.4); the play-flow UI redesign (13.5 — this story keeps today's screens and only changes what they talk to); any visible UI or copy change; the sim, `world.ts`, `match.ts`, `frames.ts`, perception; Kubernetes.

## Acceptance Criteria

### A. The opening test (first; any failure halts the story and is surfaced to Eric)

1. Before the queue and lobby are rebuilt, a thin slice proves the link on the Compose test profile (Redis, two Meta API instances, two game servers, the Portal): `scripts/stackSmoke.mjs` prints one PASS / FAIL line each for:
   - (a) Redis carries the link: both game servers' announcements are seen by both Meta API instances; a stopped game server drops out within its expiry.
   - (b) "Host this match": a Meta API instance asks a chosen game server through Redis, gets seats back, and two scripted captains connect to that server and receive frames. Asked through instance A and through instance B, with the same result.
   - (c) A reload reaches the right game server: with matches on both, a resume goes to the server holding the ship; a forged or replayed token is refused.
   - (d) CORS: the Portal's origin is allowed by the Meta API; a foreign origin is not.
   - (e) A client built at commit X and served from the Portal's origin plays on a game server whose `/health` reports `build: X` (headless Chromium, muted).
2. **Hosted half** (step 2 of the order, with Eric): (a), (c), (d), (e) on the Render dev environment with Render Key Value; (b) with one Meta API instance. Recorded in the spec.
3. **Capacity:** how many full 16-hull matches one Standard game server holds — `tickCost.mjs` old vs new locally (per-match cost unchanged), then a bounded live load run on the hosted game server (never more than 99 matches) adding concurrent 16-hull bot-filled matches until its tick p95 passes the existing 40 ms bar. The number goes in the spec, `docs/deploy.md`, and becomes that server's `HC_CAPACITY`.
4. "Local works" (everything but AC 2–3) is the first checkpoint, reported to Eric. The row stays `review` until AC 2–3 have run.

### B. The Meta API / Matchmaking (`meta/`)

5. Its own npm workspace: `package.json`, `tsconfig.json`, `src/`, tests, `meta/Dockerfile`. It imports nothing from `server/` and no Colyseus package; from `shared` it may import `CONFIG`, types and pure helpers only. An ESLint rule enforces it.
6. **Stateless.** Everything it knows between requests is in Redis; any instance can answer any request (AC 1(b)). Work that must happen once (a queue's timer expiring, a lobby's countdown) is taken under a Redis lock so two instances never form the same match twice.
7. **The door.** With `HC_DEV_KEY` set, every play, queue and lobby request needs `Authorization: Bearer <key>` (constant-time compare); 401 otherwise. The protocol-version gate (`pv`) and the per-IP create throttle move here too, the throttle counted in Redis. `/liveness`, `/metrics`, `/health` stay open.
8. **The queue** lives here: join, leave, and a status read the browser polls. The policy is today's `queueStep` / `queueFillSettings`, moved unchanged (`HC_QUEUE_BOT_FILL` is now the Meta API's setting). A captain who stops polling is dropped after a short expiry. When the policy says form, the Meta API forms the match (AC 10).
9. **Private lobbies** live here: create (the code minted and reserved in Redis, so a code is unique across the whole stack), join by code, ready, seed, bot fill, start, leave, and a state read the browser polls. The policy is today's `LobbyPolicy`, moved unchanged; the refusals keep today's words (`NO SUCH LOBBY`, `MATCH STARTED`, `LOBBY FULL`).
10. **Forming a match.** The Meta API picks the live game server in the region with the most room under its `HC_CAPACITY`, sends it "host this match" through Redis (the options the arena takes today: expected captains, bot fill, mode, map seed; and each captain's name, hull, horn, shift), waits a bounded time for the seats, and stores each captain's seat for their next poll. No live server, a refusal or a timeout → every captain gets today's `could not start a match — please try again`. Solo vs AI is the same path with one captain.
11. **Live counts:** `GET /liveness` returns today's `LivenessPayload` shape — the queue from its own state, live games and players from the game servers' announcements, plus the home-viewer count (the `?c=<tabId>` poll, in Redis with today's 30 s expiry). `GET /metrics`: one entry per live game server and the totals. `GET /health`: `{ ok, version, build }`.
12. **Results intake:** the Meta API takes each `MatchRecord` a game server sends through Redis exactly once and logs one `match.result` line with counts only (14.1 gives it a store).
13. Settings in one module: `PORT`, `REDIS_URL` (required), `HC_DEV_KEY`, `HC_PORTAL_ORIGIN` (CORS: exact origins only), `HC_QUEUE_BOT_FILL`, `HC_REGION`. A missing required setting fails the boot with a clear line.

### C. The game server (`server/`) — it only hosts games

14. **Removed from the game server:** `StandardQueueRoom`, `LobbyRoom` and their schema; `formArena.ts`; `lobbyTicket.ts`; `createThrottle.ts` / `soloThrottle.ts`; `liveness.ts`'s and `lobbyResolve.ts`'s routes; `stagingGate.ts`; `robots.ts`; `express.static`; `queue.ts`, `queueFill.ts`, `lobby.ts` (moved to `meta/`). Their tests move or are deleted with them.
15. **No public door.** The arena room's `static onAuth` refuses every public create or join (the dev-only direct door under `HC_DEV_OPTIONS=1` stays, for the smokes). A captain enters a match only with a seat the game server issued on the Meta API's request, or by resuming.
16. **The link.** With `REDIS_URL` set the game server: announces itself every 2 s with an expiry (public address — `HC_PUBLIC_ADDRESS`, else Render's `RENDER_EXTERNAL_HOSTNAME`; region; build; `HC_CAPACITY`; match and player counts; tick p50 / p95 / max); answers "host this match" by creating the arena and reserving the seats with Colyseus's own calls, exactly as `formArena` does today, and replying with the seats; sends each `MatchRecord` at match end. Counts and timings only in the announcement — nothing per-ship, no callsigns. All of it runs off the tick; a Redis failure logs and never touches a match. The options that arrive over the link are trusted (they replace the lobby trust ticket), and still pass `sanitizeRoomOptions`.
17. It keeps `/health` (`{ ok, version, region, build }`) and `/metrics` (its own process), and Colyseus's resume route. `@colyseus/monitor` / `@colyseus/playground` load only outside production. Nothing in `game/` changes: `world.ts` and `match.ts` keep zero Colyseus imports; `tickCost.mjs` per match is unchanged old vs new.

### D. The client

18. The client talks to the Meta API for everything before a match — play, queue join / leave / status, lobby create / join / actions / state, liveness, the server probe — at `VITE_META_URL` (required at build; a build without it fails with a clear line). It connects to a game server only by consuming the seat it was handed, and resumes straight to the remembered address. The same-host path (`wsEndpoint()`'s `location.host` fallback, `VITE_WS_URL`) is deleted. **Every screen looks and reads exactly as today** (queue window, lobby, home notice, a failed join): only what they talk to changes.
19. **How the browser holds the dev key** *(agent default pending Eric — Open Questions 3)*: read once from the page URL's fragment (`#key=…`), kept in `localStorage`, stripped from the address bar. No new UI and no new words. Locally no key is set, so none is needed.
20. `PROTOCOL_VERSION` is bumped: the queue and lobby messages and the lobby schema leave the Colyseus wire (they are HTTP shapes now). This is the story "finding otherwise".

### E. Images, local, Render

21. **One Dockerfile per program:** `meta/Dockerfile` (builds `shared` + `meta` — no `server`, no `client`), `server/Dockerfile` (builds `shared` + `server`), `client/Dockerfile` (the Portal, for local only; on Render it is a Static Site). Repo root as context, multi-stage, production dependencies only at runtime, `ENV NODE_ENV=production`, pinned Node 22, exec-form `CMD`. A `.dockerignore`.
22. **Local is Docker Compose, and it must be easy.** `compose.yml` at the repo root:
    - **Everyday dev — one command:** Redis, one Meta API, one game server, the Portal; each reloads on save (the Portal runs Vite's dev server, on `http://localhost:5173` as today). Needs only Docker: no env file to hand-make, working local-only defaults.
    - **Test profile:** two Meta API instances, two game servers, the Portal as a built static site — production-shaped images, no reload. AC 1 and the smokes run here.
    - One command down. The old root `dev`, `dev:server`, `dev:client` scripts are removed (CLAUDE.md's Commands block is part of the edit proposed to Eric at T9); whether the name `npm run dev` is reused to start Compose is Open Questions 5.
    - Reload-on-save inside containers is proven on day one (client and game server) before anything is built on it.
23. **Smokes.** `matchSmoke` and `weaponsSmoke` (the dev door, straight at a game server) pass first-try against a game server in the stack. `queueSmoke`, `lobbySmoke`, `soloSmoke`, `livenessSmoke`, `reconnectSmoke` and `metricsSmoke` are rewritten to go through the Meta API and pass on the stack; `loadTest.mjs` likewise.
24. **`render.yaml`:** the `hullcracker-dev` block is replaced by the dev stack, all from `development`, region `oregon`: Portal (`runtime: static`, `X-Robots-Tag: noindex`, `VITE_META_URL`); Meta API (`runtime: docker`, `./meta/Dockerfile`, `plan: standard`, `healthCheckPath: /health`, `HC_QUEUE_BOT_FILL: "60"`, `HC_DEV_KEY` generated by Render); one game server (`runtime: docker`, `./server/Dockerfile`, `plan: standard`, `numInstances: 1`, `healthCheckPath: /health`, `maxShutdownDelaySeconds: 300`, `HC_REGION: us`; never autoscaled; its `onrender.com` hostname is its public address); Key Value (`type: keyvalue`, `ipAllowList: []`, `maxmemoryPolicy: noeviction`); `REDIS_URL` on both by `fromService`; a commented block for a second game server; no Postgres. The production block is not edited; the header says production is frozen and this commit must not be deployed to it. Nothing is created or billed until Eric sets the environment up (Open Questions 2).

### F. Records and gates

25. `docs/deploy.md` and `project-context.md` describe the three services and the local stack. (`epics.md`, `game-architecture.md` and the Epic 13 rulings file were already corrected on 2026-12-08; the wrong text is removed, not kept.) **CLAUDE.md:** once the rework is built and passing (never before), the dev run PROPOSES the edit to Eric with the exact new lines — Deploy, Commands, the Stack line and any invariant that names the queue or the pages on the server — and applies it only on his OK. Eric, 2026-12-08: *"We will update the claude md after the app has … been reworked."*
26. Tests: the moved pure policies keep their unit tests; new unit tests on server choice, the lock, the liveness fold, settings parsing, the CORS decision; integration on the Meta API routes over a fake Redis; the smokes end to end. No pinned copy, no source-text pin, no ruled number. Root `check` / `build` / `test` and ESLint cover `meta/`.
27. `npm run check` green once at the end; smokes first-try; version +1 patch and cycle / amendment numbers taken at PR time; one-line tracker stamps; `spec-13-3-three-services.md` written.

## Tasks / Subtasks

- [x] **T1. Skeleton** (AC 5, 13, 21, 22): `meta/` boots with `/health`; the three Dockerfiles; `compose.yml`; reload-on-save proven.
- [x] **T2. The link, thin** (AC 16, 10): announce; "host this match" and the reply; the client consuming a handed seat.
- [x] **T3. The opening test, local** (AC 1). **HALT and report to Eric on any FAIL.**
- [x] **T4. The queue in the Meta API** (AC 6, 8) and the client's queue networking (AC 18).
- [x] **T5. Lobbies in the Meta API** (AC 9) and the client's lobby networking (AC 18).
- [x] **T6. The door, throttle, liveness, metrics, results** (AC 7, 11, 12, 19).
- [x] **T7. Strip the game server** (AC 14, 15, 17); bump `PROTOCOL_VERSION` (AC 20).
- [x] **T8. Smokes** (AC 23). **Checkpoint: report "local works" to Eric.**
- [x] **T9. `render.yaml`, docs, spec, trackers, gate** (AC 24–27); then, with the rework built and passing, propose the CLAUDE.md edit to Eric (AC 25).
- [ ] **T10. The Render dev environment, with Eric** (AC 2, 3).

## Dev Notes

### Current state of what moves

| Today (all inside `server/`) | Becomes |
|---|---|
| `rooms/StandardQueueRoom.ts` (353 lines): Colyseus room; pool array; 1 Hz `MSG.queueStatus` to each pooled socket; calls `formArena` | Meta API queue routes over Redis; the browser polls |
| `rooms/queue.ts` (`queueStep`), `rooms/queueFill.ts` — pure, import only `CONFIG` | moved to `meta/` unchanged, with their tests |
| `rooms/LobbyRoom.ts` (396 lines): Colyseus room + `LobbyState` schema; `MSG.lobbyReady / lobbySeed / lobbyBotFill / lobbyStart`; metadata `{ code, phase }` | Meta API lobby routes over Redis; the browser polls |
| `rooms/lobby.ts` (`LobbyPolicy`, `mintCode`, `normalizeCode`, `cleanSeedText`) — pure; a module-level `reservedCodes` set | moved to `meta/`; the reserved set becomes Redis |
| `rooms/formArena.ts`: `matchMaker.createRoom('arena', opts)` → `reserveMultipleSeatsFor` → `buildSeatReservation` → `client.send(MSG.seat, …)`; seat `options` = `{ name, cls, horn }`, seat `auth` carries `shift` | the three `matchMaker` calls run on the game server when "host this match" arrives; the seats go back over Redis; the Meta API hands them out |
| `rooms/lobbyTicket.ts`: per-process secret that lets an arena trust `botFill` / `mode` / `mapSeed` (`roomOptions.ts:400-409`) | deleted — only the link can create an arena |
| `rooms/createThrottle.ts`, `soloThrottle.ts`: per-IP create limit (`HC_SOLO_CREATE_LIMIT`) in process memory | the Meta API, counted in Redis |
| `liveness.ts` (`foldLiveness`, `/liveness`, home viewers in a presence hash), `lobbyResolve.ts` | the Meta API; `LivenessPayload` (`shared/src/types.ts`) keeps its shape |
| `stagingGate.ts` (+ source-pin test), `robots.ts` (+ source-pin test), `express.static(client/dist)` in `app.config.ts` | deleted |
| `ArenaRoom.ts` `static onAuth` (:210-253): version gate → staging gate → `solo` door / dev door | refuses all public doors but the dev one |
| `game/accountWriter.ts` `createAccountWriter()` → `NullWriter`; `ArenaRoom.handOverRecord` (:1377-1400) | a writer that sends the record over the link; `handOverRecord` untouched |
| `client/src/net/connection.ts` (635 lines), `net/lobby.ts` (413), `net/liveness.ts`, `net/resumeToken.ts` | queue / lobby / play against the Meta API; seat consumption and resume kept |

### Facts read from the installed packages (2026-12-07)

- `colyseus` 0.18.5, `@colyseus/core` 0.18.13, `@colyseus/tools` 0.18.3, `@colyseus/sdk` 0.18.2; `ioredis` 5.11.1 is present only as a transitive package — declare the Redis client where it is used (`meta/`, `server/`).
- A seat is `{ name, sessionId, roomId, processId, publicAddress? }`. With `publicAddress` set on the game server's Colyseus options, the SDK's `consumeSeatReservation` connects to `wss://<publicAddress>/<processId>/<roomId>`; the address is a bare host, no scheme. Confirm the SDK can consume a seat that was not issued through its own matchmake call (it takes the seat object) before T2 relies on it — this is the first thing AC 1(b) proves.
- Colyseus's seat reservations expire quickly if unclaimed: check the installed default against a one-second poll and raise the arena's reservation time if needed, by measurement.
- SDK auto-reconnect reuses the socket's own URL (which already names the game server); the manual `client.reconnect(token)` posts to `/matchmake/reconnect/<roomId>` on the client's configured endpoint — so the resume client must be built on the game server's address.
- `@colyseus/tools` allows only these config keys: `displayLogs, options, rooms, routes, initializeTransport, initializeExpress, initializeGameServer, beforeListen`; it loads `/etc/environment` with override on import (check the base image).
- Colyseus's CORS hook (`matchMaker.controller.getCorsHeaders`, takes a WHATWG `Headers`) echoes ANY origin by default; restrict the game server's to the Portal origin too.
- SIGTERM: Colyseus waits for every room to finish with no time limit; Render kills after `maxShutdownDelaySeconds` (max 300). A game-server deploy ends longer matches. Document it.

### Render facts (docs read 2026-12-07; confirm starred ones at the Render step)

- Render reads `render.yaml` only from the Blueprint's branch (`main` today); a removed block does not delete its service; a renamed service is a new service.
- Docker services: repo root as context; bind `0.0.0.0` on `PORT`; `NODE_ENV` is not set for you; `RENDER_EXTERNAL_HOSTNAME` and `RENDER_GIT_COMMIT` exist at runtime. `standard` = 1 CPU / 2 GB, $25.
- Key Value: internal URL `redis://…:6379`, same region. ★ plan id and price (about $10).
- ★ Static-site build-time `envVars` are not spelled out — if they do not reach the build, set `VITE_META_URL` inline in `buildCommand`.
- A multi-instance service is load-balanced at random with no sticky sessions: fine for the stateless Meta API, never for a game server.

### What will bite

- **The old staging host dies at merge.** `hullcracker-dev` deploys `development`; after this story the game server serves no site. QA is local until the Render dev environment exists. Tell Eric before the merge.
- **Polling and presence.** A queue or lobby member is "here" only while their polls arrive. Pick the expiry from measurement (background tabs throttle timers), and make sure a slow poll never drops a captain whose match just formed.
- **Exactly-once forming** with two Meta API instances is the hard part of AC 6; the test profile's AC 1(b) and the rewritten `queueSmoke` must run with both instances taking requests.
- **Do not change a screen.** 13.5 redesigns the play flow; here the queue window and lobby keep every word and number.
- **Game design is untouched:** queue timer, bot fill, lobby rules, caps — all from `CONFIG` and the moved policies. No new tunable.
- **No pre-installing for Epic 14.** No Postgres client, no login code.
- **Complexity ≤ 10**; one small handler per route; ~500 LOC per file.
- **Local Docker** is installed (`/usr/local/bin/docker`); take the stack down after a run; never touch a container you did not start.

### Open Questions (for Eric)

1. **Does the Meta API hold a live connection to the browser?** Agent's reading of *"stateless HTTP/rest service"*: no — the browser asks about once a second for queue and lobby numbers. If he wants them pushed live, the Meta API has to hold connections; that changes T4–T5.
2. **How the Render dev services get created** when nothing goes to `main` (a Blueprint pointed at `development`, or his own way). At the Render step.
3. **How a tester gets the dev key in.** Default: a link ending `#key=…`. At the Render step.
4. **Render service names.** Default: `hullcracker-dev-portal`, `hullcracker-dev-meta`, `hullcracker-dev-game-us1`, `hullcracker-dev-kv`. At the Render step.
5. **`npm run dev`:** removed outright, or the name reused to start the Compose stack. Default: reused.
6. **The CLAUDE.md edit** — proposed at T9, after the rework, as exact lines for his OK.

### References

- `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` amendment 12 (a)–(j) — Eric's rulings for this story; amendments 9–11 where 12 does not supersede them
- `_bmad-output/planning-artifacts/sprint-change-proposal-2026-11-30.md`, `sprint-change-proposal-2026-12-02.md` — Eric's quoted words only; their mechanism text is an agent's
- `render.yaml`; `docs/deploy.md`

### Project Structure Notes

- New: `meta/` (workspace), `meta/Dockerfile`, `server/Dockerfile`, `client/Dockerfile`, `compose.yml`, `.dockerignore`, `scripts/stackSmoke.mjs`, `server/src/link.ts` (announce / host-match / results), `spec-13-3-three-services.md`.
- The shapes both sides of the link share (announcement, host-match request and reply, result envelope) are types in `shared/src/` — types only, no Node code.
- Deleted from `server/`: see AC 14.

### Project Context Rules (from `_bmad-output/project-context.md` + CLAUDE.md)

- Eric is the requirement. Only his own words are rulings; text an agent wrote in an artifact is not his approval. When he names a technology or a shape, that is the spec.
- Halt on any error and surface it. Branch from `development`; one PR; never merge without his order; nothing to `main`.
- `render.yaml` is live config; never the dashboard or API; production is frozen.
- The server boots from `server/`; the dev-door smokes need `HC_DEV_OPTIONS=1`.
- `npm run check` once at the end; complexity ≤ 10; a dependency lands in the story that mounts it.
- Numbers at PR time; amendment files append-only; one-line tracker stamps.
- Tests assert contracts; never a pinned string or ruled number.
- No visible UI or copy without Eric. Keep CLAUDE.md small.
- The capacity run is bounded; no performance verdict from Eric's machine.

## Dev Agent Record

### Agent Model Used

Claude Fable 5.2, orchestrating Fable and Opus subagents.

### Debug Log References

- Per-task results are in the commit messages `b3582d33` (T1) … `3df68f27` (amendments 14–15) and in `spec-13-3-three-services.md` ("Smokes", "Measurements").
- Docker Desktop bind mounts dropped atomic saves to the file watchers; the dev containers poll instead (spec, dev-run decision 1).

### Completion Notes List

- 2026-12-08 create-story: rewritten from Eric's words — three services; matchmaking (queue, lobbies) in the Meta API; game servers only host games; linked through Redis; local on Compose; production frozen (epic-13 amendment 12).
- 2026-12-08 dev-story: local works. Three programs (`client/` Portal, `meta/` Meta API / Matchmaking, `server/` game server) linked only through Redis; Compose dev and test stacks; every smoke passes on the test stack; `PROTOCOL_VERSION` 118.
- Amendments taken during the run **supersede** named ACs: 13 (pushed live, not polled) — the "browser polls" clauses of the story, AC 8, AC 9; 14 (minimum endpoints) — AC 7's and AC 11's and AC 17's `/metrics` and `metricsSmoke` in AC 23; 15 (everything waits; the waiting window) — AC 10's no-room failure and AC 18's "every screen as today" for the queue window and the solo wait.
- `render.yaml`: the dev stack replaces the staging block; the production block is byte-identical. `HC_CAPACITY: "8"` is a placeholder until AC 3.
- Open: T10 (AC 2–3 on Render with Eric); the CLAUDE.md edit is proposed to Eric, not applied; threads in `deferred-work.md` (2026-12-08 section).

### File List
Changes from baseline `636280ca` (`git diff --name-status 636280ca HEAD`, plus the T9 records). A = added, M = modified, D = deleted, R = moved.

**Root**
- A `.dockerignore`, `compose.yml`, `compose.test.yml`, `scripts/stackSmoke.mjs`
- M `package.json`, `package-lock.json`, `eslint.config.js`, `render.yaml`
- A `admission-screens/lobby-countdown.png`, `admission-screens/lobby-finalizing.png`, `admission-screens/queue-finalizing.png`, `admission-screens/queue-finding.png`, `admission-screens/solo-finalizing.png`

**docs / records**
- M `docs/deploy.md`
- M `_bmad-output/project-context.md`, `_bmad-output/game-architecture.md`, `_bmad-output/gds-workflow-status.yaml`
- A `_bmad-output/implementation-artifacts/13-3-three-services.md`, `_bmad-output/implementation-artifacts/spec-13-3-three-services.md`
- M `_bmad-output/implementation-artifacts/epic-13-context-amendments.md`, `_bmad-output/implementation-artifacts/sprint-status.yaml`, `_bmad-output/implementation-artifacts/deferred-work.md`
- M `_bmad-output/planning-artifacts/epics.md`, `_bmad-output/planning-artifacts/gdds/gdd-Hullcracker.io-2026-07-16/gdd.md`, `_bmad-output/planning-artifacts/sprint-change-proposal-2026-11-30.md`, `_bmad-output/planning-artifacts/sprint-change-proposal-2026-12-02.md`, `_bmad-output/planning-artifacts/sprint-change-proposal-2026-12-07.md`
- M `design-artifacts/E-Development/deliveries/DD-001-site-shell.yaml`, `design-artifacts/E-Development/deliveries/DD-002-play-flow.yaml`, `design-artifacts/E-Development/test-scenarios/TS-002-play-flow.yaml`

**shared/**
- A `shared/src/link.ts`, `shared/src/metaApi.ts`, `shared/src/__tests__/metaApi.test.ts`
- M `shared/src/index.ts`, `shared/src/constants.ts`, `shared/src/types.ts`, `shared/src/sim/seedText.ts`

**meta/** (new workspace)
- A `meta/Dockerfile`, `meta/package.json`, `meta/tsconfig.json`, `meta/vitest.config.ts`
- A `meta/src/app.ts`, `buildInfo.ts`, `chooseServer.ts`, `cors.ts`, `countersPort.ts`, `countersRedis.ts`, `createThrottle.ts`, `devRoutes.ts`, `door.ts`, `formMatch.ts`, `index.ts`, `line.ts`, `linePort.ts`, `lineRedis.ts`, `linkPort.ts`, `linkRedis.ts`, `liveness.ts`, `lobbyForming.ts`, `lobbyPort.ts`, `lobbyRedis.ts`, `lobbyRoutes.ts`, `lobbyService.ts`, `lobbyStreams.ts`, `log.ts`, `play.ts`, `pushPort.ts`, `pushRedis.ts`, `queuePort.ts`, `queueRedis.ts`, `queueRoutes.ts`, `queueService.ts`, `queueStreams.ts`, `redis.ts`, `registry.ts`, `results.ts`, `settings.ts`, `sse.ts`, `streamHub.ts` (all under `meta/src/`)
- R `server/src/rooms/lobby.ts` → `meta/src/lobby.ts`; `server/src/rooms/queue.ts` → `meta/src/queue.ts`; `server/src/rooms/queueFill.ts` → `meta/src/queueFill.ts`; `server/src/__tests__/queue.test.ts` → `meta/src/__tests__/queue.test.ts`
- A `meta/src/__tests__/`: `door.test.ts`, `doorKey.test.ts`, `fakeCounters.ts`, `fakeLine.ts`, `fakeLink.ts`, `fakeLobby.ts`, `fakeQueue.ts`, `harness.ts`, `health.test.ts`, `httpHarness.ts`, `joinLimit.test.ts`, `line.test.ts`, `link.test.ts`, `liveness.test.ts`, `lobby.test.ts`, `lobbyForming.test.ts`, `lobbyHarness.ts`, `lobbyRoutes.test.ts`, `lobbyService.test.ts`, `queueFill.test.ts`, `queueHeld.test.ts`, `queueRoutes.test.ts`, `queueService.test.ts`, `queueStreams.test.ts`, `routes.test.ts`, `settings.test.ts`, `solo.test.ts`

**server/**
- A `server/Dockerfile`, `server/src/admission.ts`, `cors.ts`, `devTick.ts`, `link.ts`, `linkHost.ts`, `linkLoad.ts`, `linkRedis.ts`, `linkSeed.ts`, `serverSettings.ts`, `rooms/linkTicket.ts` (under `server/src/`)
- M `server/package.json`, `server/src/app.config.ts`, `index.ts`, `log.ts`, `metrics.ts`, `game/accountWriter.ts`, `game/world.ts` (comments only), `rooms/ArenaRoom.ts`, `rooms/roomOptions.ts`
- D `server/src/liveness.ts`, `lobbyResolve.ts`, `robots.ts`, `stagingGate.ts`, `rooms/LobbyRoom.ts`, `rooms/StandardQueueRoom.ts`, `rooms/createThrottle.ts`, `rooms/formArena.ts`, `rooms/lobbyTicket.ts`, `rooms/soloThrottle.ts`, `rooms/schema/LobbyState.ts`
- A tests `server/src/__tests__/admission.test.ts`, `arenaDoor.test.ts`, `arenaListing.test.ts`, `devTick.test.ts`, `link.test.ts`, `linkSeed.test.ts`
- M tests `server/src/__tests__/colyseus018.test.ts`, `metrics.test.ts`, `operability.test.ts`, `roomOptions.test.ts`, `solo.test.ts`, `weighting.test.ts`
- D tests `server/src/__tests__/liveness.test.ts`, `lobby.test.ts`, `queueFill.test.ts`, `robots.test.ts`, `soloThrottle.test.ts`, `stagingGate.test.ts`
- A scripts `server/scripts/admissionSmoke.mjs`, `doorSmoke.mjs`, `failureSmoke.mjs`, `stackLib.mjs`
- M scripts `server/scripts/livenessSmoke.mjs`, `loadTest.mjs`, `lobbySmoke.mjs`, `matchSmoke.mjs`, `queueSmoke.mjs`, `reconnectSmoke.mjs`, `soloSmoke.mjs`, `batchsim/poolReadouts.ts`
- D `server/scripts/metricsSmoke.mjs`

**client/**
- A `client/Dockerfile`, `client/src/net/devKey.ts`, `net/meta.ts`, `net/metaStream.ts`, `net/queue.ts`, `client/src/__tests__/devKey.test.ts`
- M `client/vite.config.ts`, `client/vitest.config.ts`, `client/src/main.ts`, `net/connection.ts`, `net/liveness.ts`, `net/lobby.ts`, `net/resumeToken.ts`, `ui/home.ts`, `ui/lobbyModal.ts`, `ui/portModal.ts`, `ui/queueModal.ts`, `ads/adsense.ts`, `analytics/ga.ts`, `how-to-play/main.ts`, `privacy/main.ts`, `privacy/policyCopy.ts`, `seo/site.ts`
- M tests `client/src/__tests__/connection.test.ts`, `home.test.ts`, `liveness.test.ts`, `lobby.test.ts`, `lobbyModal.test.ts`, `queueModal.test.ts`

## Change Log

- 2026-12-08 — create-story: rewritten from Eric's words (epic-13 amendment 12).
- 2026-12-08 — dev-story: amendment 13 taken (pushed live; `npm run dev` reused); T1–T8 built; amendments 14 and 15 taken mid-run and built; T9 records written (`render.yaml` dev stack, `docs/deploy.md`, `project-context.md`, `spec-13-3-three-services.md`, `deferred-work.md`). Status → `review`; T10 (Render dev environment, AC 2–3) open with Eric.
