# Deploy and the services

Not auto-loaded; read on demand. `render.yaml` is the live source of truth for deploy configuration and the code is canonical for every name and default below. Rulings live in `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` (amendments 12–15 for this shape).

**Production is frozen** (Eric 2026-12-07, epic-13 amendment 12 (i)). The order is: the stack works **locally** → the **Render dev environment** is set up with Eric → **production swaps** to the new stack, Eric's step. Nothing from this work goes to `main` before the swap.

## The four programs

Four separate programs, each its own npm workspace, start file and Docker image, linked only through Redis.

| Program | Workspace / image | What it is | What it is NOT |
|---|---|---|---|
| **Web Portal** | `client/` — a Render Static Site (`client/Dockerfile` stands in for it locally) | the site pages (the Front page at `/`, `/404.html`) and the game client at `/play/`, built once into static files | any server code |
| **Meta API / Matchmaking** | `meta/`, `meta/Dockerfile` (builds `shared` + `meta`) — an Express app + Redis | everything before and around a match: the door, the queue, private lobbies, Solo vs AI, forming a match and choosing its game server, the live counts, taking match results | it never runs a match or holds a tick; it imports nothing from `server/`, no Colyseus, no map generation |
| **Game server** | `server/`, `server/Dockerfile` (builds `shared` + `server`) — Colyseus; one or more | hosts games: told "run this match for these captains", runs it, reports the result | no queue, no lobby, no public join door, no page, no database; with `REDIS_URL` set it never makes a map |
| **Map maker** | `maps/`, `maps/Dockerfile` (builds `shared` + `maps`) — a background worker, one copy | makes maps ahead of time and keeps them ready in Redis (epic-14 amendment 7) | no web address, no players, nothing about a match but its map |

**Redis** (Render Key Value on Render) holds everything the Meta API knows between requests — the queue, the lobbies, the line of ready matches, the per-address counts — so any Meta API copy can answer any request. A copy keeps only the open streams of the browsers connected to it.

## How a captain reaches a match

1. The browser asks the Meta API to play: `POST /queue/join` (its body names the queue: `kind` `casual` or `vsai`) or a lobby route. It gets a **ticket** (a private id for that captain's wait).
2. The browser opens one **pushed stream** for that ticket (`GET /queue/stream` or `GET /lobby/stream`: server-sent events, read with `fetch` so the dev key rides a header). The Meta API pushes the captain's state down it as it changes (epic-13 amendment 13: pushed live, not polled).
3. When a match is ready, the Meta API asks a game server to host it, through Redis. The game server creates the match and answers with one **seat** per captain. Each seat names its game server. The match exists before its map: the game server takes a finished one from Redis meanwhile.
4. The seat arrives down the stream. The browser connects **straight to the game server** the seat names, builds the same map from its seed, and says when it has loaded. The countdown starts once every captain has, or 15 s after a slow one came aboard.
5. A reload goes straight back to that game server: the browser remembers its address beside the resume token. The Meta API is not involved.
6. At match end the game server sends the result to the Meta API through Redis.

## The Redis link

The whole contract between the Meta API and the game servers is `shared/src/link.ts` (types and key names only).

| Message | Direction | What happens |
|---|---|---|
| **Announce** | game server → all | every 2 s, with a 6 s expiry: address, region, name (optional), build, protocol version, `HC_CAPACITY`, matches and players now, tick timings, and whether its admission gate is open. Counts and timings only. A stopped server drops out by itself. |
| **Host this match** | Meta API → one game server | the captains (name, hull, horn, shift) and the match options. The server creates the arena, reserves the seats with Colyseus's own calls and replies with the seats, or a refusal. The Meta API waits up to 5 s; its open key in Redis lives 250 ms less, and the server neither starts nor answers a request whose key says it is too late. |
| **Result** | game server → Meta API | each finished match's record, on a Redis stream read by a consumer group, so exactly one Meta API copy takes it and logs one `match.result` line (counts only). |

A Redis failure on the game server logs and never touches a running match.

## The map stock

The whole contract between the map maker and the game servers is `shared/src/mapStock.ts`. All keys carry `MAP_VERSION`: **bump it whenever the same seed would give a different map**, or a game server plays an old stocked map its players' browsers do not build.

- **The stock** is `10 + 10 × (live game servers)` finished maps. Each one taken is replaced. It is never cut back when a server leaves.
- **An empty stock, or a lobby's own seed:** the game server asks for that map. Asked-for maps are made before the stock is refilled and never come out of it. The game server repeats its ask every 10 s and ends the match after 30 s.
- **A map maker that is down** hurts nobody until the stock runs out. After that no match can start on a linked server. Logs to look for: `map.wait` (a match found the stock empty), `map.unavailable` (a match ended for want of a map), and on the map maker `maps.filled`, `map.made`, `map.wanted`.

## Admission: a hard cap, a tick gate, and a line

A game server decides for itself whether it takes a NEW match (epic-13 amendment 15). Running matches are never touched.

- **Hard cap:** `HC_CAPACITY` matches at once. One more is refused as `full`.
- **Tick gate:** the server measures its **whole tick** (every match's step together) over the last minute. When its p95 passes **30 ms** it closes to new matches; it reopens when the p95 falls under **20 ms**; between the two it stays as it is. A closed server is refused as `closed` and announces itself closed.
- **A ready match waits for room.** Every ready match — a queue cohort, a started lobby, a Solo vs AI — joins one first-come **line** in Redis. About once a second, one Meta API copy (under a lock) asks for as many matches from the front of the line as the open servers have room for. No room means the match keeps its place; nothing fails for lack of room. A real failure (a server says it could not make the match, or does not answer in time) still tells the captains `could not start a match — please try again`.
- **The waiting window:** queue and Solo vs AI show one window with a status line (`FINDING MATCH`, then `FINALIZING MATCH`), a timer counting up and CANCEL. A private lobby keeps its own screen and shows `FINALIZING MATCH` where its countdown stood. (The window is Eric's; the two line texts and the lobby's use of them are the dev run's reading, flagged to him for veto — amendment 15 (e).)

## Endpoints

| Program | Route | Who can reach it |
|---|---|---|
| Game server | `GET /health` → `{ ok, version, region, build }` | public — Render's health check |
| Game server | the match's WebSocket and Colyseus's resume route | public — only with a seat or a resume token |
| Game server | `POST /dev/tick` (forces the tick figure the gate reads) | only with `HC_DEV_OPTIONS=1` |
| Game server | `/playground`, `/monitor` | only when `NODE_ENV` is not `production` (the images set it) |
| Meta API | `GET /health` → `{ ok, version, build }` | public |
| Meta API | `GET /liveness/stream` — the live counts and server list, pushed as server-sent events when they change; one per page, the site's only live read (`?c=<tab id>` keeps that tab counted as a home viewer while the stream is open) | public |
| Meta API | `GET /liveness` — the same payload once, for smokes and operators (`?c=<tab id>` counts a home viewer for 30 s); no browser polls it | public |
| Meta API | `/queue/*`, `/lobby/*` | behind the door (below) |
| Meta API | `/dev/servers` (every server's whole announcement and the totals), `/dev/host`, `/dev/line`, `/dev/queue`, `/dev/lobbies` | only with `HC_DEV_OPTIONS=1`, and behind the door |

There is no `/metrics` on either program (amendment 14 (a)). The ops numbers are in the logs and in `/dev/servers`.

## The door and the per-address limits

- **The dev key.** With `HC_DEV_KEY` set on the Meta API, every play, queue, lobby and `/dev/*` request must carry `Authorization: Bearer <key>`, or it is answered 401. `/health` and `/liveness` stay open. A tester gets a link ending `#key=<key>`: the browser keeps the key in `localStorage`, strips it from the address bar, and sends it only to the Meta API, never to a game server and never in a URL. Locally no key is set and the door is open.
- **Match starts:** `HC_SOLO_CREATE_LIMIT` (default 6) per address per rolling minute, one count shared by Solo vs AI and lobby create.
- **Queue joins:** `HC_QUEUE_JOIN_LIMIT` (default 20) per address per rolling minute, its own count (amendment 14 (b)).
- Both counts live in Redis, so every Meta API copy shares them. A refusal uses up nothing. `0` turns a limit off (the local stacks do: every local browser shares Docker's one address).
- The caller's address is read through `HC_PROXY_HOPS` trusted proxies. It must match the real number of proxies in front of the Meta API: too low and every player shares one address; too high and a forged header dodges the limits. The `door.throttleShape` log line (written on the first admitted start and on every refusal) shows how many `X-Forwarded-For` entries arrived.

## Settings

### Meta API (`meta/src/settings.ts`)

| Name | Required | Default | What it does |
|---|---|---|---|
| `REDIS_URL` | yes | — | `redis://` or `rediss://`. The boot fails with one clear line without it. |
| `PORT` | no | `2570` | HTTP port. |
| `HC_DEV_KEY` | no | unset = door open | the dev key (above). |
| `HC_PORTAL_ORIGIN` | no | unset = no browser origin allowed | comma-separated exact origins allowed by CORS. Set it, or the Portal cannot call the API. |
| `HC_QUEUE_BOT_FILL` | no | unset = off | seconds one queued captain waits before AI captains fill the match; `0` = off (two humans, no bots). Solo vs AI and lobbies do not read it. |
| `HC_REGION` | no | `us` | the region it forms matches in; it only picks game servers announcing the same region. |
| `HC_SERVER_NAME` | no | Render's `RENDER_SERVICE_NAME`, else none (the row reads `API`) | the Meta API's name on the first row of the site's server list, sent as `apiName` in `/liveness`. Render sets `RENDER_SERVICE_NAME` on every service by itself. |
| `HC_SOLO_CREATE_LIMIT` | no | `6` | match starts per address per minute; `0` = off; unreadable = the default. |
| `HC_QUEUE_JOIN_LIMIT` | no | `20` | queue joins per address per minute; `0` = off; unreadable = the default. |
| `HC_PROXY_HOPS` | no | `0` | trusted proxies in front of it, `0`–`8`. |
| `HC_DEV_OPTIONS` | no | off | `1` opens the `/dev/*` routes. Never on a deployed service. |
| `HC_BUILD` | no | `RENDER_GIT_COMMIT`, else `dev` | the build id `/health` reports. |

### Game server (`server/src/serverSettings.ts`, plus older switches)

| Name | Required | Default | What it does |
|---|---|---|---|
| `REDIS_URL` | no | unset = stand-alone, no link | set = it announces itself, hosts matches the Meta API asks for, sends results. |
| `HC_PUBLIC_ADDRESS` | with `REDIS_URL` | `RENDER_EXTERNAL_HOSTNAME` | the bare `host[:port]` (no scheme) every seat names. On Render the service's own `onrender.com` host fills it. |
| `HC_CAPACITY` | with `REDIS_URL` | — | the hard cap, a positive integer. The boot fails without it. |
| `PORT` | no | `2567` | HTTP / WebSocket port. |
| `HC_REGION` | no | `us` | the region it announces. |
| `HC_SERVER_NAME` | no | Render's `RENDER_SERVICE_NAME`, else named by region (`US`) | the server's name in the site's server list. Render sets `RENDER_SERVICE_NAME` (the service's name) on every service by itself. Should two different servers share a name, the list numbers them. |
| `HC_PORTAL_ORIGIN` | no | unset = no browser origin allowed | exact origins allowed by CORS. |
| `HC_BUILD` | no | `RENDER_GIT_COMMIT`, else `dev` | the build id `/health` reports. |
| `HC_DEV_OPTIONS` | no | off | `1` opens the direct dev door into a match, the dev-only room options the smokes use, and `POST /dev/tick`. |
| `NODE_ENV` | no | — | `production` (set by the image) hides `/playground` and `/monitor`. |
| `HC_TICK_ERROR_TOLERANCE` | no | 3 in production, else 1 | consecutive tick errors before a match is abandoned (unchanged by 13.3). |
| `HC_DEBUG` | no | off | `1` turns on debug log lines (unchanged by 13.3). |

### Map maker (`maps/src/settings.ts`)

| Name | Required | Default | What it does |
|---|---|---|---|
| `REDIS_URL` | yes | — | the same Redis the game servers use. |

### Web Portal (build time — Vite bakes these into the bundle)

| Name | Required | What it does |
|---|---|---|
| `VITE_META_URL` | yes | the Meta API's URL. The build refuses to run without it. |
| `HC_BUILD` / `RENDER_GIT_COMMIT` | no | written to `/build.txt` beside the bundle, so the Portal's build can be compared with the servers' `/health`. |
| `HC_PREVIOUS_BUILDS_FROM` | no | post-build: the origin of the last deployed Portal (production: `https://hullcracker.io`; dev: its own address). The build fetches that site's `/game/builds.json` and keeps its game build beside the new one, so a tab still on the old build can load its files. Unset = only the current build; a 404 for `builds.json` (the first versioned deploy) = only the current build, logged loudly; any other failure fails the build. |
| `VITE_GA_MEASUREMENT_ID`, `VITE_ADSENSE_CLIENT`, `VITE_ADSENSE_SLOT_RESULTS`, `VITE_DISCORD_INVITE`, `VITE_SUBREDDIT` | no | analytics, ads and community links. Each is off when unset; none is set on the dev stack. |

## Local

Needs only Docker.

| Command | What it does |
|---|---|
| `npm run dev` | `docker compose up --build`: Redis, the map maker, one Meta API (http://localhost:2570), one game server (http://localhost:2567), the Portal on Vite (http://localhost:5173). Ctrl-C stops it. |
| `npm run dev:down` | `docker compose down -v`. |

- **Reload on save:** `meta/src` and `server/src` restart under `tsx watch`; `shared/src` is recompiled inside each container and they restart; the client reloads through Vite. A change to a `package.json`, the lockfile or a `tsconfig` needs the image rebuilt (`npm run dev` rebuilds on start).
- Locally the door is open, both per-address limits are off, bot fill is on (`60`), the dev routes and dev door are on, and the game server's `HC_CAPACITY` is a local `8`.
- Host ports can be moved with `HC_META_PORT`, `HC_GAME_PORT`, `HC_PORTAL_PORT`.

**The test stack** (`compose.test.yml`, its own Compose project and ports): production-shaped images, no reload. Redis, the map maker, two Meta API copies (http://localhost:2580 and :2581), two game servers (http://localhost:2577 and :2578), the built Portal (http://localhost:5183). Bot fill `15` s on both Meta copies. Every image is stamped with the current commit.

| Command | What it does |
|---|---|
| `npm run stack:test` | bring the test stack up (`--build -d --wait`) |
| `npm run stack:smoke` | the opening test, `scripts/stackSmoke.mjs` (one PASS / FAIL line per check) |
| `npm run stack:smokes` | the opening test, then queue, lobby, solo, liveness, reconnect, match, weapons and failure smokes |
| `npm run stack:test:down` | take it down |

Two smokes need the stack brought up their own way (take it down and up again):

- **admissionSmoke:** `HC_CAPACITY=2 npm run stack:test`, then `node server/scripts/admissionSmoke.mjs`.
- **doorSmoke:** `HC_DEV_KEY=<any key> npm run stack:test`, then `HC_DEV_KEY=<the same key> node server/scripts/doorSmoke.mjs`. Its limit steps run only when the stack and the script are both given `HC_SOLO_CREATE_LIMIT=6` and/or `HC_QUEUE_JOIN_LIMIT=20`.

The load test runs against an up stack: `node server/scripts/loadTest.mjs` (the Meta API must have `HC_DEV_OPTIONS=1`; it reads `/dev/servers`).

## Render

**One Blueprint file, `render.new.yaml`,** in Render's project → environment → services shape. It is live configuration: adding a service there creates and bills it, and changing `plan` changes the instance being paid for. Never change deploy settings in the Render dashboard or API. No key and no value Eric would not publish is written in it (Eric 2026-12-09): secrets are generated by Render or referenced. The old `render.yaml` and its all-in-one services are retired (Eric 2026-12-09: stopped, no longer tracked).

| | `production` | `dev` |
|---|---|---|
| Services | `hullcracker-portal` (static), `hullcracker-meta` (Docker, `1c-2g`), `hullcracker-game-us1` (Docker, `1c-2g`, one instance), `hullcracker-maps` (Docker worker, `0.5c-512mb`), `hullcracker-kv` (Key Value, `256mb`) | `hullcracker-dev-portal`, `hullcracker-dev-meta` (`0.5c-512mb`), `hullcracker-dev-game-us1` (`0.5c-512mb`), `hullcracker-dev-maps` (`0.5c-512mb`), `hullcracker-dev-kv` |
| Branch | `main` | `development` |
| Address | https://hullcracker.io/ | the Portal's `onrender.com` address |
| Analytics / ads / community links | GA4, AdSense, Discord, Reddit | none |
| Indexable | yes | no (`X-Robots-Tag: noindex` on the whole Portal) |
| Access | public | the dev key (`HC_DEV_KEY`, generated by Render) |

- **What the Portal serves:** the site at `/` (an unknown path gets `/404.html` with status 404); the game at `/play/`; each game build at `/game/<commit>/`, with `/game/builds.json` naming the current build and one previous (see `HC_PREVIOUS_BUILDS_FROM`). `/play/*` and `/game/*` send `X-Robots-Tag: noindex` on both environments.
- **Production went to the three-services stack on 2026-12-09** (PRs #409–#414, 0.20.17, PV 118).
- Service addresses are passed by `fromService` reference (`envVarKey: RENDER_EXTERNAL_URL`), never typed out: an `onrender.com` host is not predictable. The exception is `HC_PORTAL_ORIGIN` on both environments' Meta API and game server, which names the custom domains beside the Portal's own `onrender.com` address: production `https://hullcracker.io` and `https://www.hullcracker.io`, dev `https://dev.hullcracker.io` (a reference could only give the `onrender.com` address, and a browser on the custom domain is then refused by CORS).
- Each service has a `buildFilter`: its own folder, `shared/**` and `tsconfig.base.json`, tests ignored. A commit that touches none of them redeploys nothing. A changed setting in the Blueprint restarts the service it belongs to (seen 2026-12-09), and a game-server restart ends its matches.
- `HC_CAPACITY` is still the placeholder `8` in both environments: the capacity run has not been done.
- `HC_PROXY_HOPS: "1"` on the Meta API is unverified until checked against its `door.throttleShape` log line.

## The development flow

1. Branch from `development` (never `main`); open the PR against `development`.
2. QA is **local** (`npm run dev`, the test stack and its smokes) until the Render dev environment exists; then the dev stack is the QA gate.
3. Nothing merges `development` → `main` until Eric swaps production.

If anything ever lands on `main` directly, merge `main` back into `development` immediately.

## What will bite

- **The old staging host.** The `hullcracker-dev` service still exists on Render and deploys `development`. Its build is the root `npm run build`, which now fails (the client build refuses without `VITE_META_URL`), so from this merge on it should keep serving the last build that passed — the old game — until Eric deletes it. It is not a QA host for anything new.
- **Production must not get this code.** `main`'s service runs the old all-in-one program, which no longer exists on `development`.
- **A game-server deploy ends every match running on it.** On SIGTERM the server stops taking new matches and Colyseus disconnects the running ones at once. Letting them finish is Story 14.1; Render would still kill the service after `maxShutdownDelaySeconds` (300, its maximum), so game servers move to Vultr (Epic 14).
- **No sticky sessions.** A browser's stream and its POSTs can land on different Meta API copies, so queue, lobby and line state must never live in a copy's memory. A game server is never more than one instance: add another named server instead.
- **The map maker must be up before, or with, a game server that needs it.** Until it has run once there is no stock, and matches on that server wait up to 30 s and end.
- **Seats expire.** Colyseus holds an unclaimed seat 15 s (its installed default, not raised); the Meta API's 5 s wait for seats sits inside it.
- **The dev containers watch files by polling** (`CHOKIDAR_USEPOLLING`): Docker Desktop bind mounts can miss atomic saves otherwise. It costs some CPU.
- **Docker on a Mac is never a capacity verdict.** The capacity number comes only from the hosted game server.

# Retired: the gstack deploy field block (deleted from CLAUDE.md 2026-09-14)

> Kept verbatim for the record only. gstack is no longer used on this project, so nothing reads these fields; the live facts are in `render.yaml` and `CLAUDE.md`'s `## Deploy` section. The staging host it names is the old `hullcracker-dev` service described above.

- Platform: Render
- Production URL: https://hullcracker.io/
- Staging URL: https://hullcracker-dev.onrender.com/
- Deploy workflow: feature → `development` → manual QA on staging → `main`
- Deploy status command: HTTP health check
- Merge method: merge
- Project type: web app (multiplayer game)
- Post-deploy health check: https://hullcracker.io/

### Custom deploy hooks
- Pre-merge: none
- Deploy trigger: automatic on push to the service's own branch (Render auto-deploy)
- Deploy status: poll the URL of whichever environment was deployed
- Health check: https://hullcracker.io/ for production; https://hullcracker-dev.onrender.com/ after a staging deploy — never health-check production after a staging deploy. **Once `HC_STAGING_KEY` is set, a healthy staging host answers `401`, not `200`** — that is the password page doing its job, not a failed deploy. `200` there means the gate is OFF.
