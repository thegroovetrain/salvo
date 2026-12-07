# Sprint Change Proposal — 2026-11-30 / 12-01: Epic 13 becomes The Website — the whole site and the game designed together; Portal, Meta API and Game Servers apart

**Status:** APPROVED by Eric 2026-12-01 ("Yep, works for me."; gds-correct-course, batch mode; rulings taken in conversation 2026-11-30 / 12-01; applied in the same PR — epic-13 amendment 9)
**Amended 2026-12-02** — `sprint-change-proposal-2026-12-02.md` (epic-13 amendment 10): the three services are built as ONE new dev stack, replacing staging in `render.yaml`; production stays as it is until Eric migrates; Meta API and game server are Docker images on Render Standard built from repo Dockerfiles; Redis stays Render Key Value; the Meta API's database is a managed Render Postgres. §3's two environments and production resize are superseded.
**Amended 2026-12-07** — `sprint-change-proposal-2026-12-07.md` (epic-13 amendment 11): Stories 13.4–13.7 rewritten to the site design (13.2, WDS); an ad-distance check added to 13.8; 14.2's client clauses replaced; 14.13 deferred; no ranked queue until there is a player count to support it.
**Trigger:** Eric, 2026-11-30: `/gds-correct-course it hit me what needs to happen with the website itself. I've been approaching it all wrong. … it got me thinking of colonist.io … There's a whole web interface with access to the leaderboard, a how to play section, clean navigation and footer, a page to do a lobby, etc. We dont to load up the game canvas until there's a game ready to play. … A nice, clean, CIC-themed website, queue integrated, serves the game when a match has been filled, etc... something that *WILL* be approved for adsense. … So we need a thorough design pass.`
Same sitting: *"This is also a great time to "separate concerns" a little bit. Like this game needs to be well-architected and scalable. Servers need to be able to handle multiple threads. We need the *possibility* of adding more game servers, maybe even on the fly, and with render that means we need a way to keep track and route players to the correct one. Matchmaking might need to be its own service, that being the case."*
2026-12-01, from his own architecture research: *"It seems I need 3 separate services. 1) Static Client & Web Portal - Landing page/account UI/shop/leaderboards/compiled game canvas bundle. 2) Meta and Platform API - Auth/player profiles/MMR/rankings/match history/replays/cosmetics/mondetization webhooks - stateless HTTP/rest service backed by postgres/redis. Can scale on its own horizontally via render automatically if needed. 3) Real-time game servers - authoritative tick loop/game physics/mechanics/bot backfills/websocket state sync - stateful worker processes running multiple individual match rooms per CPU core, spun up per region (in this case, just US right now)"* (with a pasted architecture note — lobby vs tick traffic, end-of-match settlement, monetization infrastructure, rollout order).
**Research (2026-11-30):** https://claude.ai/artifact/SV31HRN3GNNGZsL89DtDqz — other single-game sites, AdSense rules, news publishing, Colyseus 0.18 / Render scaling. Nakama evaluated 2026-12-01 (§3).
**Author:** Developer agent with Eric
**Predecessors:** `sprint-change-proposal-2026-11-24.md` (Epic 13 re-cut), `sprint-change-proposal-2026-10-25.md` (The Front Door inserted), `sprint-change-proposal-2026-08-18.md` (hosting posture)

---

## 1. Issue Summary

**Problem.** hullcracker.io is the game wearing a home screen: one Render service serves the pages, runs the queue and runs every match on one process; the home boots the whole game (Pixi, sim, audio) and draws a live slice of a match behind its buttons; ship select, settings, the queue and private lobbies are overlays on that game page. Eric wants a website around the game on the colonist.io model — one site, designed as a whole with the game's entry and exit — that loads the game only when a match is filled and that WILL pass AdSense review; and an architecture of three services (Portal, Meta API, Game Servers per region) that can grow.

**Rulings (Eric, 2026-11-30 / 12-01, verbatim where quoted):**
- (a) **Leaderboard:** *"We will have scaffolding for it and a plan ready to go. I don't forsee the callsign thing being an issue, as your display callsign can be changed at any time by any player - logged in or not. Certain features (like unlocking extra stuff, participating in the leaderboards, etc) would be reserved for actual accounts."*
- (b) **Background:** *"Still image of the water and islands. No need for ships, radar, animation or anything."*
- (c) **Pages:** About + Contact and Terms of Service added (FAQ not picked). **No Patch notes page:** *"Skip the patch notes page. There will be a Latest News section on the home page, we can add a News and Updates section, use it like... for events and patch notes and shit."*
- (d) **It is the whole site:** *"This is all less about the home page and more about the whole site itself, including the homepage (and game, of course)."* The home *"is to welcome people to the game"*.
- (e) **Design questions are answered by seeing options, in the design pass:** *"Isn't the point of a design pass to see options?"* The queue *"should be a live thing that gets relevent real numbers"*; *"There is no point mimicking a desktop game's systems like we have done, because I can't easily monetize it, and because this is the web."* Ads: *"Save this for when we design the pages."*
- (f) **Return to port lands wherever the player joined the queue from.**
- (g) **News posts are Markdown files in the repo, for now.** Patch-note format: not decided (*"I don't … know at this time"*) — parked, not re-asked.
- (h) **Servers:** *"We have no plans to move hosts at this time, colyseus doesn't have autoscaling either, and render is cheaper for the same setup I'll need to do. Just make the … plan."*
- (i) **The site splits from the game server in this epic:** *"YES."*
- (j) **Three services** (Portal / Meta API / Game Servers per region, US only now) — Eric's architecture, quoted above; agreed with the adjustments in §3.
- (k) **Sizing:** *"We'll switch that to the smaller size and start with 1 main and 1 dev."* — game servers 1 CPU / 2 GB ($25/mo), one per environment.
- (l) **The Portal serves the game client:** *"I prefer P though."* (option P: the client on the Portal's CDN; option G, each game server serving its own client, not taken).
- (m) **Two environments:** *"Two environments."* — production and dev, each a full set of services. (Supersedes the same-day idea *"Staging will simply go away … only accounts with "dev server access" will be able to select it … a separate "region""*, which assumed option G.)
- (n) **The dev environment is its own account realm, accounts required:** *"Dev environment becomes accessible through a second account on the test realm. Accounts required, this one does not allow anonymous no-account play."*

**Supersedes:** epic-13 amendment 1(b) "home look unchanged" and 1(d) "no About / Contact up front"; the 2026-08-21 deferral of the site/game split (Story 7-7, NFR18); `game-architecture.md` § Hosting Posture's "matchmaking is NOT a separable service", "Render is structurally unable to host Colyseus scale-out" and "two deployables, never three" (§2); AR22's "the account store is an in-process module in `app.config.ts` — zero new deployables" (the store moves to the Meta API, §3); the staging password gate (`stagingGate.ts`) as the dev environment's door; the memory "never propose a visible home change".

**Issue type.** Strategic pivot by the stakeholder. No work lost: 13.1 (shipped, 0.20.13) is the foundation; 13.2 / 13.3 / 13.4 are all `backlog`.

**Evidence (code survey, development @ 5e0ab3c8):** the home creates the Pixi `Application` at boot and runs a real `AmbientScene` (map generation 333–526 ms) — `client/src/main.ts` `main()`; `main.ts` (6,545 lines) statically imports the whole game; queue/lobby networking imports no Pixi (`net/connection.ts`, `net/lobby.ts`); queue → arena is a Colyseus seat reservation (`rooms/formArena.ts`); return to port is `location.reload()`; one Render service with `express.static` (`server/src/app.config.ts:146`); no store (`NullWriter`); `/liveness` counts this process only (`metrics.ts:285`); `MatchRecord` is already built server-side at match end (`game/matchRecord.ts`). `@colyseus/redis-presence` / `redis-driver` are installed and unused; `isStandaloneMatchMaker`, `publicAddress` and `selectProcessIdToCreateRoom` exist in the installed `@colyseus/core` 0.18.13.

**Server weight (measured 2026-12-01).** The match tick is 20 Hz (`CONFIG.tick.simDtMs: 50`, `shared/src/constants.ts:3141`); every client gets its own fog-filtered frame each step (`ArenaRoom.ts:1446`); queue and lobby rooms tick at 1 Hz. One 16-hull match (1 idle captain + 15 bots, seed 7, 90 s, `tickCost.mjs` under the V8 profiler, an M-series Mac, from source): mean 7.6 ms / p99 22.6 ms per tick (recorded runs Nov 16–23: mean 4.1–8.7 ms). CPU split of the tick work: **seeing** (per-hull perception — radar shadows, silhouettes, island index, fog, frames) **64%**, **bot decision-making** **18%**, simulation 8%, rules 7%, GC 2%. Bots see through the same `observe` a human's frame is built from, so a 16-human match costs roughly 80–85% of a bot-filled one, plus encoding and sending 16 frames. Matches per 1-CPU Render server are measured in 13.3, not assumed.

## 2. Impact Analysis

### The August hosting notes, re-checked (research 2026-11-30)

| Note (game-architecture.md § Hosting Posture, AR1) | Now |
|---|---|
| Render autoscaling / several instances of ONE service breaks seat reservations | **Still true for game servers** (each WebSocket goes to a random instance under one hostname). Never scale a game service past one instance. Stateless HTTP — the Meta API — is unaffected. |
| Render cannot host Colyseus scale-out | **Wrong now.** Several Render services, each with its own domain as its Colyseus `publicAddress`, sharing one Redis, is the Colyseus-native model; the seat names the server. |
| Matchmaking is not a separable service | **Wrong now.** Colyseus 0.18 can run a process that matchmakes over HTTP and hosts no rooms; room placement is a hook (`selectProcessIdToCreateRoom`). |
| Presence / Driver are injectable | **True**, and the Redis packages are already installed. |

### Epic impact

| Epic | Impact |
|---|---|
| **Epic 13 The Front Door → The Website** | Re-cut. 13.1 stays done. Old 13.2 Ship Select / 13.3 Settings **cancelled — folded**. Old 13.4 Publisher Approval → **13.8**. New: **13.2 The Site, Designed**, **13.3 Three Services**, **13.4 The Site Shell**, **13.5 The Play Flow**, **13.6 Settings**, **13.7 The Content Pages**. |
| **Epic 14 The Account** | Re-pointed at the Meta API (§4.3): the store, sign-in, history and leaderboard live there; the game servers never touch the database; match results arrive as one signed POST. + **14.13 The Leaderboard**. The dev environment is its own account realm (ruling n). |
| Closed epics | None. |

### Story impact

| Old | New | Change |
|---|---|---|
| 13.1 Crawlable Pages | 13.1 | done, unchanged |
| 13.2 Ship Select, Redesigned | — | **cancelled — folded** (13.2 design, 13.5 build) |
| 13.3 Settings, Redesigned | — | **cancelled — folded** (13.2 design, 13.6 build) |
| — | **13.2 The Site, Designed** | design pass over the whole site and the game's entry and exit; no code |
| — | **13.3 Three Services** | Portal slot, Meta API, game servers per region, Redis; two environments; runs with 13.2 |
| — | **13.4 The Site Shell** | the Portal as a static site; one frame; the game client split out and versioned |
| — | **13.5 The Play Flow** | queue / lobby as designed; the game loaded on the seat; return lands where you queued |
| — | **13.6 Settings** | one settings component: a site page and the in-match overlay |
| — | **13.7 The Content Pages** | News and Updates + home Latest News (Markdown), About, Contact, Terms, Leaderboard scaffold (unlinked) |
| 13.4 Publisher Approval | **13.8** | given the website on production |
| 14.1 / 14.2 / 14.6 / 14.7 | same numbers | re-pointed at the Meta API (§4.3) |
| — | **14.13 The Leaderboard** | accounts only |

### Technical impact

- **Client:** `main.ts` splits so no site page downloads the game; the game client is a versioned build on the Portal, loaded on the seat (the build matching the seated server). The ambient scene retires. The client calls the Meta API by URL and connects to its game server by the seat.
- **Server:** two roles from one codebase, chosen by env — META (stateless HTTP: matchmaking entry and region access, live counts, lobby resolve; later accounts) and GAME (a region's queue, lobbies and arenas); Redis presence / driver and `publicAddress` from env; nothing placed on the Meta API; counts across all servers; CORS for the Portal origin; the game server verifies login tokens itself and posts match results to the Meta API.
- **Deploy:** `render.yaml` declares two environments, each: Portal (static site), Meta API, one game server (`numInstances: 1`, own subdomain), Key Value; production from `main`, dev from `development`. Game servers never autoscale; the Meta API may.
- **Wire:** none — `PROTOCOL_VERSION` unchanged unless a story finds otherwise.

## 3. Recommended Approach — Direct Adjustment, and the architecture

**Epic 13 is re-cut in place** (its goal — an approved publisher site with the game live — is unchanged). Two tracks run at once: **design** (13.2, Eric's picks) and **services** (13.3, no design dependency). The build stories follow both.

**The architecture (Eric's three services, with the agent's adjustments he agreed 2026-12-01):**

```
Per environment (production from main, dev from development):

Portal       hullcracker.io / dev site          Render Static Site (CDN)   every page, account UI, leaderboards, news; the game client as versioned builds
Meta API     api.hullcracker.io (name TBD)      Render Web Service         stateless HTTP: matchmaking entry + region access, live counts, lobby resolve;
                                                                           later sign-in, profiles, match history, leaderboard, Postgres. May autoscale.
Game servers gs1.hullcracker.io (region "us")   Render Web Service each    the region's queue, private lobbies and arenas; 20 Hz tick; bot fill.
                                                1 CPU / 2 GB, 1 instance   Its own domain is its Colyseus publicAddress. Never autoscaled.
Redis        Render Key Value                                              shared presence + driver: rooms, counts, cross-server messages
```

1. **Lobby traffic apart from tick traffic.** Nothing slow (database, payments, sign-in) ever runs on a game server's thread. The game server verifies a player's signed login token itself (no lookup) and keeps the match in memory.
2. **Matchmaking.** The client asks the Meta API to play; the Meta API checks what this captain may join (the region; on dev, that an account with dev access is signed in) and returns where to connect. Each region's **queue and private lobbies are rooms on that region's game servers**, so the queue is a live thing with real numbers over its WebSocket (ruling e); matches form exactly as today (`formArena` → `createRoom('arena')` → seats) on the least-loaded server of the region. The seat carries that server's address; the browser connects straight to it. No proxy, no sticky sessions.
3. **The Meta API is stateless and may autoscale.** It holds no WebSocket, so Render's random instance assignment does not matter. Colyseus's matchmaker-only mode keeps its state in Redis; 13.3 proves it across two instances before relying on it.
4. **The Portal serves the game client, versioned** (ruling l). Every game server knows the exact build it runs (stamped at build time, by commit); the seat names it; the client loads that build from the Portal. The Portal keeps the previous production build next to the current one, so a release — where the Portal and the game server finish deploying at different moments — never hands a player a client that does not match their server.
5. **Match settlement.** At match end the game server sends ONE signed `POST /internal/match-result` (the `MatchRecord` it already builds) to the Meta API, which persists it and computes whatever the account layer grants. Game servers never touch the database. At match start, what a captain sails with comes from the seat (and, once accounts exist, from the Meta API / Redis).
6. **More cores = more game servers.** Node runs a process on one core; each game service is one process on a 1-CPU instance hosting several matches. Capacity grows by adding a game service (a `render.yaml` block + subdomain), $25 each. (Several processes inside one Render service would need an in-container router — unverified on Render, not needed.) How many matches fit on one server is measured in 13.3 on the dev game server itself.
7. **Two environments** (ruling m). Dev is its own realm (ruling n): its own Portal, Meta API, game server, Redis — and, from Epic 14, its own database and accounts. **Accounts are required on dev; no anonymous play there.** A dev-realm account plays only once Eric grants it dev access (his ruling of the same day: *"only accounts with "dev server access""*), from the dev admin console. **Until sign-in exists (14.2)**, dev is reached as staging is today, with a shared key — checked at the dev Meta API's door, since a static site cannot run the password page; 14.2 replaces the key with dev-realm accounts. The dev Portal sends `noindex`. The flow stays: PR → `development` → the dev environment auto-deploys → QA there → merge to `main`.
8. **Regions** stay in the design (env `HC_REGION`; today only `us`) so a future region is more game servers, not a redesign.

**Cost (Render; the $25 game server is confirmed by Eric's bill, the rest is list pricing to check when the services are created):**

| Service | Production | Dev |
|---|---|---|
| Portal (static site) | $0 | $0 |
| Meta API (smallest instance) | ~$7 | ~$7 |
| Game server (1 CPU / 2 GB) | $25 | $25 |
| Redis (Key Value) | ~$10 | $0–10 |
| **Per environment** | **~$42** | **~$32–42** |

**~$74–84/mo against $110 today** (production 2 CPU / 4 GB $85 — one core mostly idle, the server being one Node process — plus staging $25). Not included: the Epic 14 Postgres per environment (priced at 14.1); a Render Pro workspace if the Meta API ever needs autoscaling; each added game server, $25.

**Order:** 13.2 and 13.3 in parallel → 13.4 Site Shell → 13.5 Play Flow → 13.6 Settings → 13.7 Content Pages → 13.8 Approval. The Portal cannot leave the game server (13.4) before the Meta API exists (13.3); nothing is built from a design Eric has not picked (13.2).

**Risk:** Medium-High, concentrated in 13.3 (a new topology) and 13.5 (the lazily loaded, versioned client and the seat handoff across origins). Mitigated by 13.3's opening test, the dev environment mirroring production, the socket smokes and `playCheck.mjs`. Effort: High.

**Rejected:**
- A host move — Eric: Render is cheaper for the same setup.
- Render autoscaling of a game server — it breaks seats.
- One big multi-process box — needs an unverified in-container router on Render, and is a ceiling.
- Each game server serving its own client (option G) — Eric prefers the Portal serving it (ruling l).
- One environment with a multi-version Portal and a dev region — saves ~$10–15/mo but leaves the Meta API and the site with no place to be tested before production, and Epic 14 is mostly Meta API work.
- **Nakama (Heroic Labs)**, evaluated 2026-12-01 at Eric's prompt: open-source Nakama is single-node (clustering is Nakama Enterprise, price unpublished), which defeats "add game servers"; its TypeScript runtime is the embedded ES5 goja engine, not Node, so our shared sim is unproven there and a Go rewrite would break shared-sim prediction; using it only for meta + matchmaking means a Go fleet-manager plugin, a session-trust bridge to Colyseus and two client connections; Discord sign-in is custom code either way. What it would add (leaderboards / tournaments, friends, chat, parties) is mostly not planned. Revisit if friends / parties / chat / tournaments become goals. Sources: heroiclabs.com docs (authentication, matchmaker, TypeScript runtime, architecture, session-based multiplayer), github.com/heroiclabs/nakama (Apache-2.0, v3.42.0 2026-11-03).

**Not planned — in Eric's pasted architecture, but reversing standing rulings; recorded so nothing is built silently (each needs his word first):**
- **Guest progress** (a localStorage UUID with "Link Account") — Epic 14 stores nothing for an anonymous captain, and leaderboards / unlocks are accounts-only (ruling a).
- **A shop, payments, battle pass, cosmetics for money, monetization webhooks** — standing rulings: monetization is advertising only, unlocks are never bought with money, premium colors are parked (EXPERIENCE.md § Monetization). The Meta API is where they would live if that changes.
- **MMR, rankings, replays** — none planned; what the leaderboard ranks is `[unruled]` for 14.13.

## 4. Detailed Change Proposals

### 4.1 `epics.md` — Epic List entry (line ~670)

Header → `### Epic 13: The Website *(renamed 2026-12-01 from The Front Door — `sprint-change-proposal-2026-11-30.md`; …existing history kept…)*`

Body from "*(Re-cut 2026-11-24 …)*" to the end of Standing constraints →
> *(Re-cut 2026-12-01 — `sprint-change-proposal-2026-11-30.md`.)* Every page carries its real text in the HTML (13.1, shipped). The site becomes a website around the game, designed as a whole with the game's entry and exit (the colonist.io model): a static Portal with Home (welcome, Latest News), the queue as a live thing with real numbers, How to Play, News and Updates, About, Contact, Terms, Privacy, Settings and a Leaderboard scaffold; the game client loads only when a match is filled. The servers come apart into three services — Portal, a stateless Meta API, and game servers per region sharing one Redis — in two environments (production; dev, its own account realm). The site is then carried through publisher approval to the first live interstitial on production.
> **Standing constraints:** design choices are made from rendered options in 13.2, never asked abstractly; DESIGN.md stays the token source; site pages never load the game; one version of every page; desktop sizes only; no `position:absolute` layout; Render only; game servers never autoscale (one instance each); game servers never touch the database; no visible copy without Eric's words; `PROTOCOL_VERSION` unchanged unless a story finds otherwise.

### 4.2 `epics.md` — Epic 13 body

Heading → `## Epic 13: The Website *(renamed 2026-12-01 …)*`; intro: replace the 2026-11-24 sentence with *"This epic made every page crawlable (13.1) and now builds the website around the game and splits the servers into three services: the design pass, the services, the site shell, the play flow, settings, the content pages, and approval. (Re-cut 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; epic-13 amendment 9.)"*; standing constraints as §4.1.

Old 13.2 / 13.3 / 13.4 headings struck through: `~~Story 13.2: Ship Select, Redesigned~~ — CANCELLED 2026-12-01 (folded)`, `~~Story 13.3: Settings, Redesigned~~ — CANCELLED 2026-12-01 (folded)`, `~~Story 13.4: Publisher Approval~~ — RENUMBERED 13.8 2026-12-01`; text kept as history. New stories inserted after them.

**Story 13.2: The Site, Designed** *(design pass, no code)*
> As Eric, I want to see the whole site — every page, the game's way in and way out, the navigation, the footer and the background — as rendered options before anything is built, so that it is designed once, as one thing, by my pick.
>
> **Given** the research page (2026-11-30), DESIGN.md / EXPERIENCE.md, today's home, ship select, settings, queue and lobby modals, the game's entry (boarding, countdown) and exit (results, return to port), and colonist.io / openfront.io / lichess.org as references
> **When** the design pass runs
> **Then** the agent renders options for the site as a whole — the site map and page frame (header, footer, the still of water and islands) first, then every page and state on the picked frame: Home (welcome, Latest News), the play / queue / private-lobby flow as a live thing with real numbers (openfront's live match card is one reference, not the answer), the moment the game loads, results and return, How to Play, News and Updates (list and post), About, Contact, Terms, Privacy, Settings, the Leaderboard scaffold, and the sign-in surface the dev realm needs — 2–3 options each where the choice is open; Eric picks or adjusts
> **And** settled here by picking, not asked up front: menu shape, whether and where display ads sit (Google: content pages only, ≥150 px from Play buttons, never on queue / loading screens), the queue's display, the home's content, the patch-note format if Eric is ready (else parked)
> **And** what ship select and settings offer stays unless Eric rules a change; every new visible word is Eric's
> **And** the picks are recorded in DESIGN.md (dated v5: site frame, page template, background) and EXPERIENCE.md (the site map; Journey A's first visit); desktop sizes only; no code; no PR while a candidate waits on Eric's yes.

**Story 13.3: Three Services** *(no design dependency; runs with 13.2)*
> As the operator, I want the Meta API, the game servers and Redis apart, in a production and a dev environment, so that lobby traffic never touches the tick, capacity grows by adding a game server, and every change is tested in dev first.
>
> **Given** one Render service per environment today and the architecture in §3
> **When** the services land
> **Then** an opening test on the dev environment proves: Render Key Value carries Colyseus's presence / driver (pub/sub); the matchmaker-only Meta API works across two instances; a reconnect after reload reaches the right game server; CORS from the Portal origin to the Meta API; loading a versioned client from the Portal against the seated server; and **how many full 16-hull matches one 1-CPU game server holds** (`tickCost.mjs` and a live load run on the dev game server — the number is recorded in the spec and `docs/deploy.md`). Any failure halts and is surfaced before the split
> **And** one server codebase runs as META (stateless HTTP: play entry + region access, `/liveness`, `/lobby/resolve`, `/health`) or GAME (a region's queue, lobbies and arenas) by env, with `HC_REGION`; Redis presence / driver and `publicAddress` from env (memory and same-origin when unset, so local dev and tests run as today); nothing placed on the Meta API (`selectProcessIdToCreateRoom`); `/liveness` and `/metrics` count across every server
> **And** the game server posts the `MatchRecord` as one signed `POST /internal/match-result` to the Meta API at match end (the Meta API accepts and logs it until 14.1 gives it a store); the game server never opens a database connection
> **And** `render.yaml` declares both environments — Portal slot, Meta API, one game service (`numInstances: 1`, own subdomain, 1 CPU / 2 GB) and Key Value each; production from `main`, dev from `development`; adding a game server is a documented service block + subdomain; game services never autoscale
> **And** the dev environment's door: until 14.2, a shared key checked at the dev Meta API (no queue, lobby or arena join without it), replacing `stagingGate.ts`; the dev site sends `noindex`
> **And** `docs/deploy.md` and `project-context.md` carry the new topology and flow; the agreed minimal edit of CLAUDE.md's Deploy section is proposed to Eric and applied in this PR once he OKs it and lifts the protection hook for it
> **And** the Portal keeps being served by the game server until 13.4; `matchSmoke` / `weaponsSmoke` pass first-try against the split topology locally (Meta API + two game processes + Redis); `tickCost.mjs` unchanged per arena; `PROTOCOL_VERSION` unchanged.

**Story 13.4: The Site Shell**
> As a visitor, I want every page on one frame, served fast from a static site, so that hullcracker.io reads as one website and never downloads the game to read a page.
>
> **Given** 13.2's picks and 13.3's services
> **When** the shell lands
> **Then** the Portal is a Render Static Site serving every page from one frame written into the served HTML at build time (one version of every page); How to Play and Privacy move onto it; the background still is built from the real map generator and island painter (water and islands only)
> **And** the client is split: no site page's module graph reaches `pixi.js` or the game; the game client is a versioned build (by commit) on the Portal; the previous production build stays published beside the current one; the AdSense loader and consent stay on the Portal's apex; GA4 unchanged
> **And** `robots.txt`, `sitemap.xml`, `ads.txt` are served by the Portal; the dev Portal sends `noindex`
> **And** flex / grid flow, never `position:absolute`; checked at 1366×768, 1920×1080, ~1366×480; structural tests only.

**Story 13.5: The Play Flow**
> As a captain, I want to pick my ship, join the queue or a private lobby, watch it fill with real numbers, and have the game appear the moment my match is filled, so that the site is light until I play.
>
> **Given** 13.2's picks, 13.3's services, 13.4's shell
> **When** the play flow lands
> **Then** the home welcomes and the play / queue / lobby flow is built as picked; the queue shows only real numbers off the payloads (queue-honesty rules, epic-6 amendments 41/42)
> **And** the client loads the game build the seat names, from the Portal, and creates the stage only on the seat (Solo vs AI: on the room create); the download may start while the captain waits in the queue; the seat is consumed in the same page, connecting to the game server it names
> **And** return to port lands wherever the captain joined the queue from (ruling f); resume after reload, private lobbies, the cohort-collapse requeue, the return-to-port interstitial and `HC_QUEUE_BOT_FILL` all still work; the ambient scene retires
> **And** cold load of `/` measured on a production build before and after, recorded; smokes first-try; `playCheck.mjs` in Chromium and Firefox; structural tests only.

**Story 13.6: Settings**
> As a captain, I want settings on a page of the site and the same settings on ESC in a match, organized so I can find a row and read its value.
>
> **Eric (2026-11-24):** *"Redesign of settings page so its not a garbled mess."* — **Then** one settings component, two frames (site page, in-match overlay), as picked in 13.2; every setting keeps its stored key and behavior unless Eric ruled a change; no tiny text; structural tests only.

**Story 13.7: The Content Pages**
> As a visitor (and Google's reviewer), I want the latest news, what Hullcracker is, how to reach it and the terms of use, so that the site has real content.
>
> **Then** News and Updates and the home's Latest News read ONE set of Markdown post files in the repo, written into the served HTML at build time (ruling g); posting is adding a file and deploying; each post has its own URL in the sitemap; the patch-note format follows Eric's ruling when he gives it
> **And** About, Contact and Terms are served pages as picked, every word Eric's (the agent may draft for his redline); Terms and About keep the Privacy page's third-person, no-operator-name voice unless Eric rules otherwise; the Privacy page is checked against Google's required AdSense wording (third-party vendor cookies, the opt-out link) and any gap raised
> **And** the Leaderboard page is the picked scaffold, built but NOT linked from the menu or the sitemap until 14.13 fills it (AdSense: no links to empty pages)
> **And** structural tests only; no copy pins.

**Story 13.8: Publisher Approval** *(was 13.4)* — text unchanged except "**Given** 13.1 on production" → "**Given** the website (13.1–13.7) on production", and drop the "About / Contact only if the review names one" clause.

### 4.3 `epics.md` — Epic 14

Dated notes (text otherwise whole; each reconciled at its create-story):
- **14.1** — *(2026-12-01: the store lives in the **Meta API**, not an in-process module of the game server — supersedes AR22's "zero new deployables"; one Postgres per environment (production and the dev realm); game servers never connect to it.)*
- **14.2** — *(2026-12-01: sign-in and token issue are Meta API routes, cross-origin from the Portal — CORS on `/api/*` `/auth/*`, `HC_SITE_ORIGIN` = the Portal; game servers verify the signed token themselves at their door; "the dev/staging host is account-only" becomes **the dev realm requires a dev-realm account with dev access, granted by Eric; no anonymous play on dev** (ruling n), replacing 13.3's interim key.)*
- **14.6** — *(2026-12-01: the real writer is the Meta API's handler for the game server's signed `POST /internal/match-result`; XP and tokens are computed there; nothing on the tick awaits it.)*
- **14.7** — *(2026-12-01: history routes and the admin console are served by the Meta API.)*
- **14.3, 14.4, 14.9** — *(2026-12-01: build on the site as built in Epic 13.)*

**New Story 14.13: The Leaderboard** *(built after 14.7)* — only matches sailed signed-in count; anonymous captains never appear; rows show the account's current display callsign (changeable any time, signed in or not — ruling a); what is ranked, over what window and how many rows `[unruled — Eric]` at create-story; fills 13.7's scaffold and links it into the menu and sitemap; served by the Meta API (not `PROTOCOL_VERSION`); the PII rule holds.

Epic 14 intro: "Eleven stories" → "Twelve stories (14.13 added 2026-12-01, after 14.7)"; the standing constraint "Story 7-7 stays deferred and this adds no deployable" → "*(superseded 2026-12-01: the account layer lives in the Meta API, Epic 13's second service)*".

### 4.4 GDD `gdd.md` — E13 / E14 rows

E13 → **The Website** *(was The Front Door until 2026-12-01)*; goal: "every page's text in the HTML (13.1); a website around the game designed as a whole (colonist.io model) on a static Portal; the queue as a live thing with real numbers; the game loads on the seat; three services — Portal, a stateless Meta API, game servers per region sharing Redis — in production and dev; publisher approval and the first live interstitial *(re-cut 2026-12-01 — `sprint-change-proposal-2026-11-30.md`)*"; outcome: "The site is a website; the game loads when you play; capacity grows by adding game servers; the ads can run". E14 goal gains "; the account layer lives in the Meta API; the accounts-only leaderboard (14.13)".

### 4.5 `game-architecture.md`

Append `## Amendment 2026-12-01 — The Website and Three Services (E13)`: the architecture and rules in §3 (lobby vs tick; matchmaking entry on the Meta API, queues on game servers; versioned client on the Portal; match settlement by signed POST; one process per 1-CPU game service, never autoscaled; two environments, the dev realm account-only); the §2 re-check table with sources; the server-weight measurement in §1; Nakama evaluated and declined. Stamp § Hosting Posture, D7/D8, AR1, AR22 and NFR18 with dated supersession pointers (text kept).

### 4.6 `DESIGN.md` / `EXPERIENCE.md`

None from this proposal; 13.2 records Eric's picks.

### 4.7 `epic-13-context-amendments.md` — amendment 9 (append-only)

Rulings (a)–(n) verbatim from §1, the supersessions, the §2 re-check table, the server-weight measurement, the "not planned" list, a pointer to the research page and this proposal.

### 4.8 `sprint-status.yaml`

```
epic-13: in-progress  # 2026-12-01 correct-course (sprint-change-proposal-2026-11-30.md, epic-13 amendment 9): renamed The Website; three services; <history kept>
13-1-crawlable-pages: done
13-2-ship-select-redesigned: cancelled  # 2026-12-01 folded into 13-2-the-site-designed / 13-5
13-3-settings-redesigned: cancelled  # 2026-12-01 folded into 13-2-the-site-designed / 13-6
13-4-publisher-approval: cancelled  # 2026-12-01 renumbered 13-8
13-2-the-site-designed: backlog  # design pass over the whole site + the game's entry/exit; rendered options; no code
13-3-three-services: backlog  # Portal slot, Meta API, game servers per region, Key Value; prod + dev; runs with 13-2
13-4-the-site-shell: backlog  # static Portal, one frame, versioned game client
13-5-the-play-flow: backlog  # queue/lobby as picked; game on the seat; return where you queued
13-6-settings: backlog  # one component, site page + in-match overlay
13-7-the-content-pages: backlog  # News (Markdown) + Latest News, About, Contact, Terms, Leaderboard scaffold unlinked
13-8-publisher-approval: backlog  # was 13-4
14-13-the-leaderboard: backlog  # accounts only; after 14-7
```

### 4.9 `gds-workflow-status.yaml`

`last_updated`, `correct-course` (one line), `next_expected` → "next: Epic 13 — 13-2 The Site, Designed and 13-3 Three Services (create-story each; they run in parallel)".

## 5. Implementation Handoff

**Scope: Major** — a site rebuild plus a new service architecture. This proposal is documentation only, applied by the Developer agent on `worktree-correct-course-website`, one PR to `development`, never merged without Eric.

| Who | Does |
|---|---|
| Developer agent, now | Apply §4.1–4.9 |
| `gds-create-story 13-2` → the design pass | Rendered options for the whole site; Eric picks |
| `gds-create-story 13-3` → `gds-dev-story` | Opening test, then the three services (parallel with 13.2) |
| `gds-dev-story` 13-4 → 13-7 | Build in order |
| Eric | Every pick in 13.2; every visible word; the dev key until accounts; OK on the CLAUDE.md edit 13.3 proposes; the AdSense resubmit (13.8) |

**CLAUDE.md:** 13.3 makes its Deploy section wrong. The story proposes the exact minimal edit (the three services, two environments, the dev realm's door); once Eric OKs it he lifts the protection hook for that change and it is applied in 13.3's PR (Eric 2026-12-01: the lock stops unasked edits, not agreed ones).

**Success criteria:** epics.md, the GDD rows, the architecture amendment, both trackers and amendment 9 name the same eight Epic 13 stories plus 14.13 and the Epic 14 re-pointing; nothing still says the home's look is unchanged, About/Contact wait on Google, matchmaking can't be separate, Render can't host more than one game server, the account store is an in-process module of the game server, or that the dev environment admits anonymous play.
