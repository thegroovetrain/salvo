---
title: 'Story 13.3 Three Services — the Web Portal, the Meta API / Matchmaking and the game server as three programs linked through Redis; local on Docker Compose'
type: 'feature'
created: '2026-12-08'
status: 'review'
baseline_revision: '636280ca'
final_revision: 'PR #405'
cycle: '259'
version: '0.20.17'
protocol_version: '118 (was 117)'
amendments: 'epic-13 amendments 12 (create-story), 13 (pushed live; npm run dev reused), 14 (minimum endpoints; queue join limit; local throttles off; local bot fill), 15 (hard cap + tick gate; a ready match waits for room; one waiting window)'
review: 'Fable + Codex gate: both fix-first; 14 fixes landed (faaf60da); full chained stack:smokes passes after'
context:
  - '{project-root}/_bmad-output/implementation-artifacts/13-3-three-services.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-13-context-amendments.md'
  - '{project-root}/_bmad-output/project-context.md'
  - '{project-root}/docs/deploy.md'
---

# Story 13.3 — cycle record

The story file (`13-3-three-services.md`) holds the ACs; epic-13 amendments 12–15 hold Eric's rulings and win where they differ from it. This file records what was built, how it was proven, and what the dev run decided on its own. `docs/deploy.md` is the operator's long form.

**Status:** local works (AC 1, 4–27 except the hosted parts). AC 2 (the hosted half of the opening test) and AC 3 (the capacity number) are task T10, on the Render dev environment with Eric; the row stays `review` until then.

## What was built, by task

- **T1 Skeleton.** New workspace `meta/` (Express 4 + ioredis) with `/health`; ESLint fences it (no `server/`, `client/`, Colyseus, deep shared imports, map generation). Three Dockerfiles (`meta/`, `server/`, `client/`; repo-root context, multi-stage, pinned `node:22.23.5-slim`, production dependencies only at runtime, `NODE_ENV=production`); `.dockerignore`. `compose.yml` (everyday dev: Redis, one Meta API, one game server, the Portal on Vite; reload on save) and `compose.test.yml` (production-shaped: two Meta API copies, two game servers, the built Portal behind nginx). `npm run dev` / `dev:down` start and stop Compose; `dev:server` and `dev:client` are gone. Reload on save proven for client and game server.
- **T2–T3 The link and the opening test.** `shared/src/link.ts` (the whole contract); game-server side `server/src/link.ts`, `linkHost.ts`, `linkRedis.ts`, `linkLoad.ts`; Meta side `formMatch.ts`, `registry.ts`, `chooseServer.ts`, `linkRedis.ts`. Solo vs AI through the Meta API. `scripts/stackSmoke.mjs` AC 1 (a)–(e) all PASS on the test stack.
- **T4 The queue in the Meta API**, pushed live over server-sent events (amendment 13). `queue.ts` / `queueFill.ts` moved from `server/src/rooms/` unchanged with their tests; `queueService.ts`, `queueRedis.ts`, `queueRoutes.ts`, `queueStreams.ts`, `streamHub.ts`, `sse.ts`. Client `net/queue.ts`, `net/metaStream.ts`, `net/meta.ts`.
- **T5 Private lobbies in the Meta API.** `lobby.ts` moved (the reserved-code set is now Redis); `lobbyService.ts`, `lobbyRedis.ts`, `lobbyRoutes.ts`, `lobbyStreams.ts`, `lobbyForming.ts`. Client `net/lobby.ts` rewritten against it; the refusals keep their words.
- **T6 Door, throttle, liveness, results.** `door.ts` (dev key, constant-time), `createThrottle.ts` + `countersRedis.ts` (per-address limits in Redis), `liveness.ts` (`/liveness`, `LivenessPayload` unchanged), `results.ts` (results taken once through a consumer group). Client `net/devKey.ts` (`#key=…`). The lobby seed text crosses the link and the game server resolves it (`server/src/linkSeed.ts`).
- **T7 The game server only hosts games.** Deleted from `server/`: `StandardQueueRoom`, `LobbyRoom` + `LobbyState`, `formArena`, `lobbyTicket`, `createThrottle`, `soloThrottle`, `liveness`, `lobbyResolve`, `stagingGate`, `robots`, static serving. `ArenaRoom.static onAuth` refuses every public create / join except the dev door under `HC_DEV_OPTIONS=1`. `serverSettings.ts`, `cors.ts`. `PROTOCOL_VERSION` 117 → 118.
- **T8 Smokes** rewritten to go through the Meta API on the test stack (below). `loadTest.mjs` likewise. `metricsSmoke` deleted (amendment 14 (a)); its "result taken once" proof moved to `soloSmoke` B2.
- **Amendments 14–15 (after T8).** Both `/metrics` routes deleted; queue join limit; `admission.ts` (the tick gate), the hard cap in `link.ts`, `devTick.ts`; `meta/src/line.ts` + `lineRedis.ts` (one line for every ready match); the waiting window (`client/src/ui/queueModal.ts`; solo opens it; the lobby shows the finalizing line); `admissionSmoke.mjs`; `failureSmoke.mjs` rewritten (no server = wait, not fail).
- **T9 Records** (this file, `docs/deploy.md`, `project-context.md`, `render.new.yaml`, the dev environment's own Blueprint file (Eric 2026-12-09); `render.yaml` is unchanged by the story).

## Rulings taken during the run

- **Amendment 13** — the Meta API **pushes** queue and lobby state live (Eric picked "Pushed live"); `npm run dev` is reused for Compose. The SSE mechanism is the dev run's plan. → `epic-13-context-amendments.md` 13.
- **Amendment 14** — **minimum endpoints**: game server `/health` only, Meta API `/health` + `/liveness` only, no `/metrics`; **queue join limit 20 per minute** per address, its own count; local stacks run with the throttles off; bot fill on locally. → 14.
- **Amendment 15** — a **hard cap** (`HC_CAPACITY`) plus a **tick gate** (close above 30 ms p95, reopen under 20 ms); **everything waits** for room; one simple waiting window on every game type. → 15.

## Designs (from the code)

### The link (`shared/src/link.ts`)

| Key | Type | What |
|---|---|---|
| `hc:gs:<serverId>` | string, 6 s expiry | a game server's announcement, re-written every 2 s |
| `hc:gs:index` | set | server ids ever announced (saves a scan; the key above is the truth) |
| `hc:gs:<serverId>:host` | list | "host this match" requests for one server |
| `hc:host:<requestId>:open` | string with expiry | exists while the asker still waits; its expiry is the deadline |
| `hc:meta:<metaId>:replies` | list | replies for one Meta API copy |
| `hc:results` | stream, group `meta` | match records; one copy takes each |
| `hc:result:<matchId>:seen` | string, 24 h | the results de-dupe |

Clocks: announce every 2 s, expiry 6 s; the Meta API waits 5 s for seats; a server must begin a request within 3.5 s; unread mail swept after 30 s; an unacknowledged result is reclaimed after 30 s. Host refusals: `full`, `closed`, `bad-request`, `failed`, `stopping`; `full` and `closed` mean "no room", not a failure.

### The queue (`meta/src/queuePort.ts`, `queueService.ts`)

| Key | What |
|---|---|
| `hc:q:pool` / `hc:q:seen` / `hc:q:captains` | the pool in join order; when a stream last vouched for each ticket; each captain's options |
| `hc:q:seq`, `hc:q:armed` | join counter; when the current cohort armed |
| `hc:q:batch:<id>`, `hc:q:held`, `hc:q:hseen`, `hc:q:forming` | ready matches (batches), the held ones, their tickets' presence, the ones being asked for (with deadline) |
| `hc:q:ticket:<ticket>` | a ticket's state once it left the pool (its outcome waits here 15 s) |
| `hc:q:lock`, `hc:q:events` | the step's lock (5 s); the "re-read" channel |

The step runs 1 Hz in every copy, at once after a join / leave, and at the hold's deadline; only the lock holder steps. The take is compare-and-set and removes the captains from the pool in the same atomic step. Presence grace 10 s. Solo vs AI is a ready batch of one, straight into the line.

### The lobbies (`meta/src/lobbyPort.ts`, `lobbyService.ts`)

| Key | What |
|---|---|
| `hc:l:code:<CODE>` | the lobby holding a code (unique across the stack) |
| `hc:l:lobby:<id>` | hash: version, code, the record |
| `hc:l:ticket:<ticket>` | a member's mark |
| `hc:l:seen`, `hc:l:due`, `hc:l:forming`, `hc:l:held`, `hc:l:batch:<id>` | presence of members of open lobbies; countdown ends; started lobbies being asked for; started lobbies held for room; a forming lobby's tickets |
| `hc:l:lock`, `hc:l:events` | the step's lock; the "re-read" channel |

Every action reads, asks `LobbyPolicy`, and writes back only if nobody wrote in between (else retries). `open` → `started` is compare-and-set. Record expiry 5 min (pushed out while any member's stream is open); a held started lobby nobody watches expires after 20 s.

### The line (`meta/src/line.ts`, `linePort.ts`)

| Key | What |
|---|---|
| `hc:line` | every ready match (`q:<batch>` or `l:<lobby>`) in the order it became ready |
| `hc:line:seq`, `hc:line:lock` | order counter; the step's lock (5 s) |

1 Hz in every copy and on every new ready match; the lock holder reads the registry, counts the room the open servers announce, and freezes that many matches from the front (held → asking, atomically). The ask runs outside the lock: seats → written; no room → released, same place; a real failure → the captains are told. Strict first come, first seated.

## Smokes (on the test stack) and what each proves

| Smoke | Proves |
|---|---|
| `scripts/stackSmoke.mjs` | AC 1 (a)–(e): announcements seen by both copies, a killed server drops out and returns; host through either copy; resume only on the right server, forged / replayed tokens refused; CORS; a Portal built at commit X plays on servers reporting X (muted Chromium) |
| `queueSmoke` | the queue across two copies: phases, presence grace, one match from split captains, the cap under a rush, the countdown waits for the last loader |
| `lobbySmoke` | lobbies across two copies: codes, controls, start, bot fill, the last seat under a rush, leavers and host hand-over, two real browsers in one match |
| `soloSmoke` | solo through the Meta API: version gate, full roster, one match per solo; the result reaches the Meta API exactly once |
| `livenessSmoke` | `/liveness` from both copies: idle, queued, lobby, solo, the cache, home viewers across copies |
| `reconnectSmoke` | a seat from the queue, a dropped socket, resume straight to the remembered server, wrong server / forged / replayed refused |
| `failureSmoke` | no game server: solo, a started lobby and a queue cohort wait (no failure), a cancel, servers return, everyone still waiting is seated |
| `admissionSmoke` | the hard cap, every kind of match waits, cancel while waiting, first come first seated, the tick gate closes / holds / reopens, the waiting window in a real browser (screenshots in `admission-screens/`) |
| `doorSmoke` | the dev key on every route and stream on both copies, `/health` and `/liveness` open, no `/metrics`; the `#key=` browser path; both per-address limits shared across copies |
| `matchSmoke`, `weaponsSmoke` | the sim unchanged, through the dev door straight at a game server in the stack |

Recorded runs (commit messages): stackSmoke 5 PASS; queueSmoke 8, lobbySmoke 8; at T6 doorSmoke 4, failureSmoke 6, livenessSmoke 6, soloSmoke 5; "every smoke passes on the stack" at T8 (`0649309a`); admissionSmoke 7 PASS after amendment 15 (`3df68f27`). The final run before the PR (after the review fixes, `faaf60da`): the chained `npm run stack:smokes` passed in one go — stackSmoke 5, queueSmoke 9, lobbySmoke 8, soloSmoke, livenessSmoke, reconnectSmoke, matchSmoke, weaponsSmoke, failureSmoke; admissionSmoke 7 and doorSmoke 5 passed on their own bring-ups.

## Measurements

- **tickCost** (`server/scripts/tickCost.mjs`, one 16-hull match, old vs new): p95 **8.87 ms → 9.44 ms**, identical work counters. The sim is untouched: under `server/src/game/` only comment lines in `world.ts` changed (they named `/metrics`) and `accountWriter.ts` gained the sink that sends a record over the link. The work done per tick is the same; the timing difference was not investigated further, and a laptop figure is never a capacity verdict.
- **Colyseus seat reservation:** 15 s, the installed default, not raised. The Meta API's 5 s wait for seats and the 15 s outcome hold sit inside it.

## Decisions the dev run made that are NOT Eric's (for his veto)

1. File watchers in the dev containers **poll** (`CHOKIDAR_USEPOLLING`, 500 ms): bind mounts on Docker Desktop missed atomic saves.
2. The test stack is a **separate `compose.test.yml`** project, not a profile in `compose.yml` (its own ports, runs beside the dev stack).
3. **Presence grace 10 s**: a queued or lobby captain with no open stream is dropped after 10 s.
4. **Lobby record expiry 5 min** with nobody's stream vouching for it.
5. A lobby member's tab **says goodbye on page close** (`pagehide`), so others see it leave at once.
6. **One shared first-come line** for queue, lobby and solo matches.
7. The tick gate reads the **whole server's tick** (every match's step together) over the last minute, not one match's.
8. A held queue cohort that **shrinks below the arm minimum returns to the front of the pool**.
9. A **held started lobby nobody watches expires after 20 s**.
10. The Portal writes **`/build.txt`** (the build id) so the opening test can compare it with the servers' `/health`.
11. **`HC_PROXY_HOPS`** (trusted proxies for reading a player's address), default 0; `"1"` on Render, unverified.
12. The Portal's **`VITE_META_URL` is required at build** — a build without it fails.

Also the dev run's, from amendments 13 (b) and 15 (e), already recorded there: the SSE mechanism; the `FINDING MATCH` / `FINALIZING MATCH` line texts and the lobby's use of them; the gate judged by each server and announced.

## What remains

- **T10, with Eric:** create the Render dev environment (how is not ruled), run AC 2 there, run the capacity run (AC 3) and set the real `HC_CAPACITY`; confirm `HC_PROXY_HOPS`, the Key Value plan, the static-site env vars and the service names. Recorded here when done.
- The **CLAUDE.md edit** is proposed to Eric as exact lines (AC 25); applied only on his OK.
- Open threads: `deferred-work.md`, section "2026-12-08 - Story 13.3 Three Services".

## After the PR was opened (2026-12-09)

- **Amendment 16:** the waiting-window change (amendment 15 d–e) is withdrawn and reverted in `a8870db8`. Every screen is as before the story; where this file describes the `FINDING MATCH` / `FINALIZING MATCH` window, the elapsed timer, or solo opening the queue window, that text is superseded. The queue stream's status event is `{ n, min, cap, startsInMs }` again. Verified after the revert: lint 0 errors, four type-checks clean, shared 1412 / meta 385 / client 4545 tests, chained `stack:smokes` and `admissionSmoke` 7/7 pass.
- **Amendments 17–18:** the new stack is declared in `render.new.yaml` (project → environment → services, `dev` first, service URLs by `fromService` reference); `render.yaml` is unchanged by the story. PR #406 carries that one file to `main`.
