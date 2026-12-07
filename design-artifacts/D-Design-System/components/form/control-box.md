# Control box

**Category:** form · **Complexity:** moderate · **Covers:** C10
**Defined from:** settings A mock ("one control box: 240 × 44"); settings window spec; ship picker v2.

## Purpose

Every control inside a window row is the same box, so rows line up and nothing changes size.

## Used by

| Spec | Object IDs | Kind |
|------|------------|------|
| Settings window | `settings-row-motion`, `settings-row-ui-scale`, `settings-row-hud-side`, `settings-row-weapon-select` | dropdown |
| Settings window | `settings-row-colorblind`, `settings-row-mono`, `settings-row-mute`, `settings-row-analytics` | switch box |
| Settings window | `settings-row-aim-size`, `settings-row-master-volume`, `settings-row-effects-volume` | slider box |
| Settings window | `settings-row-aim-color` | color box |
| 1.1 Ship picker | `front-ship-picker-special`, `front-ship-picker-horn` | dropdown (N17) |
| 1.1 Ship picker | `front-ship-picker-name` | text field (N17) |

**Not this size (the picked mocks show otherwise):** the lobby's seed field and bot-fill switch (`lobby-seed`, `lobby-bot-fill`) and the join-code field (`play-lobby-code`) are page/dialog fields, `size-field-page` (column width × 52), as the lobby and split C mocks draw them (N19). See [Text field](text-field.md) and [Switch](switch.md).

## Anatomy

| Kind | Inside the box |
|------|----------------|
| Dropdown | the value (`text-lg` 600, `color-ink`) and a 12px chevron (`color-ink-3`) at the right; opens a list in the [anchored panel](../layout/anchored-panel.md) look, the same width |
| Switch box | the value word (Off / On, `color-ink-2`) and a [switch](switch.md) at the right |
| Slider box | the track (4 high, `track-off`, filled `color-phosphor` to the value; a 14px white knob) and the value (Geist Mono `text-sm`, `color-ink-2`, 36 wide, right-aligned) |
| Color box | a 22px swatch (`radius-sm`) and the hex (Geist Mono `text-sm`, `color-ink-2`); opens a color picker |
| Text field | see [Text field](text-field.md) |

## Sizes and look

| Property | Token |
|----------|-------|
| Box | `size-control` (240 × 44), `radius-sm` |
| Fill / edge | `color-field` / 1px `color-line-3` |
| Padding / gap | `space-sm` + `space-3xs` / `space-sm` − `space-3xs` |

## States

Rest · hover (edge `color-ink-3`, agent default) · focus ring · open (dropdown, color) · disabled (40%) · a disabled option inside a list (UI scale 125% under 1600px wide; no caption).

## Behavior

Changes apply and save at once in settings (today's rule); in the ship picker they wait for Confirm. The box never grows with its value.

## Accessibility

Native-behaving `<select>` / listbox for dropdowns; `role="switch"` with `aria-checked`; `<input type="range">` with its value shown; every box labelled by its row label.

## Normalization

**N17 (agent default, not ruled):** the ship picker's Name, Special and Horn fields take the 240 × 44 control box (the locked mock drew them 48 tall, a third of the window wide each).
