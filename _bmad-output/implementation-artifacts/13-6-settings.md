---
baseline_commit: 1915d976
---
# Story 13.6: Settings

Status: review

<!-- Created 2026-12-11 by gds-create-story. Source: epics.md Story 13.6 (ACs of 2026-12-07), design delivery DD-003 and test scenario TS-003, the settings-window spec, epic-13 amendments 3, 11, 20, 38 (e) and 48. Eric's rulings taken at this create-story are amendment 48; the rest of this file is the agent's plan and is NOT Eric's approval (amendment 12 (d)). -->

## Story

As a captain,
I want one settings window, the same from the gear on any page and from Esc in a match, organized so I can find a row and read its value,
So that it is not a garbled mess, wherever I open it.

**Eric (2026-11-24):** *"Redesign of settings page so its not a garbled mess."*

## Eric's rulings for this story (epic-13 amendment 48, 2026-12-11, AskUserQuestion at create-story)

1. **The three open DD-003 design defaults are confirmed as written ("Confirm all three").** Design-log rows 30, 52 and 59: the window opens on the Display tab and remembers nothing; the selected side tab has a 3px `color-phosphor` bar on its left and a `tint-row` fill; a control box's edge turns `color-ink-3` on hover. Rows 6 and 50 were ruled at 13.4 (amendment 20) and row 48 (switch 44 × 24) at 13.5 (amendment 38 (e)), so DD-003 has no unruled default left.
2. **In a match the game stays visible ("Keep the game visible").** The window opens over the running game with NO dim, as today. On site pages the page behind is dimmed (`dim`, black 72%, from the top bar down) per the modal-window spec. This is the one look difference between the two places; the window itself (size, tabs, rows, controls, footer) is identical.

## Acceptance Criteria

From `epics.md` Story 13.6 (2026-12-07), with amendment 48 folded in.

1. **One window, two ways in.** The top bar's gear (`#settings-button`, `site/frame.ts`) opens the settings window over the current page on every site page (Front, How to Play, Privacy, 404, lobby); Esc opens the same window in a live match (today's `escapeAction`). One component, compiled into both the site and the game build; never two copies; no site settings page.
2. **Layout A.** Header "Settings" + the close X; a 200-px side tab list, Display · Sound · Controls · Privacy (`tabs-side`, 48-tall tabs, the selected one `color-ink` with the 3px phosphor bar + `tint-row`, ruling 1); one pane; a fixed footer with Reset settings bottom left and the Abandon match spot bottom right. The window is `window-w` 900 wide, its body a fixed 600 px on every tab, the same in both places. Opens on Display every time (ruling 1).
3. **Rows** (labels are today's words in sentence case, drafts; Eric settles words at build time): Display: Screen motion, UI scale, HUD side (dropdowns), Colorblind assist (switch box), Aim color (color box), Aim size (slider box, value shown as today, "2×"). Sound: Master volume, Effects volume (slider boxes), Mono audio, Mute (switch boxes). Controls: Weapon select (dropdown), then the key list (read-only key caps, today's 16 `bindingRows()`). Privacy: Analytics (switch box). Every control is one 240 × 44 control box; rows 52 tall with a 1-px `color-line-1` rule between; no chips, no radio rows, no segmented buttons. Hovering a control box turns its edge `color-ink-3` (ruling 1).
4. **UI scale 125%** is disabled (40%, `aria-disabled`) in its list when the viewport is narrower than 1600 px, with no caption; the store's own gate (`scaleTierEnabled`, `effectiveScale`) is unchanged.
5. **Every setting keeps its stored key and behavior;** none is added, removed or renamed. `hullcracker.settings` (and the legacy `hullcracker-muted` migration) and `hullcracker.consent` read and write exactly as today. Every change applies and saves at once; no Save button.
6. **Reset settings and Abandon match keep today's two-step confirm on the button itself** (`nextArmed`, `dangerLabel`): first press relabels the same box to its confirm word, second fires; pressing the other one arms that one instead; closing disarms both; any setting change disarms; nothing resizes. Abandon shows only in a live match (today's `canAbandon`); on site pages its spot stays empty but kept. Both are `btn-danger` at `size-btn-dense` (44), 200 wide.
7. **In a match** the window opens over the running game, which never pauses, with no dim (ruling 2); sim keys are held off while it is open (today's `overlayFocused` / `suppressedByOverlay` rule), canvas clicks do not reach the game, M still toggles mute while it is open (today's `OVERLAY_KEYS`), the wheel scrolls the window rather than zooming (`wheelScrollsSurface`). Forced closes (results, way out) keep working.
8. **Close and focus.** X or Esc closes. Focus moves into the window (the open tab) on open, Tab stays inside it, and on close focus returns to the gear (site) or the game (match). Esc that closes the window never also reaches the game's Esc handler (no close-then-reopen).
9. **No game on reading pages.** The gear opens the window from a lazy chunk; nothing it pulls reaches `pixi.js`, Colyseus or the game: `siteImportGraph.test.ts`, the ESLint "THE WEBSITE NEVER REACHES THE GAME" block and the `hc-site-bundle-check` build plugin all stay green with the new files on the fence list. The settings chunk loads on the first gear press, never at page load.
10. **No sign-out row** (sign-out is the person icon's panel, 14.2); **the key list stays read-only** until 14.9.
11. **Accessibility.** `role="dialog"`, `aria-modal="true"`, labelled by its title; `role="tablist"` / `tab` (`aria-selected`, `aria-controls`) / `tabpanel`, Up/Down move between tabs; switches `role="switch"` + `aria-checked`; sliders show their value; every control labelled by its row label; dropdowns native-behaving (`<select>` or a listbox with full keyboard use).
12. **Sizes.** No text under 14 px. The modal-height rule (design-log row 6, ruled): height = the fixed height or (viewport − `bar-h` − 2 × `window-gap`) on site pages / (viewport − 2 × `window-gap`) in a match, whichever is smaller; when capped only the tab pane scrolls; header, tab list and footer stay put; the window never resizes or moves while open. Checked at 1366 × 768 (636 tall, pane scrolls), 1920 × 1080 (full height) and ~1366 × 480 (348, pane scrolls), on a site page and in a match. Desktop only.
13. **Tests are structural only** (project-context Testing Rules): no copy strings, px sizes or ruled numbers pinned.

## Tasks / Subtasks

- [x] **T1. Tokens** (AC 2, 3, 6, 12)
  - [x] Add the missing site tokens to `client/src/site/tokens.ts` from `design-artifacts/D-Design-System/tokens.md`: `window-w` settings 900, `size-control` 240 × 44, `size-row` 52, `size-btn-dense` 44, the side `size-tab` 48 (only those the window uses and that are absent; check `tokens.md` for exact names). `tokens.test.ts` keeps color literals inside `site/tokens.ts` only.
- [x] **T2. The component** — `client/src/settings/window/` (site-safe, beside `settings/store.ts`, which is already on the site fence) (AC 2–8, 11, 12)
  - [x] `model.ts` (pure): the four tabs and their rows as data (row id → store field / control kind / options), `scaleOptions(viewportW)` (enabled flag only; caption gone), `nextArmed`, `dangerLabel`, `bindingRows`, `aimSizeReadout` moved here from `ui/settings.ts`. Unit tests on these pure functions.
  - [x] `copy.ts`: today's labels in sentence case (draft words, ONE place to change them).
  - [x] `view.ts`: DOM builders — window shell (head / tabs / pane / footer), dropdown box, switch box, slider box, color box, key-caps list, danger button. Every control the same 240 × 44 box; nothing sized by its content.
  - [x] `styles.ts`: one self-injected `<style id="settings-window-style">` (the picker's `ensurePickerStyles` pattern) that ALSO declares the site token variables it uses, scoped to the window's root (from `site/tokens.ts`), because in a match `emptyDocument()` has removed `#hc-site` and its `:root` tokens. Two root modifiers: site (dim from the top bar down, top under `bar-h` + `window-gap`) and match (transparent full-viewport layer that still catches pointer events, top at `window-gap`). The window ignores `--hc-ui-scale` (fixed size in both places). Disabled = 40%.
  - [x] `index.ts`: `SettingsWindow` with the API today's callers use (`open()`, `close()`, `toggle()`, `visible`, `confirmArmed()`, `destroy()`), deps as today (`store`, `inMatch()`, `onAbandon()`, `viewportWidth()`, `consent{granted,set}`, `onVisibility?`) plus `returnFocus?: HTMLElement`. Its own capture-phase `document` keydown: Escape → close (preventDefault + stopPropagation), Tab trap, Up/Down on tabs. Store subscription repaints values in place (no full rebuild while a control is in use); `resize` re-checks the 125% option while open. Opens on Display every time.
- [x] **T3. The game uses it** (AC 1, 6, 7, 8)
  - [x] `game/mount.ts` `buildSettingsOverlay` constructs `SettingsWindow` (same deps; `viewportWidth: () => stage.app.screen.width`); `gameTypes.ts`, `session.ts`, `stagedScene.ts`, `offerSpend.ts`, `matchResults.ts`, `wayOut.ts`, `zoom.ts` keep working through the same API.
  - [x] `ui/settings.ts` keeps only the game-surface helpers (`escapeAction`, `canOpenSurface`, `wheelScrollsSurface`, `canAbandon`, `OpenSurfaces`); the `SettingsOverlay` class, its inline-CSS builders and the stale "home gear / home ESC" comments are deleted. Delete the now-dead `scaleTierNote` (store) and `CLIENT_CONFIG.settings.panelWidth/panelRadius/panelPad` if nothing else reads them (the `results` group's own copies stay).
  - [x] Keys: with focus on a button / select inside the window, `input/keyboard.ts`'s `textEntryFocused` makes the game ignore every key (Esc, Enter, M included). Esc is the window's own handler (T2). Make M (mute) and Enter (fire the armed button — `handleConfirm` → `confirmArmed()`) still work while the window is open in a match; keep every other sim key held off. Prove it with a test through the keyboard chokepoint.
- [x] **T4. The site gear** (AC 1, 8, 9)
  - [x] `client/src/site/settingsGear.ts` (the `site/setup.ts` pattern): a click on `#settings-button` does `import('../settings/window/index.js')` and opens the window with `{ store: settings, inMatch: () => false, onAbandon: noop, viewportWidth: () => innerWidth, consent: from analytics (as `game/mount.ts:129-139` builds it), returnFocus: the gear }`. One window at a time. Wire it in `site/main.ts` `boot()` and push its stop into `stops` (the game load closes it).
  - [x] Update the inert-gear comment in `site/frame.ts:175-176`.
  - [x] Add every new file the site reaches to the ESLint site fence list (`eslint.config.js`); `siteImportGraph.test.ts` must pass unchanged in its rules.
- [x] **T5. Tests (structural)** (AC 1–13)
  - [x] Replace the "SettingsOverlay — DOM shell" section of `client/src/__tests__/settings.test.ts` and the settings case of `containerFit.test.ts` with tests of the new window: dialog / tab roles; four tabs, one pane shown; each row's control writes its own store field (via the model table, not copy); switch `aria-checked` follows the store; 125% disabled below the gate width; Reset/Abandon arming, cross-arming, disarm on close and on a change; Abandon present iff `inMatch()`; Esc closes and does not propagate; focus returns to the opener; opens on Display after a close on another tab; the model table names every `Settings` field exactly once (so no setting is dropped).
  - [x] Store compatibility: a `hullcracker.settings` blob written by today's build loads unchanged (sanitize round-trip); `hullcracker.consent` path untouched.
  - [x] Site: a `siteSettingsGear.test.ts` modelled on `siteSetupButton.test.ts` (lazy open on click, not at boot; focus back to the gear on close; the game-load stop closes it).
  - [x] Keyboard: while the window is open in a match, a sim key is suppressed, M toggles mute, Esc closes.
- [x] **T6. Sizes and look check** (AC 2, 3, 12)
  - [x] Render the window on a site page and in a live match at 1366 × 768, 1920 × 1080 and 1366 × 480 (Playwright, muted browser, bounded run) on your own worktree stack; confirm 900 wide, same height on every tab, only the pane scrolls when capped, nothing under 14 px, no size change between tabs or places. Compare against the picked mock A (`design-artifacts/C-UX-Scenarios/01-rorys-first-match/1.1-front/prototypes/settings-options.html`, option A). Show Eric the renders before the PR (no PR on an unjudged look).
- [x] **T7. Gate and records**
  - [x] `npm run check:changed`; then `npm run build` with `VITE_META_URL` set so `hc-site-bundle-check` runs on the real site build.
  - [x] Per-cycle record `spec-13-6-settings.md`; one-line stamps in both trackers; amendment number, cycle and version taken after `git fetch` at PR time (+1 patch; PV unchanged — no wire change).

## Dev Notes

### Current state (read 2026-12-11; paths relative to the repo root)

- **`client/src/ui/settings.ts` (810 lines)** — `SettingsOverlay`. Imports only `config.js`, `ui/fit.js`, `settings/store.js`, `ui/theme.js` (no Pixi / sim / net / render), but `config.ts` pulls the `@salvo/shared` barrel, so it only belongs in a lazy chunk on the site. Inline `cssText` using the game's `--hc-*` vars (exist only after `injectTheme()` in the game mount). Root `#hc-settings`, fixed inset 0, transparent, `z-index` `CLIENT_CONFIG.settings.zIndex` (1050); panel 720 wide. Rebuilds the whole panel with `replaceChildren` on every open and every store change. Rows today: MOTION / DISPLAY (UI scale, HUD side, colorblind, aim color, aim size) / AUDIO (master, effects, mono, mute (M)) / PRIVACY (analytics, only when `deps.consent`) / WEAPONS (weapon select) / CONTROLS — REFERENCE ONLY (key list) / danger row.
- **Pure helpers in it:** `nextArmed` (283), `dangerLabel` (288; confirm word "… — CONFIRM?"), `bindingRows` (152–174, kept in sync with `input/keyboard.ts` by a test), `scaleOptions` (88), `escapeAction` (217), `canOpenSurface` (227), `wheelScrollsSurface` (241, read by `game/zoom.ts:138`), `canAbandon` (270).
- **Focus today:** no focus trap; buttons blur on click (`makeButton` `mousedown` preventDefault) precisely because a focused BUTTON trips `keyboard.ts` `textEntryFocused` and swallows ESC. The new window puts focus inside itself, so it MUST own Esc (and see T3 for M / Enter).
- **Sim keys held off:** `input/keyboard.ts` `suppressedByOverlay(code)` = `isOverlayFocused() && !OVERLAY_KEYS.has(code)`, `OVERLAY_KEYS = {Escape, Enter, NumpadEnter, KeyM}`; `isOverlayFocused` wired at `game/inputHooks.ts:287` → `overlayFocused(g)` = `g.settingsOverlay.visible || resultsVisible()`; `combatLocked` drops canvas clicks; `axes()` zeroes the rudder.
- **Esc in a match:** `inputHooks.ts:293` → `game/offerSpend.ts:217` `handleEscape` → `escapeAction(openSurfaces(g), spectating)`; `openSettingsOverlay(g)` opens and `g.keyboard.clearKeys()`; `handleConfirm` (253) → `confirmArmed()`. Forced closes: `matchResults.ts:360`, `wayOut.ts:204`.
- **Constructed only in** `game/mount.ts:122-140` (consent built at 129–139 from `analytics.consentState()` / `grantConsent()` / `denyConsent()`; an undecided player renders ON) and `game/stagedScene.ts:36-42`. No site caller.
- **Store** `client/src/settings/store.ts` (378 lines): `SettingsStore` singleton `settings`, `set(patch)` sanitizes and persists, `reset()`, `subscribe()`. Key `hullcracker.settings` (`config.ts:1848`), legacy `hullcracker-muted`. Already on the site fence (the picker's horn and the match-found cue use it).
- **Site gear:** `site/frame.ts:182` `<button … id="settings-button">`; no listener anywhere; comment at 175–176 says inert until 13.6 (13.4 AC 8).
- **Site boot:** `site/main.ts` `boot()` pushes every started piece's stop into `stops`; the game load (`site/play/loader.ts` `loadGame`) runs them, then `emptyDocument()` removes `#hc-site` (the site sheet and its `:root` tokens) before `mountGame`.
- **Lazy-chunk precedents:** `site/setup.ts:50-58` (the picker on click — the exact model for the gear), `site/play/flow.ts:78-84`, `site/main.ts:44`.
- **Modal precedents:** `site/play/dialog.ts` `PlayDialog` (capture keydown: Escape / Tab trap / arrows; remembers the opener; idempotent `close()`); `site/picker/index.ts` + `picker/styles.ts` (self-injected sheet, `WINDOW_HEIGHT` = the modal-height rule, `.pk-dim` gradient that leaves the bar undimmed). Switch markup + CSS: `site/lobby/view.ts:140-146`, `site/playStyles.ts:143-153`; dropdown: `picker/view.ts` `dropdown()`, `picker/styles.ts:76-79`. Reuse their patterns; don't fork a third modal shell idea.

### Design sources (read before any visual decision)

- Spec: `design-artifacts/C-UX-Scenarios/01-rorys-first-match/1.1-front/settings-window.md` (object ids, rows, states).
- Delivery / test: `design-artifacts/E-Development/deliveries/DD-003-settings.yaml`, `design-artifacts/E-Development/test-scenarios/TS-003-settings.yaml`.
- Picked mock: `…/1.1-front/prototypes/settings-options.html`, option A (https://claude.ai/artifact/WQtCcZdHHiNFg2nMCNeHfw).
- Components: `design-artifacts/D-Design-System/components/` — `layout/modal-window.md`, `interactive/tabs.md` (`tabs-side`), `navigation/side-list.md`, `form/control-box.md`, `form/switch.md`, `content/key-caps.md`, `interactive/button.md` (`btn-danger`), `interactive/icon-button.md` (the 40 × 40 X), `feedback/states.md` (armed button, disabled).
- Tokens: `design-artifacts/D-Design-System/tokens.md` (the website/windows surface — amendment 11 (f); NOT DESIGN.md, which stays the in-match HUD source).

### Architecture guardrails

- **One component.** `client/src/settings/window/` is imported by the game build (`game/mount.ts`) and lazily by the site (`site/settingsGear.ts`). Never keep `SettingsOverlay` alongside it.
- **Site never reaches the game** (AC 9): the window may import `settings/store.ts`, `config.ts` (already fenced) and `site/tokens.ts` (plain data); never `ui/theme.ts`, Pixi, Colyseus, `game/`, `render/`, `net/connection`. The consent callbacks are deps, so the window never imports `analytics/`.
- **The game build may import `site/tokens.ts`** (plain data, no imports); the window must work with no `#hc-site` sheet present.
- **One-way data flow / DOM is chrome only** — the window is DOM chrome; render modules never drive it.
- **No wire change** — `PROTOCOL_VERSION` unchanged.
- **Complexity ≤ 10, ~500 LOC per file** — the split above keeps each file small; the row table keeps `render` branch-free.

### What will bite

- `textEntryFocused` (keyboard.ts) swallows ALL keys when a BUTTON/SELECT/INPUT has focus — Esc, Enter and M included. The old overlay dodged it by never holding focus; the new one holds focus by design (AC 8, 11).
- In a match the site tokens do not exist (`emptyDocument`). Use `var(--color-…)` only with the variables declared on the window's own root.
- The game's results modal and the window share Esc ordering (`escapeAction`: results first). Keep that.
- Rebuilding the panel on every store change (today) kills a dragged slider or an open dropdown. Update values in place.
- `scaleOptions` today returns a `note` (the "NEEDS A 1600px-WIDE VIEWPORT" caption); the spec says no caption.
- Spectator Esc (`reopenResults`) and `canOpenSurface` must stay as they are.
- Deferred threads that stay open and are NOT this story: the Analytics row under EEA/GPC (`deferred-work.md` ~1583, ~1979: Eric's copy), and the dead home `setYielded` note (~1573, the home is retired — the dev may close it if it is now moot, with evidence).

### Project Context Rules (from `_bmad-output/project-context.md` + CLAUDE.md)

- Fresh worktree: `npm install --include=dev && npm run build -w shared` before trusting any gate run.
- Gate: `npm run check:changed` once at the end; `npm run lint` complexity ≤ 10 is an error.
- Tests assert contracts, never copy / px / hex / ruled numbers; no word-police, no dial pins.
- Every Playwright/probe browser is muted and every run bounded; desktop sizes only (1366 × 768, 1920 × 1080, ~480 tall); never a perf verdict from a Vite dev build.
- Own dev stack only in your worktree (`npm run dev`, then `npm run dev:down`); never touch Eric's.
- Show the rendered window to Eric before opening the PR; ask before adding any visible UI not in the spec; no invented copy.
- Numbers (amendment, cycle, version) taken after `git fetch` at PR time; both trackers get one-line stamps; amendments append-only.
- American spelling (color).

### References

- `_bmad-output/planning-artifacts/epics.md` § Story 13.6
- `design-artifacts/E-Development/deliveries/handoff-log.md` (row 11: one window everywhere; 14.2 row 3: no sign-out row)
- `design-artifacts/_progress/00-design-log.md` § Agent defaults pending Eric (rows 6, 30, 48, 50, 52, 59)
- `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` amendments 11 (f)/(g), 20 (e), 38 (e), 47
- `_bmad-output/implementation-artifacts/13-4-the-site-shell.md` (AC 8: inert gear), `spec-13-5-the-play-flow.md` (lazy chunks, `emptyDocument`)

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (`claude-opus-5-5`), gds-dev-story, 2026-12-11.

### Debug Log References

- Size check, first run: the four side tabs scrolled at 1366 × 480 (the capped window left 190 px for 192); fixed by tightening the window's gaps on windows ≤ 540 px tall. Its "page grew" readings were a late web font moving the footer on its own; the check now compares the page with the window open against just closed.
- Mutation check: with the window's `stopPropagation` removed, the two key-isolation tests fail.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created (2026-12-11, gds-create-story).
- One `SettingsWindow` (`client/src/settings/window/`) now serves the site gear (lazy chunk, `site/settingsGear.ts`) and Esc in a match (`game/mount.ts`); `SettingsOverlay` and its CSS are gone, `ui/settings.ts` keeps only the game-surface helpers.
- Keys: a focused control inside the window made `input/keyboard.ts` ignore every key, so the window owns keys aimed inside it with its own capture-phase listener (Esc closes, Tab wraps, Up/Down tabs, M mutes through `onMuteKey`, Enter fires an armed button) and stops them reaching the game. With focus outside it in a match the game's chokepoint still holds sim keys off (`overlayFocused`) and Esc / Enter / M reach the game's own handlers. Proven against the real `KeyboardInput`.
- In a match the site tokens are gone with `#hc-site`, so the window declares them on its own layer; no dim there (amendment 48 (b)); the site dims from the bar down.
- Rows are built once and repainted in place, so a dragged slider or open dropdown survives the store's writes (and the M key's outside write).
- Not carried over: `onVisibility` (no caller in the old code). Deleted as dead: `scaleTierNote`, `CLIENT_CONFIG.settings.panelWidth / panelRadius / panelPad`.
- Words are drafts in `settings/window/copy.ts` (today's labels in sentence case).
- Gate: `npm run check:changed` 210 files / 4552 tests pass, lint clean (6 old warnings); `npm run build` with `VITE_META_URL` passes the site bundle check; the window is its own 22.5 KB chunk with no Pixi / Colyseus. `settingsSizes.mjs` PASS (Chromium + Firefox × 3 sizes × site + match); `playCheck.mjs` PASS.
- Merged `development` at cycle 267 (lobby ship change), which took amendment 47; this story's rulings are renumbered 48.

### File List

- `client/src/settings/window/model.ts` (new)
- `client/src/settings/window/copy.ts` (new)
- `client/src/settings/window/controls.ts` (new)
- `client/src/settings/window/view.ts` (new)
- `client/src/settings/window/styles.ts` (new)
- `client/src/settings/window/index.ts` (new)
- `client/src/site/settingsGear.ts` (new)
- `client/src/site/main.ts`, `client/src/site/frame.ts`, `client/src/site/tokens.ts`
- `client/src/game/mount.ts`, `client/src/game/gameTypes.ts`, `client/src/game/session.ts`
- `client/src/ui/settings.ts`, `client/src/ui/pageMarkup.ts`
- `client/src/settings/store.ts`, `client/src/config.ts`
- `eslint.config.js`
- `client/src/__tests__/settingsWindow.test.ts` (new), `client/src/__tests__/siteSettingsGear.test.ts` (new), `client/src/__tests__/settings.test.ts`, `client/src/__tests__/containerFit.test.ts`
- `client/scripts/settingsSizes.mjs` (new), `client/scripts/playCheck.mjs`, `client/scripts/siteSizes.mjs`
- `_bmad-output/implementation-artifacts/spec-13-6-settings.md` (new), `_bmad-output/implementation-artifacts/spec-13-6-shots/` (new, renders)
- `_bmad-output/implementation-artifacts/13-6-settings.md`, `epic-13-context-amendments.md`, `sprint-status.yaml`, `_bmad-output/gds-workflow-status.yaml`, `design-artifacts/_progress/00-design-log.md`
- `VERSION`, `package.json`, `package-lock.json`

## Change Log

- 2026-12-11: story created (gds-create-story); Eric's rulings recorded as epic-13 amendment 47 (renumbered 48 at the build: cycle 267 took 47).
- 2026-12-11: built (gds-dev-story, cycle 268, 0.20.26, PV 124): one settings window for the site gear and in-match Esc; status review.
