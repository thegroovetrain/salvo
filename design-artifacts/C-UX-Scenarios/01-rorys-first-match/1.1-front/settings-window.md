# Settings window (site-wide component)

**OBJECT ID:** `settings-window`
**Opened by:** the top bar's gear on any site page (`front-top-bar-settings`), and Esc in a match. One window, the same in both places (Eric 2026-12-07).
**Mock:** [Settings options](https://claude.ai/artifact/WQtCcZdHHiNFg2nMCNeHfw) (`prototypes/settings-options.html`), option A.
**Replaces the look of** today's overlay (`client/src/ui/settings.ts`; Eric: "it looks kinda like shit right now"). The rows and the stored values (`client/src/settings/store.ts`) stay.

## Decisions (Eric)

| Date | Decision |
|------|----------|
| 2026-12-07 | One window everywhere: the site gear opens the game's settings window, which gets redesigned |
| 2026-12-07 | **A · Side tabs** (over everything-at-once and one scrolling list) |
| 2026-12-07 | Words are settled at build time; the labels below are today's, in sentence case, draft |

## Window

| Property | Value |
|----------|-------|
| Size | 900px wide, fixed height (header, a 600px body, footer); never changes size between tabs or between site and match |
| Position | centered under the top bar; the page behind dimmed (black 72%). In a match: over the running game, which never pauses (today's rule) |
| Header | "Settings" (Geist 800 24px) and a 40px X close button; Esc closes too |
| Body | two columns: a 200px tab list, then the tab's rows |
| Tabs | Display · Sound · Controls · Privacy, each 48px tall; the open one white with a 3px phosphor bar on its left. Opens on Display (agent default; remembers nothing) |
| Footer | Reset settings (red outline, 200 × 44) bottom left; a reserved 200 × 44 spot bottom right for **Abandon match**, shown only in a match. Both keep today's two-step confirm |

## Rows

Each row: label left (Geist 600 17px), one control right. **Every control is one box, 240 × 44**: a dropdown for a choice, a switch box (value word + switch) for on/off, a slider box (track + value) for a number, a color box (swatch + hex, opens a picker) for aim color. No chips, no radio rows. Rows 52px, a 1px rule between.

| Tab | Row | Control | Values (today's) |
|-----|-----|---------|-------------------|
| Display | Screen motion | dropdown | Full · Reduced · Off |
| Display | UI scale | dropdown | 90% · 100% · 125% (125% disabled in the list below a 1600px-wide window; no caption) |
| Display | HUD side | dropdown | Left · Right |
| Display | Colorblind assist | switch | Off / On |
| Display | Aim color | color box | today's default amber |
| Display | Aim size | slider | today's range, value shown as "2×" |
| Sound | Master volume | slider | 0–100 |
| Sound | Effects volume | slider | 0–100 |
| Sound | Mono audio | switch | Off / On |
| Sound | Mute | switch | Off / On (M toggles it too) |
| Controls | Weapon select | dropdown | Prime · Toggle |
| Controls | the key list | read-only: keys as key caps (Geist Mono) in a 200px column, the action beside it | today's 16 bindings (`bindingRows()`) |
| Privacy | Analytics | switch | Off / On (Google's consent rules as today) |

## Behavior

| Rule | Detail |
|------|--------|
| Saving | every change applies and saves at once (today's rule); no Save button |
| In a match | opens over the game without pausing it; sim keys are held off while it is open (today's focus rule) |
| Fixed geometry | the body is 600px on every tab; a tab with fewer rows leaves space below, never shrinks the window |
