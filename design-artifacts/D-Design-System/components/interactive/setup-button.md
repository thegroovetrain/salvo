# Setup button (ship button)

**Category:** interactive · **Complexity:** simple · **Covers:** C2
**Defined from:** 1.1 `front-top-bar-ship` (Eric 2026-12-06, "B · Callsign over ship"); setup button B mock and every later mock's top bar.

## Purpose

Show the player's ship and callsign, and open the ship picker.

## Used by

| Spec | Object IDs |
|------|------------|
| 1.1 Front (every page through the top bar) | `front-top-bar-ship` → opens `front-ship-picker` |
| 3.4 Lobby | disabled while in a lobby (agent default) |

## Anatomy

The picked ship's hull silhouette (56 × 16, `color-phosphor`) at the left, then two lines: the callsign (Geist Mono 500, `text-lg`, tracking 0.1em, uppercase, `color-ink`) over the ship's name (`text-xs` 600, `color-ink-2`). No chevron.

## Sizes and look

| Property | Token |
|----------|-------|
| Box | `size-setup-button` (240 × 52), `radius-sm` |
| Fill / edge | `tint-ghost` / 1px `edge-outline` (N5) |
| Padding / gap | `space-sm` + `space-3xs` / `space-sm` |

Sized for the longest values (a 14-letter callsign, "HMS Warspite"); text never resizes it.

## States

| State | Look | Does |
|-------|------|------|
| Default | as above | opens the ship picker |
| Hover / focus | **Agent default (not ruled):** edge `color-ink`; focus ring | — |
| Queued | 40% opacity, `aria-disabled="true"`, same size (Eric 2026-12-06) | nothing |
| In a lobby | as Queued (agent default) | nothing |
| After Confirm | shows the new callsign and ship at once | — |

## Accessibility

A `<button>` named by its content ("RORY, Bismarck"); `aria-haspopup="dialog"`.
