---
title: 'Enemy corner brackets at full alpha whenever the nameplate shows'
type: 'bugfix'
created: '2026-12-13'
status: 'done'
baseline_revision: '597df128'
final_revision: '1943eef6'
review_loop_iteration: 0
context: []
warnings: []
---

<intent-contract>

## Intent

**Problem:** Eric 2026-12-13: *"The red box corners around enemies should be 100% visible (no alpha) whenever I can see the ship's nameplate and HP. No exceptions."* Today the brackets wear the hull's own alpha (sight fade × sinking settle × rain dissolve mean, `ShipView.bracketSource`), while the plate wears only fade × sight feather — so in rain, while sinking, or at the sight rim, the corners dim under a lit name and hull bar.

**Approach:** `NameplateLayer.place` reports whether it drew anything (name or hull bar). `ContactViews` hands that to the contact's `ShipView` each frame; `bracketSource` then writes alpha 1 instead of the hull's alpha.

## Boundaries & Constraints

**Always:** A contact whose plate (name or hull bar) is drawn this frame gets its brackets at alpha exactly 1. A contact whose plate draws nothing keeps today's alpha (the hull's). Client render only.

**Block If:** none.

**Never:** No change to the plate's own alpha, the hull's alpha, the own hull's brackets, bracket size/color/glow, or any shared/server code. No new CONFIG value. No PROTOCOL_VERSION bump.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Rain dims hull | plate drawn, hull alpha 0.4 | bracket alpha 1 | none |
| Sight-rim feather / fade-in | plate alpha 0.3 (> 0) | bracket alpha 1 | none |
| Sinking enemy | name drawn, no bar, settle alpha 0.5 | bracket alpha 1 | none |
| No plate | beyond name sight, under thick smoke, or no name + no bar | bracket alpha = hull alpha (unchanged) | none |
| Own hull | any | unchanged | none |

</intent-contract>

## Code Map

- `client/src/render/nameplates.ts` -- `NameplateLayer.place` decides name/bar visibility; will return whether anything is drawn.
- `client/src/render/contacts.ts` -- `drivePlate` computes plate alpha; will pass the result to the view.
- `client/src/render/ships.ts` -- `ShipView.bracketSource` writes the bracket alpha.
- `client/src/render/brackets.ts` -- header comment says the brackets wear the hull's alpha; update.
- `client/src/__tests__/chartMarks.test.ts` -- existing HullBrackets tests.

## Tasks & Acceptance

**Execution:**
- [x] `client/src/render/nameplates.ts` -- `place` returns `boolean`: true iff the name or the bar is visible after placing -- the plate is the one authority on what it drew.
- [x] `client/src/render/ships.ts` -- add `setPlateShown(shown: boolean)`; `bracketSource` writes `out.alpha = 1` while it is set, else today's product -- one flag, read where the bracket alpha is already decided.
- [x] `client/src/render/contacts.ts` -- `drivePlate` passes `place(...)`'s result to `fv.view.setPlateShown` -- contacts only, so the own hull is untouched.
- [x] `client/src/render/brackets.ts` -- header comment: the full-alpha rule (Eric 2026-12-13).
- [x] `client/src/__tests__/` -- tests for the I/O matrix: `place` return value (name, bar-only, nothing, alpha 0); a dimmed hull with the plate shown brackets at 1; without it at the hull alpha.
- [x] `_bmad-output/implementation-artifacts/epic-13-context-amendments.md`, trackers, `VERSION` + root `package.json` -- amendment 58, one-line stamps, 0.20.33.

**Acceptance Criteria:**
- Given an enemy in rain whose name and hull bar are drawn, when the frame renders, then its corner brackets draw at alpha 1.
- Given an enemy whose plate is hidden (beyond name sight or under thick smoke), when the frame renders, then its brackets keep the hull's alpha.

## Spec Change Log

## Review Triage Log

### 2026-12-13 — Review pass
- intent_gap: 0
- bad_spec: 0
- patch: 4: (high 0, medium 2, low 2)
- defer: 0
- reject: 13: (high 0, medium 0, low 13)
- addressed_findings:
  - `[medium]` `[patch]` An own-relation contact (a spectator's own id) would also go full — gated `setPlateShown` on `relation === 'enemy'` (contacts.ts) + test.
  - `[medium]` `[patch]` DESIGN.md Corner Brackets row still said "the hull's own alpha" — appended the 2026-12-13 ruling note.
  - `[low]` `[patch]` The hidden-plate test only checked `< 1` — now asserts equality with the hull alpha.
  - `[low]` `[patch]` Amendment 58 now names the hard switch (full from the first fade-in frame, through fade-out, steps down when the plate hides); the PR states the dependency on #447 (0.20.32 / amendment 57).
  - Rejected: fade-in/out and sight-edge "pops" and full corners on a wreck whose name shows (Eric: "no exceptions"); flag ordering fragility (frame order is fixed in frameLoop.ts and drivePlate runs every frame); `.visible` vs alpha (visibility is gated on alpha > 0); extra matrix-row tests for rain/sinking (the branch is one ternary, already covered).

## Design Notes

Assumption (unattended run): "can see the nameplate and HP" is read as "any part of the plate is drawn" — so a sinking enemy (name kept, bar dropped per Eric 2026-11-23) also keeps full corners while its name shows. "No exceptions" favors the broad reading.

## Verification

**Commands:**
- `npm test -w client` -- expected: all pass
- `npm run check:changed` -- expected: lint + types + tests pass

## Auto Run Result

- Summary: an enemy whose nameplate (name or hull bar) is drawn now wears its corner brackets at alpha 1; otherwise, and for the own hull, the hull's alpha as before.
- Files: `client/src/render/nameplates.ts` (`place` returns whether it drew), `ships.ts` (`setPlateShown`, `bracketSource` alpha), `contacts.ts` (wires it, enemies only), `brackets.ts` (header); tests in `nameplates.test.ts`, `chartMarks.test.ts`, `nameplatesAboveTerrain.test.ts`; DESIGN.md row note; amendment 58; trackers; 0.20.33.
- Review: 4 patches applied, 0 deferred, 13 rejected.
- Verification: `npm run check:changed` exit 0 — lint 0 errors (6 pre-existing warnings elsewhere), client 208 files / 4620 tests passed.
- Residual risk: the switch is hard (no blend) at fade edges and the name-sight edge, by Eric's "no exceptions"; version 0.20.33 / amendment 58 assume #447 lands first.
