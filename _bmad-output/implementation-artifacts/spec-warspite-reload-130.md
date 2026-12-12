---
title: 'Warspite RELOAD 100 → 130 (fastest reloads in the fleet)'
type: 'chore'
created: '2026-12-11'
status: 'done'
baseline_revision: '33f1a8f6'
final_revision: 'd9bc5eb8'
review_loop_iteration: 0
context: []
warnings: []
---

<intent-contract>

## Intent

**Problem:** HMS Warspite has no identity: its "long-range sniper" niche is gone now that every hull reaches far, and its index (ARMOR 100 / POWER 100 / RELOAD 100 / ENGINES 80 / INTEL 90 = 470) is the lowest of the four hulls (Yamato 515, Bismarck 515, Iowa 530) with no stat it leads in.

**Approach:** Eric 2026-12-11: "Warspite should have the fastest reloads"; he picked RELOAD 130 from three suggested values (130 / 140 / 150). Set `CONFIG.shipClasses.warspite.index.reload` 100 → 130. The haste law (`base × 100 / RELOAD`) does the rest: main battery 15.0 → 11.5 s, every RELOAD-scaled weapon ×0.769. Total becomes 500. No balance check (Eric: "We don't need to check the balance right now").

## Boundaries & Constraints

**Always:** the value is Eric's literal 130. PV 121 → 122 (the client folds hull stats for prediction via `effectiveStats`). Version 0.20.22 → 0.20.23 (cycle 265). Ruling recorded as epic-13 amendment 43. Both trackers get one-line stamps.

**Block If:** any test pins Warspite's RELOAD at 100 in a way that is not a dial-pin (a dial-pin is deleted, never re-based, per Eric's purge rule).

**Never:** touch any other Warspite stat, its 1.25× reach, other hulls, or any player-facing copy; no new tests (a test restating 130 is a dial-pin); no batch sims.

</intent-contract>

## Code Map

- `shared/src/constants.ts` -- `shipClasses.warspite.index.reload` (line ~324)
- `shared/src/index.ts` -- `PROTOCOL_VERSION` (121)
- `VERSION`, `package.json` -- 0.20.22
- `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` -- append amendment 43
- `_bmad-output/implementation-artifacts/sprint-status.yaml`, `_bmad-output/gds-workflow-status.yaml` -- one-line stamps

## Tasks & Acceptance

**Execution:**
- [x] `shared/src/constants.ts` -- warspite `reload: 100` → `reload: 130` with an attribution comment -- Eric's ruling
- [x] `shared/src/index.ts` -- `PROTOCOL_VERSION` 121 → 122 (+ history comment line if the file keeps one) -- client reads hull index
- [x] `VERSION`, `package.json` (+ lockfile root version) -- 0.20.23 -- one build cycle
- [x] `epic-13-context-amendments.md` -- amendment 43 with Eric's words and the numbers -- durable ruling home
- [x] both trackers -- one-line stamp (2026-12-11, cycle 265, 0.20.23, PV 122, amendment 43, pointer to this spec)

**Acceptance Criteria:**
- Given a Warspite with no cards, when `effectiveStats` folds it, then `reload` is 130 and `cooldownScale` is 0.769 (main battery reload 11.5 s).
- Given the four hulls, when RELOAD is compared, then Warspite's 130 is the highest (Bismarck 105, Iowa 95, Yamato 70).
- Given a client on PV 121, when it joins a 0.20.23 server, then the join gate rejects it.

## Verification

**Commands:**
- `npm run check:changed` -- expected: lint, type-check and all tests pass (shared touched = all workspaces)

## Review Triage Log

### 2026-12-11 — Review pass
- intent_gap: 0
- bad_spec: 0
- patch: 2 (high 0, medium 1, low 1)
- defer: 0
- reject: 10 (high 0, medium 0, low 10)
- addressed_findings:
  - `[medium]` `[patch]` Amendment 43 claimed every RELOAD-scaled reload ×0.769; true only at tier I (tier V ≈×0.824) — amendment reworded, Instant Reload side effect (≈23 % less saved per use at tier I) recorded.
  - `[low]` `[patch]` 15 000 × 0.769 = 11 535 ms, not a literal 11.5 s — amendment says ≈11.5 s (11 535 ms).

## Auto Run Result

- **Change:** `CONFIG.shipClasses.warspite.index.reload` 100 → 130 (Eric 2026-12-11, picked from 130/140/150). Main battery ≈11.5 s; highest RELOAD of the four; index total 470 → 500.
- **Files:** `shared/src/constants.ts` (the value), `shared/src/index.ts` (PV 121 → 122 + history line), `VERSION` / `package.json` / `package-lock.json` (0.20.23), `epic-13-context-amendments.md` (amendment 43), both trackers (one-line stamps; sprint-status has no non-story cycle index, header stamp only).
- **Review:** 2 patches applied (amendment wording); 0 deferred; 10 rejected (spec bookkeeping, comment wording, already-known balance facts told to Eric in chat).
- **Block If check:** no test pins Warspite's RELOAD (grep + both reviewers) — not triggered.
- **Verification:** `npm run check:changed` (shared touched = every workspace) passed: lint 0 errors, all type-checks, all tests green.
- **Residual risk:** no balance check by Eric's call; Warspite is still the lowest index total (500 vs 515/515/530) and lowest ENGINES; PV bump forces open clients to reload once.
- **Follow-up (same run, Eric 2026-12-11, amendment 44):** ENGINES 80 → 95 (top speed 24 → 28.5 u/s, tied with Bismarck); `steerageSpeed` 5.5 → 6.5 to keep the ratio reading. Index total now 515. Same version / PV.
