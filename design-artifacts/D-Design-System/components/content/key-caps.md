# Key caps

**Category:** content · **Complexity:** simple · **Covers:** C20
**Defined from:** settings A mock (`kbd`); today's How to Play Controls section.

## Purpose

Show a keyboard key the way it looks on a keyboard, next to what it does.

## Used by

| Spec | Object IDs |
|------|------------|
| Settings window | `settings-row-keys` (today's 16 bindings, read-only) |
| 2.3 Guide | the Controls topic page (keycap rows, as today's How to Play) |

## Anatomy and look

| Part | Token |
|------|-------|
| Cap | min 26 × 26, padding `space-xs` − `space-3xs`, 1px `color-line-3` edge with a 2px bottom edge, `radius-sm` |
| Key text | Geist Mono 500, `text-xs`, `color-ink` |
| Row | keys in a 200-wide column (several caps wrap with a `space-2xs` gap), the action beside it in `text-sm`, `color-ink-2` |

## States

Read-only; no states.

## Accessibility

`<kbd>` elements; the row is a list item reading "key(s): action".
