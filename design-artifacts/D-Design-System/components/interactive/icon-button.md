# Icon button

**Category:** interactive · **Complexity:** simple · **Covers:** C5 (account and settings icons), C16 (icon buttons, close X)
**Defined from:** 1.1 `front-top-bar-account`, `front-top-bar-settings` (account set B mock); every window's X (settings A, ship picker v2, sign-in 3, split C mocks).

## Purpose

A single glyph that does one thing, in a fixed box.

## Variants

| Variant | Size | Look | Used by |
|---------|------|------|---------|
| `icon-bar` | `size-icon-bar` (44 × 44, glyph 22) | no fill, no edge; glyph color by meaning | top bar: `front-top-bar-server` (see [Server status](../feedback/server-status.md)), `front-top-bar-account`, `front-top-bar-settings` |
| `icon-close` | `size-icon-close` (40 × 40, glyph 14) | 1px `edge-outline`, `radius-sm`, glyph `color-ink`; hover `tint-hover` (N14) | `queue-modal-close`, `front-ship-picker-close`, `settings-close`, `sign-in-close`, `sign-out-close` |

The play slot's X (52 × 52) belongs to the [Play slot](play-slot.md).

## Top-bar icons

| Object ID | Glyph | Color |
|-----------|-------|-------|
| `front-top-bar-account` signed out | Font Awesome `faUser` | `color-amber` |
| `front-top-bar-account` signed in | `faUserCheck` | `color-phosphor` |
| `front-top-bar-settings` | `faGear` | `color-phosphor`, always |

Signing in or out swaps only glyph and color; nothing appears or moves (Eric 2026-12-06).

## States

Rest · hover · focus ring · open (the panel or window it controls is open: a 2px `color-ink` outline with a 2px offset, as in the settings mock).

## Accessibility

`<button>` with an `aria-label` ("Sign in", "Signed in. Sign out", "Settings", "Close"; drafts); `aria-expanded` when it controls a panel.

## Normalization

**N14 (agent default, not ruled):** every window's X is the outlined 40px button with a 14px glyph; the queue mock's borderless X with a 16px glyph is folded in.
