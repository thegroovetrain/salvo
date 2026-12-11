---
title: 'Abandon match asks in a confirm / deny dialog'
type: 'feature'
created: '2026-12-11'
status: 'done'
baseline_commit: '0503faf7'
context:
  - '{project-root}/design-artifacts/C-UX-Scenarios/01-rorys-first-match/1.1-front/settings-window.md'
  - '{project-root}/design-artifacts/D-Design-System/components/feedback/states.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** In a match, Abandon match's two-step confirm relabels the 200 × 44 button in place ("Abandon match — confirm?"), the words do not fit, and the confirm is not clear. Eric 2026-12-11: *"We need to open up a confirm/deny dialog on abandoning."*

**Approach:** Pressing Abandon match opens a small confirm / deny dialog over the settings window: a question and two buttons, confirm (leave the match through today's way out) and deny (back to the settings window, nothing changed). Abandon no longer arms in place. Reset settings keeps its in-place two-step (not named).

## Boundaries & Constraints

**Always:** The dialog belongs to the settings window (built, keyed and removed with it; any close of the window — X, Esc on the window, the game's forced closes — removes it). Focus moves into the dialog on open (deny focused: the safe default) and back to Abandon match on deny. Inside the dialog: Esc = deny (the settings window stays open), Tab wraps inside the dialog, Enter / Space press the focused button (native), M still mutes, no key reaches the game. A click on the dim around the dialog keeps focus in it. Words are drafts in `copy.ts`. Fixed sizes: the dialog and its two buttons are one size; nothing in the settings window moves. Pressing Abandon while Reset is armed disarms Reset. The game keeps running underneath, no dim on the game beyond the settings layer's (none in a match); the dialog dims only the settings window under it.

**Ask First:** Any change to Reset settings' confirm; any new copy beyond the dialog's question and two button words.

**Never:** No pause of the match; no change to the way-out chain (`onAbandon` is called exactly as today); no absolute positioning (a fixed full-layer flex centering like the window's own layer); no new wire or store field.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Confirm | Abandon match pressed, then the confirm button | dialog and window close, `onAbandon` once | N/A |
| Deny | Abandon pressed, then deny / Esc in the dialog | dialog closes, settings window open, focus on Abandon match, `onAbandon` never | N/A |
| Forced close | dialog open, match ends (results) or way out closes the window | window and dialog gone; reopening shows no dialog | N/A |
| Reset armed | Reset armed, then Abandon pressed | Reset disarmed, dialog open | N/A |
| Enter from the game | dialog open, focus clicked away onto the game (chokepoint `confirmArmed`) | nothing fires (returns false) — only the dialog's own buttons abandon | N/A |

</frozen-after-approval>

## Code Map

- `client/src/settings/window/index.ts` -- `SettingsWindow`: `press('abandon')`, `confirmArmed`, keys (`windowKey`, `trapTab`), close
- `client/src/settings/window/view.ts` -- DOM builders; the footer's danger buttons
- `client/src/settings/window/styles.ts` -- the window's stylesheet and layers
- `client/src/settings/window/copy.ts` -- `dangerLabel`, every word
- `client/src/settings/window/model.ts` -- `nextArmed`, `DangerAction`
- `client/src/game/offerSpend.ts:256` -- the game's Enter → `confirmArmed()`
- `client/src/__tests__/settingsWindow.test.ts`, `settings.test.ts` -- window and model tests
- `client/scripts/playCheck.mjs`, `siteSizes.mjs`, `settingsSizes.mjs` -- leave a match by pressing Abandon twice today

## Tasks & Acceptance

**Execution:**
- [x] `client/src/settings/window/copy.ts` -- add the dialog's draft words (question, confirm, deny); `dangerLabel` keeps only Reset's armed suffix -- one place for words
- [x] `client/src/settings/window/model.ts` -- the armed state is Reset only (`nextArmed` over `'reset'`) -- Abandon never arms
- [x] `client/src/settings/window/view.ts` -- `buildConfirm()`: a dim layer holding a `role="alertdialog"` box (`aria-modal`, labelled by its question) with confirm (`#settings-abandon-confirm`, `btn-danger`) and deny (`#settings-abandon-cancel`, `btn-outline`); appended to the window's layer, hidden until used -- part of the window
- [x] `client/src/settings/window/styles.ts` -- the dialog's CSS from the site tokens (modal-window look, `dim` over the settings window, buttons 200 × 44) -- fixed sizes
- [x] `client/src/settings/window/index.ts` -- open / confirm / deny the dialog; keys inside it; `confirmArmed` fires Reset only; close hides it -- behavior
- [x] `client/src/__tests__/settingsWindow.test.ts`, `settings.test.ts` -- replace Abandon's armed tests with the matrix above; keys in the dialog -- proof
- [x] `client/scripts/playCheck.mjs`, `siteSizes.mjs`, `settingsSizes.mjs` -- leave a match through the dialog's confirm; the size check also measures the dialog -- smokes keep working
- [x] Design records: `settings-window.md` (Abandon state row), `states.md` (Abandon moves to a confirm dialog), epic-13 amendment for the ruling -- docs are downstream of Eric

**Acceptance Criteria:**
- Given a live match with the settings window open, when Abandon match is pressed, then a dialog asks to confirm and the Abandon button's label does not change.
- Given the dialog is open, when any key other than M, Tab, Esc, Enter or Space on its buttons is pressed, then the game does not receive it.
- Given any width from 1366 to 1920 and heights down to 480, when the dialog is open, then its words fit (no clipped label) and no box in the settings window moves.

## Design Notes

The dialog sits in the settings layer, so `owns()` (keys aimed inside the layer) already covers it; only `windowKey` needs a dialog-first branch. A `mousedown` on the dialog's dim layer is `preventDefault`ed so a stray click cannot hand focus (and Esc) to the game while the question is open.

## Verification

**Commands:**
- `cd client && timeout 300 npx vitest run src/__tests__/settingsWindow.test.ts src/__tests__/settings.test.ts` -- expected: pass
- `npm run check:changed` -- expected: pass
- `npm run stack:test && node client/scripts/settingsSizes.mjs && HC_PLAY_ENGINES=chromium node client/scripts/playCheck.mjs && npm run stack:test:down` -- expected: PASS

**Manual checks (if no CLI):**
- Renders of the dialog in a match at 1366 × 768, 1920 × 1080 and 1366 × 480, shown to Eric before the PR.

## Review Triage Log

### 2026-12-11 — Step-4 review (Blind Hunter 15, Edge Case Hunter 5, Acceptance Auditor 2)

No intent_gap, no bad_spec. Patched:
- Enter on a focused button presses that button. It used to fire an armed Reset, so Enter on Abandon reset the settings instead of asking (blind 2, edge 1).
- A held Enter / Space / Esc answers the dialog once, and a held Esc closes the window only once. Before, the dialog flickered open and shut, and a held Esc closed the whole window after denying (blind 9, edge 2–3).
- While the dialog asks, everything behind it is `inert`. Controls behind the dim could still be reached by keyboard and screen readers (blind 7, edge 4).
- The click guard admits only the dialog's own buttons (blind 8).
- The dialog's focus ring always shows (blind 10).
- Confirm re-checks `inMatch()`. If the match can no longer be abandoned, Confirm just closes the dialog (edge 5).
- `DangerAction` is narrowed to `'reset'`, and `dangerLabel` never relabels Abandon. `settings.test.ts`'s old Abandon two-step tests are replaced (auditor 1–2, blind 11).
- The misnamed test is renamed; tests added for Shift+Tab, inert, held keys, Enter on a focused Abandon, and Confirm after the match ended (blind 12–13).

Rejected:
- Layout risks (blind 3–6, 15). `.sw-win` declares three rows; its padding is `--window-pad` at every size; the dialog fits the 348 px window. `settingsSizes.mjs` measures the window under the dialog.
- Dialog stays up after the match ends (blind 1). The match-end paths already close the window; Confirm now re-checks.
- A description line and heading level for the dialog (blind 14). A description would be new copy; the window title is an `h2`, so the dialog's `h3` follows it.

### 2026-12-11 — Render check (after the review patches)

The first renders showed the dim covering only part of the window, with the window's own content shifted into a second grid column. The window declared no columns, so the dim's span made one. Fixed: `.sw-win` declares one `minmax(0,1fr)` column and every child sits in it. `settingsSizes.mjs` now compares position as well as size of the title, tabs and footer under the dialog. On the broken build it fails; after the fix it passes in Chromium and Firefox at all three sizes. `playCheck.mjs` passes, leaving through the dialog's confirm.

## Record

Cycle 270, 0.20.28, PV 124 unchanged, epic-13 amendment 50. Both trackers stamped.


## Suggested Review Order

**Asking instead of arming**

- Entry point: Abandon opens the dialog, disarms Reset, focuses deny.
  [`index.ts:206`](../../client/src/settings/window/index.ts#L206)

- Confirm re-checks the match can still be left before the way out.
  [`index.ts:225`](../../client/src/settings/window/index.ts#L225)

- The game's Enter never answers the dialog.
  [`index.ts:117`](../../client/src/settings/window/index.ts#L117)

- Arming narrowed to Reset; Abandon has no armed label.
  [`model.ts:158`](../../client/src/settings/window/model.ts#L158)

**Keys and focus**

- Keys while asking: held keys answer once, Esc denies, Tab wraps.
  [`index.ts:277`](../../client/src/settings/window/index.ts#L277)

- A focused button presses itself; Enter on Abandon asks, never resets.
  [`index.ts:266`](../../client/src/settings/window/index.ts#L266)

- Everything behind the dialog is inert while it asks.
  [`index.ts:311`](../../client/src/settings/window/index.ts#L311)

- A click off the dialog's buttons keeps focus in it.
  [`index.ts:144`](../../client/src/settings/window/index.ts#L144)

**Look**

- The dim is a grid item over the window only; the game stays undimmed.
  [`styles.ts:167`](../../client/src/settings/window/styles.ts#L167)

- One declared column so the dim overlaps instead of opening a second.
  [`styles.ts:170`](../../client/src/settings/window/styles.ts#L170)

- The dialog's DOM: alertdialog, deny then confirm.
  [`view.ts:36`](../../client/src/settings/window/view.ts#L36)

- Draft words, one place.
  [`copy.ts:71`](../../client/src/settings/window/copy.ts#L71)

**Proof**

- Window tests for the matrix, keys, inert, late confirm.
  [`settingsWindow.test.ts:222`](../../client/src/__tests__/settingsWindow.test.ts#L222)

- Size check: nothing under the dialog moves (position and size).
  [`settingsSizes.mjs:131`](../../client/scripts/settingsSizes.mjs#L131)
