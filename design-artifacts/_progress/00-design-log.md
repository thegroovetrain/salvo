# Design Log

**Project:** Hullcracker.io website
**Started:** 2026-12-04
**Method:** Whiteport Design Studio (WDS)

---

## Backlog

> Business-value items. Add links to detail files if needed.

- [x] Complete product brief — Phase 1 (2026-12-04)
- [x] Define trigger map — Phase 2 (2026-12-04)
- [x] Create user scenarios — Phase 3 (2026-12-05)
- [x] UX design — Phase 4, launch pages (2026-12-07); account pages (match history, results page, leaderboard, profile, store) parked until accounts; words settled at build time

---

## Current

| Task | Started | Agent |
|------|---------|-------|
| — | — | — |

**Rules:** Mark what you start. Complete it when done (move to Log). One task at a time per agent.

---

## Agent defaults pending Eric (confirm at build)

> Every "**Agent default (not ruled):**" in the specs, in one place. None is an Eric ruling. Confirm, change or drop each at build, then mark the spec line as ruled. Line numbers as of 2026-12-07.

| # | Where (file:line, under `design-artifacts/`) | Default | Why |
|---|---|---|---|
| 1 | `C-UX-Scenarios/02-rory-queues-ranked/2.1-sign-in/2.1-sign-in.md:88` | **Popup blocked → full-page redirect** back to the same page | the only way to finish sign-in when a browser blocks popups. **Risk: a redirect would lose a running queue** (a player who signs in while queued loses their place) |
| 2 | `C-UX-Scenarios/02-rory-queues-ranked/2.1-sign-in/2.1-sign-in.md:86` | Sign-in opens the provider in a popup | keeps the page, so a running queue survives |
| 3 | `C-UX-Scenarios/02-rory-queues-ranked/2.1-sign-in/2.1-sign-in.md:90` | A guest's saved name, ship, Special and horn carry over on first sign-in | no setup lost at sign-up |
| 4 | `C-UX-Scenarios/01-rorys-first-match/1.1-front/1.1-front.md:222` | Guide dropdown opens on hover/focus; a click on "Guide" goes to `/guide`; arrow keys move, Right opens Ships | 2.3 rules the double-nested dropdown but not how it opens |
| 5 | `C-UX-Scenarios/01-rorys-first-match/1.1-front/1.1-front.md:233, :279, :405; 3.4-lobby.md:58, :106` | Ship button and play slot disabled (40%, same size) while in a lobby | a lobby is a match in waiting, like a queue |
| 6 | `C-UX-Scenarios/01-rorys-first-match/1.1-front/1.1-front.md:247; 2.2-play-dialog.md:109; settings-window.md:42; D-Design-System/components/layout/modal-window.md` | Modal height = the fixed height or the window height minus the top bar minus 24px above and below, whichever is smaller; the body scrolls inside; never resizes or moves while open (in a match: window height minus 48px) | Eric's test sizes (1366×768, short ~480) are shorter than the settings window |
| 7 | `C-UX-Scenarios/01-rorys-first-match/1.2-game-page/1.2-game-page.md:24` | Game page: noindex | a match is not a landing page |
| 8 | `C-UX-Scenarios/01-rorys-first-match/1.2-game-page/1.2-game-page.md:53` | No site top bar during a match, as today | today's behavior kept |
| 9 | `C-UX-Scenarios/01-rorys-first-match/1.3-ad-break/1.3-ad-break.md:55` | Abandon match draws a marble too | both are ways out of a finished match |
| 10 | `C-UX-Scenarios/01-rorys-first-match/1.3-ad-break/1.3-ad-break.md:58` | Before ad approval the draw still happens | so the numbers are real from launch |
| 11 | `C-UX-Scenarios/01-rorys-first-match/1.3-ad-break/1.3-ad-break.md:61` | Every finished match draws, whatever the kind (custom lobby included) | no rule says otherwise |
| 12 | `C-UX-Scenarios/01-rorys-first-match/1.3-ad-break/1.3-ad-break.md:62` | The bag is kept per browser (guests and signed-in alike) | guests have no account to keep it on |
| 13 | `C-UX-Scenarios/01-rorys-first-match/1.3-ad-break/1.3-ad-break.md:63` | The no-ads package, when it exists, skips the draw | what the package is for |
| 14 | `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md:71` | The Play dialog opens on the Matchmaking tab | most plays are matchmaking |
| 15 | `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md:72` | Matchmaking opens on the last pick; Casual · Solo the first time | fewest clicks for a returning player |
| 16 | `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md:197` | Size ticks are equal fixed-width boxes | Eric's equal-siblings, no-resize rule |
| 17 | `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md:199` | The last ticked size can't be unticked | Let's go always has a queue |
| 18 | `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md:235` | Code field shows letters uppercase as typed; other characters ignored; Enter = Join at six letters | today's codes are A–Z, case-insensitive |
| 19 | `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md:246` | Join disabled until six letters | no request for a code that can't exist |
| 20 | `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md:256` | Editing the code field clears the failure line | the line describes the last try only |
| 21 | `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md:270` | Join shows busy in its own box while asking | fixed size; no layout shift |
| 22 | `C-UX-Scenarios/02-rory-queues-ranked/2.3-guide/2.3-guide.md:43, :75` | Guide side menu always shows the whole tree, never collapses | nothing in it moves |
| 23 | `C-UX-Scenarios/02-rory-queues-ranked/2.3-guide/2.3-guide.md:97` | km precision: two decimals under 1 km, one decimal from 1 km up | a row reads evenly (Eric ruled km; the precision is the agent's) |
| 24 | `C-UX-Scenarios/02-rory-queues-ranked/2.3-guide/2.3-guide.md:123` | Guide meta description = the page's lead sentence, cut to ~155 characters | a template; words at build |
| 25 | `C-UX-Scenarios/03-sasha-opens-a-lobby/3.4-lobby/3.4-lobby.md:24` | `/lobby/CODE`: noindex | a lobby lives only until its match ends |
| 26 | `C-UX-Scenarios/03-sasha-opens-a-lobby/3.4-lobby/3.4-lobby.md:96` | Start now's "dim" = 40% opacity, the site's disabled look | today says only "dim" |
| 27 | `C-UX-Scenarios/03-sasha-opens-a-lobby/3.4-lobby/3.4-lobby.md:98, :107` | Leave after arriving by invite link → the front page | there is no site page before |
| 28 | `C-UX-Scenarios/03-sasha-opens-a-lobby/3.4-lobby/3.4-lobby.md:105` (table under "Gap", :103) | An invite link opened while queued leaves the queue and joins the lobby | one place at a time |
| 29 | `C-UX-Scenarios/03-sasha-opens-a-lobby/3.4-lobby/3.4-lobby.md:116` | Invite link to a dead/full lobby: the answer in the left column, berths empty, Leave only | 3.4 Open Q3 until Eric rules |
| 30 | `C-UX-Scenarios/01-rorys-first-match/1.1-front/settings-window.md:47` | Settings opens on Display and remembers nothing | simplest |
| 31 | `C-UX-Scenarios/00-plain-pages/plain-pages.md:28` | 404 served with a real HTTP 404 status and noindex | standard for a not-found page |
| 32 | `C-UX-Scenarios/00-plain-pages/plain-pages.md:29` | `/news` canonical = the newest post's `/news/<slug>` | the same post on two URLs |
| 33 | `C-UX-Scenarios/00-plain-pages/plain-pages.md:32, :95` | A News post's meta description is its first sentence; posts carry Open Graph title + description; an unknown slug serves the 404 page | templates; words at build |
| 34 | `C-UX-Scenarios/00-plain-pages/plain-pages.md:58` | Ad gutter not sticky | one impression, one place |
| 35 | `C-UX-Scenarios/00-plain-pages/plain-pages.md:70` | 404 links to Home and the Guide | Eric ruled "with navigation" only |
| 36 | `C-UX-Scenarios/00-plain-pages/plain-pages.md:80` | News post column 640px, narrowing to no less than 560px, set once from the window width | three columns fit 1366 wide |
| 37 | **N1** · `D-Design-System/tokens.md` (`color-bar`); `components/navigation/top-bar.md`, `components/layout/footer.md`; 1.1-front.md:179, :391 | Top bar and footer are solid black (`color-bar`) with a 1px `color-line-1` hairline on every page, Front included | the mocks after front A all draw it; front A drew the bar as a black gradient (88% → 0%) and the footer at black 65% over the capture. Eric may want Front to keep the see-through look |
| 38 | **N2** · `D-Design-System/tokens.md` (Lines, Ink) | Line greys fold to three (`color-line-1` #1a1f25, `color-line-2` #232a31, `color-line-3` #3a434d) plus the window edge #333a42; muted ink folds to `color-ink-4` #5d6670 | the mocks used ten near-identical greys (#161b20, #1a2026, #1d242b, #1d2228, #2a3139, #2a323b, #4a535e, #6b7480 …) |
| 39 | **N3** · `D-Design-System/tokens.md` (`color-on-phosphor`) | Text on a phosphor fill is #00140a | the later mocks; the queue mock drew #000 |
| 40 | **N4** · `D-Design-System/tokens.md` (`tint-picked`) | The picked/selected fill is phosphor 10% | one value asked for; the picked mocks tie between 8% (picker) and 10% (split C), with 12% once (queue); 10% is the most recent. The queued slot and an open icon keep 14% as `tint-live` (a live state, not a pick) |
| 41 | **N5** · `D-Design-System/tokens.md` (`edge-outline`) | Outline edges (outline buttons, the setup button, the close X) are white 30% | the setup-button mocks drew 28%, the queue mock 22% |
| 42 | **N6** · `D-Design-System/tokens.md` (`color-red`) | Red is #FF4D4D | settings and lobby mocks (most recent); the server-status mock drew #FF5A5A |
| 43 | **N7** · `D-Design-System/tokens.md` (`color-amber`) | Amber is #FFB800 | account, picker, queue and sign-in mocks and the 1.1 spec; only the settings mock drew #FFB000 |
| 44 | **N8** · `D-Design-System/tokens.md` (`dim`); `components/layout/modal-window.md`; 2.2-play-dialog.md:103, :152 | Every modal window dims the page to black 72% | the coordinator's rule; the mocks drew 55% (queue, and the 2.2 spec), 66% (sign-in, picker), 70% (split), 72% (settings) |
| 45 | **N9** · `D-Design-System/tokens.md` (Type); 2.2, 2.3, 3.4, settings-window, plain-pages | Off-scale sizes fold onto the type scale: 13 → 14, 17 → 18, 22 → 20, 26 → 24; scale gains `title-post` 40, `title-page` 48, `text-code` 64; the old `text-3xl` 76 is renamed `text-hero` | one scale with a 14px floor; the mocks used 13 (News dates, berth Host), 17 (row labels, guide body and lead, button labels), 22 (PLAY in the later mocks), 26 (guide H2) |
| 46 | **N10** · `D-Design-System/tokens.md` (`radius-sm`) | Controls and buttons have 4px corners | every mock but the queue mock (6) |
| 47 | **N11** · `D-Design-System/tokens.md` (`radius-md`); `components/layout/modal-window.md` | Windows, panels, tooltips and boxes have 8px corners | the coordinator's rule (from 2.2); the settings, picker and split mocks drew 10, the server tooltip 6 |
| 48 | **N12** · `D-Design-System/components/form/switch.md` | One switch size, 44 × 24 (knob 18) | settings mock; the lobby mock drew 48 × 26 |
| 49 | **N13** · `D-Design-System/components/interactive/button.md`; 1.1-front.md (picker Cancel/Confirm); 2.2-play-dialog.md (kind, Let's go, Create) | Two button heights: 52 for page and dialog actions, 44 for dense window footers and rows. Let's go, Create and the kind buttons 56 → 52; the split mock's 48 kind buttons → 52; the picker's 48 Cancel/Confirm → 52. The sign-in provider buttons keep 56 (Eric picked) | the coordinator's rule |
| 50 | **N14** · `D-Design-System/components/interactive/icon-button.md` | Every window's X is the outlined 40 × 40 button with a 14px glyph | the later mocks (settings, picker, sign-in, split); the queue mock's X had no border and a 16px glyph |
| 51 | **N15** · `D-Design-System/components/interactive/button.md` (`btn-choice`), `components/feedback/states.md` | A choice button rests with a 1px `color-line-3` edge and no fill; picked: 1px phosphor edge + `tint-picked` | split C mock (most recent); the queue mock drew a white 22% edge over a 5% fill and a 2px picked edge with 12% |
| 52 | **N16** · `D-Design-System/components/navigation/side-list.md`; 2.3-guide.md:75 | The selected row in every side list has a 3px phosphor bar and a faint `tint-row` (white 4%) fill | the coordinator's rule; settings and News drew it so; the guide mock drew a 2px bar with no fill |
| 53 | **N17** · `D-Design-System/components/form/control-box.md`; 1.1-front.md (picker Name, Special, Horn) | The ship picker's Name, Special and Horn take the 240 × 44 control box | the coordinator's rule (one control size in windows); the locked picker mock drew them 48 tall, each a third of the window wide |
| 54 | **N18** · `D-Design-System/components/form/tick-box.md`; 2.2-play-dialog.md:197 | Size ticks are equal fixed 140 × 44 boxes | nothing sized by its text; the queue mock drew text-width ticks; 3 × 140 + gaps fits the 520 dialog |
| 55 | **N19** · `D-Design-System/tokens.md` (`size-field-page`); 2.2-play-dialog.md (`play-lobby-code`); 3.4-lobby.md (`lobby-seed`, `lobby-bot-fill`) | The join-code field, the lobby seed field and the bot-fill switch keep the picked mocks' 52-tall, full-column boxes, not the 240 × 44 control box | the coordinator said adopt 240 × 44 unless the picked mock shows otherwise; the split C and lobby mocks show 52 full-width boxes, so the mocks win and the exception is a named size |
| 56 | **N20** · `D-Design-System/components/interactive/button.md`; 2.2-play-dialog.md:136 | Every button label is `text-lg` 700 | split, lobby and sign-in mocks; the queue mock drew Let's go at 20/800 |
| 57 | `D-Design-System/components/navigation/main-menu.md:31` | The Guide dropdown's lists take the anchored-panel look (`color-surface-2`, window edge, 8px corners), equal rows, hovered row `tint-row` | no picked mock draws the dropdown |
| 58 | `D-Design-System/components/interactive/setup-button.md:36` | Setup button hover/focus: its edge turns white, plus the focus ring | no mock draws a hover |
| 59 | `D-Design-System/components/form/control-box.md:43` | Control box hover: its edge turns `color-ink-3` | no mock draws a hover |
| 60 | `D-Design-System/components/layout/footer.md:16` | The site footer also ends the guide pages and the lobby page | their mocks stop above the footer; the footer is site-wide in 1.1 |
| 61 | `D-Design-System/components/feedback/states.md:30` | A failure answer on a reserved line is `color-ink`; hints are `color-ink-3` | no mock draws a failure answer |

> **Ruled 2026-12-09 (Story 13.4 create-story, epic-13 amendment 20):** rows 4, 6, 7, 8, 31, 35, 38–47, 50, 56, 57, 58, 60, 61 confirmed as written. Row 37 (N1) overruled for Front only: Front keeps Front A's see-through bars (top bar 88% → 0% black fade, footer black 65%); every other page stays solid.

> **Ruled 2026-12-11 (Story 13.7 create-story, epic-13 amendment 51):** rows 23, 24, 32, 33 and 34 confirmed as written; row 22 overruled (the side menu lists every guide page, only the open page's sections under it); row 36 moot (the ad column is now 160 × 600, so the News post column is a fixed 640). The guide's structure is eight Markdown pages (How to Play, Weapons, Upgrades, Specials, four ships under a Ships label), superseding 2.3-guide's ten topics.

> **Ruled 2026-12-11 (Story 13.6 create-story, epic-13 amendment 48):** rows 30, 52 and 59 confirmed as written. N8 (row 44) overruled for the settings window in a match only: no dim over the running game.

---

## Design Loop Status

> Per-page design progress. Updated by agents at every design transition.

| Scenario | Step | Page | Status | Updated |
|----------|------|------|--------|---------|
| 01-rorys-first-match | 1.1 | Front | discussed | 2026-12-06 |
| 01-rorys-first-match | 1.1 | Front | specified | 2026-12-06 |
| 02-rory-queues-ranked | 2.1 | Sign-in | specified | 2026-12-07 |
| 02-rory-queues-ranked | 2.2 | Play dialog | discussed | 2026-12-06 |
| 02-rory-queues-ranked | 2.2 | Play dialog | specified | 2026-12-06 |
| 02-rory-queues-ranked | 2.3 | Guide | discussed | 2026-12-06 |
| 02-rory-queues-ranked | 2.3 | Guide | specified | 2026-12-07 |
| 02-rory-queues-ranked | 2.4 | Big ship window | removed | 2026-12-06 |
| 03-sasha-opens-a-lobby | 3.1 | Lobbies home | removed (folded into 2.2 Private lobby tab) | 2026-12-07 |
| 03-sasha-opens-a-lobby | 3.2 | Create lobby | removed (folded into 2.2) | 2026-12-07 |
| 03-sasha-opens-a-lobby | 3.3 | Join by code | removed (folded into 2.2) | 2026-12-07 |
| 03-sasha-opens-a-lobby | 3.4 | Lobby | specified | 2026-12-07 |
| 01-rorys-first-match | 1.2 | Game page | specified | 2026-12-07 |
| 01-rorys-first-match | 1.3 | Ad break | specified | 2026-12-07 |
| — | — | Plain pages (About, Contact, Privacy, Terms, News post, 404) | specified | 2026-12-07 |
| — | — | Settings (the game's window, opened by the site gear) | specified (redesign, side tabs) | 2026-12-07 |
| — | — | News (reader: list + post) | specified | 2026-12-07 |
| 01-rorys-first-match | 1.1 | Front | discussed (revisit: top bar + scrolling front; options rendered, no pick yet) | 2026-12-10 |
| 01-rorys-first-match | 1.1 | Front | specified (revisit: menu button + title-screen front picked; spec, top-bar.md and main-menu.md synced) | 2026-12-10 |
| 03-sasha-opens-a-lobby | 3.4 | Lobby | specified (revisit: host-managed bots replace Bot-fill; remove players) | 2026-12-14 |

**Deliveries (2026-12-07):** every specified page above is packaged for build in `E-Development/deliveries/` (DD-001–DD-005, `ready_for_handoff`; see `handoff-log.md`). Pages move to `building` when their story starts.

**Status values:** `discussed` → `wireframed` → `specified` → `explored` → `building` → `built` → `approved` | `removed`

**How to use:**
- **Append a row** when a page reaches a new status (do not overwrite — latest row per page is current status)
- **Read on startup** to see where the project stands and what to suggest next

---

## Log

- 2026-12-14 · 3.4 Lobby revisit **picked and specified** (Eric): the Bot-fill switch is replaced by host-managed bots. Options A/B/C rendered (https://claude.ai/artifact/HwDXNt1StqUhYTe3iSJosw); he picked a mix of A and C, approved the render (https://claude.ai/artifact/S1t2SyPiaKaAj93GiNrYk7) with the label "Autofill with bots". Autofill fills every empty berth with one tier; "+ Add bot" on an empty berth; a tier menu on each bot's berth; × removes bots and players (a removed player cannot rejoin); bots hold berths (16 = Lobby full).
- 2026-12-10 · 1.1 Front revisit **picked and specified** (Eric): the menu is a menu button, "just the hamburger icon, no text, no border, like the icons to the right ... to the left of the HULLCRACKER.IO text"; Front is 1 · Title screen (the big wordmark with a random tagline, then the game, then the latest updates). Synced: `1.1-front.md`, `top-bar.md`, `main-menu.md`. Mock: the Picked frames of https://claude.ai/artifact/XVyPZu2zCvEGcB3zX9WkqE. New agent defaults, none ruled: the panel opens on click; Guide and Ships open their levels beside it on hover/focus; the big wordmark is the H1; the bar turns solid once Front scrolls; tagline at `text-lg`; three update entries. **Behind this spec:** delivery `DD-001-site-shell.yaml` and the 13.4 build (PR #418) still carry the Home · Guide · News row and the one-screen hero; the row-4 default (Guide dropdown on hover) now sits inside the panel. Open: Front's words (Open Question 9), and the updates need News posts (10).
- 2026-12-10 · 1.1 Front reopened by Eric during the 13.4 build: (1) the top bar is full at three menu items at 1366 wide, "too cramped"; (2) he misses the random tagline under the big HULLCRACKER.IO, and the front could scroll to a section about the game and one with the latest updates. Rendered as live 1366 × 768 mocks from the built shell's styles (`1.1-front/prototypes/front-revisit/`, https://claude.ai/artifact/XVyPZu2zCvEGcB3zX9WkqE): top bar E · Play dock, F · Two-line left, G · Menu button, H · Side rail (A–D were the 13.4 review sheet, https://claude.ai/artifact/HmYSP645m1RqeRcau9R6GW); front 1 · Title screen, 2 · Title left with sections side by side, 3 · Updates on the first screen. Agent picks: E and 2. **No Eric pick yet; the spec is unchanged.** A scrolling front would undo the 2026-12-06 one-screen pick, and E would undo "Top bar over bottom dock".
- 2026-12-07 · Correct-course (gds, `_bmad-output/planning-artifacts/sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11): `epics.md` now follows the design (13.4–13.8, 14.2 and Epic 14 notes). Eric: ranked queues and leaderboards come when there is a player count to support them, so **the Play dialog has no Ranked button** (Casual · Vs AI) and 14.13 is deferred; Front art is the real capture; the ad distance from PLAY is settled at 13.8; tokens.md is the source for the website and the WDS-designed windows, DESIGN.md for the in-match game UI.
- 2026-12-07 · Design Delivery (WDS Phase 4 [H]): five deliveries packaged, `ready_for_handoff`, none accepted yet: DD-001 Site Shell → 13.4, DD-002 Play Flow → 13.5, DD-003 Settings → 13.6, DD-004 Content Pages → 13.7, DD-005 Sign-in → 14.2 (Epic 14); test scenarios TS-001–TS-005. 13.8 gets no delivery (its ad rules are listed). `E-Development/deliveries/handoff-log.md` lists 15 Epic 13 ACs and 7 Epic 14 ACs that the design changes, for a correct-course before the stories are created; `epics.md` not edited.
- 2026-12-07 · Design system extracted (WDS Phase 4 [M]): `D-Design-System/tokens.md` (colors, type scale, spacing, radii, dim, fixed sizes; the Phosphor rule moved here from 1.1, which keeps a pointer) and 22 component files under `D-Design-System/components/` covering C1–C21 plus links; the live specs now name tokens and components instead of inline hex/px (B22, B23). Twenty normalizations N1–N20 and five new gaps logged as agent defaults #37–#61 above. Usage report: `_progress/validation-report.md` → Component Usage Report.
- 2026-12-07 · Validation (WDS Phase 4 [V]): 14 specs audited; stale text after the 12-06/12-07 rulings fixed; metadata, navigation, object registries, the Private lobby tab and window-size rules added; every agent default labelled and listed under "Agent defaults pending Eric". Report: `_progress/validation-report.md`. Design-system extraction next.
- 2026-12-07 · Phosphor rule written down (1.1 Front, "Phosphor rule"), from the picked mocks: PLAY and a surface's one primary action, selection markers, on/ready/live states, the top bar's icons, breadcrumb parent links and Copy invite link; never body-text links or headings. Moves to the design system at extraction.
### 2026-12-07 — Ruling: lobbies live in the Play dialog
**Agent:** Freya · **Mode:** Eric picked from rendered options
**Artifacts:** `2.2-play-dialog/prototypes/play-lobby-split-options.html` (https://claude.ai/artifact/RoXPgzQcryzLX2pxvRQre1), `3.4-lobby/prototypes/lobby-options.html` (https://claude.ai/artifact/Aof5JTFksjgTcPznkdMQ3X); specs `2.2-play-dialog.md`, `3.4-lobby.md`
**Key decisions (Eric):**
| Date | Decision | Phase |
|---|---|---|
| 2026-12-07 | Create and Join by code live in the Play dialog, split clearly from matchmaking; no Lobbies menu item, no `/lobbies` page (supersedes 2026-12-05 "own set of pages, kept out of the play dialog") | Phase 4: 2.2 |
| 2026-12-07 | The split is **C · Two tabs**, Matchmaking and Private lobby, equal; one part at a time; the dialog stays 520px and one height | Phase 4: 2.2 |
| 2026-12-07 | Join by code only, as today; no public lobby list | Phase 4: 3.x |
| 2026-12-07 | The lobby page is `/lobby/CODE`; it is also the invite link and joins straight away | Phase 4: 3.4 |
| 2026-12-07 | Lobby page: two columns (over code band and one panel); everything else is today's lobby moved onto a page | Phase 4: 3.4 |
| 2026-12-07 | 3.1 Lobbies home, 3.2 Create lobby, 3.3 Join by code removed (folded into the Private lobby tab) | Phase 4: 3.x |

- 2026-12-07 · News: C · Reader (post list left, open post beside it, ad gutter right); `/news` opens the newest, `/news/<slug>` a post.
- 2026-12-07 · Settings window redesigned: A · side tabs (Display / Sound / Controls / Privacy), every control one 240×44 box, fixed 900px window, Abandon match in a reserved footer spot. Spec `1.1-front/settings-window.md`.
- 2026-12-07 · Settings: one window everywhere. The site gear opens the game's own settings window over any page; the window itself gets redesigned; no site settings page.
- 2026-12-07 · Eric: wording is settled at build time; design passes stop chasing copy.
- 2026-12-07 · Plain pages: frame A, one column (720px text + reserved 300px ad gutter); spec `C-UX-Scenarios/00-plain-pages/plain-pages.md`. Words for About, Contact, Terms, 404 open.
- 2026-12-07 · 1.3 Ad break: rules only (Google draws the interstitial); bag size decided on data, starting 5 marbles / 2 black, tunable.
- 2026-12-07 · Site results page is reached from match history (signed-in only); designed with accounts.
- 2026-12-07 · 1.2 Game page: results are both (in-game card stays + a site results page off the after-match path); Return to Port → ad (if drawn) → the page you were on before the match, front page after a custom lobby. Open: where the site results page is reached from.
### 2026-12-07 — Ruling: kilometers
**Agent:** Freya
**Ruling (Eric):** "All measurements in KM. I don't care if we refer to HM internally but FFS no one knows what that means." Every distance a player reads, on the site and in the game, is km; hm may stay internal.
**Applied:** guide mock and 2.3 spec (tables print hm ÷ 10).
**Copy (Eric 2026-12-07):** Flash Shells loses "Radar unaffected."; Star Shells loses the main-battery sentence (pre-extreme-range) and becomes a vision tool (draft sentence in 2.3). The game's `client/src/how-to-play/copy.ts` still has the old text.
**Not yet applied (game code, outside this design branch):** the game prints hm through `client/src/util/hmText.ts` (cards, tooltips, How to Play tables, console readouts), plus `render/radarDisplay.ts` and the How to Play "Sight and radar" copy. A separate build change.

### 2026-12-07 — Phase 4: sign-out confirm, 2.3 Guide specified
**Agent:** Freya · **Mode:** Eric picked from rendered options
**Artifacts:** `2.3-guide/prototypes/guide-pages.html` (https://claude.ai/artifact/KqZztqSPSQ6C6CUEESZ4a7); specs `2.1-sign-in.md`, `2.3-guide.md`
**Key decisions (Eric):**
| Date | Decision | Phase |
|---|---|---|
| 2026-12-07 | Signed in, the person icon opens "Sign out?" with one Confirm button; the X is cancel | Phase 4: 2.1 |
| 2026-12-07 | Guide weapon entries side by side (name + sentence left, tier table right) | Phase 4: 2.3 |
| 2026-12-07 | Ship page reuses the picker's hull, shape and table, plus the ship's own text | Phase 4: 2.3 |
**Open:** ship texts, page titles; (group headings resolved: Torpedoes / Mines / Shells, add-ons under their weapon); the Ships copy mentioning reach.
**Next:** scenario 3 (lobbies), 1.2 game page / 1.3 ad break, plain pages.

### 2026-12-07 — Phase 4: setup button and 2.1 Sign-in
**Agent:** Freya · **Mode:** Eric picked from rendered options
**Artifacts:** `1.1-front/prototypes/setup-button-options.html` (https://claude.ai/artifact/CYTcEtbkSsaAxFBS92pT2a), `2.1-sign-in/prototypes/sign-in-options.html` (https://claude.ai/artifact/Vt6nrz5ZznuMCDxmZB9ath); specs in `1.1-front.md`, `2.1-sign-in.md`
**Key decisions (Eric):**
| Date | Decision | Phase |
|---|---|---|
| 2026-12-06 | Setup button: hull + callsign over ship name, fixed 240px | Phase 4: 1.1 |
| 2026-12-07 | Sign-in is a panel under the person icon: two equal buttons, Discord and Google | Phase 4: 2.1 |
**Agent defaults to confirm:** provider in a popup so a queue survives; guest setup carries over on first sign-in.
**Open:** sign-in words; the failure state.

### 2026-12-06 — Phase 4: ship picker locked
**Agent:** Freya · **Mode:** Eric reviewed rendered versions
**Artifacts:** `1.1-front/prototypes/ship-picker-v2.html` (https://claude.ai/artifact/2bLjynvYXw63DL56hEYrEg); spec `front-ship-picker` in `1.1-front.md`
**Summary:** Centered window; Name / Special / Horn as three equal fields (Special and Horn dropdowns); two columns below: ship list, then the picked ship's hull, five-point stat shape and a right-aligned table (stats; Turrets: Fore, Aft, …; Damage %/shell). Cancel + Confirm.
**Key decisions (Eric):**
| Date | Decision | Phase |
|---|---|---|
| 2026-12-06 | Saving needs Confirm | Phase 4: 1.1 |
| 2026-12-06 | No radio chips; every control the same size | Phase 4: 1.1 |
| 2026-12-06 | Two-column ship selector; five-point shape; no caption lines; no About link | Phase 4: 1.1 |
| 2026-12-06 | Turrets by placement group (fore, aft, future side); damage as % of a hull per shell | Phase 4: 1.1 |
| 2026-12-06 | Locked | Phase 4: 1.1 |
**Open:** the window's words; an empty name.

### 2026-12-06 — Phase 4: ship picker
**Agent:** Freya · **Mode:** Eric picked from rendered options
**Artifacts:** `1.1-front/prototypes/setup-picker-options.html` (https://claude.ai/artifact/J95fXqs61x8nxDGv3zxaXa); spec in `1.1-front.md` (`front-ship-picker`)
**Summary:** The top bar's ship button opens the player's whole out-of-game setup in a centered window: name, ship, Special, horn; later each ship's cosmetics. The button is disabled while queued.
**Key decisions (Eric):**
| Date | Decision | Phase |
|---|---|---|
| 2026-12-06 | Picker holds name (changeable) + ship + Special + horn; cosmetics per ship later | Phase 4: 1.1 |
| 2026-12-06 | Centered window | Phase 4: 1.1 |
| 2026-12-06 | Cannot be opened while queued | Phase 4: 1.1 |
**Open:** saving at once vs a Confirm button (agent default: at once); the window's words; an empty name.

### 2026-12-06 — Phase 4: 2.3 Guide structure locked; 2.4 removed
**Agent:** Freya · **Mode:** Eric picked from rendered options
**Artifacts:** `2.3-guide/prototypes/guide-options.html` (https://claude.ai/artifact/5WMdM9KP8SnizCYBpv1t4n), `2.3-guide/prototypes/guide-structure.html` (https://claude.ai/artifact/VaMxuuv8KH8MsKZXqNrJEs), `2.4-big-ship-window/prototypes/ship-window-options.html` (rejected, https://claude.ai/artifact/5vczp26BmwKwwHU6xwTvPD)
**Summary:** The guide is a page per topic and a page per ship (your How to Play sections; "Your ship" → Ships). Nested menu in two places: the top bar's Guide dropdown, double-nested (topics › ships), and a side menu inside the guide showing the whole tree. Ship pages are read only; the big ship window is gone. Ship select is the top bar's ship button with its own picker, not designed yet.
**Key decisions (Eric):**
| Date | Decision | Phase |
|---|---|---|
| 2026-12-06 | Big ship window options: none; design the guide first | Phase 4: 2.4 |
| 2026-12-06 | Guide: a page per topic; each ship gets its own page (supersedes the forge rejection of ship pages) | Phase 4: 2.3 |
| 2026-12-06 | Guide menu nested in both the top bar dropdown (double-nested) and a side menu | Phase 4: 2.3 |
| 2026-12-06 | Ship pages read only; the top bar's ship button opens its own picker | Phase 4: 2.3 |
| 2026-12-06 | Reach not shown (irrelevant at this scale); Eric plans Warspite as the fastest-firing ship (plan, not a build change) | Phase 4: 2.4 |
**Open:** the ship picker (top bar; holds name + ship + Special + horn, later cosmetics per ship — Eric 2026-12-06); 2.3 full spec; the "Your ship" copy that mentions reach and the home screen.
**Next:** the ship picker, or 2.3's full spec

### 2026-12-06 — Phase 4: 2.2 Play dialog specified
**Agent:** Freya · **Mode:** Eric picked from rendered options
**Artifacts:** `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md`; `2.2-play-dialog/prototypes/queue-modal-options.html` (https://claude.ai/artifact/XKQjjabxv2GKZC5YwcMgXw)
**Summary:** The queue modal PLAY opens: kind (Ranked · Casual · Vs AI, one picked), size ticks inside it (Solo today), Let's go, close. Fixed 520px. Ship stays in the top bar.
**Key decisions (Eric):**
| Date | Decision | Phase |
|---|---|---|
| 2026-12-06 | Modal arrangement 1 · Compact; ship stays its own top-bar button | Phase 4: 2.2 |
| 2026-12-06 | Guests: Ranked greyed out | Phase 4: 2.2 |
**Open:** Let's go failing; copy ("Let's go", "Kind", "Size"); what the ship button opens (→ 2.4 / guide).
**Next:** 2.3 Guide, 2.4 Big ship window, or 1.2 Game page

### 2026-12-06 — Phase 4: 1.1 Front specified
**Agent:** Freya (Suggest → rendered options → Specify) · **Mode:** Eric picked from rendered pages
**Artifacts:**
- `C-UX-Scenarios/01-rorys-first-match/1.1-front/1.1-front.md` — full page spec
- `1.1-front/prototypes/front-options.html` — three layouts (https://claude.ai/artifact/GcF9EvrHympsCRumh33t9S)
- `1.1-front/prototypes/play-button-options.html` — the play slot, clickable (https://claude.ai/artifact/4JuDMGNKE5naW3NhsEVttq)
- `D-Design-System/00-design-system.md` — spacing and type scale values proposed (8px grid; nothing under 14px)
**Summary:** Front started fresh (the Phase 1 board was a style sample). Layout A · Top bar, one screen. Mode select and PLAY merged into one play slot: PLAY opens the queue modal; queued, a two-line display ("Searching" + timer, queues) with an X that leaves at once.
**Key decisions (Eric):**
| Date | Decision | Phase |
|---|---|---|
| 2026-12-06 | Front designed fresh, not from the Phase 1 style board | Phase 4: 1.1 |
| 2026-12-06 | Layout A · Top bar (over bottom dock and scrolling front) | Phase 4: 1.1 |
| 2026-12-06 | One play slot: PLAY → queue modal → queued display + X; supersedes "one press starts the last-used choice" | Phase 4: 1.1 |
| 2026-12-06 | Queued look "Two lines"; X leaves at once, no confirm | Phase 4: 1.1 |
| 2026-12-06 | Count can't be fetched → "— online" | Phase 4: 1.1 |
| 2026-12-06 | No device check; PLAY works the same everywhere | Phase 4: 1.1 |
| 2026-12-06 | Server status icon between the play slot and sign-in; tooltip: every server, status incl. maintenance, your ping | Phase 4: 1.1 |
| 2026-12-06 | Sign in/out = one fixed person icon (amber out, green in) + gear (always green); nothing in the bar ever resizes or appears | Phase 4: 1.1 |
**Open:** ship pick (→ 2.2); server icon tint with several servers; copy drafts for Eric: lead line's second half, `<title>`, "Let's go".
**Next:** 1.2 Game page (way in and out) or 2.2 Play dialog (the queue modal + ship pick)

### 2026-12-05 — Phase 3: UX Scenarios Complete
**Agent:** Saga (Scenario Outline) · **Mode:** Suggest (Eric approved each)
**Scenarios:** 3 scenarios covering 11 pages; 11 more are plain pages with no scenario (Eric's rule)
**Quality:** Good — each 6/7 completeness (template has no "trigger" line), 7/7 quality, 6/6 mistakes avoided, 4/4 practices
**Artifacts created:**
- `C-UX-Scenarios/00-ux-scenarios.md` — scenario index, coverage matrix, pages without a scenario, open items
- `C-UX-Scenarios/01-rorys-first-match/01-rorys-first-match.md` — 01 Rory's First Match
- `C-UX-Scenarios/01-rorys-first-match/1.1-front/1.1-front.md`
- `C-UX-Scenarios/01-rorys-first-match/1.2-game-page/1.2-game-page.md`
- `C-UX-Scenarios/01-rorys-first-match/1.3-ad-break/1.3-ad-break.md`
- `C-UX-Scenarios/02-rory-queues-ranked/02-rory-queues-ranked.md` — 02 Rory Queues Ranked
- `C-UX-Scenarios/02-rory-queues-ranked/2.1-sign-in/2.1-sign-in.md`
- `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md`
- `C-UX-Scenarios/02-rory-queues-ranked/2.3-guide/2.3-guide.md`
- `C-UX-Scenarios/02-rory-queues-ranked/2.4-big-ship-window/2.4-big-ship-window.md`
- `C-UX-Scenarios/03-sasha-opens-a-lobby/03-sasha-opens-a-lobby.md` — 03 Sasha Opens a Lobby
- `C-UX-Scenarios/03-sasha-opens-a-lobby/3.1-lobbies-home/3.1-lobbies-home.md`
- `C-UX-Scenarios/03-sasha-opens-a-lobby/3.2-create-lobby/3.2-create-lobby.md`
- `C-UX-Scenarios/03-sasha-opens-a-lobby/3.3-join-by-code/3.3-join-by-code.md`
- `C-UX-Scenarios/03-sasha-opens-a-lobby/3.4-lobby/3.4-lobby.md`
(each page folder has an empty `Sketches/`)
**Summary:** Three real journeys: Rory from a Reddit link into a first match and a second; Rory signing in, queuing Ranked and reading the guide until the match fires; Sasha opening a private lobby for viewers. Custom lobbies became their own set of pages (create, join by code, public list), kept out of quick Play. News, trust pages and 404 are plain pages; the four account pages are parked until accounts are designed. Open: results screen after a match; guest view of Ranked; lobby settings; Casey has no scenario of their own.
**Key decisions (Eric):**
| Date | Decision | Phase |
|---|---|---|
| 2026-12-05 | Front need not lead into the guide; the guide just has to be easy to reach | Phase 3: Scenarios |
| 2026-12-05 | Custom lobbies: their own set of pages (create with join code, join by code, list of public matches); create/join by code exist today and are kept; never clutter quick Play | Phase 3: Scenarios |
| 2026-12-05 | Results after a match: not decided | Phase 3: Scenarios |
| 2026-12-05 | Sign-in lives in the top menu, not the play dialog | Phase 3: Scenarios |
| 2026-12-05 | A live player count on the front page answers "is it alive" | Phase 3: Scenarios |
| 2026-12-05 | No invented journeys: a page without a real story is a plain page; Wes and news scenarios dropped; account pages parked | Phase 3: Scenarios |
**Next:** Phase 4 — UX Design (`/wds-4-ux-design`)

### 2026-12-04 — Phase 2: Trigger Mapping Complete
**Agent:** Saga (Trigger Mapping) · **Mode:** Workshop, all four in one session (Eric)
**Personas:** 4 (Rory the Royale Regular — primary; Casey the Coffee-Break Casual, Wes the Weary Warships Vet, Sasha the Streamer — secondary, equal)
**Business Goals:** 1 vision + 3 unranked objectives
**Artifacts created:**
- `B-Trigger-Map/00-trigger-map.md` — hub with Mermaid diagram
- `B-Trigger-Map/01-business-goals.md`
- `B-Trigger-Map/02-rory-the-royale-regular.md`
- `B-Trigger-Map/03-casey-the-coffee-break-casual.md`
- `B-Trigger-Map/04-wes-the-weary-warships-vet.md`
- `B-Trigger-Map/05-sasha-the-streamer.md`
- `B-Trigger-Map/06-key-insights.md`
- `B-Trigger-Map/feature-impact-analysis.md`
- `B-Trigger-Map/dialog/workshop-log.md` — the workshop record
**Summary:** Waiting is the strongest fear on the map (Rory dead lobbies, Casey waiting, Sasha dead air); the design focus Musts are no waiting, no walls, a way to learn, and play with people you know. The guide is the top-scoring feature (12/14, the only one that answers all four personas); Wes is won or lost on the front page (pay-to-win, shallow, grind). Biggest risk: an all-human ranked queue that never fires at ~20 online turns a top feature into the top fear.
**Deviations from the WDS templates (Eric's rulings win):** objectives unranked (no "THE ENGINE" tier, no primary-goal highlight); no target numbers; persona documents lean — template sections needing invented detail (background, image prompt, personality) left out; persona docs list full driver sets, the diagram shows Eric's top 3. The diagram renders clean with the Mermaid CLI (11.4.2), checked 2026-12-04.
**Key decisions (Eric):**
| Date | Decision | Phase |
|---|---|---|
| 2026-12-04 | Workshop mode, all four workshops now | Phase 2: Trigger Mapping |
| 2026-12-04 | Vision = the Phase 1 vision, word for word | Phase 2: Trigger Mapping |
| 2026-12-04 | Objectives: "Measure, no numbers" — what is measured and from when; targets later from data | Phase 2: Trigger Mapping |
| 2026-12-04 | Ad reviewer is not a persona — approval is automated | Phase 2: Trigger Mapping |
| 2026-12-04 | Invited friend is not a persona — the invite link is a way in for all four | Phase 2: Trigger Mapping |
| 2026-12-04 | Rory primary; Casey, Wes, Sasha secondary and unranked | Phase 2: Trigger Mapping |
| 2026-12-04 | Design focus: Must = no waiting, no walls, a way to learn, play with people you know | Phase 2: Trigger Mapping |
| 2026-12-04 | Feature impact scores confirmed; scores steer design attention, rulings decide build and timing | Phase 2: Trigger Mapping |
| 2026-12-04 | Diagram top-3 drivers picked by Eric | Phase 2: Trigger Mapping |
**Next:** Phase 3 — UX Scenarios (`/wds-3-scenarios`)

### 2026-12-04 — Phase 1: Product Brief Complete
**Agent:** Saga (Product Brief) · **Brief level:** complete
**Artifacts created:**
- `A-Product-Brief/01-product-brief.md`
- `A-Product-Brief/02-content-language.md`
- `A-Product-Brief/03-inspiration-analysis.md` (+ `inspiration/` screenshots)
- `A-Product-Brief/04-visual-direction.md` (+ `visual-references/`)
- `A-Product-Brief/05-platform-requirements.md`
- `A-Product-Brief/dialog/` (00-context, client-profile, 02-vision, 03-users, 04-concept, 07-positioning, decisions, progress-tracker)
- Style canvas: https://claude.ai/artifact/RTaeyTZjbzfa9PGQczV4U9
**Summary:** The site exists to get people into Hullcracker fast — no play page, ship · mode · PLAY pinned on every page, everything else for reading, built for the long all-human ranked wait. Primary user: browser-game fans who like battle royales (OpenFront crowd), found via Reddit/Discord, search and videos; free to play, no pay-to-win, rate-capped ads (marble bag), a no-ads package and a cosmetics-only store later. Look: "Night deck" — full-bleed real game capture, bold white Geist, phosphor only on PLAY.
**Key decisions (Eric):**
| Date | Decision |
|---|---|
| 2026-12-04 | Ships earned by play; money buys cosmetics only, never progression or power |
| 2026-12-04 | Between-match ads capped by a "marble bag" (e.g. 2 of 5); a paid no-ads package |
| 2026-12-04 | Success = ads approved, players come back, ranked fills — unranked, no targets until data |
| 2026-12-04 | Desktop-first; reading pages work on phones; game desktop-only |
| 2026-12-04 | Voice: the solo dev; terse, plain, light touch; English now, more later |
| 2026-12-04 | SEO: front = naval / ship battle royale; guide = brand + how to play |
| 2026-12-04 | Visual: colonist.io 2022–25 layout + "Night deck" style |
| 2026-12-04 | Sign-in: Discord + Google; Contact: Discord, Reddit, email as text |
**Next:** Phase 2 — Trigger Mapping (`/wds-2-trigger-mapping`)

### 2026-12-04 — Project initialized (Phase 0)
- Scope: the whole website around the game (game UI stays with gds-ux)
- Type: greenfield (total redesign, Eric)
- Complexity: complex (web application)
- Tech stack: static HTML + TypeScript via Vite; custom components
- Strategic analysis: full Trigger Map (Eric)
- Primary input: `_bmad-output/forge/website-ux-shape/forged-idea.md`
- Next: Phase 1, Product Brief (`/wds-1-project-brief`)

---

## About This Folder

- **This file** — Single source of truth for project progress
- **agent-experiences/** — Compressed insights from design discussions (dated files)
- **wds-project-outline.yaml** — Project configuration from Phase 0 setup

**Do not modify `wds-project-outline.yaml`** — it is the source of truth for project configuration.
