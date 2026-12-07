# Headings and text

**Category:** content · **Complexity:** simple · **Covers:** C19
**Defined from:** plain frame A, guide pages, News C, front A mocks.

## Purpose

One set of text styles for every page, on the one [type scale](../../tokens.md#type).

## Styles

| Style | Token | Weight / spacing | Color | Used by |
|-------|-------|------------------|-------|---------|
| `h-hero` | `text-hero` (76) | 800, −0.03em, line-height 1.0 | `color-ink` | 1.1 `front-hero-headline` |
| `h-page` | `title-page` (48) | 800, −0.02em, line-height 1.05 | `color-ink` | `plain-title`, `guide-title` |
| `h-post` (named variant) | `title-post` (40) | 800, −0.02em, line-height 1.1 | `color-ink` | `news-post-title` (H1 in a 640 column) |
| `h-section` | `text-2xl` (24) | 700 (plain) / 800 (guide groups) | `color-ink` | plain-page H2s, `guide-group-heading` (N9: 26 → 24) |
| `h-window` | `text-2xl` (24) | 800 | `color-ink` | window and panel titles |
| `lead` | `text-xl` (20) on Front; `text-lg` (18) in the guide (N9: 17 → 18) | 400 | `color-ink-2` | `front-hero-lead`, `guide-lead` |
| `body` | `text-lg` (18) | 400, line-height 1.65 | `color-ink-2` | `plain-body`, `news-post-body`, guide entry sentences (N9) |
| `label` | `text-sm` (15) | 500–600 | `color-ink-3` | control labels ("Kind", "Size", "Lobby code") |
| `meta` | `text-sm` (15) for the plain date line; `text-xs` Geist Mono for "date · version" | 400 / 500 | `color-ink-3`; version `color-phosphor` | `plain-date`, `news-post-meta`, `news-list-item` |
| `number` | as its context | Geist Mono 500, tabular | as its context | timers, counts, codes, pings, tier tables |

## Rules

- One H1 per page; H2 for sections; no skipped levels.
- Nothing below `text-xs` (14).
- Line length of reading text: the 720 column (plain) or 760 max (guide lead).
- Headings are never phosphor (Phosphor rule).

## Accessibility

Real heading elements in order; body text `color-ink-2` on `color-page` meets contrast for long reading.
