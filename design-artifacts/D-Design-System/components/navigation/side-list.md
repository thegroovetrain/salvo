# Side list (selected-row list with a phosphor bar)

**Category:** navigation · **Complexity:** simple · **Covers:** C14
**Defined from:** settings A (side tabs), guide pages (side menu), news C (post list).

## Purpose

A vertical list where one row is the current one, marked by a phosphor bar at its left.

## Used by

| Spec | Object IDs | Column width (per layout) |
|------|------------|---------------------------|
| Settings window | `settings-tabs` (this list in its tab role, see [Tabs](../interactive/tabs.md)) | 200 |
| 2.3 Guide | `guide-side-menu` | 240 |
| News reader | `news-list` | 300 |

The column width belongs to each layout; the row look is shared.

## Anatomy

A column of rows. Each row: a 3px left bar (transparent at rest) and the row's text (one line, or a title over a "date · version" line in News).

## Sizes and look

| Property | Token |
|----------|-------|
| Bar | 3px, `color-phosphor` on the current row, transparent otherwise |
| Current row | text `color-ink`, fill `tint-row` (N16) |
| Other rows | text `color-ink-2` (guide: `color-ink-3`) |
| Row text | `text-lg` 600 (settings, guide); News title `text-md` 600 over a `text-xs` Geist Mono "date · version" in `color-ink-3` |
| Row height | settings tabs `size-tab` side (48); guide and News rows sized by their text, padding `space-xs` + `space-3xs` vertical, `space-sm` + `space-3xs` horizontal |
| Guide child rows | indented (the four ships under Ships); the parent of a current ship `color-ink` |

## States

Rest · hover (`color-ink`) · current (bar + `tint-row` + `color-ink`).

## Behavior

- The whole list always shows; it never expands, collapses or reflows (guide: agent default).
- A list longer than its column scrolls inside itself (News).

## Accessibility

A `<nav>` with a list of links; the current row has `aria-current="page"` (settings uses the tab roles instead).

## Normalization

**N16 (agent default, not ruled):** a 3px bar with a `tint-row` fill everywhere. The guide mock drew a 2px bar with no fill.
