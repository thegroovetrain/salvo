# Ship stat block

**Category:** content · **Complexity:** complex · **Covers:** C18
**Defined from:** 1.1 `front-ship-picker` (locked, ship picker v2 mock, Eric 2026-12-06: "his exact layout"); 2.3 ship page (guide pages mock, Eric 2026-12-07: reuses the picker's look).

## Purpose

One ship's real data, drawn the same in the picker and on its guide page, so the two never disagree.

## Used by

| Spec | Object IDs |
|------|------------|
| 1.1 Ship picker | the detail panel of `front-ship-picker-ship` |
| 2.3 Guide ship page | `guide-ship-hull`, `guide-ship-shape`, `guide-ship-table` |

## Anatomy

1. **Hull:** the traced hull from above with turrets and barrels where the game places them, `color-phosphor`.
2. **Five-point shape:** the five stats (Armor, Power, Reload, Engines, Intel; 100 = the average ship) as a filled shape (`tint-shape` fill, 2.5px `color-phosphor` stroke) over a dashed average shape (`color-line-3`). No legend or caption line (Eric 2026-12-06).
3. **Stat table:** right-aligned values: the five stats; a **Turrets** header with one row per placement group in bow-to-stern order ("Fore 2 × 2", "Aft 2 × 2"; mixed counts "1 × 3, 1 × 2"); then "Damage x.x%/shell": % of a 1000 hp hull at Power 100 vs Armor 100 (multiplier 1; main guns have no tier Power), one decimal.

## Sizes

| Part | Picker | Guide ship page |
|------|--------|-----------------|
| Hull | large, the detail panel's width | full content width × 150 |
| Shape | sized to the panel (per mock) | 360 |
| Table | right column of the panel | 280 |

The table is laid out for the most placement groups any ship has, so the block never changes size between ships.

| Text | Token |
|------|-------|
| Ship name | `text-2xl` 800 |
| Table labels | `text-md` 600, `color-ink-2` |
| Table values | Geist Mono, tabular, `color-ink` |

## States

One state per ship; switching ships (picker) redraws the same block in place.

## Accessibility

The hull and shape are images with a text alternative (the ship's name and its five values); the table is a real `<table>` and carries the data.
