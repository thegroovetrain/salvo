# Tick box

**Category:** form · **Complexity:** simple · **Covers:** part of C10/C15 (the size ticks)

## Purpose

A checkbox with its label, as one equal fixed box, so ticks never differ in width.

## Used by

| Spec | Object IDs |
|------|------------|
| 2.2 Play dialog | `queue-modal-size` (Solo today; Duo, Trio later) |

## Anatomy and look

| Part | Token |
|------|-------|
| Box | `size-tick` (140 × 44), `radius-sm`, 1px `color-line-3` edge (N18) |
| Check | 18px square (queue mock), `color-phosphor` fill with a `color-on-phosphor` tick when checked |
| Label | `text-lg` 600, `color-ink` |
| Gap between boxes | `space-xs` |

Three boxes fit the 520 dialog: 3 × 140 + 2 × 8 = 436 of 464 inside the padding.

## States

Unchecked · checked · the last checked one can't be unticked (agent default) · focus ring.

## Accessibility

A native checkbox inside a `<label>` covering the whole box.

## Normalization

**N18 (agent default, not ruled):** equal fixed 140 × 44 boxes; the queue mock drew text-width ticks.
