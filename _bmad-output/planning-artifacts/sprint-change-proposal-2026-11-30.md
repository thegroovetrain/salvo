# Sprint Change Proposal — 2026-11-30 / 12-01: Epic 13 becomes The Website — the whole site and the game designed together; site, front door and game servers apart

**Status:** DRAFT for Eric's review (gds-correct-course, batch mode)
**Trigger:** Eric, 2026-11-30: `/gds-correct-course it hit me what needs to happen with the website itself. I've been approaching it all wrong. … it got me thinking of colonist.io … There's a whole web interface with access to the leaderboard, a how to play section, clean navigation and footer, a page to do a lobby, etc. We dont to load up the game canvas until there's a game ready to play. … A nice, clean, CIC-themed website, queue integrated, serves the game when a match has been filled, etc... something that *WILL* be approved for adsense. … So we need a thorough design pass.`
Then, same sitting: *"This is also a great time to "separate concerns" a little bit. Like this game needs to be well-architected and scalable. Servers need to be able to handle multiple threads. We need the *possibility* of adding more game servers, maybe even on the fly, and with render that means we need a way to keep track and route players to the correct one. Matchmaking might need to be its own service, that being the case."*
**Research (2026-11-30):** https://claude.ai/artifact/SV31HRN3GNNGZsL89DtDqz — other single-game sites, AdSense rules, news publishing, Colyseus 0.18 / Render scaling.
**Author:** Developer agent with Eric
**Predecessors:** `sprint-change-proposal-2026-11-24.md` (Epic 13 re-cut), `sprint-change-proposal-2026-10-25.md` (The Front Door inserted), `sprint-change-proposal-2026-08-18.md` (hosting posture)

---

## 1. Issue Summary

**Problem.** hullcracker.io is the game wearing a home screen: one Render service serves the pages, runs the queue and runs every match on one process; the home boots the whole game (Pixi, sim, audio) and draws a live slice of a match behind its buttons; ship select, settings, the queue and private lobbies are overlays on that game page. Eric wants a website around the game on the colonist.io model — one site, designed as a whole with the game's entry and exit — that loads the game only when a match is filled and that WILL pass AdSense review; and a server architecture that can grow (more cores, more game servers, routing players to the right one, matchmaking as its own service).

**Rulings (Eric, 2026-11-30 / 12-01, verbatim where quoted):**
- (a) **Leaderboard:** *"We will have scaffolding for it and a plan ready to go. I don't forsee the callsign thing being an issue, as your display callsign can be changed at any time by any player - logged in or not. Certain features (like unlocking extra stuff, participating in the leaderboards, etc) would be reserved for actual accounts."*
- (b) **Background:** *"Still image of the water and islands. No need for ships, radar, animation or anything."*
- (c) **Pages:** About + Contact and Terms of Service added (FAQ not picked). **No Patch notes page:** *"Skip the patch notes page. There will be a Latest News section on the home page, we can add a News and Updates section, use it like... for events and patch notes and shit."*
- (d) **It is the whole site:** *"This is all less about the home page and more about the whole site itself, including the homepage (and game, of course)."* The home *"is to welcome people to the game"*.
- (e) **Design questions are answered by seeing options, in the design pass:** *"Isn't the point of a design pass to see options?"* — the queue/lobby display, page layouts, menus and ad placement are decided there. The queue *"should be a live thing that gets relevent real numbers"*; *"There is no point mimicking a desktop game's systems like we have done, because I can't easily monetize it, and because this is the web."* Ads: *"Save this for when we design the pages."*
- (f) **Return to port lands wherever the player joined the queue from.**
- (g) **News posts are Markdown files in the repo, for now.** Patch-note format: not decided (*"I don't … know at this time"*) — parked, not re-asked.
- (h) **Servers:** *"We have no plans to move hosts at this time, colyseus doesn't have autoscaling either, and render is cheaper for the same setup I'll need to do. Just make the … plan."* The plan is §3.
- (i) **The site splits from the game server in this epic:** *"YES."* (revives the shelved Story 7-7's static-site half).
- (j) **Staging goes away; a dev REGION replaces it.** Eric 2026-12-01, verbatim: *"Staging will simply go away. Instead we will keep one game server as a "dev" server, and only accounts with "dev server access" will be able to select it. Maybe its a separate "region" like if I ever have enough demand to need dedicated game servers in europe for example."*

**Supersedes:** the `hullcracker-dev` staging service, its password gate (`stagingGate.ts`, `HC_STAGING_KEY` as a site gate) and its `noindex` middleware, and the deploy flow "PR → staging auto-deploy → QA on staging → merge to main" (ruling j); epic-13 amendment 1(b) "home look unchanged" and 1(d) "no About / Contact up front"; the 2026-08-21 deferral of the site/game split (Story 7-7, NFR18) in its static-site half; `game-architecture.md` § Hosting Posture's "matchmaking is NOT a separable service" and "Render is structurally unable to host Colyseus scale-out" (both corrected by the research — §2); the memory "never propose a visible home change".

**Issue type.** Strategic pivot by the stakeholder. No work lost: 13.1 (shipped, 0.20.13) is the foundation; 13.2 / 13.3 / 13.4 are all `backlog`.

**Evidence (code survey, development @ 5e0ab3c8):** the home creates the Pixi `Application` at boot and runs a real `AmbientScene` (map generation 333–526 ms) — `client/src/main.ts` `main()`; `main.ts` (6,545 lines) statically imports the whole game; queue/lobby networking imports no Pixi (`net/connection.ts`, `net/lobby.ts`); queue → arena is a Colyseus seat reservation (`rooms/formArena.ts`); return to port is `location.reload()`; one Render service with `express.static` (`server/src/app.config.ts:146`); no store (`NullWriter`); `/liveness` counts this process only (`metrics.ts:285`). `@colyseus/redis-presence` / `redis-driver` are installed and unused; `isStandaloneMatchMaker`, `publicAddress` and `selectProcessIdToCreateRoom` exist in the installed `@colyseus/core` 0.18.13.

## 2. Impact Analysis

### The August hosting notes, re-checked (research 2026-11-30)

| Note (game-architecture.md § Hosting Posture, AR1) | Now |
|---|---|
| Render autoscaling / several instances of ONE service breaks seat reservations | **Still true.** Render assigns each WebSocket to a random instance under one hostname. Never scale one game service past one instance. |
| Render cannot host Colyseus scale-out | **Wrong now.** Several Render services, each with its own domain as its Colyseus `publicAddress`, sharing one Redis, is the Colyseus-native model; the seat names the server. |
| Matchmaking is not a separable service | **Wrong now.** Colyseus 0.18 can run a front process that matchmakes and never hosts matches; room placement is a hook (`selectProcessIdToCreateRoom`). |
| Presence / Driver are injectable | **True**, and the Redis packages are already installed. |

### Epic impact

| Epic | Impact |
|---|---|
| **Epic 13 The Front Door → The Website** | Re-cut. 13.1 stays done. Old 13.2 Ship Select / 13.3 Settings **cancelled — folded** into the design pass and the build stories. Old 13.4 Publisher Approval → **13.8**. New: **13.2 The Site, Designed**, **13.3 Servers Apart**, **13.4 The Site Shell**, **13.5 The Play Flow**, **13.6 Settings**, **13.7 The Content Pages**. |
| **Epic 14 The Account** | + **14.13 The Leaderboard** (fills 13.7's scaffold; after 14.7). One-line notes on 14.1 / 14.2 (the account API and auth live on the front service, `play.hullcracker.io`, cross-origin from the site — the Bearer-token design already allows it; CORS on `/api/*` `/auth/*`, the 7-7 brief's option A), 14.3, 14.4, 14.7, 14.9 (build on the site as built). |
| Closed epics | None. |

### Story impact

| Old | New | Change |
|---|---|---|
| 13.1 Crawlable Pages | 13.1 | done, unchanged |
| 13.2 Ship Select, Redesigned | — | **cancelled — folded** (13.2 design, 13.5 build) |
| 13.3 Settings, Redesigned | — | **cancelled — folded** (13.2 design, 13.6 build) |
| — | **13.2 The Site, Designed** | design pass over the whole site and the game's entry and exit; no code |
| — | **13.3 Servers Apart** | front service + regions of game servers + shared Redis; the dev region replaces staging; runs in parallel with 13.2 |
| — | **13.4 The Site Shell** | the site as a static site; one frame; the game split out of the page bundle |
| — | **13.5 The Play Flow** | queue / lobby as designed; the game loaded on the seat; return lands where you queued |
| — | **13.6 Settings** | one settings component: a site page and the in-match overlay |
| — | **13.7 The Content Pages** | News and Updates + home Latest News (Markdown in the repo), About, Contact, Terms, Leaderboard scaffold (unlinked) |
| 13.4 Publisher Approval | **13.8** | given the website on production |
| — | **14.13 The Leaderboard** | accounts only |

### Technical impact

- **Client:** `main.ts` splits so no site page downloads the game; the game is loaded on the seat from the seated server. The ambient scene retires. The client connects to the front service by URL (`VITE_WS_URL`, already supported) and to its game server by the seat; a region picker appears only for captains with more than one region open to them.
- **Server:** two roles from one codebase — front (region access and routing, `/liveness`, `/lobby/resolve`, later accounts) and game (a region's queue, lobbies and arenas; serves its own game client) — chosen by env, plus `HC_REGION`; Redis presence/driver and `publicAddress` from env; nothing placed on the front; `/liveness` / `/metrics` count across all servers; CORS for the site origin. `stagingGate.ts` and the `noindex` middleware retire.
- **Deploy:** `render.yaml` goes from two web services (production, staging) to one environment: a static site, the front, the main game server(s), the dev game server (branch `development`) and Key Value. Render autoscaling stays off; every game service `numInstances: 1`. The deploy flow becomes PR → `development` → the dev region auto-deploys → QA there → merge to `main`.
- **Wire:** none — `PROTOCOL_VERSION` unchanged unless a story finds otherwise.
- **Cost (rough, Render list prices):** today two environments (production's 2-CPU $85/mo service + the staging service). Plan, one environment: static site ~free, front ~$7–25, one main game server ~$25–85, the dev game server ~$7–25, Key Value ~$10 — about today's production bill, with staging's gone; each added game server costs its plan's price.

## 3. Recommended Approach — Direct Adjustment, and the server plan

**Epic 13 is re-cut in place** (its goal — an approved publisher site with the game live — is unchanged). Two tracks run at once: **design** (13.2, Eric's picks) and **servers** (13.3, no design dependency). The build stories follow both.

**The server plan (the agent's recommendation — Eric 2026-12-01: "Make a suggestion"):**

```
ONE environment (production). No staging service.

hullcracker.io            Render Static Site (CDN), from main   every page, news; no game code
play.hullcracker.io       Render Web Service, from main         FRONT: who may pick which region, sends players there; /liveness, lobby resolve; later accounts/auth. Never runs a match.
gs1.hullcracker.io, gs2…  Render Web Service each, from main    REGION "main": that region's queue, lobbies and arenas; serves its own copy of the game client
gs-dev.hullcracker.io     Render Web Service, from development  REGION "dev": same, running development code; only dev-access captains may pick it
(later gs-eu1… )          Render Web Service each, from main    REGION "eu" if demand ever calls for it; same mechanism
Render Key Value          Redis                                 shared presence + driver: rooms, counts, cross-server messages
```

1. **Regions.** Every game server carries a region (env `HC_REGION`: `main`, `dev`, later e.g. `eu`). A captain plays in `main` by default; `dev` is offered only to dev-access captains. Each region has its own queue and lobbies, placed on that region's servers; its matches form exactly as today (`formArena` → `createRoom('arena')` → seats) on the least-loaded server of that region (`selectProcessIdToCreateRoom`). The seat carries that server's address; the browser connects straight to it. No proxy, no sticky sessions.
2. **Matchmaking is its own service** — the front. It decides who may pick which region (the dev-access check is in its door) and sends each captain to that region's queue; it runs no queue logic of its own and no match. So a queue or match change on `development` is tested on the dev region without touching production, and a game server can be restarted without touching the front.
2a. **Each region serves its own game client.** A game server serves the game client built from its own code; the Play page loads the game from the server the seat names. A dev match always runs the dev client against the dev server, a production match production against production; a region running other code can never fail the client/server version gate. The site itself carries no game code.
3. **More cores = more game servers.** Node runs a process on one core; each game service is one process on a small instance, and capacity grows by adding services. Cheaper than one big box, and the same mechanism scales to many machines. (Several processes inside one Render service is unverified on Render and not needed.)
4. **Adding a game server is a `render.yaml` entry** (a service block + its subdomain) — declared, reviewed and deployed like everything else; the Blueprint stays the live config. Creating servers by API "on the fly" is possible later (minutes, not seconds — DNS and certificates) and is not built now. No autoscaling anywhere.
5. **Staging goes away; the dev region replaces it** (ruling j). `gs-dev` auto-deploys from `development`; game, queue and lobby changes are QA'd there by dev-access captains on the real site before merging to `main`. **Dev access before accounts exist:** a secret key (today's `HC_STAGING_KEY`, renamed) entered on the site unlocks the dev region in that browser and is checked at the front's door; Story 14.2 replaces it with a per-account "dev server access" flag. **Site-page changes** (the static site builds only from `main`) are checked locally in a worktree and by screenshots before merge; there is no staging copy of the site. The `hullcracker-dev` service, its password gate and its `noindex` middleware retire once the dev region is live.
6. **Order inside 13.3:** a spike first proves the unverified pieces (Render Key Value carries Colyseus's pub/sub; a reconnect after a page reload finds its game server; CORS from the site origin to the front; loading the game client from the seated server), then the split lands, then the dev region, then staging retires.

**Order:** 13.2 and 13.3 in parallel → 13.4 Site Shell → 13.5 Play Flow → 13.6 Settings → 13.7 Content Pages → 13.8 Approval. The site cannot leave the game server (13.4) before the front exists (13.3); nothing is built from a design Eric has not picked (13.2).

**Risk:** Medium-High, concentrated in 13.3 (a new topology) and 13.5 (the lazily loaded game and the seat handoff across origins). Mitigated by the spike, staging mirroring production, the socket smokes and `playCheck.mjs`. Effort: High — the largest restructuring since Colyseus 0.18. Rejected: a host move (Eric: Render is cheaper); Render autoscaling (breaks seats); one big multi-process box (unverified on Render, and a ceiling). **Nakama (Heroic Labs), evaluated 2026-12-01 at Eric's prompt, not adopted:** open-source Nakama is single-node (clustering is Nakama Enterprise, price unpublished), which defeats "add game servers"; its TypeScript runtime is the embedded ES5 goja engine, not Node, so our shared sim is unproven there and a Go rewrite would break shared-sim prediction; using it only for meta + matchmaking means a Go fleet-manager plugin, a session-trust bridge to Colyseus and two client connections — more moving parts than Colyseus's own matchmaker and seats; Discord sign-in is custom code either way. What it would add (built-in leaderboards / tournaments, friends, chat, parties) is mostly not planned; the leaderboard is one story (14.13). Revisit if friends / parties / chat / tournaments become goals. Sources: heroiclabs.com docs (authentication, matchmaker, TypeScript runtime, architecture, session-based multiplayer), github.com/heroiclabs/nakama (Apache-2.0, v3.42.0 2026-11-03).

## 4. Detailed Change Proposals

### 4.1 `epics.md` — Epic List entry (line ~670)

Header → `### Epic 13: The Website *(renamed 2026-12-01 from The Front Door — `sprint-change-proposal-2026-11-30.md`; …existing history kept…)*`

Body from "*(Re-cut 2026-11-24 …)*" to the end of Standing constraints →
> *(Re-cut 2026-12-01 — `sprint-change-proposal-2026-11-30.md`.)* Every page carries its real text in the HTML (13.1, shipped). The site becomes a website around the game, designed as a whole with the game's entry and exit (the colonist.io model): a static site on hullcracker.io with Home (welcome, Latest News), the queue as a live thing with real numbers, How to Play, News and Updates, About, Contact, Terms, Privacy, Settings and a Leaderboard scaffold; the game loads only when a match is filled. The servers come apart: a front service (queue, lobbies, live numbers) and game servers (matches only) sharing one Redis, so capacity grows by adding game servers. The site is then carried through publisher approval to the first live interstitial on production.
> **Standing constraints:** design choices are made from rendered options in 13.2, never asked abstractly; DESIGN.md stays the token source; site pages never load the game; one version of every page; desktop sizes only; no `position:absolute` layout; Render only, autoscaling off, every game service one instance; staging mirrors production; no visible copy without Eric's words; `PROTOCOL_VERSION` unchanged unless a story finds otherwise.

### 4.2 `epics.md` — Epic 13 body

Heading → `## Epic 13: The Website *(renamed 2026-12-01 …)*`; intro: replace the 2026-11-24 sentence with *"This epic made every page crawlable (13.1) and now builds the website around the game and takes the servers apart: the design pass, the server split, the site shell, the play flow, settings, the content pages, and approval. (Re-cut 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; epic-13 amendment 9.)"*; standing constraints as §4.1.

Old 13.2 / 13.3 / 13.4 headings struck through: `~~Story 13.2: Ship Select, Redesigned~~ — CANCELLED 2026-12-01 (folded)`, `~~Story 13.3: Settings, Redesigned~~ — CANCELLED 2026-12-01 (folded)`, `~~Story 13.4: Publisher Approval~~ — RENUMBERED 13.8 2026-12-01`; text kept as history. New stories inserted after them.

**Story 13.2: The Site, Designed** *(design pass, no code)*
> As Eric, I want to see the whole site — every page, the game's way in and way out, the navigation, the footer and the background — as rendered options before anything is built, so that it is designed once, as one thing, by my pick.
>
> **Given** the research page (2026-11-30), DESIGN.md / EXPERIENCE.md, today's home, ship select, settings, queue and lobby modals, the game's entry (boarding, countdown) and exit (results, return to port), and colonist.io / openfront.io / lichess.org as references
> **When** the design pass runs
> **Then** the agent renders options for the site as a whole — the site map and page frame (header, footer, the still of water and islands) first, then every page and state on the picked frame: Home (welcome, Latest News), the play / queue / private-lobby flow as a live thing with real numbers (openfront's live match card is one reference, not the answer), the moment the game loads, results and return, How to Play, News and Updates (list and post), About, Contact, Terms, Privacy, Settings, the Leaderboard scaffold — 2–3 options each where the choice is open; Eric picks or adjusts
> **And** what was earlier asked up front is settled here by picking: menu shape, whether and where display ads sit (Google: content pages only, ≥150 px from Play buttons, never on queue / loading screens), the queue's display, the home's content, the patch-note format if Eric is ready (else parked)
> **And** what ship select and settings offer stays unless Eric rules a change; every new visible word is Eric's
> **And** the picks are recorded in DESIGN.md (dated v5: site frame, page template, background) and EXPERIENCE.md (the site map; Journey A's first visit); desktop sizes only; no code; no PR while a candidate waits on Eric's yes.

**Story 13.3: Servers Apart** *(no design dependency; runs with 13.2)*
> As the operator, I want a front service that sends captains to regions, game servers grouped into regions that share one Redis, and a dev region in place of staging, so that adding capacity is adding a game server and testing happens in a region only dev-access captains can pick.
>
> **Given** one Render service per environment and the plan in §3
> **When** the split lands
> **Then** a spike first proves Render Key Value carries Colyseus's presence / driver (pub/sub), a reconnect after reload reaches the right game server, CORS from the site origin to the front, and loading the game client from the seated server — any failure halts and is surfaced before the split
> **And** one server codebase runs as FRONT (region access and routing, `/liveness`, `/lobby/resolve`, `/health`) or GAME (a region's queue, lobbies and arenas, and its own game client) by env, with `HC_REGION`; Redis presence / driver and `publicAddress` come from env (memory and same-origin when unset, so local dev and tests run as today); nothing is placed on the front (`selectProcessIdToCreateRoom`)
> **And** the dev region: `gs-dev` from `development`, offered only to dev-access captains — until accounts exist, a secret key entered on the site and checked at the front's door; the staging service, its gate and its `noindex` middleware retire once it is live; `docs/deploy.md` and `project-context.md` carry the new flow
> **And** `/liveness` and `/metrics` count across every server, not this process
> **And** `render.yaml` declares the front, one main game service, the dev game service (`numInstances: 1` each, own subdomains) and Key Value; adding a game server or a region is a documented service block + subdomain + `HC_REGION`; autoscaling never enabled
> **And** the site keeps being served as today until 13.4; `matchSmoke` / `weaponsSmoke` pass first-try against the split topology locally (front + two game processes in two regions + Redis); `tickCost.mjs` unchanged per arena; `PROTOCOL_VERSION` unchanged.

**Story 13.4: The Site Shell**
> As a visitor, I want every page on one frame, served fast from a static site, so that hullcracker.io reads as one website and never downloads the game to read a page.
>
> **Given** 13.2's picks and 13.3's front service
> **When** the shell lands
> **Then** hullcracker.io is a Render Static Site (from `main`) serving every page from one frame written into the served HTML at build time (one version of every page); How to Play and Privacy move onto it; the background still is built from the real map generator and island painter (water and islands only)
> **And** the client is split: no site page's module graph reaches `pixi.js` or the game; the game is one module each game server builds and serves; the AdSense loader and consent stay on the apex; GA4 unchanged
> **And** `robots.txt`, `sitemap.xml`, `ads.txt` are served by the static site; the site carries no game code (each region's game server serves its own)
> **And** flex / grid flow, never `position:absolute`; checked at 1366×768, 1920×1080, ~1366×480; structural tests only.

**Story 13.5: The Play Flow**
> As a captain, I want to pick my ship, join the queue or a private lobby, watch it fill with real numbers, and have the game appear the moment my match is filled, so that the site is light until I play.
>
> **Given** 13.2's picks, 13.3's front, 13.4's shell
> **When** the play flow lands
> **Then** the home welcomes and the play / queue / lobby flow is built as picked; the queue shows only real numbers off the payloads (queue-honesty rules, epic-6 amendments 41/42)
> **And** the game module is loaded from the seated server and the stage created only on the seat (Solo vs AI: on the room create); the seat is consumed in the same page, connecting to the game server it names; a dev-access captain can pick the dev region, nobody else sees it
> **And** return to port lands wherever the captain joined the queue from (Eric 2026-12-01); resume after reload, private lobbies, the cohort-collapse requeue, the return-to-port interstitial and `HC_QUEUE_BOT_FILL` all still work; the ambient scene retires
> **And** cold load of `/` measured on a production build before and after, recorded; smokes first-try; `playCheck.mjs` in Chromium and Firefox; structural tests only.

**Story 13.6: Settings**
> As a captain, I want settings on a page of the site and the same settings on ESC in a match, organized so I can find a row and read its value.
>
> **Eric (2026-11-24):** *"Redesign of settings page so its not a garbled mess."* — **Then** one settings component, two frames (site page, in-match overlay), as picked in 13.2; every setting keeps its stored key and behavior unless Eric ruled a change; no tiny text; structural tests only.

**Story 13.7: The Content Pages**
> As a visitor (and Google's reviewer), I want the latest news, what Hullcracker is, how to reach it and the terms of use, so that the site has real content.
>
> **Then** News and Updates and the home's Latest News read ONE set of Markdown post files in the repo, written into the served HTML at build time (Eric 2026-12-01: "Markdown files in the repo is probably fine for now"); posting is adding a file and deploying; each post has its own URL in the sitemap; the patch-note format follows Eric's ruling when he gives it
> **And** About, Contact and Terms are served pages as picked, every word Eric's (the agent may draft for his redline); Terms and About keep the Privacy page's third-person, no-operator-name voice unless Eric rules otherwise; the Privacy page is checked against Google's required AdSense wording (third-party vendor cookies, the opt-out link) and any gap raised
> **And** the Leaderboard page is the picked scaffold, built but NOT linked from the menu or the sitemap until 14.13 fills it (AdSense: no links to empty pages)
> **And** structural tests only; no copy pins.

**Story 13.8: Publisher Approval** *(was 13.4)* — text unchanged except "**Given** 13.1 on production" → "**Given** the website (13.1–13.7) on production", and drop the "About / Contact only if the review names one" clause.

### 4.3 `epics.md` — Epic 14

**New Story 14.13: The Leaderboard** *(built after 14.7)* — only matches sailed signed-in count; anonymous captains never appear; rows show the account's current display callsign (changeable any time, signed in or not — Eric 2026-11-30); what is ranked, over what window and how many rows `[unruled — Eric]` at create-story; fills 13.7's scaffold and links it into the menu and sitemap; served by the front service's account API (not `PROTOCOL_VERSION`); the PII rule holds.

One-line dated notes on 14.1 / 14.2 (account API and auth on the front service, cross-origin; CORS on `/api/*` `/auth/*`; `HC_SITE_ORIGIN` is the static site; there is no staging host any more: 14.2's "dev/staging host is account-only" becomes **the dev region needs an account with "dev server access"**, a per-account flag Eric grants, replacing 13.3's interim key; 14.1's per-environment databases become one database), 14.3, 14.4, 14.7, 14.9 (build on the site as built). Intro: "Eleven stories" → "Twelve stories (14.13 added 2026-12-01, after 14.7)".

### 4.4 GDD `gdd.md` — E13 / E14 rows

E13 → **The Website** *(was The Front Door until 2026-12-01)*; goal: "every page's text in the HTML (13.1); a website around the game designed as a whole (colonist.io model) on a static site; the queue as a live thing with real numbers; the game loads on the seat; servers apart — a front service and game servers sharing Redis; publisher approval and the first live interstitial *(re-cut 2026-12-01 — `sprint-change-proposal-2026-11-30.md`)*"; outcome: "The site is a website; the game loads when you play; capacity grows by adding game servers; the ads can run". E14 goal gains "; the accounts-only leaderboard (14.13)".

### 4.5 `game-architecture.md`

Append `## Amendment 2026-12-01 — The Website and Servers Apart (E13)`: the topology in §3; the re-check table in §2 (two notes corrected, with sources); the rules — site pages never import the game; arenas never on the front; one instance per game service, autoscaling never; Redis / `publicAddress` from env with memory defaults; counts across servers. Stamp § Hosting Posture and AR1 / NFR18 with dated supersession pointers (text kept).

### 4.6 `DESIGN.md` / `EXPERIENCE.md`

None from this proposal; 13.2 records Eric's picks.

### 4.7 `epic-13-context-amendments.md` — amendment 9 (append-only)

Rulings (a)–(i) verbatim from §1, the supersessions, the §2 re-check table, a pointer to the research page and this proposal.

### 4.8 `sprint-status.yaml`

```
epic-13: in-progress  # 2026-12-01 correct-course (sprint-change-proposal-2026-11-30.md, epic-13 amendment 9): renamed The Website; servers apart; <history kept>
13-1-crawlable-pages: done
13-2-ship-select-redesigned: cancelled  # 2026-12-01 folded into 13-2-the-site-designed / 13-5
13-3-settings-redesigned: cancelled  # 2026-12-01 folded into 13-2-the-site-designed / 13-6
13-4-publisher-approval: cancelled  # 2026-12-01 renumbered 13-8
13-2-the-site-designed: backlog  # design pass over the whole site + the game's entry/exit; rendered options; no code
13-3-servers-apart: backlog  # front + regions of game servers + Key Value; dev region replaces staging; runs with 13-2
13-4-the-site-shell: backlog  # static site, one frame, game split from the page bundle
13-5-the-play-flow: backlog  # queue/lobby as picked; game on the seat; return where you queued
13-6-settings: backlog  # one component, site page + in-match overlay
13-7-the-content-pages: backlog  # News (Markdown) + Latest News, About, Contact, Terms, Leaderboard scaffold unlinked
13-8-publisher-approval: backlog  # was 13-4
14-13-the-leaderboard: backlog  # accounts only; after 14-7
```

### 4.9 `gds-workflow-status.yaml`

`last_updated`, `correct-course` (one line), `next_expected` → "next: Epic 13 — 13-2 The Site, Designed and 13-3 Servers Apart (create-story each; they run in parallel)".

## 5. Implementation Handoff

**Scope: Major** — a site rebuild plus a new server topology. This proposal is documentation only, applied by the Developer agent on `worktree-correct-course-website`, one PR to `development`, never merged without Eric.

| Who | Does |
|---|---|
| Developer agent, now | Apply §4.1–4.9 |
| `gds-create-story 13-2` → the design pass | Rendered options for the whole site; Eric picks |
| `gds-create-story 13-3` → `gds-dev-story` | Spike, then the server split (parallel with 13.2) |
| `gds-dev-story` 13-4 → 13-7 | Build in order |
| Eric | Every pick in 13.2; every visible word; the dev-access key until accounts; the AdSense resubmit (13.8); OK on the CLAUDE.md edit 13.3 proposes |

**CLAUDE.md:** 13.3 makes its Deploy section and staging lines wrong. The story proposes the exact minimal edit (the deploy flow, the dev region in place of staging); once Eric OKs it he lifts the protection hook for that change and it is applied in 13.3's PR (Eric 2026-12-01: the lock stops unasked edits, not agreed ones).

**Success criteria:** epics.md, the GDD rows, the architecture amendment, both trackers and amendment 9 name the same eight Epic 13 stories plus 14.13; nothing still says the home's look is unchanged, About/Contact wait on Google, matchmaking can't be separate, Render can't host more than one game server, or that QA happens on a staging host.
