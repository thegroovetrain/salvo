# Play slot

**Category:** interactive · **Complexity:** moderate · **Covers:** C3
**Defined from:** 1.1 `front-top-bar-play` (Eric 2026-12-06: one slot; "Two lines"; X leaves at once); play slot mock.

## Purpose

Start playing from any page, and show a running queue wherever the player reads.

## Used by

| Spec | Object IDs |
|------|------------|
| 1.1 Front (every page through the top bar) | `front-top-bar-play` |
| 2.2 Play dialog | PLAY opens `queue-modal`; Let's go turns the slot to Queued |
| 2.3 Guide, plain pages, News | the queued display stays while reading |
| 3.4 Lobby | disabled while in a lobby (agent default) |

## Anatomy and states

| State | Look | Does |
|-------|------|------|
| Idle | one PLAY button filling the slot: `color-phosphor` fill, `color-on-phosphor` text "PLAY" (`text-xl`, 800, tracking 0.06em, N9); hover `color-phosphor-hover` | opens the Play dialog |
| Queued | a display (not a button): `tint-live` fill, 1px `color-phosphor` edge. Top line: the queue state's words (epic-13 amendment 39 b/b′; `text-lg` 700, `color-ink`), cut with … only if longer than the line. Second line (amendment 39 l): the timer MM:SS (Geist Mono, `color-phosphor`) from Searching to Finalizing, then " · " and the count humans/max (`text-xs`, `color-ink-2`) while searching; empty in the other states, its height kept. The X shows until the game starts (39 j). Beside it, inside the slot: the X (52 × 52, `tint-hover` fill, 1px `edge-outline`, glyph 18) | display: nothing; X: leaves every queue at once, no confirm |
| In a lobby | PLAY at 40% opacity, `aria-disabled="true"` (agent default) | nothing |
| Match found | — | the game page loads |

## Sizes

`size-play-slot` (300 × 52) in every state; `radius-sm`. The top bar never shifts.

## Accessibility

PLAY and X are `<button>`s; X has `aria-label="Leave the queue"` (draft); the queued display is `role="status"`.
