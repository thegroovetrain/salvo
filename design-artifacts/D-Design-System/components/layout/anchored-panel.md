# Anchored panel (popover)

**Category:** layout · **Complexity:** simple · **Covers:** C9
**Defined from:** 2.1 `sign-in-panel`, `sign-out-panel` (sign-in 3 mock); server status tooltip; the Guide dropdown.

## Purpose

A small surface that drops from a top-bar item, floats over the page, and never dims or pushes anything.

## Used by

| Spec | Object IDs | Width |
|------|------------|-------|
| 2.1 Sign-in | `sign-in-panel`, `sign-out-panel` | `size-panel` (380) |
| 1.1 Front | `front-top-bar-server` tooltip | 460 (2026-12-10: Render service names on one line) |
| 1.1 Front | `front-top-bar-guide-menu` lists | sized for the longest topic name |

## Anatomy

Panels with actions: header (title `text-2xl` 800, close X `size-icon-close`) and body. Tooltips: a `text-sm` 600 `color-ink-3` title over rows.

## Sizes and look

| Property | Token |
|----------|-------|
| Surface | `color-surface-2` |
| Edge | 1px `color-edge-window` |
| Corners | `radius-md` (N11: the tooltip's 6 folded) |
| Shadow | `shadow-panel` (panels); none (tooltip) |
| Padding | `window-pad` (panels); `space-sm` × `space-md` (tooltip) |
| Offset | `space-xs` below the bar, right edge aligned under its icon |

## States

Closed · open · (tooltip) shown on hover or focus.

## Behavior

- Floats: never pushes layout, never dims the page.
- Panels close on a click outside, the X, or Esc; tooltips hide when hover/focus leaves.

## Accessibility

Panels: `role="dialog"` labelled by the title; the opening button has `aria-expanded` and `aria-controls`; focus moves to the first action and returns to the icon. Tooltip: `role="tooltip"`, referenced by `aria-describedby`.
