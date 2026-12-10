# Main menu (with the Guide dropdown)

**Category:** navigation · **Complexity:** moderate · **Covers:** C6
**Defined from:** 1.1 `front-top-bar-menu`, `front-top-bar-guide-menu`; 2.3 (Eric 2026-12-06: nested menu, double-nested); News lit (plain-pages).

## Purpose

The site's three sections, and a fast way into any guide page.

## Used by

| Spec | Object IDs |
|------|------------|
| 1.1 Front | `front-top-bar-menu`, `front-top-bar-guide-menu` |
| 2.3 Guide | the Guide item lit; the dropdown reaches every topic and ship page |
| Plain pages / News | News lit on `/news` |

## Anatomy

- Items: Home → `/` · Guide → `/guide` · News → `/news` (Eric 2026-12-07: no Lobbies item).
- Guide dropdown, level 1: the ten guide topics; level 2 (beside "Ships"): the four ships.

## Sizes and look

| Property | Token |
|----------|-------|
| Item text | `text-lg`, 600 |
| Item gap | `space-xl` |
| Resting item | `color-ink-2`; hover `color-ink` |
| Current section | `color-ink` + `aria-current="page"` |
| Dropdown lists | **Agent default (not ruled; no mock draws the dropdown):** the [Anchored panel](../layout/anchored-panel.md) look (`color-surface-2`, `color-edge-window`, `radius-md`); rows of equal height, `text-md`, the hovered row `tint-row` |

## States

Default · hover · current · dropdown open (level 1) · Ships open (level 2).

## Behavior

- The dropdown floats over the page and never pushes or resizes anything.
- **Agent default (not ruled):** it opens on hover or keyboard focus; a click on "Guide" goes to `/guide`; it closes when the pointer leaves, on Esc, or on a pick.
- A pick swaps the page under the top bar; a running queue keeps running.

## Accessibility

The Guide item is a link plus a disclosure button (`aria-expanded`); lists are `role="menu"`; arrow keys move, Right opens Ships, Left closes it.
