---
baseline_commit: 636280ca
---
# Story 13.3: Three Services

Status: ready-for-dev

<!-- Created 2026-12-07 by gds-create-story. REWRITTEN the same day on Eric's ruling (epic-13 amendment 12): three separate programs with separate concerns, not one codebase behind a role switch. Where this file and epics.md Story 13.3 disagree, this file and amendment 12 win. Build order: 13.3 → 13.4 → 13.5 → 13.6 → 13.7 → 13.8. -->

## Story

As the operator (Eric),
I want the Portal, the Meta API and the game server to be three separate programs, each with its own job, built as a new dev stack beside today's production,
so that lobby traffic never touches the tick, capacity grows by adding a game server, and I can move production onto it when I choose.

**Eric, verbatim:**

- 2026-12-01: *"It seems I need 3 separate services. 1) Static Client & Web Portal … 2) Meta and Platform API … stateless HTTP/rest service backed by postgres/redis. Can scale on its own horizontally via render automatically if needed. 3) Real-time game servers … spun up per region (in this case, just US right now)"*
- 2026-12-02: *"Our current production server is basically going to stay as-is. We're splitting into 3 services in the dev environment. 1) Portal - becomes a render static site 2) Meta API/Matchmaking Redis - becomes a docker image that runs on a Render standard server … 3) Game Server - becomes a docker image that runs on a render standard server. the database used by the meta API will be a managed Postgres. we'll have render build the images based on Dockerfiles in the repo. When the new everything is ready I will look into migrating. You don't need to worry about it."* — *"Changed my mind on redis. Lets use render's option."* — *"Wrong: the current render file gets updated to reflect the new dev environment."*
- 2026-12-07, on the first draft of this story (one server codebase run as META, GAME or everything by an env switch): *"WE. ARE. SPLITTING. THIS. APP. INTO. SEPARATE. SERVICES. WITH. SEPARATE. CONCERNS."* The separate-programs shape *"should have been your default … assumption."* And: *"I haven't approved any goddamn story text … If I haven't even seen it, I can't approve it."*
- 2026-12-07, on running it locally: *"The plan here was to move to docker. For local testing, the entire … thing needs to be runnable via docker+kubernetes … I DO NOT WANT THE MONOLITH ANYMORE. You seem to be implying to me there is still going to be a single "npm run dev" taht will run the whole stack. That is going bye bye. Forever."* — and, when the agent wrote Docker Compose instead: *"I did not say "compose," i said Kubernetes."* — then, the same sitting, the final word: *"I don't care. Jujst do compose. I need this easily runnable locally for dev purposes."*

**What that last ruling removes** (agent-written text Eric never saw, in `epics.md` Story 13.3 and `game-architecture.md` § Amendment 2026-12-01): "one server codebase runs as META, GAME, or every role in one process, by env"; the Meta API as a Colyseus matchmaker-only process; `selectProcessIdToCreateRoom`; Colyseus Redis presence / driver; "two Dockerfiles from the one server codebase"; "the one-process mode" as a designed mode of new code. None of it is built.

## The plan in plain words

Three programs. None of them contains another's job.

| Program | Where it lives | Its one job | What it never does |
|---|---|---|---|
| **Portal** | `client/` (exists) → Render Static Site | serve the pages and the game client | run any server code |
| **Meta API** | `meta/` (NEW workspace, its own `package.json`, its own Dockerfile) → Docker, Render Standard | answer plain web requests: "where do I play?", the live counts, "which server has lobby CODE?", take match results | hold a match, a queue, a lobby or a WebSocket; import Colyseus or any game code |
| **Game server** | `server/` (exists; it already is the game server) → Docker, Render Standard | the queue, private lobbies and matches of its region; the 20 Hz tick | talk to a database; decide who may play |
| Redis | Render Key Value | the Meta API's small notebook: which game servers are alive and how busy | — |

How a captain gets into a match on the new stack:

1. The browser asks the Meta API to play, showing the dev key. The Meta API checks the key, picks a game server, and answers with that server's address and a short-lived signed pass.
2. The browser connects straight to that game server (the same Colyseus calls as today — queue, lobby, solo) and shows the pass. The game server checks the pass's signature itself; it never calls anyone.
3. Everything after that — queue, arena, seats, the match — happens inside that one game server exactly as it does today.
4. A reload resumes by going straight back to the same game server (the browser remembers its address beside the resume token).
5. When the match ends the game server sends the result, signed, to the Meta API.

How the Meta API knows anything: each game server writes a small "I'm alive, here are my numbers" note to Redis every couple of seconds. The Meta API only reads those notes.

**Running it locally: Docker Compose** (Eric, 2026-12-07 — his final word that day, after first ruling Kubernetes: *"Jujst do compose. I need this easily runnable locally for dev purposes."*). One command starts the whole stack — Redis, the Meta API, the game server, the Portal — each program in its own container, from the same Dockerfiles Render builds. Saving a file reloads that program. The root `npm run dev` (game server + client in one go, no Meta API) is removed for good: *"I DO NOT WANT THE MONOLITH ANYMORE."* No Kubernetes is set up.

**Production — OPEN, Eric said "We'll return to that".** Production still runs today's all-in-one `server/` and redeploys when code reaches `main`; the new services are also only created when `render.yaml` reaches `main`. Eric's *"I DO NOT WANT THE MONOLITH ANYMORE"* and his 2026-12-02 *"production … stays as-is … I will look into migrating"* have to be squared before T7: either production is frozen, or the page-serving code stays in the repo unused until he migrates, or production migrates in this story. **The dev agent asks him before touching the page-serving branch of `server/` or the client's same-host path, and builds neither way on its own.** Until then this file leaves both in place and nothing local uses them.

**Agent's plan, not Eric's words — he has not ruled on these; each is called out again under Open Questions:**

- Game servers do not share rooms with each other (no Colyseus Redis clustering). Each one is whole on its own. The Meta API keeps one queue pool by sending queue captains to the same server until it is full (the capacity number from AC 3), then the next.
- The pass in step 1 is the seat 14.2's login token later takes.

## Scope

- **In:** the `meta/` workspace and its routes; the game server's heartbeat, pass check, signed match-result POST and Portal-origin CORS; the client's "ask the Meta API first" path, on only when a Meta API address is built in; the dev key door replacing `stagingGate.ts`; `meta/Dockerfile`, `server/Dockerfile` and a Portal image; the local Docker Compose stack; removing the root `npm run dev`; `render.yaml`'s dev side; the opening test; the capacity number; `docs/deploy.md`, `project-context.md`, and the CLAUDE.md Deploy edit (proposed to Eric).
- **Out:** Kubernetes; the production `hullcracker` block and service (unless Eric's answer to the open production question says otherwise); migration (Eric's, same caveat); Postgres (14.1); sign-in (14.2); the site shell, the client split away from `pixi.js`, the final versioned-build layout on the Portal (13.4); the play flow (13.5); any visible UI or copy; `PROTOCOL_VERSION` (stays 117); the sim, `world.ts`, `match.ts`, `frames.ts`, perception; removing the page-serving from `server/` (waits on the open production question).

## Acceptance Criteria

### A. The opening test (first; any failure halts the story and is surfaced to Eric before more is built)

1. **Local half.** On the local test stack (AC 20: Redis, two Meta API instances, two game servers, the Portal — built from the repo's Dockerfiles) `scripts/stackSmoke.mjs` proves and prints one PASS / FAIL line each:
   - (a) Redis carries the notebook: both game servers' notes are read by both Meta API instances; a stopped game server drops out of the answers within its expiry.
   - (b) The Meta API across two instances: "play" asked of instance A and of instance B sends two queue captains to the same game server, and they land in the same arena.
   - (c) A reload reaches the right game server: with matches on both game servers, a resume goes to the server that holds the ship and succeeds; a forged or replayed token is still refused.
   - (d) CORS: the Portal's origin is allowed by the Meta API and by the game server's matchmake route; a foreign origin is not.
   - (e) A client built at commit X, served from the Portal's origin, plays on a game server whose `/health` reports `build: X` (headless Chromium, muted).
2. **Hosted half**, once the Render services exist (created when this change reaches `main` — AC 22): (a), (c), (d), (e) again on the hosted stack with Render Key Value; (b) stays local (the hosted Meta API starts at one instance). Results recorded in the spec.
3. **Capacity.** How many full 16-hull matches one Standard game server holds: `tickCost.mjs` old vs new locally (per-arena cost unchanged — AC 23), then a live load run on the hosted dev game server that adds concurrent 16-hull bot-filled matches until that server's `/metrics` tick p95 passes the existing 40 ms bar (`loadTest.mjs`). The number, method and date go in the spec and `docs/deploy.md`, and become the game server's `HC_CAPACITY`. Bounded run, never more than 99 matches.
4. The story is not `done` until AC 2 and AC 3 have run. If the PR merges before the services exist, the row stays `review`.

### B. The Meta API (`meta/` — a new program)

5. `meta/` is its own npm workspace: own `package.json`, `tsconfig.json`, `src/index.ts`, tests, Dockerfile. Its dependencies are an HTTP framework and a Redis client, each declared there. **It imports nothing from `server/` and no Colyseus package**; from `shared` it imports types only (the request / response shapes). An ESLint rule enforces both (the pattern that already keeps bots out of `world.js`).
6. Stateless: everything it knows between requests is in Redis. Two instances behind one address give the same answers (AC 1(b)).
7. Routes:
   - `POST /play` — body says what the captain wants (queue, solo vs AI, create a lobby). Checks the door (AC 13). Picks a game server in the region: for the queue, the first live server under its capacity, in a stable order, so one pool forms; otherwise the least busy. Answers `{ address, pass, build }`. No live server → 503 with a reason.
   - `GET /liveness` — today's `LivenessPayload` shape, summed over every live game server, plus the Meta API's own count of home-page viewers (the `?c=<tabId>` poll, kept in Redis with today's 30 s expiry). `no-store`.
   - `GET /lobby/resolve?code=` — today's answers (`200`, `404 NO SUCH LOBBY`, `409 MATCH STARTED` / `LOBBY FULL`) plus the holding server's `address` and a `pass` on 200.
   - `POST /internal/match-result` — AC 15.
   - `GET /metrics` — one entry per live game server (its note) and the totals.
   - `GET /health` — `{ ok, version, build }`; the Render health check.
8. Settings (all env, read in one module): `PORT`, `REDIS_URL` (required — no in-memory fallback in this program), `HC_INTERNAL_SECRET` (required), `HC_DEV_KEY`, `HC_PORTAL_ORIGIN`. A missing required setting fails the boot with a clear line.

### C. The game server (`server/` — changes only)

9. **Heartbeat.** With `REDIS_URL` set, the game server writes its note every 2 s with an expiry: its public address (`HC_PUBLIC_ADDRESS`, else Render's `RENDER_EXTERNAL_HOSTNAME`), region (`HC_REGION`, default `us`), build, capacity (`HC_CAPACITY`), room and player counts, tick p50 / p95 / max, its own liveness numbers (the same fold `/liveness` uses), and its open lobby codes with their room id and phase. Counts and timings only — nothing per-ship, no callsigns. Unset → no Redis connection is opened at all. The write runs on a timer outside the tick; a Redis failure logs and never touches a match.
10. **The pass.** With `HC_INTERNAL_SECRET` set, the `static onAuth` of the queue, lobby and arena rooms refuses a matchmake call whose bearer token is not a pass signed with that secret and still inside its lifetime (`ErrorCode.AUTH_FAILED`). Unset → no check. Order kept: the version gate first; the arena's check before its `solo` branch. A mid-match resume is not re-checked (the resume token is the auth), as today.
11. **CORS.** With `HC_PORTAL_ORIGIN` set, `matchMaker.controller.getCorsHeaders` allows only those exact origins (echoed exactly, never `*` — the SDK sends credentials). Unset → today's default.
12. `/health` gains `region` and `build` beside `ok` and `version`. `/liveness`, `/lobby/resolve`, `/metrics` on the game server are unchanged (production still serves them itself).
13. **Nothing else in `server/` changes shape.** No role switch. The page-serving branch (`express.static`, `robots.ts`) stays untouched for production. `@colyseus/monitor` / `@colyseus/playground` (devDependencies imported at the top of `app.config.ts`) are loaded only in the non-production branch, so the image needs no dev dependencies.

### D. The door and settlement

14. **The dev key replaces `stagingGate.ts`.** With `HC_DEV_KEY` set on the Meta API, `POST /play` and a 200 from `/lobby/resolve` need `Authorization: Bearer <key>` (constant-time compare); without it, 401 and no pass. Since the game server accepts only a signed pass (AC 10), no queue, lobby or arena join happens on the dev stack without the key. `/liveness`, `/metrics`, `/health` stay open. `stagingGate.ts`, its test, the `/gate` routes, the three `stagingGateError` calls and `loadTest.mjs`'s `hc_gate` cookie are deleted.
15. **Settlement.** With `HC_META_URL` and `HC_INTERNAL_SECRET` set, `createAccountWriter()` returns a writer that POSTs the `MatchRecord` once to `${HC_META_URL}/internal/match-result`, with a timestamp header and an HMAC-SHA256 signature over timestamp + body. A failure logs `account.write.failed` (as today) and never touches the tick. The Meta API verifies the signature (constant time) and a ±5 minute window, answers 204, and logs one `match.result` line with counts only; bad or missing signature → 401; no CORS on `/internal/*`. Unset → `NullWriter`, as today. The game server opens no database connection.
16. **The signing rule lives in one place.** The pass and the match-result signature use one small pure module that both programs build from — a new workspace `wire/` (Node-only: the shapes of the note, the pass and the signed request, and the sign / verify pair). It holds no game code and no HTTP code. `shared` stays the pure sim and is not given Node crypto.

### E. The client

17. With `VITE_META_URL` built in, the client asks the Meta API first: `POST /play` (or `/lobby/resolve` for a code), then builds its Colyseus `Client` on the answered address with the pass as its auth token; `/liveness` and the server probe go to the Meta API; the resume record in `sessionStorage` also stores the game server's address, and a resume goes straight there. Unset → today's same-host behavior (`wsEndpoint()`), which only production's build uses — whether that path survives this story is the OPEN production question above.
18. **How the browser holds the dev key** *(agent default pending Eric — Open Questions 1)*: read once from the page URL's fragment (`#key=…`), kept in `localStorage`, stripped from the address bar, sent on `/play` and `/lobby/resolve`. No new UI and no new words; a refused play shows on the existing home notice with the server's refusal text.

### F. Images, the local stack, `render.yaml`

19. **One Dockerfile per program:** `meta/Dockerfile` (builds `wire` + `meta` only — no `server`, no `client`, no sim), `server/Dockerfile` (builds `shared` + `wire` + `server`) and `client/Dockerfile` (the Portal, for the local stack only — on Render the Portal is a Static Site and Render builds the first two). All: repo root as build context, multi-stage, production dependencies only at runtime, `ENV NODE_ENV=production`, pinned Node 22 base, exec-form `CMD` so Node receives SIGTERM. The game image keeps the root `package.json` (the server reads its version from it). A `.dockerignore` keeps `node_modules`, build output, `_bmad-output`, `design-artifacts`, `.claude` and `.git` out of the context.
20. **The local stack is Docker Compose, and it must be easy.** `compose.yml` at the repo root, two ways to run it:
    - **Everyday dev — `docker compose up`** (also wired as the root `npm run dev`, so the habit still works but now starts the real stack): Redis, ONE Meta API, ONE game server, the Portal. Each program restarts or hot-reloads on save (`docker compose watch` / bind mounts; the Portal container runs Vite's dev server so the client hot-reloads as it does today). First run needs nothing but Docker: no local Node install steps, no hand-made env file — the local dev key and internal secret have working defaults in the compose file, marked local-only. The Portal on `http://localhost:5173`, as today.
    - **The split test — a second profile** (`docker compose --profile split up`): two Meta API instances and two game servers (each its own `HC_PUBLIC_ADDRESS`), the Portal as a built static site — production-shaped images, no reload. This is what AC 1 and the smokes run against.
    - One documented command down. The old root `dev`, `dev:server`, `dev:client` scripts (which started the game server and client with no Meta API) are replaced, not kept beside it. `README.md`, CLAUDE.md's Commands block (proposed to Eric with the Deploy edit) and `project-context.md` say so.
    - `matchSmoke` and `weaponsSmoke` pass first-try against a game server in the stack; `matchSmoke` gains a target switch for that. A smoke that boots one game server program by itself to test it is still allowed — that is one program, not the monolith.
21. **`render.yaml`:** the `hullcracker-dev` block is replaced by the new dev stack, all from `development`, region `oregon`:
    - Portal — `runtime: static`; builds `shared` + `client`; publishes `client/dist`; `X-Robots-Tag: noindex` on `/*`; `VITE_META_URL` = the Meta API's public URL; no GA4 / AdSense / community keys.
    - Meta API — `runtime: docker`, `dockerfilePath: ./meta/Dockerfile`, `plan: standard`, `numInstances: 1`, `healthCheckPath: /health`.
    - One game server — `runtime: docker`, `dockerfilePath: ./server/Dockerfile`, `plan: standard`, `numInstances: 1`, `healthCheckPath: /health`, `maxShutdownDelaySeconds: 300`, `HC_REGION: us`, `HC_QUEUE_BOT_FILL: "60"`; its own `onrender.com` hostname is its public address. The NEVER-AUTOSCALE note carried over.
    - Key Value — `type: keyvalue`, `ipAllowList: []`, `maxmemoryPolicy: noeviction`.
    - `REDIS_URL` on both by `fromService … connectionString`; `HC_INTERNAL_SECRET` and `HC_DEV_KEY` generated by Render (`generateValue: true`) in one env group — never in the file, never an open window.
    - A commented, ready-to-copy block for a second game server.
    - No Postgres (14.1). Service names *(agent default pending Eric — Open Questions 2)*.
22. The production `hullcracker` block is unchanged (no changed line inside it). The header notes describe the new layout and say plainly: this file reaches Render only from `main`; the new services are created and billed when this change reaches `main`; Render does not delete a service dropped from the file — Eric deletes `hullcracker-dev` when ready.

### G. Records and gates

23. `tickCost.mjs` per arena unchanged old vs new (both numbers in the PR); `PROTOCOL_VERSION` stays 117; `shared/` gains types only.
24. `docs/deploy.md` and `_bmad-output/project-context.md` describe the three programs and the new dev environment beside today's production. `game-architecture.md` § Amendment 2026-12-01 and `epics.md` Story 13.3 get dated supersession notes pointing at amendment 12 (the old text kept as history, marked as never approved by Eric). The minimal edit of CLAUDE.md's `## Deploy` section is PROPOSED to Eric with the exact lines and applied only on his OK. The root `check`, `build` and `test` scripts and ESLint cover the two new workspaces.
25. Tests follow the pyramid: unit tests on pure functions (settings parsing, server picking, the liveness sum, lobby lookup, sign / verify, the CORS decision); integration on the Meta API's routes with a fake notebook; the smokes end to end. No pinned copy, no source-text pin, no ruled number. `stagingGate.test.ts` is deleted, not replaced.
26. `npm run check` green once at the end; both smokes first-try; version +1 patch, cycle and amendment numbers taken at PR time after `git fetch`; one-line tracker stamps; `spec-13-3-three-services.md` written.

## Tasks / Subtasks

- [ ] **T1. The two new workspaces, bare** (AC 5, 8, 16, 19, 20): `wire/` (shapes + sign / verify), `meta/` (boot, settings, `/health`), the Dockerfiles, `.dockerignore`, `compose.yml` (dev + split profile), root scripts + ESLint; `npm run dev` now starts the Compose stack.
- [ ] **T2. Just enough to run the opening test** (AC 9, 7, 17): heartbeat; `/play`; the client's Meta-first path.
- [ ] **T3. The opening test, local half** (AC 1) — `scripts/stackSmoke.mjs`. **HALT and report to Eric on any FAIL.**
- [ ] **T4. The rest of the Meta API** (AC 6, 7): `/liveness`, `/lobby/resolve`, `/metrics`.
- [ ] **T5. The door** (AC 10, 11, 14, 18): the pass check in three `onAuth`s; CORS; the key; delete the staging gate and its test; `loadTest.mjs`.
- [ ] **T6. Settlement** (AC 15).
- [ ] **T7. Game server tidy** (AC 12, 13) and smokes on the Compose stack (AC 20). **Ask Eric the production question first** (see "Production — OPEN").
- [ ] **T8. `render.yaml`** (AC 21, 22).
- [ ] **T9. Docs + the CLAUDE.md proposal to Eric** (AC 24); spec; trackers; version.
- [ ] **T10. Gate** (AC 23, 25, 26).
- [ ] **T11. After the services exist** (AC 2, 3, 4): hosted test, capacity run, set `HC_CAPACITY`, record the number.

## Dev Notes

### Current state of the files this story touches

| File | Today | This story | Preserve |
|---|---|---|---|
| `server/src/app.config.ts` | `config({...})` from `@colyseus/tools`; one `createRouter({ getMetrics, getLiveness, getLobbyResolve })`; three `define`s; `/health` → `{ ok, version }`; non-prod mounts playground + monitor; prod mounts `robotsTagMiddleware`, the staging gate, `express.static(client/dist)`; version read from the ROOT `package.json`; account writer installed at module load | gate block removed; `/health` fields; CORS override; heartbeat started; monitor / playground lazy | all typed routes on ONE router object (pinned by `colyseus018.test.ts`, `liveness.test.ts`); the page-serving branch |
| `server/src/stagingGate.ts` (+ test) | password page + `stagingGateError()` in three `onAuth`s | DELETED | — |
| `rooms/StandardQueueRoom.ts:88-103`, `LobbyRoom.ts:116-127`, `ArenaRoom.ts:210-253` | `static onAuth(_token, options, context)`: version gate → staging gate → throttles / doors | the staging line becomes the pass check on `token` | the order; seat reservations bypass the arena's `onAuth`, which is why all three doors carry the check |
| `server/src/liveness.ts` | pure `foldLiveness` over `matchMaker.query({})` + a presence hash for home viewers | export the fold's result for the heartbeat | route unchanged |
| `server/src/lobbyResolve.ts`, `rooms/lobby.ts` | resolve by `matchMaker.query({ name: 'lobby' })` on metadata `code`, `phase` | heartbeat reads the same listing | route unchanged |
| `server/src/metrics.ts` | process-local registry; `/metrics` | heartbeat reads the same numbers | route and field names (`loadTest`, `metricsSmoke` read them) |
| `server/src/game/accountWriter.ts:58` | `createAccountWriter()` → `NullWriter` | branches to the HTTP writer | `recordMatch` never throws into the tick; `ArenaRoom.handOverRecord` untouched |
| `client/src/net/connection.ts` | `wsEndpoint()` (`VITE_WS_URL` → dev localhost → same host); `new Client(wsEndpoint())` at :523, :560 and `lobby.ts:321, 374`; fetch origins derived from `wsEndpoint()` | one helper decides the address (Meta-first when `VITE_META_URL`) | unset = today, exactly |
| `client/src/net/resumeToken.ts` | `sessionStorage['hullcracker.resume']` = `roomId:token` | also the server address | same-host resume when no address stored |
| `client/src/net/liveness.ts:124-133, 231`, `lobby.ts:133-136, 335`, `connection.ts:156` | fetch `/liveness`, `/lobby/resolve`, probe root on the game origin | Meta API origin when built in | payload shapes (`LivenessPayload` in `shared/src/types.ts`) |
| `server/scripts/loadTest.mjs:205-217` | `hc_gate` cookie; `HC_LOAD_TARGET`; p95 ≤ 40 ms | key → `/play` → pass; match ladder for AC 3 | evidence path `perf-gate/` |
| `render.yaml`, root `package.json`, `eslint.config.*` | two workspaces of server code paths; staging block | new stack; two more workspaces | production block |

### What will bite

- **The per-process things stop mattering — do not "fix" them.** `lobbyTicket.ts` (per-process trust ticket), `createThrottle.ts` and the queue all stay inside one game server, where they are correct. They were only a problem under shared-room clustering, which is not built.
- **Lobby codes across two game servers** can collide (each mints its own). With one game server it cannot happen. One line in `deferred-work.md`: settle before a second game server is added.
- **Staging between merges.** After this merges to `development` and before `render.yaml` reaches `main`, the old `hullcracker-dev` service keeps deploying `development` with the staging gate deleted, so it runs open (still `noindex`). Say so in the PR and to Eric.
- **`static onAuth` and the bearer token:** the SDK sends `Authorization: Bearer <client.auth.token>` on matchmake calls and `onAuth(token, …)` receives it (`sdk/build/HTTP.mjs:144-146`, `core/build/MatchMaker.mjs:518`). Confirm the client-side setter in the installed SDK before writing AC 17.
- **CORS on the game server** is Colyseus's own hook: `matchMaker.controller.getCorsHeaders(headers)` takes a WHATWG `Headers`, and the installed default echoes ANY origin with credentials. The Meta API sets its own headers.
- **Shutdown:** Colyseus's SIGTERM handler waits for every room to finish with no time limit; Render kills after `maxShutdownDelaySeconds` (max 300). A deploy of a game server ends matches longer than that. Document it; do not work around it.
- **`@colyseus/tools` loads `/etc/environment` with override on import** — check the base image has none that shadows container env.
- **No pre-installing for Epic 14:** no Postgres client, no login-token code. The unused `@colyseus/admin` / `auth` / `database` entries in `server/package.json` are not this story's to remove.
- **Complexity ≤ 10**; one small handler per route.
- **Local Docker** is installed on Eric's machine (`/usr/local/bin/docker`). Keep the dev stack on today's ports where a habit depends on them (Portal `:5173`); take the stack down after a run; never touch a container or server you did not start. Reload-on-save inside a container is where this usually goes wrong on macOS (slow bind mounts, missed file events) — prove it on the first day of T1, on the client and on the game server, before building on it.
- **Compose vs Kubernetes is settled** (amendment 12 (h)): Compose. Do not reopen it.

### Render facts (docs read 2026-12-07; confirm the starred ones at build time)

- A removed block does not delete the service; an added one is created at the next sync from `main`. A renamed service is a NEW service; `type` and `region` cannot change.
- Docker: `runtime: docker`, `dockerfilePath`, context defaults to the repo root (needed for npm workspaces — do not set `rootDir`); bind `0.0.0.0` on `PORT` (Render sets 10000); `NODE_ENV` is not set for Docker; `RENDER_EXTERNAL_HOSTNAME` and `RENDER_GIT_COMMIT` exist at runtime.
- `plan: standard` = 1 CPU / 2 GB, $25.
- Every web service has its own `onrender.com` hostname with WebSockets; use `wss`.
- Key Value: `type: keyvalue`, `ipAllowList` required, internal URL `redis://…:6379`, same region. ★ Plan id / price (`256mb`, about $10).
- ★ Static site build-time `envVars` are not spelled out in the spec — if they do not reach the build, set `VITE_META_URL` inline in `buildCommand`.
- ★ `fromService … property: hostport` for `HC_META_URL`: confirm it is the internal address; else use the public URL.
- `generateValue: true` generates once; env groups take `value` or `generateValue` only (a `sync: false` key is skipped by an unattended sync — `render.yaml:217-227`).
- A multi-instance service is load-balanced at random with no sticky sessions: fine for the Meta API, never for a game server.

### Architecture compliance

- `game/world.ts` / `game/match.ts`: zero Colyseus imports, untouched. No new wire message. Everything spatial still leaves through `frames.ts`; the heartbeat carries counts and timings only.
- `meta/` never imports `server/`; `server/` never imports `meta/`; both may import `wire/`; only `shared` types cross into `meta/`.
- Game servers never autoscale and never touch a database.

### Testing

Unit: settings parsing incl. failing cases; server picking (one pool for the queue, least busy otherwise, none → refusal, expired note ignored); the liveness sum; lobby lookup statuses; sign / verify (tampered body, stale time, wrong secret, expired pass); CORS decision. Integration: Meta API routes over a fake notebook; the HTTP writer against a stub. End to end: `stackSmoke.mjs` and the existing smokes. Every run has a hard time bound; every browser is muted.

### Previous story / git intelligence

- 13.1 (PR #390): the Portal build is today's `client` build; `robots.txt`, `sitemap.xml` (and `ads.txt` with `VITE_ADSENSE_CLIENT`) already land in `client/dist`. `playwright-core` is a client devDependency; `client/scripts/perfLib.mjs` `launchMuted`.
- PRs #399–#403 are docs only. No code has moved since 0.20.16.

### Open Questions (for Eric)

1. **How a tester gets the dev key in.** Default: a link ending `#key=…`, remembered by the browser, no new screen. A visible prompt's look and words would be his.
2. **Render service names** (they become hostnames and cannot be renamed). Default: `hullcracker-dev-portal`, `hullcracker-dev-meta`, `hullcracker-dev-game-us1`, `hullcracker-dev-kv`.
3. **Game servers do not share rooms.** The agent's plan: each is whole; the Meta API fills one before the next so the queue stays one pool. The other shape (Colyseus's Redis clustering, one queue spread over servers) puts more machinery between game servers. Not ruled.
4. **Staging runs open between the two merges.** Default: accept it and say so.
5. **The CLAUDE.md Deploy edit** (and its Commands block, now that `npm run dev` goes) — asked at T9 with the exact lines.
6. **Production until migration** — see "Production — OPEN". Asked before T7.

### References

- `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` amendments 9, 10, 11, 12
- `_bmad-output/planning-artifacts/sprint-change-proposal-2026-12-02.md`; `sprint-change-proposal-2026-11-30.md` §3
- `_bmad-output/planning-artifacts/epics.md` § Story 13.3 and `_bmad-output/game-architecture.md` § Amendment 2026-12-01 — superseded in part by amendment 12
- `render.yaml`; `docs/deploy.md`

### Project Structure Notes

- New: `meta/` (workspace), `wire/` (workspace), `meta/Dockerfile`, `server/Dockerfile`, `client/Dockerfile`, `compose.yml`, `.dockerignore`, `scripts/stackSmoke.mjs`, `server/src/heartbeat.ts`, `server/src/pass.ts`, `spec-13-3-three-services.md`.
- Deleted: `server/src/stagingGate.ts`, `server/src/__tests__/stagingGate.test.ts`.
- Workspace names `meta` and `wire` are the agent's; file naming stays lowerCamelCase.

### Project Context Rules (from `_bmad-output/project-context.md` + CLAUDE.md)

- Eric is the requirement. Text an agent wrote in an artifact is not his approval; only his words are.
- Halt on any error and surface it. Branch from `development`; one PR; never merge without his order.
- `render.yaml` is live config; never touch the production block; never the dashboard or API.
- The server boots from `server/`; smokes need `HC_DEV_OPTIONS=1` and pass first-try before the PR.
- `npm run check` once at the end; complexity ≤ 10; a dependency lands in the story that mounts it.
- Numbers at PR time; amendment files append-only; one-line tracker stamps.
- Tests assert contracts; never a pinned string or ruled number.
- No visible UI or copy without Eric. Keep CLAUDE.md small.
- The capacity run is this story's AC and is bounded; no performance verdict from Eric's machine.

## Dev Agent Record

### Agent Model Used

### Debug Log References

### Completion Notes List

- 2026-12-07 create-story: written, then rewritten the same day on Eric's ruling (epic-13 amendment 12) as three separate programs.

### File List
