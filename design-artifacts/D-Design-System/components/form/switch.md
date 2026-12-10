# Switch

**Category:** form · **Complexity:** simple · **Covers:** C12

## Purpose

On / off, in a fixed box that shows the value word.

## Used by

| Spec | Object IDs | Box |
|------|------------|-----|
| Settings window | `settings-row-colorblind`, `settings-row-mono`, `settings-row-mute`, `settings-row-analytics` | `size-control` (240 × 44) switch box |
| 3.4 Lobby | `lobby-bot-fill` | `size-field-page` (the 420 column × 52), label inside the box at the left (lobby mock) |

## Anatomy

The box ([control box](control-box.md) look), its label or value word at the left, the switch at the right.

| Part | Token |
|------|-------|
| Switch | `size-switch` (44 × 24, knob 18), `radius-pill` (N12) |
| Off | track `track-off`, knob `knob-off` |
| On | track `tint-track-on`, knob `color-phosphor` |

## States

Off · on · focus ring · read-only (lobby non-host: the same box shows on/off, no switch interaction) · disabled (40%).

## Accessibility

`role="switch"` with `aria-checked`; labelled by its row label or the box's own label.

## Normalization

**N12 (agent default, not ruled):** one switch size, 44 × 24 (settings mock); the lobby mock drew 48 × 26.
