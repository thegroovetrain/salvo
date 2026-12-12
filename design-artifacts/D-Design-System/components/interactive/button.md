# Button

**Category:** interactive · **Complexity:** moderate · **Covers:** C15
**Defined from:** split C, lobby two-column, sign-in 3, ship picker v2, settings A and queue modal 1 mocks.

## Purpose

Every text button on the site, in two heights and five looks.

## Heights

| Token | Height | Where |
|-------|--------|-------|
| `size-btn` | 52 | page and dialog actions (N13) |
| `size-btn-dense` | 44 | dense window footers and rows (settings footer) |
| `size-btn-provider` | 56, full panel width | the sign-in provider buttons only (Eric picked this; a named variant, not normalized) |

Width is set by the layout (full column, full dialog, or a fixed width); a label never resizes a button.

## Looks

| Variant | Look | Used by (Object IDs) |
|---------|------|----------------------|
| `btn-primary` | `color-phosphor` fill, `color-on-phosphor` label; hover `color-phosphor-hover`. One per surface (Phosphor rule) | `queue-modal-go` (52, full width), `play-lobby-create` (52, full width), `lobby-start` (52, column width), `front-ship-picker-confirm` (52 × 160) |
| `btn-white` | `color-ink` fill, black label | `sign-out-confirm` (52, full panel width), `lobby-ready` (52, column width) |
| `btn-outline` | no fill, 1px `edge-outline`, `color-ink` label; hover `tint-hover` | `lobby-leave` (52), `front-ship-picker-cancel` (52 × 160), `play-lobby-join` (52 × 120) |
| `btn-danger` | no fill, 1px `edge-red`, `color-red` label | `settings-reset` (44 × 200), `settings-abandon` (44 × 200) |
| `btn-choice` | no fill (ship rows: `color-field` fill), 1px `color-line-3` edge, `color-ink-2` label; picked: 1px `color-phosphor` edge, `tint-picked` fill, `color-ink` label (N15) | `queue-modal-kind` (three equal, 52), ship list rows in `front-ship-picker-ship` (72 tall, a list row) |
| `btn-provider` | `color-field` fill, 1px `color-line-3` edge, provider mark (28 wide) + label, left-aligned | `sign-in-discord`, `sign-in-google` (56, full panel width) |

| Property | Token |
|----------|-------|
| Label | `text-lg` 700 (N20); PLAY is the [Play slot](play-slot.md)'s own |
| Corners | `radius-sm` (N10) |

## States

| State | Look |
|-------|------|
| Rest | as the variant |
| Hover | as the variant |
| Focus | visible focus ring |
| Disabled | 40% opacity, `aria-disabled="true"`, same size (see [States](../feedback/states.md)) |
| Busy | the label is replaced in the same box (agent default; 2.2 Join) |
| Armed (danger) | Reset: the same box relabels to its confirm word; Abandon: asks in a confirm dialog; see [States](../feedback/states.md) two-step confirm |

## Accessibility

Real `<button>`; choice buttons use `aria-pressed` (kind) or listbox options (ship list).

## Normalizations

- **N13 (agent default, not ruled):** two heights, 52 and 44. Folded: Let's go and the kind buttons 56 → 52 (queue mock), Create 56 → 52, ship picker Cancel/Confirm 48 → 52.
- **N15 (agent default, not ruled):** a choice at rest has a 1px `color-line-3` edge (split C mock; the queue mock drew white 22% over a 5% fill, the picker #2a3139); picked, a 1px phosphor edge and `tint-picked` (the queue mock drew a 2px edge with 12%).
- **N20:** every button label `text-lg` 700 (Let's go was `text-xl` 800 in the queue mock).
