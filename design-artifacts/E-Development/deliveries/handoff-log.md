# Handoff log: Hullcracker.io website (WDS Phase 4 [H])

> **Renumbered 2026-12-17** (`sprint-change-proposal-2026-12-17.md`): The Account is now Epic 15. Every "Epic 14" / "14.N" below reads 15 / 15.N.

**Date packaged:** 2026-12-07 · **By:** Freya (WDS UX agent), for Eric
**Design story:** 13.2 The Site, Designed (this WDS pass is its work)
**Status:** `ready_for_handoff`. Nobody has accepted these deliveries yet. No handoff dialog has been held, and no story has been created from them.

The design is the specs in `C-UX-Scenarios/`, the design system in `D-Design-System/`, and the design log `_progress/00-design-log.md`. Eric is the requirement. Where this design and the existing Epic 13/14 story text disagree, the later Eric ruling wins. The conflicts below are listed so that a correct-course can update `epics.md` before the stories are created. This handoff does not edit `epics.md`.

> **Correct-course 2026-12-07** (`_bmad-output/planning-artifacts/sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11): the conflicts below are resolved and `epics.md` is updated (13.4–13.8, 14.2, 14.3, 14.4, 14.6–14.9, 14.13). Eric's rulings at that sitting:
> - **Ranked and leaderboards** "will come when there is a player count to support it": no ranked story, 14.13 deferred, no leaderboard scaffold in 13.7 (conflicts #10, #13), and **the Play dialog has no Ranked button** (Casual · Vs AI).
> - **Front art** is the real game capture (#4).
> - **Ad distance from PLAY** (#15) is settled when the ad is switched on, at 13.8; the gutter stays reserved and empty.
> - **Tokens** split by surface: `D-Design-System/tokens.md` for the website and the WDS-designed windows; DESIGN.md for the in-match game UI (#1).
> - The Guide is built in 13.7; 13.4 moves today's How to Play onto the frame (#5). The game's own km readouts ride with 13.7.
> - Still open, asked at each story's create-story: the agent-default rows, and open questions 3, 4, 6, 7, 11–15 below. Open questions 1 and 2 have a plan in `game-architecture.md` § Amendment 2026-12-01, "The site as designed".

---

## Deliveries

| DD | Name | Target story | Test scenario | Size (agent estimate) | Risk |
|---|---|---|---|---|---|
| [DD-001](DD-001-site-shell.yaml) | The Site Shell: top bar, footer, tokens and components, Front, plain-page frame, 404, the game page's way in and way out | **13.4 The Site Shell** | [TS-001](../test-scenarios/TS-001-site-shell.yaml) | L | high |
| [DD-002](DD-002-play-flow.yaml) | The Play Flow: Play dialog (Matchmaking + Private lobby), queued play slot, lobby page `/lobby/CODE`, ship picker, game entry and exit, ad break and marble bag | **13.5 The Play Flow** | [TS-002](../test-scenarios/TS-002-play-flow.yaml) | XL | high |
| [DD-003](DD-003-settings.yaml) | Settings: one window from the gear and from Esc | **13.6 Settings** | [TS-003](../test-scenarios/TS-003-settings.yaml) | M | medium |
| [DD-004](DD-004-content-pages.yaml) | The Content Pages: Guide (10 topics + 4 ships), News reader, About, Contact, Privacy, Terms | **13.7 The Content Pages** | [TS-004](../test-scenarios/TS-004-content-pages.yaml) | L | medium |
| [DD-005](DD-005-sign-in.yaml) | Sign-in and sign-out (the person icon and its panel) | **14.2 Sign In with Google or Discord** (Epic 14). The guest-setup carry-over touches 14.3 | [TS-005](../test-scenarios/TS-005-sign-in.yaml) | M (design surface) | medium |

**Build order:** 13.3 Three Services (no design dependency) → DD-001 / 13.4 → DD-002 / 13.5 → DD-003 / 13.6 → DD-004 / 13.7 → 13.8. DD-005 waits for 14.1. This is the order already set in `sprint-change-proposal-2026-11-30.md` §3.

**No delivery:** 13.3 Three Services (no design) and 13.8 Publisher Approval (no design; see below).

**Every DD lists:** its specs and picked mocks, its `D-Design-System/` files, the decided technical requirements (cited), testable acceptance criteria, and the rows of the design log's "Agent defaults pending Eric" table that touch it. Confirm those rows with Eric before building:

| DD | Agent-default rows to confirm |
|---|---|
| DD-001 | 4, 6, 7, 8, 31, 35, 37–47, 50, 56, 57, 58, 60, 61 |
| DD-002 | 5, 6, 9–21, 25–29, 44, 48, 49, 51, 53–56, 58, 61 |
| DD-003 | 6, 30, 48, 50, 52, 59 |
| DD-004 | 22, 23, 24, 32, 33, 34, 36, 52, 60 |
| DD-005 | 1 (first: a redirect can lose a running queue), 2, 3, 47, 50 |

---

## Epic 13 ACs that the design changes

Each row: the story and its current AC text (`_bmad-output/planning-artifacts/epics.md` or the `sprint-status.yaml` comment), the Eric ruling that changes it, and its date. These feed a correct-course before the stories are created.

| # | Story | AC text now | Ruling that changes it | Date |
|---|---|---|---|---|
| 1 | Epic 13 standing constraint | "DESIGN.md stays the token source" | The website is designed in WDS. The product brief's scope is "the whole website around the game; the in-game UI is out of scope (gds-ux)". The visual direction is "Refresh: keep the family (dark, phosphor accent, Geist, the wordmark), tuned for reading". The site's tokens now live in `D-Design-System/tokens.md`. Whether DESIGN.md stays the game-UI source and tokens.md the site's needs Eric's word | 2026-12-04 |
| 2 | 13.2 | "the picks are recorded in DESIGN.md (dated v5 …) and EXPERIENCE.md (the site map; Journey A's first visit)" | Picks are recorded in the WDS design log and specs (`design-artifacts/`), not in DESIGN.md / EXPERIENCE.md (same scope ruling as #1) | 2026-12-04 |
| 3 | 13.2 | renders "Home (welcome, Latest News) … results and return … the Leaderboard scaffold" | Front is **Layout A, one screen, no scroll**: hero, live count, How to play; no Latest News section. Leaderboard, profile, match pages and the site results page are **parked until accounts**. The site results page is reached from match history only, signed-in | 2026-12-06 (Front); 2026-12-07 (results, parked pages) |
| 4 | 13.2 and 13.4 | "a still of water and islands, no ships, radar or animation"; "the background still is built from the real map generator and island painter (water and islands only)" | **Night deck**: a full-bleed real game capture behind Front's hero (`A-Product-Brief/visual-references/hero-capture-2026-12-04.jpg`, a real Vs AI frame). Reading pages sit on a solid ground. The later pick wins, but the 2026-12-01 ruling was explicit, so confirm with Eric | 2026-12-04 (vs 2026-12-01) |
| 5 | 13.4 | "How to Play and Privacy move onto it" | How to Play becomes **the Guide**: a page per topic (ten) and per ship (four), with a double-nested top-bar dropdown and a side menu. This handoff puts the Guide in 13.7 (DD-004); 13.4 keeps the frame. Confirm the split | 2026-12-06 |
| 6 | 13.5 | "return to port lands wherever the captain joined the queue from" | Lands **wherever the player was before the match**. The site is explorable while queued, so this can be any page. After a **custom-lobby match it lands on the front page** | 2026-12-07 |
| 7 | 13.5 | "private lobbies … still work" | Create and Join by code live in the **Play dialog's Private lobby tab** (two tabs, C). The lobby is **its own page `/lobby/CODE`**, which is also the invite link and joins straight away. Join by code only; no public list; no Lobbies menu item | 2026-12-07 |
| 8 | 13.5 | "the return-to-port interstitial … still work[s]" | The break is **rate-capped by the marble bag**: one draw per match, 5 marbles / 2 black to start, tunable, decided on data. Ads only after a match, never before. This rule is new; no AC carries it yet | 2026-12-04; 2026-12-07 (bag size) |
| 9 | 13.5 | "the home welcomes and the play / queue / lobby flow is built as picked" | One **play slot** in the top bar on every page. PLAY opens the Play dialog; queued, it shows "Searching" + timer and the queues, with an X that leaves at once. The setup button opens the ship picker (name, ship, Special, horn; Confirm saves) and is disabled while queued. This supersedes "one press starts the last-used choice" | 2026-12-06 |
| 10 | 13.5 (scope gap) | (no AC) | The Play dialog shows **Ranked** (greyed for guests). Ranked and accounts are wanted before the traffic push (product brief; forge 2026-12-04). No Epic 13 or 14 story builds a ranked queue (an Epic 6 AC at `epics.md:1531` says "no ranked"; SCP 2026-11-30 says "MMR … none planned"). Needs a story or a ruling | 2026-12-06 (greyed Ranked) |
| 11 | 13.6 | "settings on a page of the site and the same settings on ESC in a match"; "one settings component, two frames (site page, in-match overlay)"; sprint-status: "one component, site page + in-match overlay" | **One window everywhere.** The site gear opens the game's own settings window over any page; **no site settings page**. The window is redesigned as **A · side tabs**, every control one 240×44 box | 2026-12-07 |
| 12 | 13.7 | "News and Updates and the home's Latest News read ONE set of Markdown post files" | Front has **no Latest News** (#3). News is **C · Reader**: list left, open post centered, ad gutter right; `/news` opens the newest post. The menu item is "News" | 2026-12-06 (Front); 2026-12-07 (News) |
| 13 | 13.7 | "the Leaderboard page is the picked scaffold, built but NOT linked" | **No scaffold was picked.** Leaderboard pages are parked until accounts (design log backlog line, 2026-12-07). Either drop this from 13.7 or design it with accounts | 2026-12-07 |
| 14 | 13.7 | "the patch-note format follows Eric's ruling when he gives it" | The picked News mock C shows a **version tag per post** ("date · version"). Whether that is Eric's full patch-note ruling is open | 2026-12-07 |
| 15 | 13.2 (ads rule) | "display ads … (Google: content pages only, ≥150 px from Play buttons, never on queue / loading screens)" | The picked plain frame (A) and News reader (C) put the 300×600 unit in a right gutter, top-aligned with the title. By agent arithmetic at 1366 wide, its top is about 70px below the bottom of the top bar's PLAY and overlaps PLAY's horizontal span, and it scrolls up under the bar. **The design may break the cited 150px rule.** Eric decides before the unit ships | 2026-12-07 (frames picked) |

Not conflicts but scope the ACs don't mention:
- **km everywhere** (Eric 2026-12-07). The guide prints hm ÷ 10. The game itself still prints hm (`client/src/util/hmText.ts`, radar, How to Play copy); that is a separate game build change.
- **Damage as % of a 1000 hp hull at Power 100 vs Armor 100** in the guide and the picker (Eric 2026-12-07).

## Epic 14 ACs that the design changes (DD-005)

Story 14.2 was written before the site design.

| # | Story | AC text now | Ruling that changes it | Date |
|---|---|---|---|---|
| 1 | 14.2 | "a `SIGN IN` row (`GOOGLE · DISCORD`, Primary Button register, 30 px) renders on the anonymous home ONLY while `/liveness` reports `account: true` — ABSENT otherwise" | Sign-in is **one fixed person icon in the top bar on every page** (amber signed out). It opens a panel with two equal 56px buttons, **Discord first, Google second**. What the icon does while accounts are off is open | 2026-12-06 (icon); 2026-12-07 (panel) |
| 2 | 14.2 | "the **Account Chip** (`LV n · n ⬢`, top-right by the settings gear, 34 px) stands …; the signed-in home is today's home + the chip" | **No name, avatar or chip ever appears in the bar** ("NOT ALLOWED. EVER."). Signing in swaps only the icon's glyph and color (green `faUserCheck`) | 2026-12-06 |
| 3 | 14.2 | "Settings gains SIGN OUT" | Sign-out is the **person icon's "Sign out?" panel** with one Confirm; the X is cancel. The settings window has no sign-out row | 2026-12-07 |
| 4 | 14.2 | "a popup closed/blocked or a provider error leaves the home anonymous and reports on the home status line in the `denied` register" | The site has no home status line. A failure or a closed popup leaves the panel open with nothing changed; the failure's words and look are open (2.1 Q2). A blocked popup redirects (agent default #1, which can lose a queue) | 2026-12-07 |
| 5 | 14.2 | dev host account-only: "the anonymous home renders the SIGN IN row and no mode buttons" | PLAY is a fixed part of the top bar on every page. What a signed-out visitor's PLAY does on the dev realm is open | 2026-12-06 |
| 6 | 14.7 | the Match History page is "reached from the account chip" | No chip exists (#2). Match history and the site results page are parked until accounts | 2026-12-06; 2026-12-07 |
| 7 | 14.3 (agrees) | "the first sign-in of a fresh account SEEDS the profile from local" | This matches 2.1's agent default #3 (guest setup carries over), so no conflict. The setup now includes Special and horn | 2026-09-09 |

---

## 13.8 Publisher Approval: no delivery; the design rules it depends on

- **Display units on static reading pages only:** one 300×600 unit in the reserved ad gutter on the plain pages and News. The guide is open (2.3 Q7). There is none on Front, the Play dialog, the lobby page or the game page (`D-Design-System/components/layout/ad-gutter.md`; plain-pages).
- **Nothing shows before approval:** the gutter stays reserved and empty, and a unit shows only once Google reports the slot filled.
- **The break lives in the game client:** H5 Games Ads `adBreak` (`client/src/ads/`), after a match only, never before, rate-capped by the marble bag. Nothing waits on an ad callback. The results-card display unit stays as it is (1.3).
- **Google's rules cited in 13.2:** content pages only; ≥150 px from Play buttons (see conflict #15); never on queue or loading screens. The design keeps ads off the play slot's queued display and off the game's loading.
- **Trust pages exist and are linked from every page's footer:** About, Contact, Privacy, Terms. The Privacy page must be checked against Google's AdSense wording (13.7 AC) and revised for accounts, sign-in and the ad break (plain-pages Q2).
- **No links to empty pages:** no Leaderboard link until it is filled (13.7 AC).

---

## Open questions (all deliveries)

| # | Question | DD | Owner |
|---|---|---|---|
| 1 | How the top bar and a running queue survive page loads while every URL is served whole (the forged idea says "swap the page under the bar"; no doc decides the mechanism) | 001, 002 | architecture, at 13.4 / 13.5 create-story |
| 2 | How `/lobby/CODE` (any code) is served by a static Portal | 002 | architecture |
| 3 | The game page's URL and its loading / connection-lost states (1.2) | 001, 002 | Eric / agents propose |
| 4 | Let's go or Create failing (2.2 Q1) | 002 | Eric |
| 5 | Who builds Ranked, and what it is (conflict #10) | 002 | Eric |
| 6 | An invite link to a dead or full lobby (3.4 Q3) | 002 | Eric |
| 7 | An empty callsign (1.1 Q8) | 002 | Eric |
| 8 | Front hero art: capture vs water-and-islands still (conflict #4) | 001 | Eric |
| 9 | Ad distance from PLAY (conflict #15); guide ad gutter (2.3 Q7) | 004 | Eric |
| 10 | Leaderboard scaffold in 13.7 (conflict #13) | 004 | Eric |
| 11 | Sign-in failure, accounts-off behavior, PLAY on the dev realm when signed out | 005 | Eric |
| 12 | The server icon's tint with several servers (1.1) | 001 | Eric |
| 13 | Phone layouts of reading pages (B12) | 001, 004 | Eric |
| 14 | Every new word (drafts; settled at build): Front lead and `<title>`, "Let's go", tab and lobby labels, picker words, sign-in words, About / Contact / Terms / 404 text, ship texts, guide copy in km | all | Eric |
| 15 | Privacy revision for accounts, sign-in and the ad break | 004, 005 | Eric |

---

## Action items

1. **Eric:** rule on the conflicts above. Then run a correct-course that updates 13.2–13.7, 14.2 and 14.7 in `epics.md` and the sprint-status comments, before any of these stories is created.
2. **Eric:** confirm, change or drop each agent default per DD (table above) at that story's create-story.
3. **Coordinator / Eric:** mark 13.2 in the trackers when Eric accepts the design. This handoff does not touch `_bmad-output/`.
4. **At each create-story:** read the DD and its TS. The DD's `target_story` is the story; its ACs and the design log are the source; nothing is built from a design Eric has not picked.
