---
baseline_commit: cb3135d2
---
# Story 13.4: The Site Shell

Status: ready-for-dev

<!-- Created 2026-12-09 by gds-create-story. Source: epics.md Story 13.4 (ACs of 2026-12-07), design delivery DD-001 and test scenario TS-001, epic-13 amendments 3, 11, 12, 19 and 20. Eric's rulings taken at this create-story are amendment 20; the rest of this file is the agent's plan and is NOT Eric's approval (amendment 12 (d)). -->

## Story

As a visitor,
I want every page on one frame, served fast from a static site,
So that hullcracker.io reads as one website and never downloads the game to read a page.

## Eric's rulings for this story (epic-13 amendment 20, 2026-12-09, AskUserQuestion at create-story)

1. **Unbuilt links: all drawn, unbuilt ones go to 404.** The top bar draws Home · Guide (with its dropdown: the ten topics, Ships → the four ships) · News, and the footer draws About · Contact · Privacy · Terms, all at their final size and place now. A link to a page 13.7 has not built yet (`/guide`, `/guide/<topic>`, `/guide/ships/<ship>`, `/news`, `/about`, `/contact`, `/terms`) is clickable and lands on the 404 page until 13.7 builds it. (He picked this over "show only what exists" and "dimmed until built".)
2. **Person icon: shown, does nothing.** The amber `faUser` sits in its fixed 44 × 44 slot; a click does nothing until sign-in exists (Epic 14). Closes the AC's `[unruled — Eric]`.
3. **Setup button: same as PLAY until 13.5.** It shows the saved callsign over the saved ship's name; a click goes to today's game client (where ship select lives), exactly like PLAY.
4. **Front keeps Front A's see-through bars** (design log row 37 / N1 — the agent default is overruled for Front only): on `/` the top bar is a black fade, 88% at the top → 0%, over the capture, and the footer is black 65%. Every other page keeps the solid `color-bar` with its `color-line-1` hairline.
5. **The other DD-001 agent defaults are confirmed as written** (design log rows 4, 6, 7, 8, 31, 35, 38–47, 50, 56, 57, 58, 60, 61). Notably: the Guide dropdown opens on hover / keyboard focus and a click on "Guide" goes to `/guide` (#4); the 404 page sends a real HTTP 404 status and `noindex` (#31) and links to Home and the Guide (#35); the game page is `noindex` (#7) with no site top bar during a match (#8); the token folds in `tokens.md` stand (#38–47, #50, #56).

## Acceptance Criteria

From `epics.md` Story 13.4 (2026-12-07), with amendment 20 folded in. AC 9's "Production is frozen" note in `epics.md` is stale: amendment 19 ended the freeze on 2026-12-09, and production runs the three services from `render.new.yaml`.

1. **The Portal serves every URL whole.** The Portal is the Render Static Site (`hullcracker-portal` / `hullcracker-dev-portal` in `render.new.yaml`). Every URL answers with its whole page on one frame, written into the served HTML at build time (one version of every page — amendment 3: the served HTML is the page, JavaScript only adds).
2. **The frame.** The top bar (wordmark → `/`; Home · Guide with its dropdown · News; the setup button 240 × 52; the play slot 300 × 52; the server icon, the person icon and the gear, each 44 × 44, divided by 28-tall `rule-separator` lines) and the footer (About · Contact · Privacy · Terms) are on every page but the game. The current section / page is lit (`color-ink` + `aria-current="page"`). Nothing in the bar or footer resizes or moves when its state, text or data changes (a 14-letter callsign and "HMS Warspite" fit the setup button).
3. **Front (`/`) is Layout A:** one screen with no scroll at 1366 × 768 — the H1 headline, the lead line, the live row ("{n} online", "— online" when it can't be fetched; "How to play →") — over the real game capture (`design-artifacts/A-Product-Brief/visual-references/hero-capture-2026-12-04.jpg`, sized and compressed for the load budget) darkened by `gradient-capture`; Front A's see-through bars (ruling 4); no Latest News section; no display ad.
4. **The plain frame and 404.** The plain frame (a 720 text column, an 80 gap, the reserved 300 ad column — empty — centered, `page-margin` top padding, the page's only H1 at `title-page`) and the 404 page (plain frame, working top bar, real 404 status, `noindex`, links to Home and the Guide) are built. Today's How to Play and Privacy move onto the plain frame with their text as it is (the Guide replaces How to Play in 13.7). Reading pages sit on a solid ground (`color-page`).
5. **Unbuilt links lead to the 404 page** (ruling 1); none of them is in `sitemap.xml`.
6. **Live data from the Meta API.** The live count and the server tooltip read the Meta API (`/liveness`, across every server). The tooltip has one row per game server: name · status (Online / Maintenance / Down) · your ping ("—" when it can't be measured).
7. **In-site links swap the page under the top bar** (`game-architecture.md` § "The site as designed" 1): the bar's module is never torn down (13.5's queue rides on this); every URL still answers whole; with scripting off a link is an ordinary link; Back / Forward work.
8. **The game stays playable at every merge.** Until 13.5, PLAY and the setup button go to today's game client on its own URL with today's home menu, queue, lobby and ship select unchanged; the person icon does nothing (ruling 2); the gear opens nothing on site pages until 13.6 (today's settings stay reachable inside the game client).
9. **The client is split.** No site page's module graph reaches `pixi.js`, Colyseus or the game; the game client is a versioned build (by commit) on the Portal; the previous production build stays published beside the current one; the AdSense loader and consent stay on the Portal's origin; GA4 unchanged.
10. **`robots.txt`, `sitemap.xml`, `ads.txt` are served by the Portal; the dev Portal sends `noindex`.**
11. **Look and checks.** Colors, type, spacing and radii come from `tokens.md`; no text under 14 px; flex / grid flow, never `position:absolute`; checked at 1366 × 768, 1920 × 1080 and ~1366 × 480 in Chromium and Firefox; structural tests only.

## Tasks / Subtasks

- [ ] **T1 — Site / game split and the Vite build** (AC 1, 9)
  - [ ] Split `client/src` into site modules (`client/src/site/…`: frame, pages, top bar, swap, live data) and the game (everything `main.ts` reaches today). Site entries import nothing from `render/`, `stage/`, `app/`, `net/connection*`, `colyseus.js` or `pixi.js`.
  - [ ] ESLint `@typescript-eslint/no-restricted-imports` block for `client/src/site/**` and the page builders it reaches (same style as the bots / meta blocks in `eslint.config.js`): forbid `pixi.js`, `colyseus.js`, `@colyseus/*` and the game folders. `how-to-play/pageMarkup.ts` reaches `render/equipmentIcons.ts` (type-only pixi import at :80): move the icon data it needs out of `render/` so the rule holds without `allowTypeImports`.
  - [ ] A build check (alongside `readabilityCapture.mjs --verify-bundle`, run by `npm run build`) that fails if any site page's emitted chunks import pixi / Colyseus — read the Rollup manifest, don't grep copy.
  - [ ] The game client builds with `base: /game/<commit>/` (commit = `HC_BUILD` || `RENDER_GIT_COMMIT`, the same value `hc-build-stamp` writes to `build.txt`).
- [ ] **T2 — Tokens and the frame** (AC 2, 11)
  - [ ] Site tokens from `tokens.md` as CSS custom properties in one served `<style>` (build-time, like `themeCss()` today). These are separate from the game's `client/src/config.ts` `COLORS` / DESIGN.md tokens (amendment 11 (f)). Extend `tokens.test.ts`'s color-literal scan to the site folder.
  - [ ] Frame markup builder (Node-safe, used by `seo/crawlable.ts`): `<header>` + `<nav aria-label="Main">`, the page region, `<footer>` + `<nav aria-label="Site">`. Font Awesome glyphs (`faServer`, `faUser`, `faGear`, `faChevronDown` if wanted) inline at build time via `seo/socialIcons.ts` `faIconSvg`.
  - [ ] The Guide dropdown: the ten topics and the Ships sub-list from `1.1-front.md` § Guide dropdown; it floats over the page, never pushes; hover / focus opens, a click on Guide goes to `/guide`, Esc / pointer-leave / pick closes; `aria-expanded`, `role="menu"`, arrow keys, Right opens Ships, Left closes.
  - [ ] The setup button reads today's saved callsign and class (the same storage today's home uses — find it, don't duplicate it) and draws the hull silhouette (56 × 16, `color-phosphor`) from existing hull art data without loading the game's renderer. No saved setup → today's defaults.
- [ ] **T3 — Pages** (AC 3, 4, 5, 10)
  - [ ] Front: hero over the capture. Make a resized, compressed copy of the capture under `client/` (e.g. WebP/AVIF + JPEG fallback, sized for 1920 wide) and record the byte size in the spec. Headline is the H1 "Naval battle royale in your browser." (approved, 13.1); the meta description stays as ruled in amendment 2. Draft words (lead second half, `<title>`, "How to play →", 404 text) are drafts until Eric settles them at build (design log 2026-12-07) — ask him with the rendered page, not abstractly.
  - [ ] "How to play →" points at today's `/how-to-play/` (a built page) until 13.7.
  - [ ] Plain frame: How to Play and Privacy (`how-to-play/pageMarkup.ts`, `privacy/pageMarkup.ts`) re-hosted in the 720 column with their text unchanged; restyle onto the site tokens only as far as the frame requires (body `text-lg`/1.65, H1 `title-page`). Their old "BACK TO PORT" nav and ESC → home binding retire (the top bar replaces them).
  - [ ] 404 page: `404.html` in the plain frame, `noindex`, links to Home and the Guide. Unbuilt links (ruling 1) reach it.
  - [ ] `sitemap.xml` lists only built pages; `robots.txt` and `ads.txt` keep coming from the build (`hc-crawlable`, `hc-adsense`).
  - [ ] Game page (interim, until 13.5 settles its URL): today's game `index.html` moves to `/play/` and loads the current `/game/<commit>/` build; `noindex`; no site frame. Resume after reload still works there; check every place that assumes the game lives at `/` (`returnToPort.ts` reload target, `tryResumeMatch`, the `#key=` dev-key adoption, `stackSmoke.mjs` `enterSolo`, `playCheck.mjs`, `metaUrlRule`, the `hc-static-page-dev-url` redirects). Return to Port goes to `/` until 13.5 builds the remembered page.
- [ ] **T4 — Page swap** (AC 7)
  - [ ] A same-origin in-site `<a>` click (no modifier keys, no `target`, not a download, not `/play/`) fetches the URL's served HTML, swaps the page region, `<title>`, meta description, canonical and `robots` meta, lit menu / footer item, pushes history, scrolls to top and moves focus to the new H1; `popstate` does the same. A failed fetch or a non-HTML answer falls back to a real navigation. A 404 answer swaps in the 404 page (it is still a page).
  - [ ] Page-specific scripts (Front's live count) start and stop on swap; no listener or timer survives its page.
- [ ] **T5 — Live data** (AC 6)
  - [ ] Front's "{n} online" reads `playersOnline` from `GET /liveness` (reuse `net/liveness.ts`'s `parseLiveness` / poll after checking it is site-safe — it must not pull Colyseus). "— online" until a count arrives and whenever a poll fails. Number in `color-phosphor` 600, Geist Mono tabular; nothing changes width.
  - [ ] Server tooltip: today `/liveness` has no per-server list (`shared/src/types.ts:77`). Add one: each announced game server's display name and status (Online while announced and fresh; Down when stale; Maintenance is never sent until a drain story exists). Nothing ops-related (load, tick time, capacity) goes public (amendment 14 (a)). Ping: browser round-trip to that server's public `/health` if the server's public address is in the list and CORS allows the Portal origin; otherwise "—". This changes a Meta API payload in `shared/` → bump `PROTOCOL_VERSION` per the CLAUDE.md rule and say so in the spec.
  - [ ] The site does not count itself as a "home viewer" (`?c=` presence) unless that number is what Eric expects "online" to mean — check `foldLiveness` (`meta/src/liveness.ts:93-106`) and keep today's meaning of PLAYERS ONLINE.
- [ ] **T6 — Ads, consent, analytics** (AC 9)
  - [ ] AdSense loader and consent defaults stay on the game page (`/play/`) exactly as today (`ads/adsHead.ts` `isGameIndexPath` must follow the move). `ads.txt` keeps being emitted.
  - [ ] GA4 unchanged: today `/` boots GA4 through `main.ts`. Front moves off the game, so boot the same analytics (consent defaults + gtag, `analytics/index.ts`) on site pages too — a site-safe import — so `/` keeps its page_view; a swap sends a page_view for the new URL.
- [ ] **T7 — Render, Compose, versioned builds** (AC 1, 9, 10)
  - [ ] `render.new.yaml` Portal services (prod + dev): 404 handling (Render static sites serve a root `404.html` for unknown paths — verify in Render's docs at build time and record the answer in the spec); keep the dev `X-Robots-Tag: noindex` header; add `noindex` headers for `/play/*` and `/game/*` on both. No keys in the file (amendment 19 (e)).
  - [ ] Previous production build beside the current one: at build, fetch the live Portal's `/game/builds.json` (current + previous commit) and copy the previous build's files into `dist/game/<prev>/`, then write the new manifest. First build with no manifest: only the current one. A failed fetch fails the build loudly (halt rule) — do not silently drop the previous build. Write down in the spec how long a build is kept (current + one previous).
  - [ ] `client/Dockerfile` nginx: `error_page 404 /404.html` with the real 404 status; same paths as Render. `compose.test.yml` and `stackSmoke.mjs` follow the move to `/play/`.
- [ ] **T8 — Tests, checks, records** (AC 11)
  - [ ] Structural tests only (CLAUDE.md, memory): every served page has one H1, the header / Main nav / footer / Site nav landmarks, the same top-bar markup; the 404 is `noindex`; the sitemap holds only built pages; no site entry's module graph reaches pixi / Colyseus. No test pins copy, a token value or a ruled number.
  - [ ] Visual check on a production build (`npm run stack:test`) at 1366 × 768, 1920 × 1080, 1366 × 480, Chromium and Firefox, muted, bounded runs: no scroll on Front at 1366 × 768; reading pages scroll under the fixed bar; nothing overlaps or resizes; a running solo match still starts from `/play/`. Screenshots into the spec for Eric.
  - [ ] `stackSmoke.mjs` first-try on the test stack; `npm run check` once at the end.
  - [ ] Records at PR: `spec-13-4-the-site-shell.md`, epic-13 amendments for any ruling taken during the run, one-line tracker stamps, `VERSION` + root `package.json` +1 patch (0.20.18 if nothing else lands first — fetch origin before numbering), `deferred-work.md` for open threads.

## Dev Notes

### Current state (read 2026-12-09; paths relative to the repo root)

- **Build:** one Vite config `client/vite.config.ts`. Inputs (:271-277): `index.html` (the game, `#app` + `/src/main.ts`), `privacy/index.html`, `how-to-play/index.html`. Plugins (:280-313): `hc-static-page-dev-url` (301 `/privacy`→`/privacy/`, `STATIC_PAGE_PATHS` :41), `hc-adsense` (:87-105, game index only; emits `ads.txt` only if the head injection succeeded), `hc-crawlable` (:126-151, runs `seo/crawlable.ts` via `ssrLoadModule` in dev / `runnerImport` in build; emits `robots.txt`, `sitemap.xml`), `hc-build-stamp` (:161-169, `build.txt`). The build throws without an absolute `VITE_META_URL` (:183-187). `__APP_VERSION__` from the root `package.json`.
- **SEO modules** (`client/src/seo/`, all Node-safe at module scope — keep it so; guarded by `crawlableNode.test.ts`, `@vitest-environment node`): `site.ts` (`SITE_ORIGIN`, `SITE_PAGES`), `crawlable.ts` (`prerenderFor`, `pageStyleFor`, `injectBody`), `head.ts` (canonical, OG, Twitter), `homeMarkup.ts` (today's home prerender), `prerenderStyle.ts`, `robots.ts`, `socialIcons.ts` (`faIconSvg`). No JSON-LD exists today; none is required here.
- **The game on `/`:** `client/src/main.ts` (6,550 lines) `main()` (:6440-6546): dev key, theme, analytics boot, portal adapter, `createStage()` (Pixi) into `#app`, Audio, `servedHome`, `SettingsOverlay`, `tryResumeMatch`, `enterPort` (:5890) → ambient scene + `ui/home.ts` (1,147 lines: callsign, class chip, SOLO, SOLO VS AI, CREATE | JOIN, queue modal, lobby, server icon, liveness bars). The home is DOM over the Pixi canvas. Today's 13.5-era retirements (ambient scene, home, queue modal, lobby modal, ship select) are **not** this story — they keep working at `/play/`.
- **Server icon** `client/src/ui/serverStatus.ts` fetches nothing; one `GAME SERVER` row (ONLINE / OFFLINE / CHECKING…) fed by `probeServer()` → Meta `/health` (no-cors). Liveness: `net/liveness.ts` polls `GET /liveness` every 10 s (4 s timeout), strict `parseLiveness`. Meta route `meta/src/liveness.ts:257`, open, `no-store`, 503 `{error}` on failure; shape `Liveness` in `shared/src/types.ts:77` (`playersOnline`, `liveGames`, `queue`, `modes`, `serverNow`) — no per-server list.
- **Ads / consent / GA4:** AdSense head (`ads/adsHead.ts` `injectAdsHead` :171, `isGameIndexPath` :150 matches `/client/index.html`), runtime `ads/adsense.ts`; consent `analytics/consent.ts`; GA4 `analytics/ga.ts` booted only from `main.ts`. Env: `VITE_ADSENSE_CLIENT`, `VITE_ADSENSE_SLOT_RESULTS`, `VITE_GA_MEASUREMENT_ID`, `VITE_DISCORD_INVITE`, `VITE_SUBREDDIT`.
- **Fonts:** Geist / Geist Mono from Google Fonts (preload + `<noscript>`) in all three HTML files. **No app CSS files** — styles are injected strings from `ui/theme.ts`.
- **Render:** `render.new.yaml` prod Portal (:6-33) — `runtime: static`, `staticPublishPath: ./client/dist`, no routes / headers; dev Portal (:109-132) — `X-Robots-Tag: noindex` on `/*`. `render.yaml` describes nothing live (amendment 19 (f)); do not edit it.
- **Local:** `compose.yml` Portal = Vite dev on :5173; `compose.test.yml` Portal = built nginx image on :5183 (`client/Dockerfile`, `try_files $uri $uri/ =404`). `scripts/stackSmoke.mjs` step (e) checks `/build.txt` and plays Solo via `enterSolo` (:311-320) from `/`. `client/scripts/playCheck.mjs` still boots the pre-13.3 model (game server serving `client/dist`) — fix it only as far as T8 needs; 13.5 owns its full Chromium + Firefox run.
- **Versions:** `VERSION` / root `package.json` 0.20.17; `PROTOCOL_VERSION` 118 (`shared/src/index.ts:1198`).

### Design sources (read before any visual decision)

- DD-001 `design-artifacts/E-Development/deliveries/DD-001-site-shell.yaml`; TS-001 `design-artifacts/E-Development/test-scenarios/TS-001-site-shell.yaml` (the acceptance walk).
- Specs: `C-UX-Scenarios/01-rorys-first-match/1.1-front/1.1-front.md` (top bar, Guide dropdown, hero, footer), `C-UX-Scenarios/00-plain-pages/plain-pages.md` (frame, 404), `C-UX-Scenarios/01-rorys-first-match/1.2-game-page/1.2-game-page.md` (way in / out).
- Picked mocks (the sketch; open them): `1.1-front/prototypes/front-options.html` (A), `play-button-options.html`, `account-options.html` (set B), `setup-button-options.html` (B), `server-status-options.html`; `00-plain-pages/prototypes/plain-page-options.html` (A).
- Tokens and components: `D-Design-System/tokens.md`; `components/navigation/{top-bar,main-menu,links}.md`, `components/layout/{footer,ad-gutter,anchored-panel}.md`, `components/interactive/{setup-button,play-slot,icon-button}.md`, `components/feedback/{server-status,states}.md`, `components/content/headings-and-text.md`.
- In-match game UI stays on DESIGN.md; nothing in the game client is restyled here.

### Architecture guardrails

- Three services (amendment 12): the Portal is static files only — no server code, no Node at request time. Live data comes from the Meta API; the game server is never called by site pages except the optional ping to its public `/health`.
- One version of every page (amendment 3): no client-side rendering of page content; JS adds the live count, the dropdown behavior, the swap and the tooltip only.
- Fixed sizes (Eric 2026-12-06): reserve every box; live text in tabular Mono; the tooltip and dropdown float (they may use the anchored-panel's own positioning, but **no `position:absolute` in the page layout** — Eric: "absolute positioning is the devil"; prefer `position: fixed` for the bar and popover / grid for floats, and justify any exception in the spec).
- No text under 14 px; desktop sizes only (1366 × 768, 1920 × 1080, ~1366 × 480); no phone renders.
- No new visible copy without Eric's words: the drafts in the specs stay drafts; show him the rendered page and let him settle them.
- No game logic changes; `shared/src` stays pure; the Meta API change is a payload field only.
- Complexity ≤ 10 (lint error); ~500 LOC per file; `main.ts` is already over — don't grow it, move out of it.

### What will bite

- **Swapping pages vs one version of every page:** the swap must take the served HTML, never a JSON or a client template, or two versions of a page exist.
- **Node-safe builders:** everything `seo/crawlable.ts` reaches runs in Node at config time; no `window`/`document` at module scope.
- **Relative asset URLs:** once the game lives under `/game/<commit>/`, any absolute `/assets/…` or audio / texture path in the game breaks. Grep for them.
- **The previous build beside the current one** depends on the live Portal at build time; on the very first deploy of this change the live site has no manifest — handle that once, explicitly.
- **AdSense / consent move with the game page**; `isGameIndexPath` matches a file path suffix, so moving `index.html` silently drops the loader and `ads.txt`. Assert `ads.txt` is still emitted.
- **The dev key** (`#key=` → `adoptDevKey`) must still work when a tester lands on any page of the dev Portal and then presses PLAY.
- **Render 404:** confirm how the Static Site serves `404.html` and its status before relying on it; nginx locally must match.
- Halt on any error; never work around a failing gate.

### Project Context Rules (from `_bmad-output/project-context.md` + CLAUDE.md)

- Eric is the requirement; an agent-written line is not his approval; ask via AskUserQuestion, one real question at a time.
- Branch from `development`; one PR at the end; commit and push continuously; never merge without his order.
- `render.new.yaml` is live config; never the dashboard; no keys or private values in it.
- `npm run check` once at the end; scoped checks per workspace before.
- Tests assert contracts; never a pinned string or ruled number; no word-police, no dial pins.
- Mute every test browser; bound every test run with a timeout; no FPS / perf verdicts on Eric's machine (production build on the test stack only).
- Fresh worktree: `npm install --include=dev && npm run build -w shared` before trusting a gate.
- `npm run dev` / `stack:test` only in your own worktree; take them down after.

### References

- `_bmad-output/planning-artifacts/epics.md` Story 13.4; `_bmad-output/game-architecture.md` § Amendment 2026-12-01 ("Service boundaries", "The site as designed")
- `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` amendments 3, 4, 11, 12, 14, 19, 20
- `design-artifacts/_progress/00-design-log.md` → "Agent defaults pending Eric"; `design-artifacts/E-Development/deliveries/handoff-log.md`
- Previous story: `13-3-three-services.md` and `spec-13-3-three-services.md` (Compose stacks, smokes, Meta API settings)

## Dev Agent Record

### Agent Model Used

### Debug Log References

### Completion Notes List

- 2026-12-09 create-story: DD-001 agent defaults confirmed with Eric; four rulings (unbuilt links → 404, person icon inert, setup button → game client, Front A's see-through bars) — epic-13 amendment 20. Ultimate context engine analysis completed - comprehensive developer guide created.

### File List

## Change Log

- 2026-12-09: story created (gds-create-story), status ready-for-dev.
