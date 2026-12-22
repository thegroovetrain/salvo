---
title: 'Matches start fast and never fail on a slow map: the map maker, the loading stage, useful failure logs'
type: 'bugfix'
created: '2026-12-22'
status: 'done'
baseline_revision: 'a9d637be'
review_loop_iteration: 0
context: ['{project-root}/_bmad-output/project-context.md']
warnings: ['oversized', 'multiple-goals']
---

<intent-contract>

## Intent

**Problem:** A Vs AI start sometimes ends in "Matchmaking failed. Please try again." The game server builds the map synchronously inside room creation (0.7-4.8 s at 0.5 CPU, longer on Render), which overruns the Meta API's wait and freezes every other match on that server. A second bug destroys arenas finished between 3.5 s and 5 s while the Meta API still waits. The logs cannot tie the two sides together.

**Approach:** A separate map maker program keeps finished maps in Redis; a game server takes one. A room exists before its map: captains board first, browsers build the map from the seed meanwhile, and the countdown starts once everyone has loaded. The deadline is fixed and every server-visible failure logs enough to diagnose it.

## Boundaries & Constraints

**Always (Eric's rulings, 2026-12-22):**
- Map making is its own service, 0.5 CPU in dev and production. The stock is built to `10 + 10 x N`, N = live game servers. A taken map is replaced. Maps are never thrown away when N drops.
- Waiting matches come before restocking. Custom seeds are made on request and never touch the stock.
- The game server receives the FINISHED map; browsers receive only the seed and build it themselves.
- Each unseeded match gets its own random seed, used once. The same seed always gives the same map.
- The countdown and the opening offer start when every captain has loaded, or 15 s after a slow captain came aboard; that captain comes in late.
- Map generation never gives up, never accepts an invalid map, and its checks are not loosened. Output stays byte-identical.
- No map making and no nav-grid building on a linked game server's event loop, and no worker thread on it.

**Block If:** a change would need new on-screen words, a balance value, or a seventh perception exception.

**Never:** Sentry or any browser error route (Eric sets that up later). The watch-the-map-generate screen (later, its own piece). Sending map data to browsers. A reliable job queue, multi-version generators, a dynamic stock beyond the formula. Changes to `render.yaml`. Merging the PR.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Stock has a map | unseeded match | LPOP one, install it, welcome follows within ms | none |
| Stock empty | unseeded match | room rolls a seed, asks for it, captains wait in the room; `map.wait` logged | asks again every 10 s, same id and seed |
| Custom seed | lobby seed text | asked for by text; stock untouched | resolution failure: a random map, logged, as today |
| No map in 30 s | map maker down | `map.unavailable` error; room closes; captains see the existing sentence | room disposed, capacity freed |
| Unreadable or wrong-version entry | bad bytes in stock | dropped with a warning, next one taken | falls back to asking |
| Captain leaves while loading | before the map lands | removed from the pending list; never spawned | empty room disposes; late map ignored |
| Slow browser | no `loaded` within 15 s of boarding | countdown arms without it | captain stays seated |
| Arena made in 3.5-5 s | slow create | reply sent, seats used | after the full wait: disposed, logged |
| No REDIS_URL | tests, own-server smokes | map built locally and synchronously, as today | n/a |

</intent-contract>

## Code Map

- `shared/src/sim/map.ts`, `sim/nav.ts`, `sim/seedText.ts` -- generator, `buildNavGrid`, `distanceToLand`, `resolveSeedText`
- `shared/src/link.ts`, `types.ts` (`MSG`), `index.ts` (`PROTOCOL_VERSION`) -- contracts
- `server/src/rooms/ArenaRoom.ts` -- `onCreate`/`buildWorld`/`finishCreate`/`onJoin`/`onDrop`/`onLeave`
- `server/src/game/world.ts:2463` `generateMap(seed)`, `:2650` nav cache; `game/navCache.ts`; `game/match.ts` boarding gate
- `server/src/link.ts`, `linkHost.ts`, `linkRedis.ts`, `linkSeed.ts`, `index.ts`
- `meta/src/formMatch.ts`, `linkRedis.ts`, `queueService.ts`, `queueRoutes.ts`
- `client/src/net/connection.ts` (`waitForWelcome` 5 s, `mapFromWelcome`), `game/mount.ts` (`launchSession`, `assemble`), `ui/phase.ts` (existing "Synchronizing game state... x/y")
- `render.new.yaml`, `compose.yml`, `compose.test.yml`, `*/Dockerfile`, `eslint.config.*`, `scripts/checkChanged.mjs`

## Tasks & Acceptance

**Execution:**
- [x] `shared/src/mapStock.ts` (new), `types.ts`, `index.ts` -- the contract: `MAP_VERSION`, keys, request/reply/entry shapes, `stockTarget(n)`, timings; `MSG.loading` {mapSeed} server->client, `MSG.loaded` client->server; PV 130. A golden hash test over fixed seeds fails when generator output changes, telling the author to bump `MAP_VERSION`.
- [x] `maps/` (new workspace `@salvo/maps`) -- the map maker: one loop, wanted maps first, else restock; Dockerfile, tests.
- [x] `render.new.yaml`, compose files, Dockerfiles, root `package.json`, `eslint.config.*`, `checkChanged.mjs` -- wire the fourth program in; `type: worker`, plan `0.5c-512mb`, both environments.
- [x] `server/src/mapSource.ts` (new), `linkRedis.ts`, `linkSeed.ts`, `linkHost.ts` -- take or ask for a map; seed text travels to the map maker instead of being test-generated here.
- [x] `server/src/game/world.ts`, `navCache.ts` -- accept a ready map and its nav data; `generateMap` only when none is given.
- [x] `server/src/rooms/ArenaRoom.ts`, `game/match.ts` -- the loading stage and the loaded gate.
- [x] `server/src/link.ts`, `meta/src/formMatch.ts` -- the deadline fix and joined-up logs; `queueRoutes.ts`, `queueService.ts` -- the silent failure paths speak.
- [x] `client/src/net/connection.ts`, `game/mount.ts`, new map worker -- build the map off the main thread from `loading`; send `loaded` once the game is built.
- [x] `server/scripts/*Smoke.mjs`, `scripts/stackSmoke.mjs` -- headless clients send `loaded`; a new map smoke.

**Acceptance Criteria:**
- Given a linked game server, when any match is created, then `generateMap` and `buildNavGrid` never run in its process.
- Given seven running matches on one CPU, when an eighth takes a stocked map, then no running match's tick is delayed by more than one 50 ms period beyond the same run without it.
- Given a failed start, when the Meta API and game server logs are read, then one request id joins them and the lines carry the server id, elapsed ms and the limit.
- Given the test stack, when 30 Vs AI starts run back to back at 0.5 CPU, then none fails.

## Spec Change Log

## Review Triage Log

### 2026-12-22 — Review pass (Fable adversarial review + Codex cross-model, same diff)
- intent_gap: 0
- bad_spec: 0
- patch: 7: (high 0, medium 3, low 4)
- defer: 1: (high 0, medium 0, low 1)
- reject: 1: (high 0, medium 0, low 1)
- addressed_findings:
  - `[medium]` `[patch]` (Codex) an arena whose seat reservation throws was left standing: it is disposed at once.
  - `[medium]` `[patch]` (Codex) `link.host.failed` named no request: it carries the request id and elapsed ms.
  - `[medium]` `[patch]` (Fable) a repeated ask did not set its open key again, so a Redis that lost its data left the room without a map: the key is set with every repeat.
  - `[low]` `[patch]` (both) an ask about to end was still made, holding up the ones behind it: skipped below 1 s of remaining wait.
  - `[low]` `[patch]` (Fable) shared's searches rebuilt the distance raster that came with the map, and the test could not see it: `supplyDistanceToLand`, with a test that reads the raster's effect.
  - `[low]` `[patch]` (Fable) no socket timeout on the game server's Redis connections: 10 s, as on the map maker.
  - `[low]` `[patch]` (Fable) a failed command inside the ask's MULTI was ignored: it is an error.

## Design Notes

- **Entry format:** gzip of `v8.serialize({ v, seed, draws, buildMs, map, navGrid, distToLand })`, about 180 KB. Gunzip is async (off the event loop); deserialize is about 5 ms.
- **Why the nav data travels too:** bots built it lazily inside the first bot tick, 90-380 ms, so moving the map alone would leave a freeze. The per-ring flow fields (25-40 ms, accepted 2026-10-17) stay where they are.
- **Lost requests need no queue:** the room asks again with the same id and seed; the same seed gives the same map, and a reply nobody waits for is dropped.
- **Keys carry `MAP_VERSION`** and a 7-day expiry the map maker keeps refreshing, so a retired version's stock clears itself.
- **Deadline:** the open key lives for the whole wait less 250 ms. Starting still needs `hostTimeoutMs - hostStartByMs` left, read from the key's remaining TTL. A timeout is never retried.
- **No new words:** while a match waits for its map the captain sees "Synchronizing game state..." on the black page, the boarding screen's own line without its count (Eric, 2026-12-22, amendment 7 (e)); then the boarding screen, whose x now counts loaded captains.
- **Going live (found while measuring):** bots with no waypoint yet descended a flow field built per ship class, three in the tick the match went live. They head for the patrol disc's middle until their first deliberation instead.

## Verification

**Commands:**
- `npm run check:changed` -- expected: passes (all workspaces)
- `npm run stack:test && npm run stack:smokes && npm run stack:test:down` -- expected: every smoke passes

## Auto Run Result

Status: done, with one acceptance criterion not met at 1 CPU (below). PR into `development`; not merged.

**Change:** the map maker (`maps/`) keeps finished maps in Redis; a game server takes one. Captains board before the map, browsers build theirs from the seed, the countdown waits for everyone or 15 s. The Meta API and game server deadlines agree; failures log on both sides under one request id. A map unpacks in one piece (it took about 88 event-loop turns, seconds on an overloaded server), and a wait over 5 s logs `map.slow`.

**Verification (2026-12-22, test stack on Eric's Mac):**
- `npm run check:changed`: lint 0 errors; shared 1449, maps 27, meta 503, server 2864, client 4703 tests pass.
- All ten smokes pass.
- 30 Vs AI starts in a row at 0.5 CPU: none failed; ask to welcome p50 117, p95 261, max 321 ms; all from the stock.
- No matchmaking or map failure in any log.

**Acceptance criteria:**
- No map or nav grid made on a linked game server: met.
- An eighth match delays seven running ones by at most 50 ms: at 3 CPU no added delay was seen (worst gap p90 89 ms with a start, 169 ms without). **At 1 CPU NOT MET:** p90 326 ms with a start, 108 ms without; max 384 against 159. Cause not looked for; the unpack (7-14 ms) does not explain it. The gates were held open for that measurement: left alone, a 1 CPU server with seven matches closed its own gate.
- One request id joins both logs: seen live on a normal start; the failure lines are covered by unit tests only.
- 30 starts in a row, none fails: met.

**Residual risk:** the map maker must run before, or with, this game server version. `map.slow` has fired only in unit tests.
