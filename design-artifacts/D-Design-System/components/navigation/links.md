# Links

**Category:** navigation · **Complexity:** simple · **Covers:** the link styles noted under C21

## Purpose

One rule for every kind of link, following the [Phosphor rule](../../tokens.md#phosphor-rule-site-wide).

## Variants

| Variant | Look | Used by |
|---------|------|---------|
| `link-body` | `color-ink`, underlined; never phosphor | plain pages and News text (`plain-body`, `news-post-body`), guide prose |
| `link-crumb` | parent links `color-phosphor`, no underline; separators and the current page `color-ink-3`; `text-sm` | 2.3 `guide-crumb` |
| `link-action` | `color-ink`, 600, with a trailing arrow ("How to play →"); no underline | 1.1 `front-hero-live-howto` |
| `link-copy` | `color-phosphor`, 600, `text-sm`, a 16px link icon before it; a button, not a link | 3.4 `lobby-copy-link` |
| `link-footer` | `color-ink-3`, `text-sm`; the current page `color-ink` 600 | [Footer](../layout/footer.md) |
| `link-menu` | see [Main menu](main-menu.md) | top bar |

## States

Rest · hover (`link-body`: no change in color; others → `color-ink`) · focus ring · visited (no change).

## Accessibility

Real `<a href>` for navigation; `link-copy` is a `<button>` with an accessible name ("Copy invite link", draft).
