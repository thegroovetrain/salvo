# Design tokens: Hullcracker.io website

**Source:** the CSS of the picked mocks under `C-UX-Scenarios/**/prototypes/` (front A, play slot, account set B, setup button B, ship picker v2, server status, queue modal 1, play/lobby split C, sign-in 3, settings A, guide pages, plain frame A, news C, lobby two-column). Values were read from each file's `:root` and component rules on 2026-12-07.
**Rule:** page specs name these tokens. A raw hex or px value in a spec is page-specific layout only (a column width, a page's own grid), never a shared look.
**Normalizations:** where the picked mocks disagree, one value was chosen. Each choice is marked **N#** and listed in `_progress/00-design-log.md` → "Agent defaults pending Eric".

---

## Color

### Ground and surfaces

| Token | Value | Use |
|-------|-------|-----|
| `color-bg` | #0b0d10 | the document background (behind everything) |
| `color-page` | #06080a | the page ground on reading pages; the dark end of the front capture's gradient |
| `color-bar` | #000000 | top bar and footer (N1) |
| `color-surface-1` | #0b0f13 | boxes on a page: the guide's upgrades box, lobby berths |
| `color-surface-2` | #0d1013 | windows, dialogs, panels, tooltips |
| `color-field` | #06080a | the inside of a control box, field or provider button (same value as `color-page`) |

### Lines

| Token | Value | Use |
|-------|-------|-----|
| `color-line-1` | #1a1f25 | hairlines: top bar bottom, footer top, row rules, table rows, berth edges, news list rules (N2: folds #161b20, #1a2026, #1d242b, #1d2228) |
| `color-line-2` | #232a31 | dividers inside windows (tab list edge, footer rule), tab bar base line, table header rule (N2: folds #2a3139 as a line, #2a323b) |
| `color-line-3` | #3a434d | edges of control boxes, fields, key caps, an empty berth's dot, the reserved ad slot's placeholder edge |
| `color-edge-window` | #333a42 | the 1px edge of every window, dialog, panel and tooltip |

### Ink

| Token | Value | Use |
|-------|-------|-----|
| `color-ink` | #FFFFFF | titles, active items, values |
| `color-ink-2` | #C9CED6 | body text, inactive menu items, secondary lines |
| `color-ink-3` | #A4ABB6 | labels, captions, dates, footer links, inactive tabs |
| `color-ink-4` | #5d6670 | placeholders, empty states (N2: folds #4a535e, #6b7480) |

### Phosphor (see the Phosphor rule below)

| Token | Value | Use |
|-------|-------|-----|
| `color-phosphor` | #00FF88 | see the Phosphor rule |
| `color-phosphor-hover` | #7FFFC4 | hover on a phosphor-filled button |
| `color-on-phosphor` | #00140a | text on a phosphor fill (N3: the queue mock's #000 folded in) |
| `tint-picked` | phosphor 10% (rgba 0,255,136,.10) | the fill of a picked choice (N4: folds .08 and .12) |
| `tint-live` | phosphor 14% | the play slot's queued display; an open top-bar icon slot |
| `tint-track-on` | phosphor 35% | a switch's track when on |
| `tint-shape` | phosphor 28% | the five-point stat shape's fill |

### White tints

| Token | Value | Use |
|-------|-------|-----|
| `tint-row` | white 4% | the faint fill of a selected row (side lists) and of resting choice buttons |
| `tint-hover` | white 8% | hover on outline / icon buttons |
| `tint-ghost` | white 10% | the setup button's fill |
| `edge-outline` | white 30% | outline buttons, the close X, the play slot's X (N5: folds 28% and 22%) |
| `rule-separator` | white 20% | the thin separators between top-bar icon slots |

### Status

| Token | Value | Use |
|-------|-------|-----|
| `color-red` | #FF4D4D | danger (Reset, Abandon), a not-ready dot, a server "Down" (N6: folds #FF5A5A) |
| `edge-red` | red 60% | a danger button's outline |
| `color-amber` | #FFB800 | signed-out person icon, server "Maintenance", the aim-color default swatch (N7: folds #FFB000) |
| `color-discord` | #5865F2 | the Discord mark on its provider button only |
| `track-off` | #2a3139 | a switch's track when off; a slider's empty track |
| `knob-off` | #8a939e | a switch's knob when off |

### Overlays and shadow

| Token | Value | Use |
|-------|-------|-----|
| `dim` | black 72% | the page under every modal window (N8: folds 55%, 66%, 70%) |
| `shadow-panel` | 0 20px 60px black 60% | anchored panels (sign-in, sign-out) |
| `gradient-capture` | 93% black at the left → 12% | the front hero's darkening over the game capture |

---

## Phosphor rule (site-wide)

Moved here from 1.1 Front on 2026-12-07 (1.1 keeps a pointer). Phosphor (`color-phosphor`) is used only where Eric approved it in the picked mocks.

| Phosphor marks | Examples |
|---|---|
| PLAY and the **one primary action** of a surface | PLAY, Let's go (2.2), Create (2.2), Start now (3.4), the ship picker's Confirm |
| **Selection markers** | the settings tab bar, the side-list bar (guide menu, News list), the horizontal tab underline, a picked choice's edge |
| **On / ready / live** states | ready dot (3.4), switch on, slider fill, the News version tag, live numbers ("412 online", the queue timer), the countdown digits |
| The top bar | the wordmark's ".io", the server icon, the signed-in person, the gear, the setup button's hull (the signed-out person is `color-amber`) |
| Navigation markers | the guide breadcrumb's parent links, Copy invite link (3.4) |
| Ship art | hulls and the five-point shape (picker, guide) |

**Never phosphor:** body-text links (white, underlined), headings, body text. The sign-out Confirm (2.1) is white, as picked.

---

## Type

**Faces:** Geist 400 / 500 / 600 / 700 / 800; Geist Mono 500, with tabular figures for every number that changes (timers, counts, codes, pings, tier tables).
**Minimum:** 14px (`text-xs`) anywhere on the site. Nothing smaller.

| Token | Size | Use |
|-------|------|-----|
| `text-xs` | 14px | the smallest: queued slot's second line, dates in lists, berth "Host", table headers, the ship button's ship name |
| `text-sm` | 15px | labels over controls, footer links, breadcrumbs, the plain-page date line, tooltip titles |
| `text-md` | 16px | default UI text, tooltip rows, list titles, berth callsigns |
| `text-lg` | 18px | body text on reading pages, menu items, row labels, button labels, tab labels |
| `text-xl` | 20px | lead lines, PLAY, Let's go, counts ("N/16 aboard"), entry names |
| `text-2xl` | 24px | wordmark, window titles, H2 section heads |
| `title-post` | 40px | the News post title (H1 in a 640px column) — a named variant |
| `title-page` | 48px | the H1 on every page (plain pages, guide) |
| `text-code` | 64px | the lobby code |
| `text-hero` | 76px | the front headline (poster size); replaces the old `text-3xl` |

**Folds (N9):** 13 → 14 (News dates, berth Host); 17 → 18 (row labels, guide body and lead, button labels, the ship button's callsign, tick labels); 22 → 20 (PLAY, dialog section titles); 26 → 24 (guide H2).

| Style | Value |
|-------|-------|
| Headings | weight 800, tracking −0.02em, line-height 1.05–1.1 |
| Hero | weight 800, tracking −0.03em, line-height 1.0 |
| Body on reading pages | `text-lg`, weight 400, line-height 1.65, `color-ink-2` |
| PLAY | `text-xl`, 800, tracking 0.06em |
| Callsigns, codes | Geist Mono 500; tracking 0.1em (callsign), 0.12em (code field), 0.18em (lobby code) |

---

## Spacing

The 8px scale proposed for 1.1 (see `00-design-system.md`): `space-3xs` 2 · `space-2xs` 4 · `space-xs` 8 · `space-sm` 12 · `space-md` 16 · `space-lg` 24 · `space-xl` 32 · `space-2xl` 48 · `space-3xl` 64.

| Layout token | Value | Use |
|--------------|-------|-----|
| `page-margin` | 56px (space-3xl − space-xs) | left/right page margin; the top padding of reading pages |
| `window-pad` | 28px (space-xl − space-2xs) | inside windows, dialogs and panels |
| `window-gap` | 24px (space-lg) | top and bottom clearance in the modal-height rule |
| `bar-h` | 84px | the top bar's height |
| `footer-h` | 56px | the footer's height |

---

## Radius

| Token | Value | Use |
|-------|-------|-----|
| `radius-sm` | 4px | buttons, control boxes, fields, choice buttons, ticks, key caps, berths, the play slot, the close X (N10: folds the queue mock's 6) |
| `radius-md` | 8px | windows, dialogs, panels, tooltips, boxes (N11: folds 10 from the settings, picker and split mocks, and 6 from the tooltip) |
| `radius-pill` | half the height | switch tracks |

---

## Fixed sizes

Nothing on the site resizes or moves its neighbors when its state, text or data changes (Eric 2026-12-06). These are the fixed boxes.

| Token | Size | Component |
|-------|------|-----------|
| `size-bar` | full width × 84 | [Top bar](components/navigation/top-bar.md) |
| `size-setup-button` | 240 × 52 | [Setup button](components/interactive/setup-button.md) |
| `size-play-slot` | 300 × 52 (X 52 × 52 inside it) | [Play slot](components/interactive/play-slot.md) |
| `size-icon-bar` | 44 × 44 (glyph 22) | [Icon button](components/interactive/icon-button.md), top bar |
| `size-icon-close` | 40 × 40 (glyph 14) | [Icon button](components/interactive/icon-button.md), a window's X |
| `size-btn` | height 52 | [Button](components/interactive/button.md): page and dialog actions |
| `size-btn-dense` | height 44 | [Button](components/interactive/button.md): window footers, rows |
| `size-btn-provider` | full panel width × 56 | [Button](components/interactive/button.md): the sign-in provider variant (Eric picked) |
| `size-control` | 240 × 44 | [Control box](components/form/control-box.md): every control in a window row |
| `size-field-page` | column width × 52 | [Text field](components/form/text-field.md) and [Switch](components/form/switch.md) box on pages and in dialogs (the lobby, the join code; as the picked mocks show) (N19) |
| `size-tick` | 140 × 44 | [Tick box](components/form/tick-box.md) |
| `size-switch` | 44 × 24 (knob 18) | [Switch](components/form/switch.md) (N12: folds the lobby mock's 48 × 26) |
| `size-tab` | height 52 (horizontal) / 48 (side) | [Tabs](components/interactive/tabs.md) |
| `size-row` | height 52 | settings rows |
| `size-berth` | height 44 | lobby berths |
| `size-ad` | 160 × 600 (2026-12-11, amendment 51) | [Ad gutter](components/layout/ad-gutter.md) |
| `size-panel` | 380 wide | [Anchored panel](components/layout/anchored-panel.md) |
| `window-w-*` | 520 (Play dialog) · 1040 (ship picker) · 900 (settings) | [Modal window](components/layout/modal-window.md) |
