# Settings window (site-wide component)

## Page Metadata

| Property | Value |
|----------|-------|
| **Scenario** | none: a site-wide component (opened from every page and in a match) |
| **Page Type** | Modal window |
| **Platform** | Desktop |
| **Viewport** | Desktop-first (test sizes 1366×768, 1920×1080, short ~480 tall) |
| **Interaction** | Mouse + keyboard |
| **Visibility** | Public (no account needed) |
| **URL/Route** | none: a component; the page under it keeps its URL |
| **Page title / H1 / Index** | none of its own (the window title "Settings" is its dialog label, not an H1) |
| **Inherits From** | 1.1 Front (the top bar's gear, `front-top-bar-settings`) and the game client (Esc in a match) |

**OBJECT ID:** `settings-window`
**Opened by:** the top bar's gear on any site page (`front-top-bar-settings`), and Esc in a match. One window, the same in both places (Eric 2026-12-07).
**Sketch:** the picked mock is the sketch: [Settings options](https://claude.ai/artifact/WQtCcZdHHiNFg2nMCNeHfw) (`prototypes/settings-options.html`), option A.
**Replaces the look of** today's overlay (`client/src/ui/settings.ts`; Eric: "it looks kinda like shit right now"). The rows and the stored values (`client/src/settings/store.ts`) stay.

**Entry:** the gear (any page) or Esc (in a match). **Exit:** X or Esc → back to the same page, nothing else changes. In a match, a confirmed Abandon match → the way out of 1.2 (ad break if drawn, then the page before the match).

## Purpose

**Page Purpose:** change how the game looks, sounds and plays, from anywhere, in one window.
**User Situation:** any player, on any page or mid-match, wanting one setting changed fast and getting back to what they were doing.

## Decisions (Eric)

| Date | Decision |
|------|----------|
| 2026-12-07 | One window everywhere: the site gear opens the game's settings window, which gets redesigned |
| 2026-12-07 | **A · Side tabs** (over everything-at-once and one scrolling list) |
| 2026-12-07 | Words are settled at build time; the labels below are today's, in sentence case, draft |

## Window

| Part | OBJECT ID | Value |
|------|-----------|-------|
| Size | `settings-window` | [Modal window](../../../D-Design-System/components/layout/modal-window.md), `window-w` 900; fixed height = header + a 600px body + footer; never changes size between tabs or between site and match |
| Height on short windows | `settings-window` | **Agent default (not ruled):** the [modal-height rule](../../../D-Design-System/components/layout/modal-window.md#the-modal-height-rule): the fixed height, or the browser window's height minus `bar-h` minus `window-gap` above and below, whichever is smaller (in a match, with no top bar: the window's height minus 2 × `window-gap`). When shorter, only the tab pane scrolls inside; header, tab list and footer stay put. The window never resizes or moves while open. At 1366×768: 768 − 84 − 48 = 636px tall, the pane scrolls; at 1920×1080 the full height fits; at ~480 tall: 348px, the pane scrolls |
| Position | `settings-window` | centered under the top bar; the page behind `dim`. In a match: over the running game, which never pauses (today's rule) |
| Header | `settings-header` | "Settings" (`h-window`, draft) |
| Close | `settings-close` | [`icon-close`](../../../D-Design-System/components/interactive/icon-button.md) (`size-icon-close`); Esc closes too |
| Body | — | two columns: a 200px tab list, then the open tab's pane |
| Tab list | `settings-tabs` | Display · Sound · Controls · Privacy (`settings-tab-display`, `settings-tab-sound`, `settings-tab-controls`, `settings-tab-privacy`), [`tabs-side`](../../../D-Design-System/components/interactive/tabs.md), each 48px tall; the open one `color-ink` with a 3px `color-phosphor` bar on its left and a `tint-row` fill (N16). **Agent default (not ruled):** opens on Display and remembers nothing |
| Tab pane | `settings-pane` | the open tab's rows; scrolls inside itself when the window is shorter than its fixed height |
| Reset | `settings-reset` | Reset settings ([`btn-danger`](../../../D-Design-System/components/interactive/button.md), `size-btn-dense`, 200 wide) bottom left |
| Abandon | `settings-abandon` | a reserved spot bottom right for **Abandon match** (`btn-danger`, `size-btn-dense`, 200 wide), shown only in a live match (today's `canAbandon`); empty but kept on site pages |

## Rows

Each row: label left (`text-lg` 600, N9: the mock's 17px folded), one control right. **Every control is one [control box](../../../D-Design-System/components/form/control-box.md), `size-control` 240 × 44**: a dropdown for a choice, a switch box (value word + switch) for on/off, a slider box (track + value) for a number, a color box (swatch + hex, opens a picker) for aim color. No chips, no radio rows. Rows `size-row` (52), a 1px `color-line-1` rule between. Switches: [Switch](../../../D-Design-System/components/form/switch.md).

| Tab | OBJECT ID | Row | Control | Values (today's) |
|-----|-----------|-----|---------|-------------------|
| Display | `settings-row-motion` | Screen motion | dropdown | Full · Reduced · Off |
| Display | `settings-row-ui-scale` | UI scale | dropdown | 90% · 100% · 125% (125% disabled in the list below a 1600px-wide window; no caption) |
| Display | `settings-row-hud-side` | HUD side | dropdown | Left · Right |
| Display | `settings-row-colorblind` | Colorblind assist | switch | Off / On |
| Display | `settings-row-aim-color` | Aim color | color box | today's default amber |
| Display | `settings-row-aim-size` | Aim size | slider | today's range, value shown as "2×" |
| Sound | `settings-row-master-volume` | Master volume | slider | 0–100 |
| Sound | `settings-row-effects-volume` | Effects volume | slider | 0–100 |
| Sound | `settings-row-mono` | Mono audio | switch | Off / On |
| Sound | `settings-row-mute` | Mute | switch | Off / On (M toggles it too) |
| Controls | `settings-row-weapon-select` | Weapon select | dropdown | Prime · Toggle |
| Controls | `settings-row-keys` | the key list | read-only: [Key caps](../../../D-Design-System/components/content/key-caps.md) in a 200px column, the action beside it | today's 16 bindings (`bindingRows()`) |
| Privacy | `settings-row-analytics` | Analytics | switch | Off / On (Google's consent rules as today) |

## Behavior

| Rule | Detail |
|------|--------|
| Saving | every change applies and saves at once (today's rule); no Save button |
| In a match | opens over the game without pausing it; sim keys are held off while it is open (today's focus rule) |
| Fixed geometry | the body is 600px on every tab; a tab with fewer rows leaves space below, never shrinks the window |

## States

| State | When | Appearance | Actions |
|-------|------|------------|---------|
| Default (site) | the gear pressed | Display tab open; Abandon spot empty | tabs, controls, Reset, X |
| Default (match) | Esc in a live match | as site, plus Abandon match in its spot | as site + Abandon |
| Reset armed | first press on Reset | the same box relabels to its confirm word (today: "… — CONFIRM?", draft) | a second press on Reset resets every setting; pressing Abandon disarms it and asks; closing disarms |
| Abandon asked | a press on Abandon | a confirm / deny dialog over the window (the window dimmed, the game not), deny focused; the button does not relabel (Eric 2026-12-11, epic-13 amendment 50) | confirm leaves the match (→ 1.2's way out); deny or Esc → back to the window, focus on Abandon; closing the window removes it |
| Short window | the browser window is shorter than the fixed height | the window at its capped height; the tab pane scrolls | as Default |

Reset keeps today's two-step confirm ([Shared states → Armed button](../../../D-Design-System/components/feedback/states.md#two-step-confirm)): the confirm happens on the button itself, nothing moves. Abandon match asks in a confirm / deny dialog instead (Eric 2026-12-11, epic-13 amendment 50: the relabelled words did not fit the box).

## Accessibility

- The window is `role="dialog"`, `aria-modal="true"`, labelled "Settings"; focus moves into it (the open tab) and returns to the gear, or to the game in a match, on close.
- The tab list is `role="tablist"` with `role="tab"` items (`aria-selected`) and one `role="tabpanel"`; Up/Down arrows move between tabs.
- Every control has a visible label (the row's label); switches are `role="switch"` with `aria-checked`; sliders show their value.

## Object Registry

| Object ID | Type | Description |
|-----------|------|-------------|
| `settings-window` | Modal window | the one settings window, site and match |
| `settings-header` | Heading | "Settings" |
| `settings-close` | Icon button | X; Esc too |
| `settings-tabs` | Tab list | four side tabs |
| `settings-tab-display` | Tab | Display |
| `settings-tab-sound` | Tab | Sound |
| `settings-tab-controls` | Tab | Controls |
| `settings-tab-privacy` | Tab | Privacy |
| `settings-pane` | Tab panel | the open tab's rows; scrolls when short |
| `settings-row-motion` | Dropdown row | Screen motion |
| `settings-row-ui-scale` | Dropdown row | UI scale |
| `settings-row-hud-side` | Dropdown row | HUD side |
| `settings-row-colorblind` | Switch row | Colorblind assist |
| `settings-row-aim-color` | Color row | Aim color |
| `settings-row-aim-size` | Slider row | Aim size |
| `settings-row-master-volume` | Slider row | Master volume |
| `settings-row-effects-volume` | Slider row | Effects volume |
| `settings-row-mono` | Switch row | Mono audio |
| `settings-row-mute` | Switch row | Mute |
| `settings-row-weapon-select` | Dropdown row | Weapon select |
| `settings-row-keys` | Read-only list | key bindings |
| `settings-row-analytics` | Switch row | Analytics |
| `settings-reset` | Danger button | Reset settings, two-step |
| `settings-abandon` | Danger button | Abandon match, match only, two-step |
