---
title: 'Story 13.6 Settings — one settings window (site gear + in-match Esc)'
type: 'feature'
created: '2026-12-11'
status: 'review'
cycle: 268
version: '0.20.26'
protocol_version: 124 (unchanged — no wire change)
amendments: 'epic-13 48 (taken at create-story; renumbered from 47, which cycle 267 took)'
story: '13-6-settings.md'
branch: '13-6-settings-build'
---

# Story 13.6 Settings — the per-cycle record

## Intent

One settings window, the DD-003 design (mock A), used in both places: the top bar's gear on every site page, and Esc in a match. It replaces the in-match `SettingsOverlay` (`ui/settings.ts`). Every setting writes at once and persists; nothing about the stored settings changed.

## Boundaries & Constraints

- The site never reaches the game: the window lives in `client/src/settings/window/` (on the ESLint site fence), and the gear loads it lazily (`site/settingsGear.ts`, the `site/setup.ts` pattern). The production build puts it in its own 22.5 KB chunk with no Pixi or Colyseus; a site page's HTML loads only `main-*.js`.
- In a match the site's CSS (and its `:root` tokens) is gone (`site/play/loader.ts` `emptyDocument()`), so the window declares every site token on its own layer.
- Amendment 48: opens on Display and remembers nothing; the selected tab is the 3 px phosphor bar + `tint-row`; a control's edge turns `color-ink-3` on hover; no dim in a match (the game stays visible), dim from the bar down on the site.
- Words are drafts in one file (`settings/window/copy.ts`, sentence case); Eric settles copy at build time.

## Code Map

- `client/src/settings/window/model.ts` — pure: the four tabs and their rows as data (row → store field / control kind / options), `scaleOptions`, `bindingRows`, `keyCaps`, `nextArmed`, `aimSizeReadout`, slider specs.
- `client/src/settings/window/copy.ts` — every word the window shows.
- `client/src/settings/window/controls.ts` — one builder per control (dropdown, switch, slider, color, consent switch, key list); each row is built once and repainted in place (a slider being dragged or an open dropdown survives store writes).
- `client/src/settings/window/view.ts` — the window shell (title, X, side tabs, panes, Reset / Abandon footer) with dialog / tablist / tabpanel roles.
- `client/src/settings/window/styles.ts` — one self-injected stylesheet; site and match layers; the window's height `min(full, cap)` where only the pane scrolls; short windows (≤ 540 px tall) tighten the gaps so the four side tabs never scroll.
- `client/src/settings/window/index.ts` — `SettingsWindow` (`open / close / toggle / visible / confirmArmed / destroy`) and the site singleton `openSettingsWindow`. Its own capture-phase `keydown` owns keys aimed inside it (site: every key): Esc closes, Tab wraps, Up / Down move tabs, M is the game's mute, Enter fires an armed Reset / Abandon; nothing else reaches the game.
- `client/src/site/settingsGear.ts` (new), `site/main.ts`, `site/frame.ts` — the gear opens the window; the game load's stop closes it.
- `client/src/game/mount.ts`, `gameTypes.ts`, `session.ts` — the game builds `SettingsWindow` (`'match'`) where it built `SettingsOverlay`; `onMuteKey` → `audio.toggleMute()`.
- `client/src/ui/settings.ts` — cut to the game-surface helpers (`escapeAction`, `canOpenSurface`, `wheelScrollsSurface`, `canAbandon`, `OpenSurfaces`).
- Deleted as dead: `scaleTierNote` (store), `CLIENT_CONFIG.settings.panelWidth / panelRadius / panelPad`. `onVisibility` had no caller and was not carried over.
- `client/src/site/tokens.ts` — the window's tokens: `window-w-settings`, `size-control-w/-h`, `size-row`, `size-btn-dense`, `size-tab-side`, `edge-red`.
- Scripts: `client/scripts/settingsSizes.mjs` (new); `playCheck.mjs` and `siteSizes.mjs` leave a match by `#settings-abandon`.

## Verification

- `npm run check:changed` (after merging `development` at cycle 267): lint clean (6 old max-lines warnings, none new), every type-check, 210 test files / 4552 tests pass.
- `npm run build` with `VITE_META_URL` set: passes, `hc-site-bundle-check` included.
- New tests: `settingsWindow.test.ts` (structure, every row writes its own field through the model table, the table names every `Settings` field once, in-place repaint, the 125% gate on resize, the two-step buttons, keys and focus, the consent row, a full pre-13.6 saved blob loading unchanged, and the window held against the real keyboard chokepoint: sim keys held off, one mute on M, Esc from outside reaches the game); `siteSettingsGear.test.ts` (lazy, one window, focus back to the gear, the stop closes it). A mutation check (the propagation stop removed) fails the two key-isolation tests.
- On the Compose test stack: `settingsSizes.mjs` PASS in Chromium and Firefox at 1366×768, 1920×1080 and 1366×480, on a site page and in a live Vs AI match (900 wide, no box changes across tabs or places, nothing under 14 px, only the pane scrolls, the page no taller with it open); `playCheck.mjs` PASS in Chromium (a real match left by Esc → Abandon match, twice pressed).
- Renders: `spec-13-6-shots/` (`<engine>-<w>x<h>-<site|match>-<tab>.png`).

## Record

- `VERSION`, `package.json`, `package-lock.json` 0.20.25 → 0.20.26; PV 124 unchanged.
- Both trackers stamped; `13-6-settings` → `review`.
- Amendment 48 (create-story rulings) in `epic-13-context-amendments.md`; design log line points at it.
