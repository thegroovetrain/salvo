# Footer

**Category:** layout · **Complexity:** simple · **Covers:** C7
**Defined from:** 1.1 `front-footer`; front A, plain frame A and News C mocks.

## Purpose

The trust pages, needed for ad approval, linked from every page.

## Used by

| Spec | Object IDs |
|------|------------|
| 1.1 Front | `front-footer` |
| Plain pages, News | `front-footer` (the current page lit) |
| 2.3 Guide, 3.4 Lobby | **Agent default (not ruled):** the same footer ends the page (their mocks do not draw it) |

Not shown on 1.2 Game page.

## Anatomy

About · Contact · Privacy · Terms, in one row, left-aligned at `page-margin`.

## Sizes and look

| Property | Token |
|----------|-------|
| Height | `footer-h` (56) |
| Background | `color-bar`, 1px `color-line-1` top edge (N1) |
| Links | [`link-footer`](../navigation/links.md): `text-sm`, `color-ink-3`; current page `color-ink` 600 |
| Gap | `space-xl` − `space-2xs` |

## States

Default · link hover · current page.

## Behavior

On one-screen pages (Front) it sits at the bottom of the window; on reading pages it ends the page.

## Accessibility

`<footer>` with a `<nav aria-label="Site">`; the current page link has `aria-current="page"`.

## Normalization

**N1 (agent default, not ruled):** solid `color-bar` with a hairline on every page. Front A drew black 65% over the capture.
