# Sprint Change Proposal — 2026-11-30: Epic 13 The Front Door becomes The Website — a real site around the game, the canvas served only when a match is filled

**Status:** DRAFT for Eric's review (gds-correct-course, batch mode; four rulings by AskUserQuestion this session)
**Trigger:** Eric, 2026-11-30: `/gds-correct-course it hit me what needs to happen with the website itself. I've been approaching it all wrong. I have been looking at some "gaming" html5 themes (which are of course geared towards esports or studios more than being a wrapper for a single game) but it got me thinking of colonist.io, which is another game that I play - an implementation of settlers of catan. There's a whole web interface with access to the leaderboard, a how to play section, clean navigation and footer, a page to do a lobby, etc. We dont to load up the game canvas until there's a game ready to play. We can handle most everything else much more cleanly. A nice, clean, CIC-themed website, queue integrated, serves the game when a match has been filled, etc... something that *WILL* be approved for adsense. Yeah, this does mean changing the current homepage a bit, and adding pages, and rethinking things. Heavily. But it needs to be done, and soon. So we need a thorough design pass.`
**Author:** Developer agent with Eric
**Predecessors:** `sprint-change-proposal-2026-11-24.md` (Epic 13 re-cut), `sprint-change-proposal-2026-10-25.md` (The Front Door inserted)

---

## 1. Issue Summary

**Problem statement.** Today hullcracker.io is the game wearing a home screen: the home page boots the whole game (Pixi, the Colyseus SDK, audio, the full sim) and draws a live slice of a match behind its buttons. Every lobby step — ship select, settings, the queue, private lobbies — is an overlay on that game page. Two static pages (How to Play, Privacy) stand apart. Eric: the site should instead be a clean, CIC-themed **website** with its own navigation and footer (the colonist.io model) — home, a lobby/play page with the queue built in, How to Play, News and Updates, a leaderboard, About, Contact, Terms, Privacy — that loads the game canvas only when a match has been filled, and that will pass AdSense publisher review.

**Rulings (Eric, AskUserQuestion, 2026-11-30):**
- (a) **Leaderboard: scaffold now, filled by accounts.** Verbatim: *"We will have scaffolding for it and a plan ready to go. I don't forsee the callsign thing being an issue, as your display callsign can be changed at any time by any player - logged in or not. Certain features (like unlocking extra stuff, participating in the leaderboards, etc) would be reserved for actual accounts."* This epic designs and builds the leaderboard page with no data; Epic 14 fills it. A display callsign stays freely changeable by anyone; leaderboard participation and unlocks are account-only.
- (b) **Background: a still image.** Verbatim: *"Still image of the water and islands. No need for ships, radar, animation or anything."* Site pages never load Pixi.
- (c) **Pages added:** About + Contact, Terms of Service, Patch notes (picked from: About + Contact, Terms, Patch notes, FAQ — FAQ not picked). With Home, Play (lobby/queue), How to Play, Privacy and the Leaderboard scaffold, that is the site.
- (d) Batch review.
- (e) **No Patch notes page — News instead.** Eric, at the review of this draft, verbatim: *"Skip the patch notes page. There will be a Latest News section on the home page, we can add a News and Updates section, use it like... for events and patch notes and shit."* One set of news posts (events, patch notes, anything else): the home's **Latest News** section shows the newest; a **News and Updates** page lists them all. Supersedes (c)'s Patch notes pick.

**Supersedes** epic-13 amendment 1(b) "home look unchanged" (already loosened by amendment 4 to "UI layout only") and amendment 1(d) "no About / Contact page up front"; the 2026-11-24 memory "never propose a visible home change".

**Issue type.** Strategic pivot by the stakeholder. No technical failure; no work lost. 13.1 Crawlable Pages (shipped, 0.20.13) is the foundation this builds on — the served-HTML rule (amendment 3, "one version of every page") is exactly what a multi-page site needs. 13.2 / 13.3 / 13.4 are all `backlog` (no story file, spec or branch).

**Evidence (code survey, 2026-11-30, development @ 5e0ab3c8):**

| Today | Where |
|---|---|
| Three Vite entries: `/` (the game), `/how-to-play/`, `/privacy/`; build-time prerender (`hc-crawlable`), `robots.txt` + `sitemap.xml` from `SITE_PAGES` | `client/vite.config.ts`, `client/src/seo/site.ts` |
| The home creates the Pixi `Application` at boot (`createStage`) BEFORE showing the home, then runs a live `AmbientScene` (real `generateMap`, radar, hulls, fog; map gen measured 333–526 ms) | `client/src/main.ts` `main()`, `render/ambient.ts` |
| `main.ts` (6,545 lines) statically imports the whole game; the home downloads everything | `client/src/main.ts` |
| Queue / lobby networking imports no Pixi; queue → arena is a seat reservation consumed in the same page | `client/src/net/connection.ts`, `net/lobby.ts` |
| Ship select and settings are DOM overlays, no Pixi | `ui/classSelect.ts`, `ui/settings.ts` |
| Return to port ends in `location.reload()`; the interstitial fires at return to port | `app/returnToPort.ts`, `main.ts` |
| AdSense loader + consent defaults injected on `/` only; How to Play / Privacy load no ads, no analytics | `ads/adsHead.ts` |
| No persistent store (`NullWriter`); `/liveness` has live counts only | `server/src/game/accountWriter.ts`, `liveness.ts` |

## 2. Impact Analysis

### Checklist record

| Item | Status | Note |
|---|---|---|
| 1.1 Trigger | [x] | No story; Eric's direction 2026-11-30 (colonist.io model) |
| 1.2 Problem | [x] | Strategic pivot: the site becomes a website around the game |
| 1.3 Evidence | [x] | Code survey above |
| 2.1 Current epic | [!] | Epic 13 cannot finish as written: 13.2 / 13.3 redesign overlays on a page that is going away |
| 2.2 Epic changes | [!] | Epic 13 re-cut and renamed (§4.1–4.2) |
| 2.3 Future epics | [!] | Epic 14 gains the leaderboard story; five stories gain a one-line "build on the site" note (§4.3) |
| 2.4 New / obsolete epics | [x] | No new epic; none obsolete |
| 2.5 Order | [x] | Epic 13 stays next, before Epic 14 ("soon") |
| 3.1 GDD / PRD | [!] | E13 + E14 rows (§4.4) |
| 3.2 Architecture | [!] | Short addendum: the site / game split (§4.5) |
| 3.3 UX | [!] | DESIGN.md / EXPERIENCE.md rewritten by Story 13.2's sitting, not by this proposal (§4.6) |
| 3.4 Other | [!] | `render.yaml` none; trackers (§4.7–4.9) |
| 4.1 Direct adjustment | Viable | Re-cut inside Epic 13 — chosen |
| 4.2 Rollback | Not viable | 13.1 is the foundation, nothing to undo |
| 4.3 MVP review | Not needed | Scope grows, goal unchanged (approved publisher site + live game) |

### Epic impact

| Epic | Impact |
|---|---|
| **Epic 13 The Front Door → The Website** | Re-cut. 13.1 stays done. Old 13.2 Ship Select and 13.3 Settings **cancelled — folded** into the site design sitting and the Play / Settings page stories. Old 13.4 Publisher Approval moves to the end as **13.7**. Five new stories: **13.2 The Site, Designed**, **13.3 The Site Shell**, **13.4 The Play Page**, **13.5 The Settings Page**, **13.6 The Content Pages**. |
| **Epic 14 The Account** | Gains **Story 14.13 The Leaderboard** (fills 13.6's scaffold; built after 14.7). 14.2 / 14.3 / 14.4 / 14.7 / 14.9 each gain a one-line dated note that they build on the site as built in Epic 13 (sign-in and account chip in the site header; the Ship screen = the Play page's ship select; settings = the Settings page; match history = a site page). Text otherwise whole. |
| Closed epics | None. |

### Story impact

| Old | New | Change |
|---|---|---|
| 13.1 Crawlable Pages | 13.1 | done, unchanged |
| 13.2 Ship Select, Redesigned | — | **cancelled — folded** into 13.2 (design) + 13.4 (build) |
| 13.3 Settings, Redesigned | — | **cancelled — folded** into 13.2 (design) + 13.5 (build) |
| — | **13.2 The Site, Designed** | new — the design sitting, no code |
| — | **13.3 The Site Shell** | new — shared page frame, nav, footer, still background; How to Play + Privacy onto it |
| — | **13.4 The Play Page** | new — home becomes a site page; lobby/queue page; the game loaded only on the seat |
| — | **13.5 The Settings Page** | new — settings as a site page; the in-match ESC overlay is the same component |
| — | **13.6 The Content Pages** | new — News and Updates (+ the home's Latest News), About, Contact, Terms, Leaderboard scaffold |
| 13.4 Publisher Approval | **13.7 Publisher Approval** | renumbered; "About/Contact only if named" dropped (built in 13.6); given the whole site on production |
| — | **14.13 The Leaderboard** | new — accounts-only participation, data from the match tables |

### Technical impact

- **Client: the big one.** `main.ts` is split so site pages never download the game: the game (Pixi, sim, render, audio, HUD) becomes a dynamically imported module loaded on the Play page when the seat arrives. The queue / lobby networking already imports no Pixi, so the seat handoff stays in one page (no navigation between seat and arena). The `AmbientScene` and its map generation retire from the front door. Resume-on-reload (`tryResumeMatch`) and return to port (`location.reload()`) land on the Play page.
- **Server:** no route changes beyond `express.static` serving more built pages (already how `/how-to-play/` and `/privacy/` work). `SITE_PAGES` grows, so `sitemap.xml` grows. No `render.yaml` change. Staging noindex / gate untouched.
- **Wire:** none. `PROTOCOL_VERSION` unchanged in every story of this epic.
- **Ads / analytics:** the AdSense loader stays at least on `/`; whether display units go on site pages is Eric's call at the sitting (13.2). The return-to-port interstitial is unchanged. The GA4 funnel (`home`, `mode_pick`, `match_start`, `requeue`) is re-pointed to the pages that now carry those moments.
- **Build cycles:** 13.3–13.6 are build cycles (0.20.X +1 each); 13.2 and this proposal are docs only.

## 3. Recommended Approach

**Direct Adjustment** — re-cut Epic 13 in place, design first. Effort: High (the largest client restructuring since the Pixi 8 move: the `main.ts` split and the new page set), but low wire risk (no PV change, no server game code). Risk: Medium — concentrated in 13.4 (the seat handoff and the lazy-loaded game); mitigated by the existing socket smokes plus `playCheck.mjs`, which must pass with the game loaded lazily.

**Why this order** (design → shell → play → settings → content → approval):
1. Nothing is built before Eric picks the look (the "no PR on an unjudged candidate" rule).
2. The shell is the frame every later page sits in.
3. The Play page is the riskiest change and the one that takes the canvas off the home, so it goes first after the frame.
4. Settings must exist outside the game before the home stops being the game page — 13.4 keeps today's settings overlay working on the Play page until 13.5 replaces it.
5. Content pages are low-risk and can be written while the review of 13.4 runs.
6. Approval goes last, once the whole site is live (resubmit timing stays Eric's).

**Rejected:** a new Epic 15 (Epic 13's remaining stories would all be cancelled anyway, and its goal — an approved publisher site — is unchanged); keeping the home as the game page with site pages beside it (contradicts "don't load the canvas until there's a game").

## 4. Detailed Change Proposals

### 4.1 `epics.md` — Epic List entry (line ~670)

OLD header: `### Epic 13: The Front Door *(…)*`
NEW header: `### Epic 13: The Website *(renamed 2026-11-30 from The Front Door — `sprint-change-proposal-2026-11-30.md`; …existing history kept…)*`

OLD body (from "*(Re-cut 2026-11-24 …)*" to the end of Standing constraints) → NEW:
> H5 Games Ads is approved; the AdSense site review says Google cannot crawl the site and finds no content (…unchanged…). *(Re-cut 2026-11-30 — `sprint-change-proposal-2026-11-30.md`; Eric: "A nice, clean, CIC-themed website, queue integrated, serves the game when a match has been filled.")* Every page carries its real text in the HTML at build time (13.1, shipped). The site becomes a website around the game on the colonist.io model: one page frame with navigation and footer over a still image of water and islands; Home (with a Latest News section), Play (ship select, modes and the queue built in), How to Play, News and Updates (events and patch notes), Leaderboard (scaffold, filled by Epic 14), About, Contact, Terms, Privacy and Settings; the game canvas loads only when a match has been filled; and the site is carried through publisher approval to the first live interstitial on production.
> **Standing constraints:** DESIGN.md is the design source of truth and the site's look is Eric's pick at 13.2 (agent-rendered candidates); site pages never load Pixi or the game; one version of every page (served HTML is the page, JS only adds); desktop sizes only; no `position:absolute` layout; NFR2's load budget untouched or improved; staging's noindex / gate untouched; no visible copy without Eric's words; `PROTOCOL_VERSION` unchanged.

### 4.2 `epics.md` — Epic 13 body

Heading → `## Epic 13: The Website *(renamed 2026-11-30 from The Front Door — `sprint-change-proposal-2026-11-30.md`; …existing history kept…)*`

Intro paragraph: replace "This epic makes every page crawlable … carries the site through approval. *(Re-cut 2026-11-24 …)*" with:
> This epic made every page crawlable (13.1), and now turns the site into a website around the game: the design sitting, the page frame, the Play page that loads the game only on the seat, the Settings page, the content pages, and approval. *(Re-cut 2026-11-30 — `sprint-change-proposal-2026-11-30.md`: ship select and settings fold into the site; About / Contact / Terms / Patch notes / Leaderboard scaffold added; epic-13 amendment 9.)*

Standing-constraints sentence: as §4.1.

**Old 13.2 / 13.3** — headings become `### ~~Story 13.2: Ship Select, Redesigned~~ — CANCELLED 2026-11-30 (folded)` and `### ~~Story 13.3: Settings, Redesigned~~ — CANCELLED 2026-11-30 (folded)`, each with *"Folded into 13.2 The Site, Designed and 13.4 The Play Page / 13.5 The Settings Page (`sprint-change-proposal-2026-11-30.md`). Text kept below as history."* — and, to keep numbers unique, the new stories are inserted AFTER the struck-through pair with their own headings (the 13.1 precedent: a cancelled story keeps its text, the new one carries the number).

**Story 13.2: The Site, Designed** *(new, 2026-11-30 — design sitting, no code)*

> As Eric,
> I want to see the whole site — every page, the navigation, the footer and the background — before anything is built,
> So that the website is designed once, by my pick, and every build story follows it.
>
> **Eric (2026-11-30):** *"A nice, clean, CIC-themed website, queue integrated, serves the game when a match has been filled … So we need a thorough design pass."* **Ruled:** the background is *"Still image of the water and islands. No need for ships, radar, animation or anything."*; pages are Home (with Latest News), Play, How to Play, News and Updates, Leaderboard (scaffold), About, Contact, Terms, Privacy, Settings (epic-13 amendment 9). *"Skip the patch notes page. There will be a Latest News section on the home page, we can add a News and Updates section, use it like... for events and patch notes and shit."*
>
> **Given** DESIGN.md / EXPERIENCE.md, today's home (`ui/home.ts`, `homeBars.ts`, amendments 4 and 7), ship select (`ui/classSelect.ts`), settings (`ui/settings.ts`), the queue and lobby modals, and colonist.io as Eric's named reference
> **When** the design phase runs — **research, then discussion, then candidates** (Eric 2026-11-30: *"This needs design consideration, research, and discussion."*)
> **Then** RESEARCH first: how single-game browser sites are built and what they carry (colonist.io as Eric's reference, plus comparable io / browser games: home, lobby / play page, news and events, leaderboard, footer and legal pages, where ads sit), what AdSense publisher review actually looks for on a game site, and the ways a small site can author and publish news (in-repo files, a headless CMS, an admin page) with their costs; findings go on one artifact page in plain words
> **And** DISCUSSION with Eric over the findings before anything is drawn: the site map, what the home is for, the Play page's shape, how News works, the open items below; every answer recorded in epic-13 amendments as it is given
> **And** then the agent proposes the site map (pages, URLs, header navigation, footer) and renders 2–3 candidate directions for the page frame (header, footer, background still from `generateMap` + the island painter) on one artifact page from DESIGN.md's real tokens; Eric picks or adjusts
> **And** on the picked frame the agent renders every page: Home (incl. the Latest News section), Play (callsign, ship select with the real hull art and index data, SPECIAL, horn, the mode buttons, CREATE | JOIN, the queue and private-lobby states inline or modal as Eric picks, the moment the game loads), How to Play, News and Updates (the post list and a single post), Leaderboard (the empty scaffold), About, Contact, Terms, Privacy, Settings (the real list of rows); Eric picks or adjusts each
> **And** what each screen offers (ship select's hulls / SPECIAL / horn / keys; every setting's stored key and behavior) stays unless Eric rules a change at the sitting; every visible word not already shipped is Eric's (`[unruled]` until he gives it)
> **And** the sitting rules, and records: where return to port lands (Home or Play); whether display ad units appear on site pages and where; what the leaderboard scaffold shows with no data; the Contact method; the order of the header links
> **And** the picks are recorded in DESIGN.md (a dated v5 update: the site frame, page template, background) and EXPERIENCE.md (Information Architecture: the site map and Journey A's first visit) — the home's "DOM over live ambient CIC canvas" row superseded
> **And** desktop sizes only (1366×768, 1920×1080, a short ~1366×480 window); no code changes; no PR opens while a candidate waits on Eric's yes.

**Story 13.3: The Site Shell** *(new)*

> As a visitor,
> I want every page of the site to share one frame — header navigation, footer, the still ocean behind —
> So that hullcracker.io reads as one website.
>
> **Given** 13.2's picks and the served-page build (`seo/crawlable.ts`, `ui/pageMarkup.ts`, `SITE_PAGES`)
> **When** the shell lands
> **Then** one page frame (header nav, footer, background still) is written into every page's served HTML at build time from one module — one version of every page (amendment 3); How to Play and Privacy move onto it
> **And** the background still is produced at build time from the real map generator and island painter (water and islands only — no ships, radar or animation) and served as an optimized image; no page in the shell loads Pixi
> **And** the frame is held by flex/grid flow, never `position:absolute`; checked at 1366×768, 1920×1080 and ~1366×480
> **And** the home is untouched in this story (it stays the game page until 13.4)
> **And** structural tests only (every `SITE_PAGES` document carries the frame's landmarks; no site page's module graph reaches `pixi.js`); `PROTOCOL_VERSION` unchanged.

**Story 13.4: The Play Page** *(new)*

> As a captain,
> I want to pick my ship, pick a mode and wait in the queue on a page of the site, and have the game appear the moment my match is filled,
> So that the site is light until I actually play.
>
> **Eric (2026-11-30):** *"We dont [want] to load up the game canvas until there's a game ready to play."* — *"queue integrated, serves the game when a match has been filled"*.
>
> **Given** 13.3's shell, today's home console (callsign, class chip, SOLO, SOLO VS AI, CREATE | JOIN, the notice), the queue modal, the private-lobby modals, ship select, and the seat handoff (`net/connection.ts`, `net/lobby.ts`)
> **When** the Play page lands
> **Then** the home becomes a site page in the shell as designed in 13.2, and the Play page carries callsign, ship select (as designed), the modes, CREATE | JOIN and the queue / lobby states as designed; the home's live `AmbientScene` and its map generation retire from the front door
> **And** the game (Pixi, render, HUD, sim, audio) is split out of `main.ts` and dynamically imported on the Play page when the seat arrives — the stage is created then, never before; the seat reservation is consumed in the same page (no navigation between seat and arena); Solo vs AI loads it on the room create
> **And** every flow that works today still works: the standard queue (incl. `HC_QUEUE_BOT_FILL`), Solo vs AI, private lobbies (create, join by code, ready, start), the cohort-collapse requeue, resume after a reload (`tryResumeMatch`), return to port (`location.reload()` lands where 13.2 ruled) and the return-to-port interstitial
> **And** no site page downloads the game chunk; the Play page downloads it only on the seat; the cold load of `/` is measured before and after on production-like build (not a Vite dev build) and recorded
> **And** `matchSmoke` / `weaponsSmoke` pass first-try; `playCheck.mjs` passes in Chromium and Firefox with the lazily loaded game; `PROTOCOL_VERSION` unchanged; structural tests only.

**Story 13.5: The Settings Page** *(new)*

> As a captain,
> I want settings on a page of the site, organized so I can find a row and read its value — and the same settings in a match on ESC,
> So that it is not a garbled mess, wherever I open it.
>
> **Eric (2026-11-24):** *"Redesign of settings page so its not a garbled mess."* (folded from the cancelled 13.3)
>
> **Given** 13.2's pick, today's `SettingsOverlay` (`ui/settings.ts`; gear on the home, non-pausing ESC overlay in match)
> **When** the Settings page lands
> **Then** Settings is a site page in the shell as designed; in a match ESC opens the same settings component in the overlay frame — one component, two frames, never two copies
> **And** every setting keeps its stored key and behavior; none is added, removed or renamed unless Eric ruled it at 13.2
> **And** no tiny text; desktop sizes only; client-only; `PROTOCOL_VERSION` unchanged; structural tests only.

**Story 13.6: The Content Pages** *(new)*

> As a visitor (and as Google's reviewer),
> I want to read the latest news, what Hullcracker is, how to reach it, the terms of use, and where the leaderboard will be,
> So that the site has real content and reads as a real publisher.
>
> **Eric (2026-11-30):** picked About + Contact and Terms of Service; *"Skip the patch notes page. There will be a Latest News section on the home page, we can add a News and Updates section, use it like... for events and patch notes and shit."*; leaderboard *"We will have scaffolding for it and a plan ready to go."*
>
> **Given** 13.3's shell and 13.2's page designs
> **When** the content pages land
> **Then** News and Updates, About, Contact and Terms are served pages in the shell, in `SITE_PAGES` (sitemap, canonical, Open Graph, page title), every word Eric's — the agent may draft for his redline, nothing ships unruled; About and Terms keep the Privacy page's operator-anonymity voice (third-person Hullcracker.io, no operator name — epic-7 amendment 19) unless Eric rules otherwise for Terms
> **And** News and Updates (events, patch notes) and the home's Latest News are built as 13.2 decided them — how a post is written, stored and published, what a post looks like, and how the home shows the newest are settled in 13.2's research and discussion, not here; the first posts are Eric's words
> **And** the Leaderboard page is the scaffold 13.2 designed — its route, frame and empty state — with no data source; Story 14.13 fills it
> **And** structural tests only (every page in `SITE_PAGES`; the home's Latest News and the News page read one source); no copy pins; `PROTOCOL_VERSION` unchanged.

**Story 13.7: Publisher Approval** *(was 13.4 until 2026-11-30)* — text unchanged except:
- "**Given** 13.1 on production" → "**Given** the website (13.1–13.6) on production"
- drop "— including an About / Contact page only if the review names one (Eric 2026-11-24: not up front)" (built in 13.6)

### 4.3 `epics.md` — Epic 14

**New Story 14.13: The Leaderboard** *(added 2026-11-30 — `sprint-change-proposal-2026-11-30.md`; built after 14.7)*

> As a signed-in captain,
> I want to see where I stand on the leaderboard,
> So that playing well over time shows.
>
> **Eric (2026-11-30):** *"your display callsign can be changed at any time by any player - logged in or not. Certain features (like unlocking extra stuff, participating in the leaderboards, etc) would be reserved for actual accounts."*
>
> **Given** the match tables (14.1 / 14.7), sign-in (14.2) and 13.6's Leaderboard scaffold
> **When** the leaderboard lands
> **Then** only matches sailed signed-in count; an anonymous captain never appears; the row shows the account's current display callsign (changeable at any time, signed in or not)
> **And** what is ranked, over what window, and how many rows are `[unruled — Eric]` at create-story
> **And** the page fills 13.6's scaffold — no second page; read through an HTTP route under the account API (not `PROTOCOL_VERSION`); the PII rule holds.

**One-line dated notes** (text otherwise whole) on 14.2, 14.3, 14.4, 14.7, 14.9:
> *(2026-11-30 — `sprint-change-proposal-2026-11-30.md`: builds on the website as built in Epic 13 — the sign-in row and account chip live in the site header; the Ship screen is the Play page's ship select; settings is the Settings page; match history is a site page. Reconciled at create-story.)*

Epic 14 intro: "Eleven stories" → "Twelve stories (14.13 added 2026-11-30, built after 14.7)".

### 4.4 GDD `gdd.md` — E13 and E14 rows (line ~546)

E13: name → **The Website** *(was The Front Door until 2026-11-30)*; goal cell → "H5 Games Ads approved; every page's text in the HTML at build time (shipped 13.1); a CIC-themed website around the game (colonist.io model): one frame with nav and footer over a still ocean; Home (Latest News), Play (queue integrated), How to Play, News and Updates, Leaderboard scaffold, About, Contact, Terms, Privacy, Settings; the canvas loads only when a match is filled; publisher approval and the first live interstitial *(re-cut 2026-11-30 — `sprint-change-proposal-2026-11-30.md`)*"; outcome → "The site is a website; the game loads when you play; the ads can run".
E14: goal cell gains "; the leaderboard (accounts only) fills the Epic 13 scaffold (14.13, 2026-11-30)".

### 4.5 `game-architecture.md` — addendum

Append `## Amendment 2026-11-30 — The Website (E13)`: the site / game split — site pages are served documents in one frame and never import the game; the game is one dynamically imported module created on the seat on the Play page; seat handoff stays in-page; the front-door ambient scene retires; the background is a build-time still from the pure map generator and island painter; `SITE_PAGES` is the one list for pages, sitemap and canonical. No change to D1–D24.

### 4.6 `DESIGN.md` / `EXPERIENCE.md`

None from this proposal. Story 13.2 writes the site frame, page template, background and site map as dated v5 updates when Eric picks (the 13.2 / 13.3 precedent of 2026-11-24).

### 4.7 `epic-13-context-amendments.md` — amendment 9 (append-only)

Rulings (a)–(d) verbatim from §1, the supersessions listed there, and a pointer to this proposal.

### 4.8 `sprint-status.yaml`

```
epic-13: in-progress  # 2026-11-30 correct-course (sprint-change-proposal-2026-11-30.md, epic-13 amendment 9): renamed The Website; 13-2/13-3 folded; 13-2..13-6 new; approval -> 13-7; <existing history kept>
13-1-crawlable-pages: done  # unchanged
13-2-ship-select-redesigned: cancelled  # 2026-11-30 folded into 13-2-the-site-designed + 13-4-the-play-page
13-3-settings-redesigned: cancelled  # 2026-11-30 folded into 13-2-the-site-designed + 13-5-the-settings-page
13-2-the-site-designed: backlog  # design sitting, no code; every page rendered, Eric picks
13-3-the-site-shell: backlog  # one frame, nav, footer, still background; How to Play + Privacy onto it
13-4-the-play-page: backlog  # home becomes a site page; queue integrated; game imported on the seat
13-5-the-settings-page: backlog  # one settings component, site page + in-match overlay
13-6-the-content-pages: backlog  # News and Updates + home Latest News, About, Contact, Terms, Leaderboard scaffold
13-4-publisher-approval: cancelled  # 2026-11-30 renumbered -> 13-7-publisher-approval
13-7-publisher-approval: backlog  # was 13-4; given the website on production
14-13-the-leaderboard: backlog  # 2026-11-30; accounts only; built after 14-7
```
`last_updated`: one-line stamp.

### 4.9 `gds-workflow-status.yaml`

`last_updated`, `correct-course` (proposal path + one line), `next_expected` → "next: Epic 13 — 13-2 The Site, Designed (create-story, then the design sitting)".

## 5. Implementation Handoff

**Scope: Moderate** — a backlog re-cut with a large client restructuring downstream. This proposal itself is documentation only, applied by the Developer agent on one branch off `development` with one PR (never merged without Eric).

| Who | Does |
|---|---|
| Developer agent (now) | Apply §4.1–4.9 on branch `worktree-correct-course-website`; one PR to `development` |
| `gds-create-story 13-2` then the design sitting | Site map + rendered candidates; Eric picks; DESIGN.md / EXPERIENCE.md v5 |
| `gds-dev-story` 13-3 → 13-6 | Build in order; 13.4 carries the smokes and `playCheck.mjs` |
| Eric | Every pick at 13.2; every visible word (About, Contact, Terms, the first news posts, empty states); the AdSense resubmit at 13.7 |

**Open items carried to 13.2 (Eric's, not blocking this proposal):** where return to port lands; ad units on site pages; the leaderboard scaffold's empty state (an empty page is thin content to a reviewer — Eric may prefer to hold its nav link until 14.13); how many posts Latest News shows; the Contact method (the Privacy page already carries a contact address); whether Terms keeps the no-operator-name voice.

**Success criteria:** epics.md, the GDD rows, the architecture addendum, both trackers and amendment 9 all name the same seven Epic 13 stories in the same order plus 14.13; nothing still asks for a ship-select or settings overlay redesign on the old home; nothing still says the home's look is unchanged or that About/Contact wait on Google.
