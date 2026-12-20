---
title: 'Server tick takes half the time or less'
type: 'refactor'
created: '2026-12-19'
status: 'done'
final_revision: 'e2df32ac2b87a4836d3eb43d09dcf674cef888f8'
baseline_revision: 'c94a29f209816f9624495c9a01bcf633a0c9e847'
review_loop_iteration: 0
context: ['{project-root}/_bmad-output/project-context.md']
warnings: []
---

<intent-contract>

## Intent

**Problem:** The 16-hull server tick costs about 5.4 ms (seed 7) and 6.8 ms (seed 11) on the dev machine. Eric: "make it twice as fast … Taking 50% of the time. Or more! … without sacrificing the game quality!"

**Approach:** Remove repeated and discarded work from the tick (bot crate visibility, island sight lines, rain walks, bot and step-row overheads) with strictly equivalent code, until the measured mean is at most 50% of the baseline.

## Boundaries & Constraints

**Always:** Every ship record, projectile, mine, crate, bot decision and per-client frame is bit-identical to the baseline commit, tick by tick (same float operations in the same order, same RNG draws, same Map insertion order, same key order). `observe()` stays the only path from the world to a bot or a client. ESLint complexity ≤ 10; no suppressions. Cost-only caches are invalidated when their inputs change (island index rebuilt, crate removed, ship gone).

**Block If:** 50% cannot be reached by equivalent changes alone.

**Never:** Change the 50 ms tick, bot think rate, ranges, crate counts, rain, or any tunable; approximate or stagger work; change the wire or `PROTOCOL_VERSION`; add a test that pins milliseconds; loosen an existing perception or work-counter test; edit golden frames.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Bot asks for crates | Lazy query with a geometric filter | Equals the full crate list, filtered, in the same order | No error expected |
| Human frame | Any captain or spectator | Full crate list and all channels as today | No error expected |
| Crate taken or sunk mid-tick | Cached hull boxes or sight certificate | Cache refreshed; same taker as today | No error expected |
| Islands replaced in a test | Cached certificate for the old islands | Certificate discarded | No error expected |
| Blocked-line certificate held | Endpoints moved within the slack | `losClear` would also return false | Outside the slack: ask `losClear` |

</intent-contract>

## Code Map

- `server/src/game/perception.ts` -- `observe`, `dropScan`, `cloudScan`, `wakeScan`; existing bot-only trim is `skipShells`
- `server/src/game/signals.ts` -- `inReachAndClear`, `hullHeld`, `crateHeld`, `radarOriginPaints`
- `server/src/game/world.ts` -- `fogWalk`, `fogCellDensity`, `hitTargets`, `collectDrops`, the bot observe thunk
- `shared/src/sim/{islandIndex,silhouette,radarShadow,wake,fog,collision}.ts` -- sight-line, radar march, wake and hull geometry
- `server/src/game/ai/{botDriver,tactics,sweepMiss,hitChance}.ts` -- bot readers of the view, sweep-miss order, repeated situation build
- `server/src/game/equipment/mines.ts` -- mine trip scan
- `server/scripts/batchsim/tickCost.ts` -- the cost probe (unchanged)

## Tasks & Acceptance

**Execution:**
- [x] `server/src/game/perception.ts`, `server/src/game/ai/*`, the bot thunk in `world.ts` -- bots query crate visibility on demand, memoized per tick, through `dropSignal.visible`; skip the cloud, burn-zone and foul-zone scans bots never read -- largest saving
- [x] `server/src/game/ai/*` -- beam test before the shadow march in `sweepMiss`; build the situation once per tick; cheaper `barRangeU` key -- discarded work
- [x] `server/src/game/world.ts` -- tighten the fog walk loop; build hull boxes once in `collectDrops`; memoize the `hitTargets` key -- hot loops
- [x] `shared/src/sim/*`, `server/src/game/signals.ts` -- cores-first island order, blocked-line certificates, tighter radar march, memoized hull radius -- repeated geometry (the wake segment cache was dropped: rebuilding segments measured under 0.1%)
- [x] `server/src/game/equipment/mines.ts` -- box reject before the polygon distance
- [x] `server/src/__tests__`, `shared/src/__tests__` -- property tests for every matrix row: lazy crates equal the filtered eager list; a held certificate implies a blocked line; cache invalidation

**Acceptance Criteria:**
- Given seeds 3, 7, 11 and 19, when the digest of all ship state and frames is compared with the baseline commit, then every checkpoint is identical.
- Given alternating baseline and branch runs of `tickCost.mjs` on one machine, when the mean ms per tick is compared, then the branch is at most 50% of the baseline on seeds 7 and 11.
- Given the branch, when `npm run check:changed` and the match and weapons smokes run, then all pass with no existing assertion loosened.

## Spec Change Log

## Review Triage Log

### 2026-12-19 — Review pass
- intent_gap: 0
- bad_spec: 0
- patch: 0
- defer: 0
- reject: 4: (high 0, medium 0, low 4)
- addressed_findings:
  - none
- Reviewers: two on Fable (adversarial, edge cases), both "ship"; Codex "fix first" on one point. Rejected: islands edited in place leave the index stale (nothing edits an island after generation, and the baseline's island index had the same rule); a late read of a bot's view throws (deliberate, unreachable today); NaN heap keys and NaN endpoints (no caller makes one).

## Verification

**Commands:**
- `HC_DEV_OPTIONS=1 node server/scripts/tickCost.mjs --seed 7 --hulls 16 --seconds 90` -- expected: mean at most half the baseline's, same shell counts
- `npm run check:changed` -- expected: green

## Auto Run Result

Status: done

- **Change:** the tick does far less repeated and discarded work; see epic-14 amendment 2 for the list and what will bite.
- **Measured** (16 hulls, 120 s, compiled, three alternating runs): seed 7 mean 7.6 → 2.9 ms, seed 11 mean 7.2 → 2.8 ms, p99 about 20 → 7 ms. At 60 s: 5.63 → 2.77 and 5.06 → 2.42 ms (49% and 48% of the baseline, the implementer's five alternating runs).
- **Identity:** every ship record and frame equal to the baseline on every tick: seeds 3, 7, 11, 19 (60–150 s; all observers on two) with Hard bots, seeds 5 and 23 (90 s) with Easy, Normal and Hard mixed.
- **Checks:** lint 0 errors; type-checks clean; tests shared 1406, meta 483, server 2797, client 4654, all passing (the first `check:changed` run was cut off by a time limit in the server tests; server and client were then run in full separately). All smokes pass on the test stack; `playCheck` passes in Chromium and Firefox.
- **Also fixed (Eric: "The test needs to be fixed or removed"):** `queueSmoke`, `lobbySmoke` and `playCheck` still expected the retired How to Play page and a locked setup button in a lobby.
- **Residual risk:** not measured on the hosted server or with many human clients; per-client encoding and sending is unchanged and not in the probe.
