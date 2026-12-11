---
title: 'Story 13.7 The Content Pages — the guide, News and the plain pages as Markdown'
type: 'feature'
created: '2026-12-11'
status: 'review'
cycle: 271
version: '0.20.29'
protocol_version: 124 (unchanged — no wire change; km is display only)
amendments: 'epic-13 51 (create-story), 52–54 (this build)'
story: '13-7-the-content-pages.md'
branch: '13-7-content-pages'
---

# Story 13.7 The Content Pages — the per-cycle record

## Intent

Every content page is a Markdown file Eric edits under `client/content/`: the guide's eight pages (How to Play at `/guide/`, Weapons, Upgrades, Specials, the four ships under `/guide/ships/`), News posts, About, Contact, Privacy and Terms. The build turns them into static pages in the site frame; the guide's side menu and sub-navigation come from the files and their `##` headers; the game's numbers come in through placeholders. Every distance a player reads, in the guide and in the game, is km. The ad column is 160 × 600 on every reading page (amendment 51).

## Boundaries & Constraints

- Build time only: markdown-it and the loaders are Node code inside the Vite config; the browser gets static HTML and no new code (AC 14; the ESLint site fence now covers `client/src/content/**` and `util/kmText.ts`).
- One version of every page: the served HTML is the page; the swap and menu behave as built in 13.4.
- Words are Eric's: the guide keeps today's How to Play sentences, Privacy is verbatim, About / Contact / Terms / ship paragraphs are drafts (ruling 7). Stale sentences sit in `<!-- STALE: … -->` comments.
- Tests are structural, on fixture Markdown; no copy, page list or ruled number is pinned.

## Code Map

- `client/content/` — the pages (`guide/`, `guide/ships/`, `news/`, `pages/`).
- `client/src/content/manifest.ts` — loads and validates the files (front-matter keys per kind, drafts, order, reserved slugs); errors name `client/content/<file>`.
- `client/src/content/render.ts` — markdown-it (no raw HTML), comments dropped, heading checks, the placeholders, `##` → toc; errors at file:line.
- `client/src/content/placeholders.ts` — `::: entry <line>`, `:::: upgrades <words>`, `{{ship <id>}}`, `{{km <name>}}`, `[[KEY]]`; tier tables from `how-to-play/weaponTables.ts` (damage as % of a 1000 hp hull, units in the row label).
- `client/src/content/pages.ts`, `served.ts`, `shells.ts` — the three frames, path → page, the generated HTML shells.
- `client/src/seo/site.ts` — `sitePages()` from the manifest (canonicals, sitemap, ads allowlist).
- `client/src/site/` — `frame.ts` (guide menu from the manifest, Ships a label), `document.ts` (titles, descriptions), `styles.ts` (guide, side list, entries, tier tables, ship block, News reader, prose), `tokens.ts` (`size-ad-w` 160), `picker/statBlock.ts` (the stat table shared with the picker).
- `client/src/util/kmText.ts` — the one km formatter (replaces `hmText.ts`); the game's cards, flyouts, console readouts and radar labels use it.
- `client/vite.config.ts` — inputs from the manifest, the shells, the content watcher, the moved-page redirects.
- `render.new.yaml`, `client/Dockerfile` — the two redirects.

## Verification

- `npm run check:changed`: see the PR.
- Site build (`HC_TARGET=site`), served by `vite preview`: `/how-to-play` and `/guide/how-to-play` answer 301 → `/guide/`; the guide, a ship, News (with the example post published for the render only), About, Privacy and the Front rendered at 1366×768, 1920×1080 and 1366×480 (muted, bounded Chromium): no horizontal overflow, no text under 14 px, no clipped table cell.

## Open

- Privacy vs AdSense gaps, draft words: `deferred-work.md` (cycle 271).
- Ships page added after review (amendment 53); Contact's Discord/Reddit links via `{{link …}}` (amendment 54).
- Render: whether `/how-to-play/*` also redirects the bare `/how-to-play` — check on the dev deploy.
