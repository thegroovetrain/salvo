# Main menu (the menu button's panel, with the Guide levels)

**Category:** navigation · **Complexity:** moderate · **Covers:** C6
**Defined from:** 1.1 `front-top-bar-menu`, `front-top-bar-guide-menu`; 2.3 (Eric 2026-12-06: nested menu, double-nested); News lit (plain-pages). **Reshaped 2026-12-10 (Eric):** the row of items in the top bar became a panel behind a three-line icon left of the wordmark (`1.1-front/prototypes/front-revisit/`, the Picked frames).

## Purpose

The site's three sections, and a fast way into any guide page.

## Used by

| Spec | Object IDs |
|------|------------|
| 1.1 Front | `front-top-bar-menu`, `front-top-bar-guide-menu` |
| 2.3 Guide | the Guide item lit; the dropdown reaches every topic and ship page |
| Plain pages / News | News lit on `/news` |

## Anatomy

- The menu button: a 44 × 44 icon slot, three-line glyph, `color-phosphor`, no text, no border (Eric 2026-12-10), first in the top bar.
- The panel under it, one row per section: Home → `/` · Guide → `/guide` · News → `/news` (Eric 2026-12-07: no Lobbies item).
- Guide levels: beside the Guide row, the ten guide topics; beside "Ships", the four ships.

## Sizes and look

| Property | Token |
|----------|-------|
| Rows | 40px, `text-md`, the same in every level |
| Resting row | `color-ink-2`; hover `color-ink` on `tint-row` |
| Current section | its row `color-ink` on `tint-row` + `aria-current="page"` |
| Panel and levels | **Agent default (not ruled; no mock draws the dropdown):** the [Anchored panel](../layout/anchored-panel.md) look (`color-surface-2`, `color-edge-window`, `radius-md`); rows of equal height, `text-md`, the hovered row `tint-row` |

## States

Closed · panel open · hover · current · Guide open (topics) · Ships open (ships).

## Behavior

- The panel and its levels float over the page and never push or resize anything; a new section is a new row.
- **Agent default (not ruled):** the panel opens on a click of the menu button and closes on a second click, a click outside, Esc, or a pick. Inside it, Guide opens its topics on hover or keyboard focus and Ships opens the ships the same way; a click on "Guide" goes to `/guide`.
- A pick swaps the page under the top bar; a running queue keeps running.

## Accessibility

The menu button is a real `<button>` with `aria-expanded`; the Guide row is a link plus a disclosure (`aria-expanded`); lists are `role="menu"`; arrow keys move, Right opens a level, Left closes it.
