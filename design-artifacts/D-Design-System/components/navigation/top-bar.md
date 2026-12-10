# Top bar

**Category:** navigation · **Complexity:** complex (holds seven child components) · **Covers:** C1
**Defined from:** 1.1 Front `front-top-bar`; picked mocks front A, account set B, setup button B, play slot, and every later page mock (plain, News, guide, lobby, settings, split).

## Purpose

Get around the site and start a match, the same on every page. It never changes size, and nothing in it appears, disappears or moves.

## Used by

| Spec | Object IDs |
|------|------------|
| 1.1 Front | `front-top-bar` and children |
| 2.1 Sign-in | the person icon opens `sign-in-panel` / `sign-out-panel` |
| 2.2 Play dialog | PLAY opens `queue-modal` |
| 2.3 Guide | the Guide item and its dropdown; the bar over every guide page |
| 3.4 Lobby | the bar with the ship button and play slot disabled |
| Plain pages, News | `front-top-bar` (News lit on `/news`) |
| Settings window | the gear opens `settings-window` |

Not shown on 1.2 Game page during a match (agent default, 1.2).

## Anatomy (left → right)

1. Menu button: a three-line icon ([Icon button](../interactive/icon-button.md), `size-icon-bar`, `color-phosphor`, no text, no border) that opens the [Main menu](main-menu.md) panel (Eric 2026-12-10; before: a Home · Guide · News row right of the wordmark)
2. Wordmark: "HULLCRACKER" + ".io" (`text-2xl`, 800; ".io" in `color-phosphor`) → `/`
3. Flexible space
4. [Setup button](../interactive/setup-button.md) (`size-setup-button`)
5. [Play slot](../interactive/play-slot.md) (`size-play-slot`)
6. [Server status](../feedback/server-status.md) icon (`size-icon-bar`)
7. Person icon, sign in / out ([Icon button](../interactive/icon-button.md), `size-icon-bar`)
8. Gear, settings ([Icon button](../interactive/icon-button.md), `size-icon-bar`)

The icon slots are separated by thin `rule-separator` lines, 28 tall.

## Sizes

| Property | Token |
|----------|-------|
| Height | `bar-h` (84) |
| Side padding | `page-margin` |
| Background | `color-bar`, with a 1px `color-line-1` bottom edge (N1) |
| Gap between the menu button and the wordmark | `space-sm` |
| Gap inside the right group | `space-sm` |

## States

| State | Setup button | Play slot | Icons |
|-------|--------------|-----------|-------|
| Default | enabled | PLAY | as their state |
| Queued | disabled (40%) | queued display + X | as their state |
| In a lobby | disabled (40%) (agent default) | disabled (40%) (agent default) | as their state |
| Signed out / in | — | — | person amber `faUser` / green `faUserCheck`; only glyph and color change |

## Behavior

- Fixed at the top: reading pages scroll under it.
- It lives outside the swapped page content, so a running queue survives in-site navigation (forged idea).
- Nothing in it ever resizes: the setup button and play slot are sized for their longest content; signing in swaps a glyph, never adds a name or avatar (Eric: "NOT ALLOWED. EVER.").

## Accessibility

- `<header>`; the menu panel is the `<nav aria-label="Main">`; real `<button>`s for the menu button, the setup button, PLAY, X, person and gear; `<a href>` for the wordmark and the menu panel's rows.
- Visible focus ring on every item.

## Normalization

**N1 (agent default, not ruled):** solid `color-bar` with a `color-line-1` edge on every page, as in every mock after front A. Front A drew an 88% → 0% black gradient over the capture; Eric may want the front page to keep the see-through look.
