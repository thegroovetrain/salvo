# Plain pages

**Project:** Hullcracker.io website
**Method:** WDS Phase 4. No scenario (Eric 2026-12-05: a page with no real journey is a plain page).
**Pages:** About, Contact, Privacy, Terms, 404 in the plain frame; News (list + open post) in the News reader (below).
**Sketch:** the picked mocks are the sketch: [Plain page options](https://claude.ai/artifact/Q3sJAQAp15fXxaRz3oT8Pu) (`prototypes/plain-page-options.html`), option A; [News list options](https://claude.ai/artifact/XtBdYDfGmz4fw4vnjLNLtQ) (`prototypes/news-list-options.html`), option C.

**Entry:** the site footer (About, Contact, Privacy, Terms), the top bar's News, any unknown URL (404), search. **Exit:** the top bar (every page, PLAY included) and the footer.
**User Situation:** n/a: no scenario by Eric's rule (2026-12-05); none is invented.

## Page Metadata

| Property | Value (all plain pages and News) |
|----------|-------|
| **Platform** | Desktop-first; reading pages also work on phones |
| **Page Type** | Full Page |
| **Viewport** | Desktop-first |
| **Interaction** | Mouse + keyboard |
| **Visibility** | Public |
| **Inherits From** | Product Brief platform requirements; 1.1 Front (top bar, footer) |

| Page | URL | Page title (draft) | H1 | Index |
|------|-----|--------------------|----|-------|
| About | `/about` | "About — Hullcracker.io" | the page title (`plain-title`) | index, follow |
| Contact | `/contact` | "Contact — Hullcracker.io" | `plain-title` | index, follow |
| Privacy | `/privacy` | "Privacy — Hullcracker.io" | `plain-title` | index, follow |
| Terms | `/terms` | "Terms — Hullcracker.io" | `plain-title` | index, follow |
| 404 | any unknown URL | "Not found — Hullcracker.io" | `plain-title` | **Agent default (not ruled):** served with a real HTTP 404 status and noindex |
| News | `/news` | "News — Hullcracker.io" | the open post's title (`news-post-title`) | index, follow. **Agent default (not ruled):** canonical = the newest post's `/news/<slug>` |
| News post | `/news/<slug>` | "<Post title> — Hullcracker.io" | `news-post-title` | index, follow |

Meta description: one per page, written with the page's words at build. **Agent default (not ruled):** a News post's description is its first sentence; News posts carry Open Graph title and description. An unknown `/news/<slug>` serves the 404 page.

## Decisions (Eric)

| Date | Decision |
|------|----------|
| 2026-12-04 | Contact: Discord, Reddit, email as text |
| 2026-12-05 | About, Contact, Privacy, Terms are the trust pages, linked from the site footer; 404 is a custom page with navigation |
| 2026-12-07 | Frame **A · One column** (over a trust-pages side menu and a contents column) |
| 2026-12-07 | News: **C · Reader** (over a plain list and latest-on-top) |
| 2026-12-07 | Words are settled at build time |

## Frame

**OBJECT ID:** `plain-frame`

| Part | OBJECT ID | Spec |
|------|-----------|------|
| Top bar | `front-top-bar` | the site-wide [Top bar](../../D-Design-System/components/navigation/top-bar.md) (1.1), the same as on every page |
| Footer | `front-footer` | the site-wide [Footer](../../D-Design-System/components/layout/footer.md): About · Contact · Privacy · Terms; the current page's link `color-ink` 600 |
| Body | `plain-body` | centered pair: a 720px text column and an 80px gap, then the [Ad gutter](../../D-Design-System/components/layout/ad-gutter.md); `page-margin` (56) top padding; the page scrolls under the fixed top bar |
| Title | `plain-title` | H1, `h-page` (`title-page` 48; [Headings and text](../../D-Design-System/components/content/headings-and-text.md)), the page's only H1 |
| Date line | `plain-date` | under the title, `meta` (`text-sm`, `color-ink-3`) ("Last updated …", draft) where the page has one |
| Section heads | — | H2, `h-section` (`text-2xl` 700), 28px above, 8px below |
| Body text | — | `body` (`text-lg` 400, line height 1.65, `color-ink-2`); lists the same; code-like names in Geist Mono |
| Links in text | — | [`link-body`](../../D-Design-System/components/navigation/links.md): `color-ink`, underlined ([Phosphor rule](../../D-Design-System/tokens.md#phosphor-rule-site-wide): never phosphor for body-text links) |
| Ad gutter | `plain-ad-gutter` | [Ad gutter](../../D-Design-System/components/layout/ad-gutter.md): one display unit (`size-ad` 160 × 600; 2026-12-11, amendment 51), top-aligned with the title. The gutter is always reserved, so nothing moves when an ad fills; it shows nothing until Google reports the slot filled (today's rule), and nothing at all before ad approval. **Agent default (not ruled):** not sticky (one impression, one place) |

**Window sizes:** 720 + 80 + 300 = 1100px, plus `page-margin` (56) each side = 1212px: fits 1366×768 with room to spare and sits centered at 1920×1080. On short windows the page scrolls under the fixed top bar; the gutter stays reserved.

## Pages

| Page | URL | Holds | Words |
|------|-----|-------|-------|
| About | `/about` | what the game is and who makes it | 🔴 Eric's words, none yet |
| Contact | `/contact` | how to reach us: Discord, Reddit and email as text (Eric 2026-12-04); email `contact@hullcracker.io` (today's address, from the privacy policy) | 🔴 Eric's words |
| Privacy | `/privacy` | today's policy (`client/src/privacy/policyCopy.ts`), headings in sentence case; must be revised when accounts, sign-in (Discord, Google) and the marble-bag ad break arrive | today's text; revisions Eric's |
| Terms | `/terms` | terms of use | 🔴 Eric's words, none yet |
| 404 | any unknown URL | title, one line, navigation (Eric 2026-12-05). **Agent default (not ruled):** links to Home and the Guide; the top bar's PLAY still works | 🔴 Eric's words |

## News reader

**OBJECT ID:** `news-reader`

| Part | OBJECT ID | Spec |
|------|-----------|------|
| URLs | — | `/news` opens on the newest post; `/news/<slug>` opens that post. Both are the same page, served whole as HTML (one version of every page, 13.1 ruling), so each post is crawlable on its own URL |
| Layout | `news-reader` | three columns, centered: the post list (300px), the open post, the [Ad gutter](../../D-Design-System/components/layout/ad-gutter.md) (as in the plain frame); 40px gaps |
| Open post width | `news-post` | **Agent default (not ruled):** the post column is 640px wide where the window allows and narrows to no less than 560px, so the three columns fit 1366 wide (300 + 40 + 560 + 40 + 300 = 1240px, plus 56px margins = 1352px). It is set once from the window width; nothing on the page changes size while reading |
| Post list | `news-list` | every post (`news-list-item`), newest first, a [Side list](../../D-Design-System/components/navigation/side-list.md): title (`text-md` 600) over "date · version" (Geist Mono `text-xs`; N9: the mock's 13px folded); the open one `color-ink` with a 3px `color-phosphor` bar and a `tint-row` fill; a list longer than the window scrolls on its own |
| Open post | `news-post` | `news-post-meta` "date · version" line (`meta`, version in `color-phosphor`), `news-post-title` the title as H1 (`h-post`, `title-post` 40, a named variant for the 640 column), then `news-post-body` in the plain-frame text styles |
| Version | `news-post-meta` | each post names the build it shipped in, when it has one (as in the picked mock C); a post without a build shows the date only |
| Ad gutter | `plain-ad-gutter` | as in the plain frame |
| Footer / top bar | `front-footer`, `front-top-bar` | site-wide; News lit in the top bar menu |

## States

| State | When | Appearance |
|-------|------|------------|
| Default | page served | as above; the gutter empty until a unit fills |
| Ad filled | Google reports the slot filled | the unit in its reserved gutter; nothing moves |
| Before ad approval | always, until approved | the gutter reserved and empty |
| News: post open | `/news` or `/news/<slug>` | that post open, its list item marked |
| News: unknown slug | `/news/<slug>` with no such post | **Agent default (not ruled):** the 404 page |

## Open Questions

| # | Question | Owner | Status |
|---|----------|-------|--------|
| 1 | About, Contact, Terms and 404 words | Eric | 🔴 Open (settled at build) |
| 2 | Privacy revision for accounts, sign-in and the ad break | Eric | 🔴 Open (before accounts ship) |
| 3 | News list layout | Eric | ✅ 2026-12-07: Reader (above) |
| 4 | The narrow (phone) layout of plain pages and News: the brief says reading pages work on phones; no layout is picked | Eric | 🔴 Open |

## Object Registry

| Object ID | Type | Description |
|-----------|------|-------------|
| `plain-frame` | Page frame | top bar, body, footer |
| `plain-body` | Container | 720px text + 80px gap + 160px gutter (2026-12-11, amendment 51) |
| `plain-title` | H1 | the page's title |
| `plain-date` | Text | "Last updated …" / a post's date |
| `plain-ad-gutter` | Ad slot (reserved) | one 160 × 600 display unit (2026-12-11, amendment 51) |
| `news-reader` | Page layout | list · open post · gutter |
| `news-list` | List | every post, newest first |
| `news-list-item` | Link | title over date · version |
| `news-post` | Article | the open post |
| `news-post-meta` | Text | date · version |
| `news-post-title` | H1 | the post's title |
| `news-post-body` | Rich text | the post, plain-frame styles |
| `front-top-bar` | Site component | defined in 1.1 Front |
| `front-footer` | Site component | defined in 1.1 Front; current page link white |
