# Plain pages

**Project:** Hullcracker.io website
**Method:** WDS Phase 4. No scenario (Eric 2026-12-05: a page with no real journey is a plain page).
**Pages:** About, Contact, Privacy, Terms, 404 in the plain frame; News list + News post in the News reader (below).
**Mock:** [Plain page options](https://claude.ai/artifact/Q3sJAQAp15fXxaRz3oT8Pu) (`prototypes/plain-page-options.html`), option A.

## Decisions (Eric)

| Date | Decision |
|------|----------|
| 2026-12-05 | About, Contact, Privacy, Terms are the trust pages, linked from the site footer; 404 is a custom page with navigation |
| 2026-12-07 | Frame **A · One column** (over a trust-pages side menu and a contents column) |
| 2026-12-07 | News: **C · Reader** (over a plain list and latest-on-top) |
| 2026-12-07 | Words are settled at build time |

## Frame

| Part | Spec |
|------|------|
| Top bar | the site-wide top bar (`front-top-bar`), unchanged |
| Footer | the site-wide footer (`front-footer`): About · Contact · Privacy · Terms; the current page's link in white |
| Body | centered pair: a 720px text column and an 80px gap, then a 300px ad gutter; 56px top padding; the page scrolls under the fixed top bar |
| Title | H1, Geist 800 48px, the page's only H1 |
| Date line | under the title, 15px #A4ABB6 ("Last updated …"; a News post's date) where the page has one |
| Section heads | H2, Geist 700 24px, 28px above, 8px below |
| Body text | Geist 400 18px, line height 1.65, #C9CED6; lists the same; code-like names in Geist Mono |
| Links in text | phosphor-free: white, underlined (phosphor stays on PLAY) |
| Ad gutter | one display unit (300 × 600), top-aligned with the title. The gutter is always reserved, so nothing moves when an ad fills; it shows nothing until Google reports the slot filled (today's rule), and nothing at all before ad approval. Sticky: no (one impression, one place) |

## Pages

| Page | URL | Holds | Words |
|------|-----|-------|-------|
| About | `/about` | what the game is and who makes it | 🔴 Eric's words, none yet |
| Contact | `/contact` | how to reach us: `contact@hullcracker.io` (today's address, from the privacy policy); Discord / Reddit if Eric wants them here | 🔴 Eric's words |
| Privacy | `/privacy` | today's policy (`client/src/privacy/policyCopy.ts`), headings in sentence case; must be revised when accounts, sign-in (Discord, Google) and the marble-bag ad break arrive | today's text; revisions Eric's |
| Terms | `/terms` | terms of use | 🔴 Eric's words, none yet |
| 404 | any unknown URL | title, one line, links to Home and the Guide; the top bar's PLAY still works | 🔴 Eric's words |

## Open Questions

| # | Question | Owner | Status |
|---|----------|-------|--------|
| 1 | About, Contact, Terms and 404 words | Eric | 🔴 Open |
| 2 | Privacy revision for accounts, sign-in and the ad break | Eric | 🔴 Open (before accounts ship) |
| 3 | News list layout | Eric | ✅ 2026-12-07: Reader (below) |

## News reader

**Mock:** [News list options](https://claude.ai/artifact/XtBdYDfGmz4fw4vnjLNLtQ) (`prototypes/news-list-options.html`), option C.

| Part | Spec |
|------|------|
| URLs | `/news` opens on the newest post; `/news/<slug>` opens that post. Both are the same page, served whole as HTML (one version of every page, 13.1 ruling), so each post is crawlable on its own URL |
| Layout | three columns, centered: the post list (300px), the open post (640px), the ad gutter (300px, as in the plain frame); 40px gaps |
| Post list | every post, newest first: title (Geist 600 16px) over "date · version" (Geist Mono 13px); the open one white with a 3px phosphor bar and a faint fill; a list longer than the window scrolls on its own |
| Open post | "date · version" line (version in phosphor), the title as H1 (Geist 800 40px), then the post body in the plain-frame text styles |
| Version | each post names the build it shipped in, when it has one; a post without a build shows the date only |
| Footer / top bar | site-wide; News lit in the top bar menu |
