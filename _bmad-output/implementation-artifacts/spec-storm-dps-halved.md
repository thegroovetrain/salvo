---
title: 'Storm damage 0 / 5 / 10 / 15 / 20 / 25 hp/s by stage'
type: 'chore'
created: '2026-12-12'
status: 'done'
baseline_revision: '597df1289bbc02366796f8a7a49a3a7e4f72ec02'
review_loop_iteration: 0
context: []
warnings: []
---

<intent-contract>

## Intent

**Problem:** Eric 2026-12-12: *"the storm currently does far too much damage, given the way damage and such currently works in this game."* The ladder is 10 / 20 / 30 / 40 / 50 hp/s (Story 10.3, epic-10 amendment 8, ruling 12).

**Approach:** Eric's ruling, verbatim: *"do 0/5/10/15/20/25 hp/sec by stage."* The 0 is the pre-first-close stage, already 0 by construction in `stormDpsFor`; the ladder becomes `[5, 10, 15, 20, 25]`.

## Boundaries & Constraints

**Always:** `CONFIG.zone.stormDps` stays the single source; `stormDpsFor` is still the one reader; the storm still bypasses armor and credit (unchanged).

**Block If:** none — the values are Eric's literal numbers.

**Never:** no test pinning the new numbers (dial-pin purge rule); no PROTOCOL_VERSION bump (the client never reads `zone.stormDps`); no change to ring geometry, timing, or the dev `zoneOverride` shape; no batch sims.

</intent-contract>

## Code Map

- `shared/src/constants.ts` -- `zone.stormDps` ladder and its doc comment.
- `shared/src/sim/zone.ts` -- `stormDpsFor` (unchanged reader).
- `server/src/game/world.ts` -- `applyStorm` (unchanged biter).

## Tasks & Acceptance

**Execution:**
- [x] `shared/src/constants.ts` -- set `stormDps: [5, 10, 15, 20, 25]` and record the ruling in the comment -- Eric's numbers.
- [x] `VERSION`, `package.json` (+ lockfile root version) -- 0.20.31 → 0.20.34 -- one build cycle.
- [x] `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` -- append amendment 57 under build cycle 276 -- durable ruling home.
- [x] `_bmad-output/gds-workflow-status.yaml`, `_bmad-output/implementation-artifacts/sprint-status.yaml` -- one-line stamps -- tracker rule.

**Acceptance Criteria:**
- Given a hull outside the live ring, when close k (1..4) has started, then it loses 5·k hp/s; once fully closed, 25 hp/s; before the first close, 0.
- Given the change, when `npm run check:changed` runs, then lint, type-check and tests pass.

## Verification

**Commands:**
- `npm run check:changed` -- expected: green.

## Auto Run Result

- Change: `CONFIG.zone.stormDps` `[10, 20, 30, 40, 50]` → `[5, 10, 15, 20, 25]`; 0.20.34; epic-13 amendment 57; trackers stamped.
- Also: zoneSmoke deadline 150 s + three stale comments; one deferred-work entry.
- Verification: `npm run check:changed` exit 0 — lint 0 errors (6 pre-existing warnings); shared 1400, server 2719, meta 456, client 4615 tests passed.
- Not run: `server/scripts/zoneSmoke.mjs` (standalone, not in `stack:smokes`); its deadline change is arithmetic only. No batch sims (rule).
- Residual risk: Hull Repair out-heals the first three storm rungs while active (gameplay, Eric's call).
