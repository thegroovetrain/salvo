# Sprint Change Proposal — 2026-12-07: the site as designed. Stories 13.4–13.8 and Epic 14's site-facing clauses are rewritten to the WDS design; Ranked and the leaderboard wait for a player count

**Status:** APPROVED by Eric 2026-12-07 ("Yes, apply it"; gds-correct-course, batch mode; rulings R1–R5 taken by AskUserQuestion the same day; applied in the same PR — epic-13 amendment 11).
**Trigger:** Eric, 2026-12-07: `/gds-correct-course just did a round of WDS to design the static site and shit. Time to correct course.` Story 13.2 The Site, Designed landed as a WDS pass (PR #402, `design-artifacts/`). Its handoff log (`design-artifacts/E-Development/deliveries/handoff-log.md`) lists 15 Epic 13 clauses and 7 Epic 14 clauses that Eric's 2026-12-04 to 12-07 design rulings changed.
**Amends:** `sprint-change-proposal-2026-11-30.md` (Stories 13.4–13.8, 14.2, 14.3, 14.4, 14.6, 14.7, 14.9, 14.13) and the forged idea's queue order. The three-services plan (`sprint-change-proposal-2026-12-02.md`, Story 13.3) is unchanged.
**Author:** Developer agent with Eric

---

## 1. Issue Summary

Stories 13.4–13.7 were written on 2026-12-01, before the site was designed. They promised "built as picked" and guessed at the picks. The design pass then ran for four days and Eric picked from rendered options. The story text now disagrees with the design in 22 places. Nothing is lost: every affected story is `backlog`, and no story has been created from the old text.

**Issue type:** new requirements from the stakeholder (the design picks). Evidence: the handoff log's two conflict tables; the design log's dated rulings (`design-artifacts/_progress/00-design-log.md`).

### Rulings taken at this correct-course (Eric, 2026-12-07, AskUserQuestion)

| # | Question | Eric's answer |
|---|---|---|
| R1 | Who builds Ranked? | *"Ranked queues and leaderboards will come when there is a player count to support it."* No ranked story is added. Story 14.13 The Leaderboard is deferred. Supersedes the forge's "Ranked with accounts exists before the traffic push". |
| R2 | The Ranked button in the picked Play dialog | **Leave Ranked out.** The dialog shows Casual and Vs AI. The button returns with the story that builds ranked. |
| R3 | Front's background | **The real game screenshot** (the Night deck pick, 2026-12-04). Supersedes "a still of water and islands, no ships" (2026-12-01). Reading pages sit on a solid ground. |
| R4 | The ad column sits about 70 px below PLAY at 1366 wide; the story text cites a 150 px rule | **Settle it when the ad is switched on.** The column stays reserved and empty; 13.8 checks Google's rule as it reads then and, if the layout fails, Eric picks from rendered fixes. |
| R5 | Which file holds the tokens | **Split by surface.** `design-artifacts/D-Design-System/tokens.md` is the source for the website and the windows designed in the WDS pass (settings window, ship picker, Play dialog). `DESIGN.md` stays the source for the in-match game UI. |

### Settled by Eric's design picks (no question needed)

Each is dated in the design log; the handoff log's conflict number is in brackets.

- **Front** is Layout A: one screen, no scroll, no Latest News section [3, 12].
- **Picks are recorded in `design-artifacts/`**, not in DESIGN.md / EXPERIENCE.md [2].
- **How to Play becomes the Guide**: a page per topic (ten) and per ship (four) [5].
- **Return to Port** lands on the page the player was on before the match; after a custom-lobby match, the front page [6].
- **Private lobbies**: Create and Join by code live in the Play dialog's second tab; the lobby is its own page `/lobby/CODE`, which is also the invite link [7].
- **The ad break** is capped by the marble bag: one draw per match, 5 marbles with 2 black to start, tunable [8].
- **One play slot** in the top bar on every page; PLAY opens the dialog (supersedes "one press starts the last-used choice") [9].
- **Settings is one window everywhere**; no site settings page [11].
- **News** is the reader layout; a post shows date and version [12, 14].
- **Leaderboard, profile, match history and the site results page** are parked until accounts are designed [3, 13].
- **Sign-in** is the top bar's person icon and its panel; no name, avatar, level or chip ever appears in the bar; sign-out is the icon's panel, not a settings row [Epic 14: 1–3].
- **Every distance a player reads is in km**, on the site and in the game.

## 2. Impact Analysis

### Checklist record

| Item | Status | Finding |
|---|---|---|
| 1.1 Trigger story | [x] | 13.2 The Site, Designed (done, PR #402) |
| 1.2 Core problem | [x] | New requirements: the design picks differ from the 2026-12-01 story text |
| 1.3 Evidence | [x] | handoff-log.md conflict tables; design log rulings |
| 2.1 Current epic | [x] | Epic 13 can be completed; five stories need new ACs |
| 2.2 Epic-level changes | [x] | Epic 13: standing constraints (token source). Epic 14: 14.13 deferred; site-facing clauses of 14.2 / 14.7 replaced; four stories get a design-first note |
| 2.3 Remaining epics | [x] | Only Epic 14 is affected |
| 2.4 New or obsolete epics | [x] | None. No ranked epic (R1) |
| 2.5 Order | [x] | Unchanged: 13.3 → 13.4 → 13.5 → 13.6 → 13.7 → 13.8 |
| 3.1 GDD | [x] | E13 and E14 rows get dated stamps |
| 3.2 Architecture | [x] | § Amendment 2026-12-01 gains "the site as designed" (§4.9) |
| 3.3 UI/UX | [x] | The WDS design is the source; the Play dialog spec gets the R2 stamp |
| 3.4 Other artifacts | [x] | Both trackers; epic-13 amendment 11; forged idea stamp |
| 4.1 Direct adjustment | Viable | Chosen. Effort low (docs), risk low |
| 4.2 Rollback | Not viable | Nothing built to roll back |
| 4.3 MVP review | N/A | Scope is not reduced beyond R1 |
| 6.3 Approval | [x] | Eric 2026-12-07: "Yes, apply it" |
| 6.4 sprint-status | [x] | Applied (§4.11) |

### Epic and story impact

| Item | Change |
|---|---|
| Epic 13 entry and standing constraints | Site description matches the design; token source split (R5); the design folder named as the stories' input |
| 13.2 The Site, Designed | Dated note: done as a WDS pass; where its picks are recorded; what differs from its text |
| **13.4 The Site Shell** | ACs rewritten from DD-001 (§4.2) |
| **13.5 The Play Flow** | ACs rewritten from DD-002, without Ranked (§4.3) |
| **13.6 Settings** | ACs rewritten from DD-003: one window (§4.4) |
| **13.7 The Content Pages** | ACs rewritten from DD-004: the Guide, News reader, trust pages; no leaderboard scaffold; km in the game (§4.5) |
| 13.8 Publisher Approval | One AC added: the ad-distance check before a display ad is switched on (R4) (§4.6) |
| **14.2 Sign In** | Client clauses replaced from DD-005 (§4.7) |
| 14.3, 14.4, 14.6, 14.8, 14.9 | Dated notes: they build on the site as designed; account pages are designed before their create-story (§4.8) |
| 14.7 Match History | "reached from the account chip" struck; the page is designed with accounts (§4.8) |
| **14.13 The Leaderboard** | **Deferred** (R1) |

### What the design leaves open

These are not decided here. Each has an owner and a point where it is asked.

| Open | Asked at |
|---|---|
| The 61 "Agent defaults pending Eric" rows in the design log | the create-story of the story that builds them (rows per story are in the handoff log) |
| What happens when Let's go or Create fails; an invite link to a dead or full lobby; an empty callsign; the game page's URL | 13.5 create-story |
| Whether guide pages carry the ad column | 13.7 create-story |
| Every new word (drafts in the specs) | at build, per Eric's 2026-12-07 ruling |
| Sign-in failure look; what the person icon does while accounts are off; what a signed-out PLAY does on the dev realm; popup blocked | 14.2 create-story |
| Phone layouts of the reading pages. The brief says reading pages work on phones (Eric 2026-12-04); no phone layout was designed, and Epic 13 says desktop sizes only | Not built by these stories. Needs a design pass with rendered options first |
| The tint of the server icon with several servers | when a second game server exists |

### Technical impact

No code changes in this proposal. For the stories: the Portal needs one rewrite rule (`/lobby/*`) and a not-found page; in-site page moves swap content under the top bar so a running queue survives; the game mounts in the same document on the seat. See §4.9.

## 3. Recommended Approach — Direct Adjustment

Rewrite the ACs of 13.4–13.7 from their design deliveries, add one AC to 13.8, replace the site-facing clauses of 14.2 and 14.7, defer 14.13, and stamp the rest. Story order, 13.3 and the three-services plan do not change.

- **Effort:** low. Documentation only.
- **Risk:** low for this change. The build risk the design log names stays with the stories: 13.4 and 13.5 are the first time the Portal leaves the game server.
- **Timeline:** none added. Removing Ranked and the leaderboard scaffold takes work out of 13.5, 13.7 and Epic 14.

## 4. Detailed Change Proposals

### 4.1 `epics.md` — Epic 13 list entry, body and Story 13.2 note

**Epic list entry** — OLD: "a static Portal with Home (welcome, Latest News), the queue as a live thing with real numbers, How to Play, News and Updates, About, Contact, Terms, Privacy, Settings and a Leaderboard scaffold". NEW: "a static Portal with a one-screen Front, one play slot in the top bar on every page (the Play dialog, a live queue display, the lobby page), the Guide, News, About, Contact, Terms and Privacy, and one settings window *(amended 2026-12-07 — `sprint-change-proposal-2026-12-07.md`: as designed in 13.2; no Latest News on Front; the leaderboard is deferred)*".

**Standing constraints** — OLD: "DESIGN.md stays the token source". NEW: "the website's tokens and components are `design-artifacts/D-Design-System/` (`tokens.md`), which also covers the windows designed in the WDS pass (settings, ship picker, Play dialog); DESIGN.md stays the source for the in-match game UI *(amended 2026-12-07 — epic-13 amendment 11)*". Added: "each of 13.4–13.7 is built from its design delivery (`design-artifacts/E-Development/deliveries/DD-00N`) and test scenario; its create-story confirms that delivery's 'Agent defaults pending Eric' rows with Eric first; nothing is built from a design Eric has not picked".

**Story 13.2** — dated note under the heading: done 2026-12-07 (PR #402) as a WDS pass. The picks are recorded in `design-artifacts/`, not in DESIGN.md / EXPERIENCE.md. Where they differ from the text below: Front is one screen with no Latest News over a real game capture; the leaderboard scaffold was not designed (deferred); the ad-distance rule is checked at 13.8. Text kept as history.

### 4.2 `epics.md` — Story 13.4 The Site Shell (ACs rewritten; the 2026-12-01 text kept as history)

**Given** design delivery DD-001 (`1.1-front`, `plain-pages`, the `1.2-game-page` shell, `D-Design-System/`), its test scenario TS-001, and 13.3's services
**When** the shell lands
**Then** the Portal is a Render Static Site serving every URL as a whole page on one frame written into the served HTML at build time (one version of every page — epic-13 amendment 3); the frame is the top bar (wordmark, Home · Guide · News with the Guide dropdown, the setup button, the play slot, the server icon, the person icon, the gear) and the footer (About · Contact · Privacy · Terms) on every page but the game; nothing in the bar or footer resizes or moves when its state, text or data changes
**And** Front is Layout A: one screen with no scroll at 1366×768 — headline, lead line, the live count (`— online` when it can't be fetched), the How to play link — over the real game capture (`A-Product-Brief/visual-references/hero-capture-2026-12-04.jpg`), sized and compressed for the load budget; no Latest News section; reading pages sit on a solid ground *(Eric 2026-12-07: the capture, not the water-and-islands still)*
**And** the plain-page frame (text column, gap, the reserved ad column — empty) and the 404 page (plain frame, working top bar) are built; today's How to Play and Privacy move onto the plain frame with their text as it is (the Guide replaces How to Play in 13.7)
**And** the live count and the server tooltip read the Meta API (`/liveness` across every server)
**And** in-site links swap the page under the top bar, so the bar is never torn down (13.5's queue rides on this); every URL still answers whole, and with scripting off a link is an ordinary link (`game-architecture.md` § Amendment 2026-12-01, "the site as designed")
**And** the game stays playable at every merge: until 13.5, PLAY goes to today's game client on its own URL with today's queue, lobby and ship select unchanged; until 13.6 the gear opens nothing new on site pages; the person icon holds its fixed slot, and what it does before sign-in exists is `[unruled — Eric]` at create-story
**And** the client is split: no site page's module graph reaches `pixi.js` or the game; the game client is a versioned build (by commit) on the Portal; the previous production build stays published beside the current one; the AdSense loader and consent stay on the Portal's apex; GA4 unchanged
**And** `robots.txt`, `sitemap.xml`, `ads.txt` are served by the Portal; the dev Portal sends `noindex`; the one-process mode (production, local, tests) serves the same pages
**And** colors, type, spacing and radii come from `tokens.md`; no text under 14 px; flex / grid flow, never `position:absolute`; checked at 1366×768, 1920×1080, ~1366×480; structural tests only.

### 4.3 `epics.md` — Story 13.5 The Play Flow (ACs rewritten; the 2026-12-01 text kept as history)

User story → *I want to press PLAY on any page, pick how to play, keep reading while the queue runs, and have the game appear the moment my match is filled, so that the site is light until I play.*

**Given** design delivery DD-002 (`2.2-play-dialog`, `3.4-lobby`, the play slot, setup button and ship picker of `1.1-front`, `1.2-game-page`, `1.3-ad-break`), TS-002, 13.3's services and 13.4's shell
**When** the play flow lands
**Then** PLAY opens the Play dialog: two equal tabs, Matchmaking and Private lobby, one size on both. Matchmaking: exactly one kind picked of **Casual · Vs AI** — **no Ranked** *(Eric 2026-12-07: ranked comes when there is a player count to support it; the button returns with the story that builds it)* — then the size ticks that exist for that kind (Solo today), then Let's go
**And** Let's go joins a queue for every ticked size, closes the dialog and turns the play slot into its queued display in the same box: "Searching" and a timer, the queues, and an X that leaves every queue at once with no confirm; the queue shows only real numbers off the payloads (queue-honesty rules, epic-6 amendments 41/42)
**And** while queued the captain moves between pages with the queue still running, and the setup button is disabled at the same size
**And** the Private lobby tab: Create makes a lobby with the captain as host and loads `/lobby/CODE`; Join by code takes six letters and loads the lobby, or shows today's answer on a reserved line while the field keeps the code. `/lobby/CODE` is the lobby page and the invite link, and opening it joins straight away. The page is two columns as picked; today's lobby rules carry over unchanged (16 berths, Ready, the countdown, host-only Start now, the host passing on leave). Join by code only: no public list, no Lobbies menu item
**And** the setup button opens the ship picker as locked: name, ship, Special, horn; Confirm saves and the top bar shows the new setup at once; Cancel, X or Esc keep the old one. Ship numbers come from the game's own functions (`effectiveStats`, turret placement), never typed; damage reads as a % of a 1000 hp hull at Power 100 against Armor 100. It replaces today's ship select layer
**And** the client loads the game build the seat names, from the Portal, and creates the stage only on the seat (Vs AI: on the room create); the download may start while the captain waits; the seat is consumed in the same page; the game replaces the site page, full window, with no site top bar, and the URL of the page the captain was on is kept
**And** the way out: Return to Port or Abandon match draws one marble from the bag (5 marbles, 2 black to start, a tunable value; drawn without replacement, refilled when empty, kept per browser). Black: Google's interstitial (H5 Games Ads `adBreak`, in the game client), then the remembered page. White: straight to the remembered page. After a custom-lobby match: the front page. A blocked, unfilled or unanswered ad goes straight on; no ad ever shows before a match; nothing waits on an ad callback
**And** whether a break was drawn is recorded with the match's end, so the share of captains who play a second match can be read with and without a break (`1.3-ad-break`, "Measure")
**And** resume after reload, the cohort-collapse requeue and `HC_QUEUE_BOT_FILL` still work, split (the dev stack) and as one process (production, local); the ambient scene, today's home, queue modal, lobby modal and ship select layer retire
**And** `[unruled — Eric]` at create-story: what shows when Let's go or Create fails; an invite link to a dead or full lobby; an empty callsign; the game page's URL
**And** cold load of `/` measured on a production build before and after, recorded; smokes first-try; `playCheck.mjs` in Chromium and Firefox; fixed sizes hold at 1366×768, 1920×1080, ~1366×480; structural tests only.

### 4.4 `epics.md` — Story 13.6 Settings (ACs rewritten; the 2026-12-01 text kept as history)

User story → *I want one settings window, the same from the gear on any page and from Esc in a match, organized so I can find a row and read its value, so that it is not a garbled mess, wherever I open it.*

**Given** design delivery DD-003 (`settings-window`), TS-003, and today's `SettingsOverlay` (`ui/settings.ts`)
**When** settings lands
**Then** the gear opens the settings window over the current page on every site page, and Esc opens the same window in a live match — one window, one component, never two copies; there is no site settings page *(Eric 2026-12-07)*
**And** the window is the picked layout A: four side tabs (Display · Sound · Controls · Privacy), one row per setting, every control the same box size, the window one size on every tab and in both places; Reset settings and Abandon match (live match only; its spot stays empty on site pages) keep today's two-step confirm on the button
**And** every setting keeps its stored key and behavior; none is added, removed or renamed; changes apply and save at once; in a match the game keeps running underneath and sim keys are held off while the window is open
**And** the gear on a reading page opens the window without pulling `pixi.js` or the game into that page
**And** the window has no sign-out row (sign-out is the person icon's panel, 14.2); the key list stays read-only until 14.9
**And** no text under 14 px; checked at 1366×768, 1920×1080, ~1366×480 (a window too short scrolls its body inside and never resizes); structural tests only.

### 4.5 `epics.md` — Story 13.7 The Content Pages (ACs rewritten; the 2026-12-01 text kept as history)

User story → *I want a guide to the game, the news, what Hullcracker is, how to reach it and the terms of use, so that the site has real content.*

**Given** design delivery DD-004 (`2.3-guide`, `plain-pages`), TS-004, and 13.4's shell
**When** the content pages land
**Then** the Guide replaces How to Play: `/guide`, a page per topic (ten) at `/guide/<topic>` and a page per ship (four) at `/guide/ships/<ship>`, each with the side menu showing the whole tree, the breadcrumb, its H1 and lead; weapon entries sit beside their tier tables; a ship page uses the ship picker's own stat block plus the ship's text
**And** guide numbers come from the game's own functions at build time (`effectiveStats`, the How to Play table builder), never typed; damage reads as a % of a 1000 hp hull at Power 100 against Armor 100
**And** every distance a player reads is in km — in the guide AND in the game (cards, tooltips, the radar readout; `client/src/util/hmText.ts`); hm stays internal *(Eric 2026-12-07)*
**And** News is the reader as picked: the post list, the open post, the reserved ad column; `/news` opens the newest post and `/news/<slug>` any post; posts are ONE set of Markdown files in the repo, written into the served HTML at build time; posting is adding a file and deploying; each post has its own URL in the sitemap and shows its date and, when it has one, its version. Front carries no Latest News
**And** About, Contact, Privacy and Terms sit in the plain frame, every word Eric's (the agent may draft for his redline); Contact shows Discord, Reddit and an email address as text; Terms and About keep the Privacy page's third-person, no-operator-name voice unless Eric rules otherwise; the Privacy page is checked against Google's required AdSense wording (third-party vendor cookies, the opt-out link) and covers the after-match ad break; any gap is raised
**And** every guide page and post has its own `<title>`, meta description and sitemap entry; the old How to Play URL leads to the Guide
**And** no leaderboard page is built *(Eric 2026-12-07: leaderboards wait for a player count; 14.13 deferred)*; the ad column stays reserved and empty on every page (a unit is switched on in 13.8); whether guide pages carry the column is `[unruled — Eric]` at create-story
**And** the side menu never collapses and tables keep their column widths; no text under 14 px; checked at 1366×768, 1920×1080, ~1366×480; structural tests only, no copy pins.

### 4.6 `epics.md` — Story 13.8 Publisher Approval (one AC added)

**And** before any display unit is switched on, its placement is checked against Google's placement rules as they read then (the 13.2 research cited at least 150 px between an ad and a Play button; the picked reading frame and News reader put the unit about 70 px below the top bar's PLAY at 1366 wide); if the layout fails, the agent renders fix options and Eric picks; until then the ad column stays reserved and empty *(Eric 2026-12-07)*.

### 4.7 `epics.md` — Story 14.2 Sign In (client clauses replaced; server clauses unchanged)

OLD (AC 5): "the client: a `SIGN IN` row (`GOOGLE · DISCORD`, Primary Button register, 30 px) renders on the anonymous home ONLY while `/liveness` reports `account: true` — ABSENT otherwise, never disabled; a popup closed/blocked or a provider error leaves the home anonymous and reports on the home status line in the `denied` register; signed in, the row is absent and the **Account Chip** (`LV n · n ⬢`, …) stands …; the signed-in home is today's home + the chip and NOTHING else"

NEW: "the client (design delivery DD-005, `2.1-sign-in`): the top bar's person icon is the sign-in surface on every page. Signed out it is amber and opens a panel under it with two equal buttons, Discord first, Google second; on success the panel closes and the icon turns to its signed-in glyph in phosphor in the same slot. **No name, avatar, level or chip ever appears in the bar** *(Eric 2026-12-06)*. A provider failure or a closed popup leaves the panel open and nothing changed. `[unruled — Eric]` at create-story: the failure's words and look; what the icon does while `/liveness` reports `account: false`; a blocked popup (the design's default, a full-page redirect, would lose a running queue)"

OLD (AC 6): "Settings gains SIGN OUT; …" NEW: "signed in, the person icon opens 'Sign out?' with one Confirm, and the X is cancel; the settings window gains no sign-out row *(Eric 2026-12-07)*; …" (rest of the clause unchanged).

OLD (AC 7, in part): "the anonymous home renders the SIGN IN row and no mode buttons". NEW: "what a signed-out visitor's PLAY does on the dev realm is `[unruled — Eric]` at create-story (PLAY is a fixed part of the top bar on every page)".

### 4.8 `epics.md` — Epic 14 notes

- **Epic 14 intro:** 14.13 deferred 2026-12-07; the account pages (profile, match history, the site results page, the unlock surface) were parked by the site design and are designed, with rendered options, before the stories that build them are created.
- **14.3** *(2026-12-07: settings is the one settings window (13.6), not a page; the setup that follows the account is callsign, ship, Special and horn (the ship picker, 13.5).)*
- **14.4** *(2026-12-07: the ship picker is built by 13.5 as designed. This story's text predates it (class tiles, the gun picker, the Class Chip, "returns to home"). It is re-cut after the account pages are designed; what remains is what an account adds to the picker.)*
- **14.6** *(2026-12-07: no account chip exists and none may appear in the top bar. Where level and tokens show is designed with the account pages.)*
- **14.7** — "reached from the account chip" struck → "reached as designed with the account pages; the site results page is reached from match history only, signed-in *(Eric 2026-12-07)*".
- **14.8, 14.9** *(2026-12-07: build on the one settings window (13.6); 14.9's editor is its Controls tab.)*
- **14.13 The Leaderboard** — heading stamped **DEFERRED 2026-12-07**: Eric, *"Ranked queues and leaderboards will come when there is a player count to support it."* 13.7 builds no scaffold; when revived, the story designs and builds its page whole. Text kept.

### 4.9 `game-architecture.md` — § Amendment 2026-12-01, new sub-section "The site as designed (2026-12-07)"

The design asks three things of the Portal that no document had decided. The plan:

1. **Moving between pages.** A click on an in-site link fetches the target URL's served HTML and swaps the page region under the top bar (content, title, history entry). The top bar's module, and the queue's WebSocket inside it, is never torn down. Every URL still answers with its whole page, so a crawler, a first visit and a reader with scripting off get the same page. A full reload while queued resumes as it does today.
2. **The game.** On the seat, the same document hides the frame and mounts the versioned game build loaded from the Portal (the seat is consumed in the same page, as 13.5 already says). Return to Port is a real load of the remembered page, which also drops the game's memory. The game page's URL is settled at 13.5's create-story.
3. **`/lobby/CODE` and not-found.** One lobby page is served for every code: the Portal rewrites `/lobby/*` to it (one rewrite rule in `render.yaml`; the same rule in the one-process server and on any later host), and the page reads the code from the URL. It sends `noindex`. An unknown URL gets the 404 page with a real 404 status.

Also: the Portal row's "leaderboards" is marked deferred (2026-12-07).

### 4.10 Other documents

- **GDD `gdd.md`** — E13 row: dated stamp "as designed in 13.2 (WDS, `design-artifacts/`): one play slot on every page, the Guide, the lobby page; ranked and the leaderboard wait for a player count". E14 row: "the accounts-only leaderboard (14.13) is added" → "deferred 2026-12-07".
- **`epic-13-context-amendments.md`** — amendment 11 (append-only): R1–R5 verbatim, the settled picks, what will bite the next agent.
- **`forge/website-ux-shape/forged-idea.md`** — one dated line: queue order amended (ranked waits for a player count; the Play dialog has no Ranked button).
- **`design-artifacts/`** — `handoff-log.md`: a dated block with R1–R5 and "conflicts resolved by `sprint-change-proposal-2026-12-07.md`"; `2.2-play-dialog.md` and `DD-002`: the R2 stamp (no Ranked); `DD-001`: R3; `DD-004`: R1, R4; design log: one Log line.
- **`sprint-change-proposal-2026-11-30.md`** — one line under its Status: amended 2026-12-07.

### 4.11 Trackers

- **`sprint-status.yaml`** — `epic-13` stamp; comments on `13-4` … `13-8` rewritten to the design; `14-13-the-leaderboard: deferred`; `epic-14` stamp.
- **`gds-workflow-status.yaml`** — `last_updated`, `correct-course` and `next_expected` one-line stamps. Next: create-story 13-4 (13-3 runs in parallel).

## 5. Implementation Handoff

**Scope: Moderate** — five stories' ACs rewritten, one story deferred, Epic 14 stamped; no epic re-cut, no code. Applied by the Developer agent on `correct-course-site-designed`, one PR to `development`, never merged without Eric.

| Who | Does |
|---|---|
| Developer agent, now | Apply §4.1–4.11 |
| `gds-create-story 13-4` … `13-7` | Read the story's DD and TS; confirm its agent-default rows and `[unruled]` items with Eric; then build |
| A design pass (WDS), before Epic 14's account pages | Profile, match history, the site results page, the unlock surface, where level and tokens show |
| Eric | Words at build time; the ad-distance pick at 13.8 if the layout fails; phone layouts of reading pages if and when he wants them designed |

**Success criteria:** `epics.md`, the architecture amendment, the GDD rows, amendment 11, the design handoff and both trackers agree with the design. No story text still promises a Latest News section on Front, a water-and-islands still, a site settings page, a leaderboard scaffold, a Ranked button, an account chip or a sign-out row in settings.
