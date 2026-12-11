# Shared states

**Category:** feedback · **Complexity:** simple · **Covers:** C21 (disabled, picked, reserved message line, two-step confirm)

One look per state, so the same state reads the same everywhere.

## Disabled

| Property | Value |
|----------|-------|
| Look | 40% opacity of the whole control; same size; `aria-disabled="true"` (keeps focus for screen readers) |
| Used by | `front-top-bar-ship` (queued, in a lobby), `front-top-bar-play` (in a lobby), Ranked in `queue-modal-kind` (guests), `play-lobby-join` (until six letters), `lobby-start` (dim while not allowed or once forced) |
| Source | 1.1 / 2.2 (Eric 2026-12-06: Ranked greyed out); the lobby mock's `.btn.dim` (opacity .4) |

## Picked

| Property | Value |
|----------|-------|
| Choice buttons and list rows | 1px `color-phosphor` edge + `tint-picked` fill + `color-ink` label (N15) |
| Side lists and side tabs | 3px phosphor bar + `tint-row` fill (N16) |
| Top tabs | 3px phosphor underline |
| Used by | `queue-modal-kind`, `front-ship-picker-ship`, `play-tabs`, `settings-tabs`, `guide-side-menu`, `news-list` |

## Reserved message line

| Property | Value |
|----------|-------|
| Look | one line of `text-sm` text whose space is always kept, empty or not, so nothing moves when it fills |
| Used by | `play-lobby-error` (join answers; 2.2), `lobby-host-line` ("You are host"), `lobby-start-hint`, the countdown space in `lobby-countdown`, the invite-link failure (3.4, open) |
| Colors | a failure answer `color-ink` (agent default: no mock draws the failure); hints `color-ink-3` |

## Two-step confirm

Three patterns, kept apart on purpose because each was picked:

| Pattern | Where | How |
|---------|-------|-----|
| Confirm panel | `sign-out-panel` (2.1, Eric 2026-12-07) | an [anchored panel](../layout/anchored-panel.md) with one Confirm ([`btn-white`](../interactive/button.md)); the X is cancel |
| Armed button | `settings-reset` (`nextArmed`) | the first press relabels the same box to its confirm word; the second fires; closing disarms. No size change |
| Confirm dialog | `settings-abandon` (Eric 2026-12-11, epic-13 amendment 50) | a confirm / deny dialog over the settings window (the window dimmed, never the game), deny focused; Esc denies |

## Busy

A button that waits on the server replaces its label inside the same box (agent default; `play-lobby-join`). No spinner that changes the box's size.
