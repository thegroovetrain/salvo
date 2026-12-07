# Tabs

**Category:** interactive · **Complexity:** moderate · **Covers:** C13
**Defined from:** split C mock (horizontal, Eric 2026-12-07) and settings A mock (side tabs, Eric 2026-12-07).

## Purpose

Show one of several panes in the same fixed space.

## Variants

| Variant | Used by | Look |
|---------|---------|------|
| `tabs-top` | 2.2 `play-tabs` (`play-tab-matchmaking`, `play-tab-lobby`) | equal tabs filling the width, `size-tab` 52 tall, label `text-lg` 800; rest `color-ink-3`; selected `color-ink` with a 3px `color-phosphor` underline; a 1px `color-line-2` base line under the row |
| `tabs-side` | Settings `settings-tabs` (`settings-tab-display` … `settings-tab-privacy`) | the [Side list](../navigation/side-list.md) look: 200 wide column with a 1px `color-line-2` right edge, rows `size-tab` side 48 tall, label `text-lg` 600 (N9), 3px phosphor bar + `tint-row` on the selected tab |

## States

Rest · hover (`color-ink`) · selected · focus ring.

## Behavior

- One pane at a time. Switching never changes the window's size: every pane has the same fixed height, and a capped window scrolls the pane only (modal-height rule).
- Tabs are sized by the layout, never by their labels.

## Accessibility

`role="tablist"` with `role="tab"` (`aria-selected`, `aria-controls`) and `role="tabpanel"`; arrow keys move (Left/Right for `tabs-top`, Up/Down for `tabs-side`).
