# Server status

**Category:** feedback · **Complexity:** simple · **Covers:** C4
**Defined from:** 1.1 `front-top-bar-server` (Eric 2026-12-06); server status mock; today's `client/src/ui/serverStatus.ts`.

## Purpose

Show at a glance that the API and the game servers are up, and the player's ping to each (Eric 2026-12-10, epic-13 amendment 36).

## Used by

| Spec | Object IDs |
|------|------------|
| 1.1 Front (every page through the top bar) | `front-top-bar-server` |

## Anatomy

An [`icon-bar`](../interactive/icon-button.md) (Font Awesome server glyph, `color-phosphor`) and a tooltip ([Anchored panel](../layout/anchored-panel.md), 460 wide, so the longest Render service name fits on one line): a title, then the **API** row (the Meta API: Online / Down · ping), then one row per game server: its name (the Render service name as-is) · status (a 9px dot + word) · ping. One row per server: a restart's old and new copies are one row.

| Part | Token |
|------|-------|
| Title | `text-sm` 600, `color-ink-3` |
| Rows | `text-md`; a 1px `color-line-1` rule between rows |
| Status dot | Online `color-phosphor` · Maintenance `color-amber` · Down `color-red` (N6) |
| Ping | Geist Mono, tabular, `color-ink-2`, right-aligned; "—" when it can't be measured |

## States

Rest · tooltip shown (hover or focus). The icon's tint shows trouble (Eric 2026-12-10): `color-phosphor` when every row is Online, `color-amber` when any is Maintenance, `color-red` when any is Down or the list can't be read; glyph and size never change.

## Behavior

The tooltip floats and never moves the layout.

## Accessibility

The icon is a `<button>` named "Server status"; the tooltip is `role="tooltip"` and reachable by keyboard focus.
