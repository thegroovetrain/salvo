# Modal window

**Category:** layout · **Complexity:** moderate · **Covers:** C8
**Defined from:** 2.2 `queue-modal` (surface, edge), queue modal 1, ship picker v2, settings A and split C mocks.

## Purpose

One shell for every centered window that takes over the page until closed.

## Used by

| Spec | Object IDs | Width (`window-w-*`) |
|------|------------|----------------------|
| 2.2 Play dialog | `queue-modal` | 520 |
| 1.1 Front: ship picker | `front-ship-picker` | 1040 |
| Settings window | `settings-window` | 900 |

Widths stay per use. Each window's height is fixed by its content (the same on every tab or pick), capped by the modal-height rule.

## Anatomy

1. Header: the title (`text-2xl`, 800) at the left, the close X at the right ([Icon button](../interactive/icon-button.md), `size-icon-close`)
2. Body: the window's own content
3. Footer (when the window has actions): buttons, right-aligned, or danger buttons at the corners (settings)

## Sizes and look

| Property | Token |
|----------|-------|
| Surface | `color-surface-2` |
| Edge | 1px `color-edge-window` |
| Corners | `radius-md` (N11) |
| Padding | `window-pad` |
| Page under it | `dim` (black 72%, N8), from the top bar down; the top bar stays visible above it |
| Position | centered horizontally; **Agent default (not ruled, part of the modal-height rule):** its top `window-gap` below the top bar (in a match: `window-gap` from the top) |

## The modal-height rule

**Agent default (not ruled):** the window's height = its fixed height or (window height − `bar-h` − 2 × `window-gap`), whichever is smaller; in a match (no top bar) the window height − 2 × `window-gap`. When capped, only the body scrolls inside (the settings tab pane, the ship picker's detail panel, the Play dialog's tab body); header and footer stay put. The window never resizes or moves while open.

| Window | 1366×768 | 1920×1080 | ~480 tall |
|--------|----------|-----------|-----------|
| Play dialog (520) | full height | full height | capped; tab body scrolls |
| Ship picker (1040) | capped (636); detail panel scrolls | full height | capped |
| Settings (900) | capped (636); tab pane scrolls | full height | capped (348) |

## States

Opening (no animation required) · open · capped (body scrolls) · closing.

## Behavior

- Closes with the X or Esc; focus returns to the control that opened it.
- Tab stays inside the window while it is open.
- Nothing inside changes the window's size: tabs, picks and messages all fit the fixed body.

## Accessibility

`role="dialog"`, `aria-modal="true"`, labelled by its title; focus moves into the window on open.

## Normalizations

- **N8:** dim black 72% for every window (the mocks drew 55%, 66%, 70% and 72%).
- **N11:** corners `radius-md` 8 (the settings, picker and split mocks drew 10).
- **N14:** the close X is the outlined 40px icon button (the queue mock's X had no border).
