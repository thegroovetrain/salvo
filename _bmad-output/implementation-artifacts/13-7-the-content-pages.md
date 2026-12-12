---
baseline_commit: db25500e
---
# Story 13.7: The Content Pages

Status: review

<!-- Created 2026-12-11 by gds-create-story. Source: epics.md Story 13.7 (ACs of 2026-12-07), design delivery DD-004 and test scenario TS-004, the 2.3-guide and plain-pages specs, epic-13 amendments 11, 20, 23, 25, 26, 46, 49 and 51. Eric's rulings taken at this create-story are amendment 51; everything else in this file is the agent's plan and is NOT Eric's approval (amendment 12 (d)). Where this file and the 2.3-guide spec disagree about the guide's STRUCTURE, this file (amendment 51) wins. -->

## Story

As a visitor (and Google's reviewer),
I want a guide to the game, the news, what Hullcracker is, how to reach it and the terms of use,
So that the site has real content — and Eric can write and rearrange that content himself, in Markdown files, without an agent.

**Eric (2026-11-30 / 12-01):** *"Markdown files in the repo is probably fine for now."* **Eric (2026-12-07):** *"All measurements in KM. I don't care if we refer to HM internally but FFS no one knows what that means."* **Eric (2026-12-11, this create-story):** *"Am I able to have each page's content be a markdown file, and then automatically build the subnavigation from headers? I don't want to have to waste a ton of credits going back and forth with you on guide content."* — *"All page content should probably work this way."*

## Eric's rulings for this story (epic-13 amendment 51, 2026-12-11, at `/gds-create-story 13-7`)

1. **The guide is eight pages, not ten topics.** *"Page-wise, the guide needs How To Play, the 4 Ships, Weapons, Upgrades, Specials. So that's 8 pages, 4 of which are nested under a Ships header. The pages continue to have built-in subnavigation as planned."* The old How to Play sections are fine as sections *inside* those pages. **Supersedes** the 2.3-guide spec's ten topics, `/guide` topic-card home and `GUIDE_TOPIC_NAMES`.
2. **"Ships" is only a label** (no page of its own); **`/guide` opens How to Play.**
3. **Every content page is a Markdown file** — the guide's eight, News posts, About, Contact, Privacy, Terms. A page's sub-navigation is built automatically from its headers. The game's numbers enter through placeholders the build expands; never typed.
4. **The side menu: (b)** — every guide page listed, with only the OPEN page's sections listed under it. **Supersedes** design-log row 22 ("always the whole tree").
5. **Guide pages carry the ad column** (reserved, empty until 13.8). Closes the 13.7 AC's `[unruled — Eric]`.
6. **The ad column is a 160 × 600 wide skyscraper on every reading page** (guide, News, About, Contact, Privacy, Terms): *"yeah fucking wide skyscraper size is best"*. **Supersedes** `size-ad` 300 × 600 (tokens.md, ad-gutter.md, plain-pages.md, DD-004).
7. **Starting text: "Placeholder pages with dummy or your recommended content is fine. I just want *something* to work from as a base."** Every page ships with the agent's recommended starting content (today's words moved in, or plain filler where none exist). **`draft: true` is for News posts only**, and the News list is built from whichever post files exist.
8. **Design defaults confirmed ("Sure"):** design-log rows 23 (km: two decimals under 1 km, one from 1 km up), 24 (guide meta description = the page's first sentence cut to ~155 characters), 32 (`/news` canonical = the newest post's URL), 33 (a post's description = its first sentence; Open Graph title + description; unknown `/news/<slug>` → the 404 page), 34 (ad column not sticky). Row 36 (News post column 640 → 560) is moot: with a 160 column the reader fits 1366 at a fixed 640.
9. **km in the game stays in 13.7** ("Keep"): cards, tooltips, the radar readout, How-to-Play-derived tables — every distance a player reads.

## Acceptance Criteria

From `epics.md` Story 13.7 (2026-12-07), with amendment 51 folded in. Where they differ, amendment 51 wins.

1. **Content is Markdown in the repo.** One file per page under `client/content/` (layout in Dev Notes). Adding, renaming, reordering or rewording a page or a section is editing a file and deploying; no TypeScript change. Pages, the guide menu (top-bar dropdown and side menu), the sitemap, titles and meta descriptions are all derived from these files at build time.
2. **The guide's pages and URLs.** How to Play at `/guide/`; Weapons, Upgrades, Specials at `/guide/<slug>/`; the four ships at `/guide/ships/<slug>/`. Page order and the menu label of each page come from the file (front matter); "Ships" is a non-link label with the four ships under it, in the top bar's dropdown (second level, as built in 13.4) and in the side menu. `/how-to-play/` and `/guide/how-to-play/` both redirect (301) to `/guide/`.
3. **Sub-navigation from headers.** Each `##` in a page becomes an anchor (stable slug id) and a row in the side menu under the open page; other pages show no sections (ruling 4). The side menu is a fixed 240 px column, the current page marked (3 px phosphor bar + `tint-row`, row 52 ruled), the current section marked as the reader scrolls is NOT required (no scroll-spy — nothing in the menu moves). The breadcrumb reads "Guide / {Page}" or "Guide / Ships / {Ship}" ("Ships" plain text, not a link; "Guide" links to `/guide/`).
4. **The game's numbers come from the game.** Placeholders (syntax in Dev Notes) expand at build time through the game's own functions: weapon / ability / ship-upgrade entries with their tier tables (today's `weaponTables.ts`), the ship stat block (the picker's `sheet.ts` + `art.ts`), key caps, and named distances. An unknown placeholder, line id, ship id or distance name **fails the build** with the file and line. Pickup damage reads as % of a 1000 hp hull at Power 100 + the tier's Power vs Armor 100; a ship's turret damage at THAT ship's Power vs Armor 100 (amendment 46).
5. **Weapon entries side by side.** Icon (the game's glyph), name and the Markdown sentence on the left (330 px), the tier table on the right; identical column widths on every table; an entry with no table shows the left column only; an upgrades box (tinted `color-surface-1`, `radius-md`) wraps a group's upgrades. Fits at 1366 with the side menu and the 160 ad column.
6. **Ship pages:** hull, five-point shape, stat table (the five stats, Turrets by placement group, Damage %/shell) and the ship's Markdown text, from the same functions the ship picker uses, so the two never disagree. Read only.
7. **Every distance a player reads is km** — the guide AND the game (cards, tooltips, flyouts, the SHIP panel, the console readouts, the radar ring labels). One formatter for both, two decimals under 1 km, one decimal from 1 km up (ruling 8). hm stays internal (`uToHm`, CONFIG, logs). No "hm" anywhere a player reads.
8. **News is the reader.** Three columns at 1366: the post list (300), the open post (640), the 160 ad column, 40 gaps. `/news/` opens the newest post (canonical = that post's URL); `/news/<slug>/` opens that post; the list shows every published post newest first with "date · version" (date only when a post has no version); the open one is marked; a long list scrolls on its own. Posts are Markdown files; `draft: true` posts are not built, not listed, not in the sitemap. With no published post, `/news/` is not built and the News link lands on 404 (amendment 20 (a)). An unknown `/news/<slug>` serves the 404 page.
9. **Front's latest updates** (amendments 25 (b), 26 (b)): Front's updates section (`FRONT_POSTS` hook, `site/pages.ts`) appears by itself once a published post exists, filled from the same post files; absent with none. The 2026-12-07 AC's "Front carries no Latest News" is superseded by amendment 26 (b).
10. **About, Contact, Privacy, Terms** in the plain frame (720 text column + 80 gap + 160 ad column), from Markdown. Privacy is today's approved text moved verbatim (amendment 23 (b)) — no word changes. About, Contact and Terms start from the agent's recommended / filler text (ruling 7); Contact names Discord, Reddit and the email address as text. The Privacy text is checked against Google's required AdSense wording (third-party vendor cookies, the opt-out link) and the after-match ad break; any gap is listed in the PR and in `deferred-work.md`, never written into the policy without Eric.
11. **Every built page** has its own `<title>` ("{Page} — Hullcracker.io", draft), meta description (ruling 8), canonical and sitemap entry; One H1; `##` → H2, no skipped levels. Posts carry Open Graph title + description.
12. **No leaderboard page** (amendment 11 (b)). The ad column is reserved and empty on every reading page; no unit is switched on (13.8).
13. **Fixed sizes:** the side menu never expands, collapses or resizes; tables keep their column widths; the ad column is reserved whether or not an ad fills. No text under 14 px. Checked at 1366×768, 1920×1080 and ~1366×480 (the page scrolls under the fixed top bar). Desktop only.
14. **The site never reaches the game** (`siteImportGraph.test.ts`, the ESLint site fence, `hc-site-bundle-check`): every guide page is static HTML; no browser code is added for the content beyond the existing swap/menu behavior.
15. **Tests are structural only:** no copy strings, px sizes, ruled numbers or page lists pinned.

## Tasks / Subtasks

- [x] **T1 — The content pipeline (AC 1, 4, 11).**
  - [x] Add `markdown-it` (15.x), `markdown-it-anchor` (10.x), `markdown-it-container` (4.x), `front-matter` (4.x) and `@types/markdown-it` as client devDependencies (build-time only; nothing reaches the browser bundle). Re-check latest versions at install.
  - [x] `client/src/content/` (Node-only, build time): `load.ts` reads `client/content/**.md`, parses front matter, validates it (unknown keys / missing title fail the build); `render.ts` turns Markdown into the page's HTML with the placeholders of T3; `toc.ts` returns the `##` list (text + id). Put the folder on the ESLint site fence list and keep it out of the browser bundle (`hc-site-bundle-check`).
  - [x] Pages per URL: `SITE_PAGES` / `SITE_INPUTS` / `DOCS` stop being hand lists for content pages. Recommended: a small Vite plugin that, at `config` / `buildStart`, writes one gitignored HTML shell per content page (`client/guide/…/index.html`, `client/news/…`, `client/about/index.html`, …) with its title and description from front matter, and adds them to the Rollup inputs, so every page still goes through `transformIndexHtml` (ad head, `crawlableDocument`, hashed `main.ts`). Dev server: regenerate on a content file change. Front, 404, lobby, play stay hand-written.
  - [x] Trailing slash: every content link is drawn at its slash form (`/guide/weapons/`), matching `SITE_PAGES.path` and canonicals; bare forms 301 (nginx `try_files $uri $uri/`, Render static, dev `STATIC_PAGE_PATHS` generated from the content list).
- [x] **T2 — The guide (AC 2, 3, 5, 6, 13).**
  - [x] `links.ts`: `GUIDE_TOPIC_NAMES` / `SHIPS_TOPIC` / `topicHref` / `shipHref` are replaced by the loaded guide list (front matter `title`, `menu` label, `order`; ships from `client/content/guide/ships/`). `SHIPS` (id + name) stays for the picker; ship page slugs come from the files.
  - [x] `frame.ts` `guideTopics` / `mainMenu` draw the eight pages from the loaded list (Ships as the non-link opener of the second level). `menu.ts` behavior is unchanged except "Ships" is a label: keep its keyboard/hover opener semantics (it is a button-like row, not a link).
  - [x] Guide page frame: side menu (240) · content · 160 ad column; breadcrumb; H1; the lead (the first paragraph). Side menu = every page, with the open page's `##` rows indented under it (anchors).
  - [x] Entry and box layout (`::: entry`, `::: upgrades`), tier tables with fixed identical columns, ship stat block (move the picker's private `tableHtml`/`cellRow` out of `picker/view.ts` into a pure shared module both use — never copy it).
  - [x] CSS in `site/styles.ts` (flow layout only, no absolute positioning — `siteShell.test.ts` enforces).
- [x] **T3 — Placeholders (AC 4).** Implement exactly these (syntax in Dev Notes); each validates its argument and fails the build with file + line:
  - [x] `::: entry <lineId>` … `:::` (icon + game name + the Markdown inside; table by the line's kind: tier / ability / shipUpgrade / none — from today's `HOWTO_SECTIONS` table kinds, moved to a lookup keyed by `lineId`).
  - [x] `::: upgrades <heading words>` … `:::`.
  - [x] `{{ship <classId>}}`.
  - [x] `[[KEY]]` inline → `<kbd>` (so Controls is ordinary Markdown Eric edits).
  - [x] `{{km <name>}}` → a km string from a small named table of CONFIG distances (at least sight, sight fade, radar — today's How to Play prose numbers).
- [x] **T4 — km everywhere (AC 7).** One formatter (e.g. `client/src/util/kmText.ts`, replacing `hmText.ts`; keep `uToHm` internal): km = hm ÷ 10, two decimals under 1 km, one from 1 km up. Swap every call site: `ui/boonCopy.ts` (`FIELD_FMTS`, `FIELD_UNITS`, smoke `CLOUD` row and its absolute form, every `withUnit`), `render/console/readouts.ts` (`hmReadout`, `fieldText`, secondaries reach), `render/radarDisplay.ts:201` (shared `formatHm` → the km formatter). Grep the client for `hm` / `HM_UNIT` / `formatHm` afterward; no player-facing "hm" left. No wire change, no `PROTOCOL_VERSION` bump.
- [x] **T5 — Starting content (AC 1, 10; ruling 7).** Create the files (layout in Dev Notes). Guide pages from today's `client/src/how-to-play/copy.ts` words, sections mapped as in Dev Notes, headings in sentence case; Star Shells and Flash Shells sentences as ruled 2026-12-07 (2.3-guide Decisions); Sight and radar numbers through `{{km …}}`, the "Distances are in hectometers (hm)." sentence dropped (km ruling). Stale sentences (the "open YOUR SHIP on the home screen" line, "how far those guns reach") go in as HTML comments `<!-- STALE: … -->` so they don't render and Eric sees them. Ship pages: `{{ship id}}` + one filler paragraph. About / Contact / Terms: the agent's recommended plain text in the Privacy page's third-person, no-operator-name voice. Privacy: today's `policyCopy.ts` text verbatim. News: one example post with `draft: true`. Then delete `client/src/how-to-play/copy.ts` / `pageMarkup.ts` and `client/src/privacy/policyCopy.ts` / `pageMarkup.ts` once nothing imports them (keep `weaponTables.ts` as the table builder; `KeyBinding` users move off `ui/pageMarkup.ts`). `ui/siteCopy.ts` `HOWTO_*` and the dead `ui/pageMarkup.ts` / `ui/page.ts` go too (`deferred-work.md` "SITE LEFTOVERS" — close that line with evidence).
- [x] **T6 — News (AC 8, 9).** Reader page per published post + `/news/` (newest, canonical to it); list with date · version; Front's `FRONT_POSTS` fed from the same loader (newest three — the 1.1 spec's agent default, amendment 25 (c)). Post front matter: `title`, `date` (ISO), optional `version`, optional `draft`. Slug = file name.
- [x] **T7 — Plain pages + the ad column (AC 10, 12, 13; ruling 6).** About / Contact / Privacy / Terms in `plainFrame`. `site/tokens.ts` `size-ad-w` 300 → 160 (h 600 unchanged); update `design-artifacts/D-Design-System/tokens.md` `size-ad`, `components/layout/ad-gutter.md` and `plain-pages.md` widths to 160 × 600 with the date and "amendment 51" (only those lines). 404 keeps its Home + Guide links (Guide → `/guide/`). Front's "How to play →" link → `/guide/`.
- [x] **T8 — Redirects (AC 2).** `/how-to-play/` and `/guide/how-to-play/` → `/guide/` (301): `render.new.yaml` Portal `routes` (`type: redirect`, both environments — the change goes through this PR's review; touch nothing else in the file), the Compose nginx config in `client/Dockerfile`, the dev/preview middleware in `vite.config.ts`. The old `client/how-to-play/index.html` shell is removed.
- [x] **T9 — Tests (AC 15).** Structural only. Update, don't delete: `siteShell.test.ts:98-104` (no longer assume an unbuilt link exists; assert that every linked page that is not built is out of the sitemap), `devNotFound.test.ts:13` (`/guide` is now served), `crawlableNode.test.ts` DOCS list (derive from the loader), `seo.test.ts` page table/sitemap, `ads.test.ts` allowlist. New: the loader (front-matter validation, draft posts excluded, order), the renderer (each placeholder renders its structure; an unknown one throws with file + line), toc ids unique and stable, every built guide/news page in the sitemap and every sitemap URL built, a tier table's numbers equal `weaponTables` for the same line (structural, no pinned values), no player-facing "hm" in the km formatter's output and the converted call sites. Use fixture Markdown in tests, never the real content files.
- [x] **T10 — Check and show.** `npm run check:changed`; build the site (`HC_TARGET` site build with `VITE_META_URL`), view source of a guide page, a ship page, a post, About; render the guide (Weapons, a ship), News and a plain page at 1366×768, 1920×1080, ~1366×480 (muted, bounded Playwright) and show Eric before the PR (memory: show visual proposals first). Records at PR time after `git fetch` (cycle, version +1 patch, amendment numbers, both trackers one-line).

## Dev Notes

### Content layout (the plan; file names are slugs)

```
client/content/
  guide/
    how-to-play.md        # served at /guide/ (front matter: slug: "" or index: true)
    weapons.md            # /guide/weapons/
    upgrades.md           # /guide/upgrades/
    specials.md           # /guide/specials/
    ships/
      yamato.md           # /guide/ships/yamato/
      bismarck.md
      hms-warspite.md
      uss-iowa.md
  news/
    <yyyy-mm-dd-slug>.md  # /news/<slug>/ ; draft: true → not built
  pages/
    about.md  contact.md  privacy.md  terms.md   # /about/ /contact/ /privacy/ /terms/
```

Front matter (guide): `title` (H1 + `<title>`), `menu` (menu label, defaults to title), `order` (number), optional `description` (else the first sentence, ~155 chars). Ship files add `ship: <classId>`. News: `title`, `date`, optional `version`, optional `draft`. Plain pages: `title`, optional `updated` (the "Last updated …" line), optional `description`.

**Starting section map (the agent's recommendation — Eric rearranges freely; not a ruling):**
- **How to Play** (`/guide/`): How to play (the basics), Controls (`[[W]] [[S]]` rows), Guns, Supply drops and airdrops, Sight and radar.
- **Weapons:** the three-slots intro; `## Torpedoes` (Light, Heavy, Supercav + `::: upgrades Torpedo upgrades` with Aft Launcher), `## Mines` (Naval, Captive, Fouling + `::: upgrades Mine upgrades` with Second Mine Rack, Rack Capacity), `## Shells` (Star, Phosphor, Fouling, Flash).
- **Upgrades:** Levels and cards (today's UPGRADES paragraphs), The five stats (the "Every ship has five stats…" sentence from YOUR SHIP), Ship upgrades (the five `shipUpgrade` entries).
- **Specials:** Shift specials (the SPEED BOOST / INSTANT RELOAD / HUNKER sentence), Hull Repair and Smoke Screen (the REPAIR AND SMOKE paragraph + its two `ability` entries).
- **Ships:** `{{ship …}}` + filler. The "four battleships, 1000 HP" and ramming lines go to How to Play's basics.

**Placeholder syntax (exactly this; Eric uses it in his files):**

```markdown
::: entry lightTorpedo
Fires from a launcher that can face the cursor. Homes in on the loudest ship nearby.
:::

::: upgrades Torpedo upgrades
::: entry aftTorpedoLauncher
Adds a torpedo launcher at your stern.
:::
:::

{{ship yamato}}

Press [[W]] / [[S]] to throttle.

You can see ships clearly out to {{km sight}}.
```

(Nested containers need distinct fence lengths in `markdown-it-container` — e.g. `::::` for the outer upgrades box; document whichever form works in a comment at the top of `weapons.md`.)

### Current state (read 2026-12-11; paths relative to the repo root)

- **Page production:** one HTML shell per URL (`client/index.html`, `404.html`, `how-to-play/index.html`, `privacy/index.html`, `lobby/`, `play/`), title + description only in the shell (`seo/head.ts` `readTitle`/`readDescription` 21-30). `vite.config.ts`: `SITE_INPUTS` 352-358, `STATIC_PAGE_PATHS` 51 + `staticPageRedirect` 96-104, `documentRewrite` 61-82, `notFoundPage` 126-139, `crawlablePlugin` 212-238 (loads `crawlable.ts` through the module runner; `generateBundle` emits robots + sitemap), `adsensePlugin` 170-188, `buildStampPlugin` 248-255, `siteBundleCheckPlugin` 323-334, shared aliases 459-463, `appType: 'mpa'`. HTML emitted from `generateBundle` would skip `transformIndexHtml` — don't.
- **`seo/site.ts`:** `SitePageKey` 20, `SITE_PAGES` 32-41 (drives canonicals, sitemap, the ad head allowlist `ads/adsHead.ts:151-156`), `pageForHtmlPath` 58-61. `seo/robots.ts` `sitemapXml` 24-33.
- **`site/document.ts`:** `DOCS` 34-40 (`{page, lit, content}`), `siteDocument` 68-73 replaces the empty `<main>` with `siteFrame(...)`.
- **`site/frame.ts`:** `siteFrame` 228, `topBar` 189, `mainMenu` 104-117, `guideTopics` 87-100, `sideLevel` 79-84, `opener` 69-75, `siteFooter` 210-220; lighting is `aria-current="page"`. **`site/pages.ts`:** `plainFrame` 91-96 (already emits the empty `<aside class="ad-gutter">`), `FRONT_POSTS = []` 34 + `updatesSection` 65-78 (the News hook), `HOW_TO_PLAY_PATH` 21 (Front's link, 59), `notFoundContent` 100-108.
- **`site/swap.ts`:** fetches the URL's whole HTML, replaces `#page`, syncs title + description/canonical/robots, `syncLit` copies `aria-current` assuming identical frame markup on every page — **the side menu now differs per page (the open page's sections), so the guide side menu must live inside `#page`, not in the shared frame**; the top bar's dropdown stays identical everywhere. In-page `#anchor` links must not trigger a swap (check `anchorTarget` 48-55).
- **`site/main.ts`** is browser-only; header comment forbids importing `frame.ts`, `hullArt.ts`, `document.ts`, `styles.ts` there. Keep `client/src/content/` out of it too.
- **How to Play today:** `how-to-play/copy.ts` (`HOWTO_SECTIONS`, table kinds `tier | ability | shipUpgrade | none`, controls typed by hand 83-101, prose hm numbers 187), `pageMarkup.ts` (`entryName` glyph via `glyphs/equipmentGlyphs.ts`), `weaponTables.ts` (`tierTable` 127-137, `abilityTable` 155-163, `shipUpgradeTable` 181-192; `shownFold` 112-119 already rates pickup damage at Power 100 + tier Power — amendment 46). The ONLY importer outside tests is `site/document.ts:18`: there is no in-game How to Play any more.
- **Ship picker stat block:** `site/picker/sheet.ts` (pure: `statRows`, `turretGroups`, `damagePercent` at the ship's own Power, `shipSheet`), `site/picker/art.ts` (pure SVG strings: `shapeSvg`, `hullSvg`), `site/picker/view.ts` `tableHtml`/`cellRow` 220-235 (pure but private, DOM file), `picker/styles.ts` `PICKER_CSS` (not in the site sheet). `site/hullArt.ts` is the build-time hull art precedent.
- **Privacy:** `privacy/policyCopy.ts` (approved verbatim 2026-12-10, header 3-9), `privacy/pageMarkup.ts`; `/privacy` 301 → `/privacy/`.
- **404 / serving:** nginx in `client/Dockerfile` 60-86 (`error_page 404 /404.html`, `try_files $uri $uri/ =404`); Render static (`render.new.yaml` Portal `staticPublishPath: ./client/dist`, `routes` only for `/play/*`, `/lobby/*` at 34-40 and 163-169); dev `seo/devNotFound.ts` `isUnknownPage`.
- **hm:** `util/hmText.ts` (`hmText`, `HM_UNIT`, `withUnit`, `hmWithUnit`, `DISTANCE_FIELDS`); call sites listed in T4; `render/rangeRings.ts` uses `uToHm` for spacing only (no text — leave it).
- **Tests that will need updating:** `siteShell.test.ts` 61-71, 92-104, 107-115; `siteFrameBehavior.test.ts` menu suite 108-334 (uses `SHIPS`); `devNotFound.test.ts:13`; `siteSwap.test.ts:177-179` (swaps to `/about`); `seo.test.ts` 136-157, 224-253; `crawlableNode.test.ts` 17-22; `ads.test.ts` 163-178; `privacyPolicy.test.ts`; `page.test.ts` (dies with `ui/page.ts`). Client tests are vitest + jsdom; Node-only files opt in with `// @vitest-environment node`.

### Design sources (read before any visual decision)

- `design-artifacts/C-UX-Scenarios/02-rory-queues-ranked/2.3-guide/2.3-guide.md` — page frame, entry/box/table look, ship page, SEO. **Its structure (ten topics, topic-card home) is superseded by amendment 51**; its look is not.
- `design-artifacts/C-UX-Scenarios/00-plain-pages/plain-pages.md` — plain frame, News reader (ad widths now 160, ruling 6).
- Mocks: `…/2.3-guide/prototypes/guide-pages.html` (pages), `…/00-plain-pages/prototypes/plain-page-options.html` (A), `news-list-options.html` (C).
- `design-artifacts/E-Development/deliveries/DD-004-content-pages.yaml`, `test-scenarios/TS-004-content-pages.yaml`.
- Components: `navigation/side-list.md`, `navigation/links.md` (link-body white underlined, never phosphor; link-crumb phosphor), `content/headings-and-text.md`, `content/ship-stat-block.md`, `content/key-caps.md`, `layout/ad-gutter.md`, `layout/footer.md`. Tokens: `design-artifacts/D-Design-System/tokens.md` (site surface; NOT DESIGN.md).

### Layout arithmetic at 1366 (with ruling 6)

- Guide: 56 + 240 menu + 40 + content + 40 + 160 ad + 56 → content ≈ 774 px: 330 entry column + ~420 table + gap. Fits.
- News: 300 + 40 + 640 + 40 + 160 = 1180 + 112 margins = 1292. Fits at a fixed 640 (row 36's narrowing is moot).
- Plain: 720 + 80 + 160 = 960, centered.

### Architecture guardrails

- **Build-time only.** Markdown, front matter and placeholders are processed in Node during the build (Vite module runner). The browser bundle gets no Markdown library and no content loader. `siteBundleCheckPlugin` + `siteImportGraph.test.ts` + the ESLint fence stay green; add `client/src/content/` to the fence list.
- **One version of every page** (13.1 ruling): every URL's HTML is the whole page; JS only adds (the swap, the menu).
- **Numbers never typed:** tables and stat blocks only through `weaponTables.ts` / `effectiveStats` / `picker/sheet.ts`; distances only through the km formatter and `{{km}}`. `CONFIG` stays the single source; no new gameplay tunable.
- **No wire change**, `PROTOCOL_VERSION` unchanged; nothing in `shared/` needs to change (the km formatter is client-only).
- **Complexity ≤ 10, ~500 LOC per file;** CSS in `site/styles.ts` arrays; tokens only in `site/tokens.ts`.
- **`render.new.yaml` is live config:** add only the two redirect routes per environment; no other key.

### What will bite

- `syncLit` assumes the frame is identical on every page — the per-page side menu must be page content, or swaps will show the previous page's sections.
- Trailing slashes: today's `links.ts` hrefs are bare while `SITE_PAGES.path` and canonicals have the slash; `siteShell.test.ts:66-71` requires a lit href to equal `page.path`.
- `siteShell.test.ts:98-104` asserts an unbuilt linked page exists — it fails as soon as every link is built. Rewrite it to the real invariant (unbuilt ⇒ not in sitemap).
- A gitignored generated shell left behind from an older content set must not be built: regenerate the whole set each build (clear the generated folders first).
- `markdown-it` with `html: true` would let raw HTML through; keep `html: false` except allow HTML comments (the STALE notes) — they must not render.
- Heading ids must be stable and unique per page (two "Upgrades" headings); the side menu links `#id`.
- The radar ring labels use shared `formatHm` directly, not `hmText` — easy to miss.
- Front's updates section must stay absent with zero published posts (amendment 26 (b)).
- Privacy words are approved verbatim: moving them to Markdown must not change a word (diff the rendered text against today's page).

### Project Context Rules (from `_bmad-output/project-context.md` + CLAUDE.md)

- Fresh worktree: `npm install --include=dev && npm run build -w shared` before trusting any gate run. A new dependency is a real devDependency (memory: install what you use).
- Gate once at the end: `npm run check:changed`; `npm run lint` complexity ≤ 10 is an error.
- Tests assert contracts, never copy / px / hex / ruled numbers / page lists; no word-police, no dial pins.
- Playwright/probe browsers muted, every run bounded; desktop sizes only; never a perf verdict from a Vite dev build.
- Own dev stack only in your worktree (`npm run dev`, then `npm run dev:down`).
- Show rendered pages to Eric before the PR; ask before adding visible UI the spec doesn't have; Eric's words are the copy (this story's filler is allowed by ruling 7 and is Eric's to replace).
- Numbers (amendment, cycle, version) taken after `git fetch` at PR time; both trackers one-line stamps; amendments append-only. American spelling.

### References

- `_bmad-output/planning-artifacts/epics.md` § Story 13.7
- `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` amendments 11, 20, 23 (b), 25, 26, 46, 49, **51**
- `design-artifacts/_progress/00-design-log.md` § Agent defaults pending Eric (rows 22, 23, 24, 32, 33, 34, 36)
- `_bmad-output/implementation-artifacts/spec-13-4-the-site-shell.md` (frame, swap, menu), `spec-13-5-the-play-flow.md`, `spec-13-6-settings.md`
- `_bmad-output/implementation-artifacts/deferred-work.md` "SITE WORDS STILL DRAFT", "SITE LEFTOVERS" (~3979-3987), "ARMOR AND POWER APPLY TO ALL DAMAGE" (~3922, Eric's, not this story)
- markdown-it 15.0.3, markdown-it-anchor 10.1.0, markdown-it-container 4.0.0, front-matter 4.0.2 (npm, 2026-12-11)

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5); T4 (km call sites) by an Opus subagent, audited.

### Debug Log References

- markdown-it 15 ships its own types; `@types/markdown-it` conflicted (TS2749, plugin signatures) and was uninstalled (amendment 52 (f)).
- At 1366 the tier columns are ~64 px: units moved into row labels; Playwright check of every guide page found 0 clipped cells, 0 horizontal overflow, nothing under 14 px.

### Completion Notes List

- 2026-12-11 create-story: comprehensive context built; Eric's structure and content rulings taken (amendment 51). Status ready-for-dev.
- 2026-12-11 dev-story (cycle 271, 0.20.29, PV 124 unchanged): all of T1–T10.
  - Content pipeline: `client/content/**.md` → `client/src/content/` (manifest, renderer, placeholders, frames, served map, generated shells); `sitePages()` from the manifest drives canonicals, sitemap, ads allowlist, dev 404 and Vite inputs.
  - Guide: eight pages, side menu with the open page's `##` rows, breadcrumb, entries side by side with game tier tables (damage as % of 1000 hp), upgrades boxes, ship stat block shared with the picker (`site/picker/statBlock.ts`); "Ships" a label button in the top-bar menu.
  - News reader (list · post · ad), `/news/` canonical to the newest post, Front updates from the same files; drafts never built.
  - About / Contact / Privacy (verbatim) / Terms in the plain frame; ad column 160 × 600 everywhere; design docs' `size-ad` lines updated.
  - km everywhere a player reads (`util/kmText.ts`); hm internal only.
  - Redirects `/how-to-play/`, `/guide/how-to-play/` → `/guide/` (Render routes both envs, nginx, Vite).
  - Removed: old How to Play / Privacy copy and markup, `ui/page(Markup).ts`, `siteCopy` HOWTO_*, `CLIENT_CONFIG.page`.
  - Tests: new `content.test.ts` (fixtures), `kmText.test.ts`, `pageSource.ts` helper; site tests read the site table; copy-pinning How to Play / Privacy tests deleted (copy is Eric's Markdown now).
  - Shown to Eric before the PR: https://claude.ai/artifact/WP5WQupVrGedQQafznCf3H (agent defaults flagged there: units in labels, 760 text measure, burn flat; Privacy/AdSense gaps in deferred-work).

### File List

- `client/content/**` (new: 8 guide pages, 4 plain pages, 1 draft post)
- `VERSION` (modified)
- `_bmad-output/gds-workflow-status.yaml` (modified)
- `_bmad-output/implementation-artifacts/13-7-the-content-pages.md` (modified)
- `_bmad-output/implementation-artifacts/deferred-work.md` (modified)
- `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` (modified)
- `_bmad-output/implementation-artifacts/spec-13-7-the-content-pages.md` (new)
- `_bmad-output/implementation-artifacts/sprint-status.yaml` (modified)
- `client/Dockerfile` (modified)
- `client/how-to-play/index.html` (deleted)
- `client/package.json` (modified)
- `client/privacy/index.html` (deleted)
- `client/src/__tests__/ads.test.ts` (modified)
- `client/src/__tests__/analytics.test.ts` (modified)
- `client/src/__tests__/boonCopy.test.ts` (modified)
- `client/src/__tests__/cardStatRows.test.ts` (modified)
- `client/src/__tests__/catalogUnderIndexCards.test.ts` (modified)
- `client/src/__tests__/content.test.ts` (new)
- `client/src/__tests__/crawlableNode.test.ts` (modified)
- `client/src/__tests__/devNotFound.test.ts` (modified)
- `client/src/__tests__/hmText.test.ts` (deleted)
- `client/src/__tests__/howToPlay.test.ts` (deleted)
- `client/src/__tests__/kmText.test.ts` (new)
- `client/src/__tests__/page.test.ts` (deleted)
- `client/src/__tests__/pageSource.ts` (new)
- `client/src/__tests__/privacyPolicy.test.ts` (deleted)
- `client/src/__tests__/seo.test.ts` (modified)
- `client/src/__tests__/siteFrameBehavior.test.ts` (modified)
- `client/src/__tests__/siteLobby.test.ts` (modified)
- `client/src/__tests__/siteMain.test.ts` (modified)
- `client/src/__tests__/sitePlayFlow.test.ts` (modified)
- `client/src/__tests__/sitePlayMatchFoundCue.test.ts` (modified)
- `client/src/__tests__/sitePlayQueueStates.test.ts` (modified)
- `client/src/__tests__/siteSettingsGear.test.ts` (modified)
- `client/src/__tests__/siteSetupButton.test.ts` (modified)
- `client/src/__tests__/siteShell.test.ts` (modified)
- `client/src/__tests__/siteSwap.test.ts` (modified)
- `client/src/__tests__/tokens.test.ts` (modified)
- `client/src/ads/adsHead.ts` (modified)
- `client/src/config.ts` (modified)
- `client/src/content/manifest.ts` (new)
- `client/src/content/pages.ts` (new)
- `client/src/content/placeholders.ts` (new)
- `client/src/content/render.ts` (new)
- `client/src/content/served.ts` (new)
- `client/src/content/shells.ts` (new)
- `client/src/how-to-play/copy.ts` (deleted)
- `client/src/how-to-play/pageMarkup.ts` (deleted)
- `client/src/how-to-play/weaponTables.ts` (modified)
- `client/src/privacy/pageMarkup.ts` (deleted)
- `client/src/privacy/policyCopy.ts` (deleted)
- `client/src/render/console/flyout.ts` (modified)
- `client/src/render/console/readouts.ts` (modified)
- `client/src/render/radarDisplay.ts` (modified)
- `client/src/seo/site.ts` (modified)
- `client/src/site/copy.ts` (modified)
- `client/src/site/document.ts` (modified)
- `client/src/site/frame.ts` (modified)
- `client/src/site/links.ts` (modified)
- `client/src/site/main.ts` (modified)
- `client/src/site/menu.ts` (modified)
- `client/src/site/pages.ts` (modified)
- `client/src/site/picker/statBlock.ts` (new)
- `client/src/site/picker/styles.ts` (modified)
- `client/src/site/picker/view.ts` (modified)
- `client/src/site/styles.ts` (modified)
- `client/src/site/tokens.ts` (modified)
- `client/src/ui/boonCopy.ts` (modified)
- `client/src/ui/page.ts` (deleted)
- `client/src/ui/pageMarkup.ts` (deleted)
- `client/src/ui/siteCopy.ts` (modified)
- `client/src/util/hmText.ts` (deleted)
- `client/src/util/kmText.ts` (new)
- `client/vite.config.ts` (modified)
- `design-artifacts/C-UX-Scenarios/00-plain-pages/plain-pages.md` (modified)
- `design-artifacts/D-Design-System/components/layout/ad-gutter.md` (modified)
- `design-artifacts/D-Design-System/tokens.md` (modified)
- `eslint.config.js` (modified)
- `package-lock.json` (modified)
- `package.json` (modified)
- `render.new.yaml` (modified)

## Change Log

- 2026-12-11 — story created (gds-create-story), epic-13 amendment 51.
- 2026-12-11 — built (gds-dev-story), cycle 271, 0.20.29, epic-13 amendment 52; status review.
- 2026-12-11 — Ships became a page at /guide/ships/ that folds the ships in the side menu (Eric, amendment 53); `client/content/guide/ships.md` new.
- 2026-12-11 — Contact prints the Discord and Reddit links from the build settings via `{{link …}}` (Eric's question, amendment 54).
