# Text field

**Category:** form · **Complexity:** simple · **Covers:** C11

## Purpose

Typed input with a hard limit, in a fixed box.

## Used by

| Spec | Object ID | Size | Content rules |
|------|-----------|------|---------------|
| 1.1 Ship picker | `front-ship-picker-name` | `size-control` (240 × 44, N17) | max 14, typed uppercase, Geist Mono, placeholder "CALLSIGN" (draft), a counter "4/14" at its right end (`text-xs`, `color-ink-3`) |
| 2.2 Play dialog | `play-lobby-code` | `size-field-page`: 52 tall, the row's width minus the 120-wide Join (split C mock) | 6 letters A–Z, uppercase as typed (agent default), Geist Mono 500 `text-lg`, tracking 0.12em, placeholder "ABCDEF" in `color-ink-4` |
| 3.4 Lobby | `lobby-seed` | `size-field-page`: 52 tall, the 420 column's width (lobby mock) | max 32, placeholder "Optional" (draft); non-hosts see the value read-only in the same box |

## Look

| Property | Token |
|----------|-------|
| Fill / edge | `color-field` / 1px `color-line-3`, `radius-sm` |
| Text | `color-ink`; placeholder `color-ink-4` |
| Label | above the field, `text-sm` 600, `color-ink-3` |

## States

Empty (placeholder) · typing · full (no more characters accepted) · read-only (non-host) · error (the [reserved line](../feedback/states.md) under it fills; the field keeps what was typed) · focus ring.

## Behavior

The box never grows; characters past the limit are not accepted.

## Accessibility

A visible `<label>`; `maxlength`; the reserved line is linked by `aria-describedby` and announced (`aria-live="polite"`).
