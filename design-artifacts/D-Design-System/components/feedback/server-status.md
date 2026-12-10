# Server status

**Category:** feedback · **Complexity:** simple · **Covers:** C4
**Defined from:** 1.1 `front-top-bar-server` (Eric 2026-12-06); server status mock; today's `client/src/ui/serverStatus.ts`.

## Purpose

Show at a glance that the game servers are up, and the player's ping to each.

## Used by

| Spec | Object IDs |
|------|------------|
| 1.1 Front (every page through the top bar) | `front-top-bar-server` |

## Anatomy

An [`icon-bar`](../interactive/icon-button.md) (Font Awesome server glyph, `color-phosphor`) and a tooltip ([Anchored panel](../layout/anchored-panel.md), 340 wide): a title, then one row per game server: name · status (a 9px dot + word) · ping.

| Part | Token |
|------|-------|
| Title | `text-sm` 600, `color-ink-3` |
| Rows | `text-md`; a 1px `color-line-1` rule between rows |
| Status dot | Online `color-phosphor` · Maintenance `color-amber` · Down `color-red` (N6) |
| Ping | Geist Mono, tabular, `color-ink-2`, right-aligned; "—" when it can't be measured |

## States

Rest · tooltip shown (hover or focus) · 🔴 Open: the icon's tint once there are several servers.

## Behavior

The tooltip floats and never moves the layout.

## Accessibility

The icon is a `<button>` named "Server status"; the tooltip is `role="tooltip"` and reachable by keyboard focus.
