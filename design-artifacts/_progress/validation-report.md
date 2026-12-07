# Validation report: website UX specs (WDS Phase 4, Validate)

**Audit date:** 2026-12-07
**Method:** `wds-4-ux-design/workflow-validate.md`, steps-v 01–10, `data/validation-standards.md`, diagnostic report template. Rulings checked against `_progress/00-design-log.md` (Log, newest first) and Eric's 2026-12-07 rulings.
**Specs audited (14):** `00-ux-scenarios.md`; scenarios 01, 02, 03; 1.1 Front; `1.1-front/settings-window.md`; 1.2 Game page; 1.3 Ad break; 2.1 Sign-in; 2.2 Play dialog; 2.3 Guide; 2.4 Big ship window (removed); 3.1–3.3 (removed); 3.4 Lobby; `00-plain-pages/plain-pages.md`.
**Linked mocks:** every `prototypes/*.html` a spec names exists. No relative markdown link is broken.
**Not done:** no spec edited, no Design Log entry appended (audit only).

**Overall status:** ❌ CRITICAL ISSUES. Stale text from before the 2026-12-06/07 rulings remains in the scenario docs and 1.1 Front. No spec has an Object Registry or a sketch. Shared components are still defined inline.

## Fix pass (2026-12-07, after the audit)

| Group | Fixed | Not fixed |
|---|---|---|
| A | 36 of 36 (A12: no conflict — at Power 100 vs Armor 100 the multiplier is 1; the picker's definition restated to the Guide's rule) | — |
| B | 22 of 26 (B11 recorded as an Open question, as instructed) | B12 phone layout of reading pages (Open questions 2.3 Q8, plain Q4: no layout picked); B21 game page URL and loading/connection states (still Open; metadata and noindex added); B22–B23 inline hex/px and off-scale type sizes (moved to the design-system extraction) |
| C | 21 of 21 at the design-system extraction (2026-12-07): `D-Design-System/tokens.md` + 22 component files; B22 and B23 closed there (see Component Usage Report below) | the ship picker width (spec 880 vs locked mock 1040) stays open |
| D | 16 of 16: every default labelled "**Agent default (not ruled):**", D6 moved out of Eric's table, D1 Log entry added, D16 words marked draft; all 36 defaults listed in `00-design-log.md` → "Agent defaults pending Eric" (sign-in redirect risk first) | — |

The tables below are the audit as found, before the fix pass.

| Group | Count |
|---|---|
| A · Stale or contradicting text | 36 |
| B · Missing pieces | 26 |
| C · Shared components to extract | 21 |
| D · Product decisions not traceable to the design log | 16 |

## Step results (per spec)

Key: ✅ pass · ⚠️ warning · ❌ critical · n/a (removed page)

| Spec | 01 Meta | 02 Nav | 03 Overview | 04 Sections/IDs | 05 Order | 06 Registry | 07 DS sep. | 08 SEO |
|---|---|---|---|---|---|---|---|---|
| 1.1 Front | ⚠️ no "Inherits From" | ⚠️ no sketch | ✅ | ✅ | ⚠️ Reference/Decisions before Sections | ❌ none | ❌ hex/px | ✅ title draft, meta set |
| settings-window | ❌ none | ❌ none | ❌ none | ❌ one ID | ⚠️ | ❌ | ❌ | n/a (modal) |
| 1.2 Game page | ❌ 3 fields | ❌ | ⚠️ no User Situation | ❌ no IDs | ❌ | ❌ | ✅ | ⚠️ URL open |
| 1.3 Ad break | ❌ 3 fields | ❌ | ⚠️ | n/a (Google draws it) | ⚠️ | ❌ | ✅ | n/a |
| 2.1 Sign-in | ❌ 3 fields | ❌ | ✅ | ✅ | ⚠️ | ❌ | ❌ px | n/a (panel) |
| 2.2 Play dialog | ⚠️ no "Inherits From" | ⚠️ no sketch | ✅ | ❌ Private lobby tab has no IDs | ⚠️ | ❌ | ❌ hex/px | n/a (modal) |
| 2.3 Guide | ❌ 3 fields | ❌ | ⚠️ no User Situation | ⚠️ partial IDs | ⚠️ | ❌ | ❌ px | ⚠️ titles/meta "to write", no template |
| 3.4 Lobby | ❌ 3 fields | ❌ | ⚠️ | ❌ no IDs | ⚠️ | ❌ | ❌ px | ❌ none |
| plain-pages + News | ❌ none | ❌ | n/a (no scenario, Eric 2026-12-05) | ❌ no IDs | ⚠️ | ❌ | ❌ hex/px | ❌ none |
| 2.4, 3.1, 3.2, 3.3 | n/a | n/a | stale body text (A) | n/a | n/a | n/a | iteration history | n/a |

Coverage: Object Registry 0% (no spec has one). Sketch coverage 0% (every `Sketches/` holds only `.keep`). Design System references 0% (components section empty, `D-Design-System/00-design-system.md:251`).

---

## A · Stale or contradicting text

| # | File:line | Check | Fix |
|---|---|---|---|
| A1 | `1.1-front.md:43` | Exit points list "Lobbies" in the top bar (ruling: menu is Home, Guide, News) | Exits: Home/Guide/News menu, ship, PLAY → 2.2 (Matchmaking → 1.2; Private lobby → 3.4), server, account, gear |
| A2 | `1.1-front.md:61` | Related page "3.1 Lobbies home — Lobbies" (3.1 removed) | Replace with 3.4 Lobby, reached via 2.2's Private lobby tab |
| A3 | `1.1-front.md:92` | "Lobbies has its own pages" (superseded 2026-12-07) | Mark superseded: lobbies are 2.2's Private lobby tab + 3.4 |
| A4 | `1.1-front.md:102` | Layout sketch shows "Home Guide Lobbies News … Sign in" as text; no server icon, person icon or gear (2026-12-06 icon ruling) | Redraw: Home Guide News · ship · PLAY · server · person · gear |
| A5 | `1.1-front.md:184` | Menu items include "Lobbies → 3.1 Lobbies home" | Items: Home · Guide · News |
| A6 | `1.1-front.md:187` | `nav.lobbies` / "Lobbies" key | Remove |
| A7 | `1.1-front.md:184` | Guide is a plain link; 2.3:24 (Eric 2026-12-06) makes the Guide item a double-nested dropdown (topics › ships) | Spec the Guide dropdown on `front-top-bar-menu` (new object ID) |
| A8 | `1.1-front.md:53` | "phosphor only on PLAY and live numbers" was superseded by 1.1:82 (green also on server icon, signed-in person, gear) | Restate the current phosphor scope or point to 1.1:82 |
| A9 | `plain-pages.md:28` | "phosphor stays on PLAY". Other specs use phosphor for links and selection: 2.3:58 crumb links, plain-pages:57–58 news bar and version, 3.4:42 Copy invite link, 3.4:46 Start now, settings-window:24 tab bar, 2.2:145 picked kind | One phosphor-scope rule in the design system, confirmed by Eric; align all specs to it |
| A10 | `1.1-front.md:381` | "ads only after matches", but static pages carry display units (plain-pages:29; brief: one unit on most reading pages) | "No display unit on Front; the between-match break comes only after matches (1.3)" |
| A11 | `1.2-game-page.md:13`, `:23` | "The game page is ad-free", but the ad break runs in the game client (1.3:23) and a display unit sits beside the in-game results card (1.3:41) | "No ads during play; the after-match break and the results-card unit run in the game client" |
| A12 | `1.1-front.md:209`, `2.3-guide.md:84` | The shared ship table defines damage as "shell damage ÷ 1000 HP". The Guide ruling (2.3:49, :72) is % of a 1000 hp hull at attacker Power 100 vs target Armor 100. 2.3:86 says the picker and the ship page share this table | Use the Power 100 vs Armor 100 formula in the shared table, or get Eric to rule that the picker differs |
| A13 | `plain-pages.md:36` | Contact: "Discord / Reddit if Eric wants them here". Already ruled 2026-12-04 (log:261): Contact = Discord, Reddit, email as text | List all three |
| A14 | `plain-pages.md:57` | Post list "Geist Mono 13px" breaks the 14px floor (`00-design-system.md:169`, 1.1:146 "no tiny text") | ≥ text-xs (14px) |
| A15 | `00-ux-scenarios.md:81`, `:107`, `:124–127`, `:129` | Scenario 03 listed as 4 pages (Lobbies home, Create lobby, Join by code, Lobby); coverage "11 of 22" | 03 = 2.2 Private lobby tab → 3.4 Lobby; mark 3.1–3.3 removed; recount |
| A16 | `00-ux-scenarios.md:80`, `:99`, `:123` | Big ship window listed (removed 2026-12-06) | Remove; 02 ends on a guide ship page |
| A17 | `00-ux-scenarios.md:121` | Play dialog "quick Play only" | "Matchmaking and Private lobby tabs" |
| A18 | `00-ux-scenarios.md:135` | "News list, News post (template)" as two pages | One News reader: `/news`, `/news/<slug>` |
| A19 | `00-ux-scenarios.md:142–144` | Open items are resolved: results (both, 2026-12-07); guest Ranked (greyed out, 2026-12-06); lobby settings, public list, invite link (2026-12-07) | Mark resolved, with pointers |
| A20 | `00-ux-scenarios.md:92`; `01-rorys-first-match.md:53`, `:62`, `:87` | "one press after landing" / "start a match in one press". Superseded 2026-12-06: every match starts through the queue modal (PLAY → Let's go) | "PLAY, then Let's go" |
| A21 | `01-rorys-first-match.md:3`, `02-rory-queues-ranked.md:3`, `03-sasha-opens-a-lobby.md:3` | `design_status: not-started`, but the pages are specified (Design Loop Status) | Set from the Design Loop Status |
| A22 | `02-rory-queues-ranked.md:46`, `:63`, `:90`, `:95` | "the strip still shows the last choice", "the label beside Play", "strip shows search time". Superseded by the one play slot (2026-12-06) | "PLAY in the play slot; queued, the slot shows Searching + timer" |
| A23 | `02-rory-queues-ranked.md:65`, `:92–93`, `:95` | Step 4 is the Big ship window (removed) | Step 3 ends on `/guide/ships/<ship>` (2.3); scenario has 3 steps |
| A24 | `02-rory-queues-ranked.md:68` | Open item "what a guest sees for Ranked" (resolved 2026-12-06: greyed out) | Mark resolved |
| A25 | `2.1-sign-in.md:21` | "the strip showing the last choice" | As A22 |
| A26 | `2.1-sign-in.md:25`; `02-rory-queues-ranked.md:62` | "back on the front page; opens the label beside Play". Sign-in is a panel and never leaves the page; Play is the play slot | "Panel closes; presses PLAY" |
| A27 | `03-sasha-opens-a-lobby.md:62–64`, `:91–93` | Path and steps run through the removed Lobbies home / Create / Join by code pages | Two steps: 2.2 Private lobby tab → 3.4 Lobby |
| A28 | `03-sasha-opens-a-lobby.md:67` | 2026-12-05 "own set of pages… a list of public matches… kept out of the play dialog" stands unmarked | Mark superseded by 2026-12-07 (Private lobby tab; no public list) |
| A29 | `03-sasha-opens-a-lobby.md:68` | Open items (settings on Create, public list, invite link) were resolved 2026-12-07 | Mark resolved |
| A30 | `03-sasha-opens-a-lobby.md:72` | The 2026-12-07 path note sits loose between `---` and Trigger Map Connections, after the stale path | Make it the Shortest Path section |
| A31 | `2.2-play-dialog.md:72–84` | Layout sketch has no Matchmaking \| Private lobby tabs | Redraw with the tab bar and both tab bodies at one height |
| A32 | `2.2-play-dialog.md:38–40` | Exit points lack Create → 3.4 and Join → 3.4 | Add both |
| A33 | `2.3-guide.md:13`, `:19` | "every ship on one page", "a block per ship". Superseded by a page per ship (2026-12-06) | "a page per ship (`/guide/ships/<ship>`)" |
| A34 | `2.4-big-ship-window.md:27`, `:29–32` | "own picker (not designed yet)" (the picker was locked 2026-12-06); "Was parked" and "to be found in Phase 4" | Reduce to a tombstone: removed 2026-12-06 → 2.3 ship pages |
| A35 | `3.1-lobbies-home.md:15`, `:27`, `:31`, `:34–35` | Body still describes a public list, "kept out of the quick Play button", exits to 3.2, and "Lobbies home is Create + Join by code" (no Lobbies home exists) | Tombstone: removed 2026-12-07 → 2.2 Private lobby tab; or delete the folder |
| A36 | `3.2-create-lobby.md:15–24`, `3.3-join-by-code.md:15–24` | Entry/exit via 3.1/3.3; "to be found in Phase 4"; "Open for Phase 4" (resolved) | Tombstone as A35 |

---

## B · Missing pieces

| # | File:line | Check | Fix |
|---|---|---|---|
| B1 | every page folder `Sketches/` | Step 02/10: no sketch embedded; sketch coverage 0% | Save the picked mock frame as `Sketches/<page>_desktop.png` and embed it |
| B2 | `1.2`, `1.3`, `2.1`, `2.3`, `3.4`, `settings-window.md`, `plain-pages.md` (top of file) | Step 02: no H3 + Previous/Next + H1 navigation block | Add the block; 1.1 and 2.2 need Previous/Next around the sketch |
| B3 | `1.2:3–9`, `1.3:3–9`, `2.1:3–9`, `2.3:3–9`, `3.4:3–9`; `1.1:12–23`, `2.2:12–23` | Step 01: metadata missing Page Type, Viewport, Interaction, Visibility, URL (first five); "Inherits From" missing in all | Complete the metadata tables; URLs: 2.3 `/guide…`, 3.4 `/lobby/CODE`, 1.2 open |
| B4 | `settings-window.md:1–6`, `plain-pages.md:1–6` | Step 01: no Page Metadata at all | Add (settings: Modal, site + match; plain: Full Page, Public, per-page URL) |
| B5 | `1.2`, `1.3`, `2.3`, `3.4`, `settings-window.md` | Step 03: no User Situation | Add from the scenario; plain pages: write "n/a, no scenario (Eric 2026-12-05)". Do not invent one |
| B6 | all specs | Step 06: no `## Object Registry`; 0% coverage | Add a registry table per spec |
| B7 | `1.2-game-page.md`, `3.4-lobby.md:35–61`, `settings-window.md:16–53`, `plain-pages.md:17–60` | Step 04: no OBJECT IDs (3.4: code, copy link, seed, bot-fill, start/ready/leave, berths, countdown, reserved lines; settings: header, tabs, rows, Reset, Abandon; plain: frame parts, gutter, news list/post) | Assign IDs |
| B8 | `2.3-guide.md:62–86` | Step 04: no IDs for group H2s, upgrades box, tier table, ship-page parts; `/guide` home (topic cards, 2.3:23) has no spec | Assign IDs; spec `/guide` home |
| B9 | `2.2-play-dialog.md:114–178` | Private lobby tab (ruled 2.2:61) has no objects or states: tab bar, two tabs, Create, code field, Join, failure line (3.4:69), tab switch, Join failed ×3 | Spec the tab as sections + states; add to Spacing/Typography |
| B10 | `2.2-play-dialog.md:150–157` | Rule 7: size ticks "in one row" with no equal-size rule; Solo/Duo/Trio would be text-width | Fixed equal boxes, like the kind buttons |
| B11 | `2.3-guide.md:53–75` | Ad gutter unspecified. Brief:58 says one unit on most reading pages; plain frame and News have one; guide mock has none | Ask Eric whether guide pages carry the 300px gutter; spec it |
| B12 | `2.3-guide.md:9`, `plain-pages.md:23`, `:56` | Responsive: platform says reading pages work on phones, but no narrow layout (side menu, three-column News, gutter) | Document narrow-width behavior |
| B13 | `plain-pages.md:56` | News reader is 300+40+640+40+300 = 1320px; with 56px page padding that is 1432px, which overflows 1366×768 | State the layout below ~1430px |
| B14 | `settings-window.md:20`; `1.1-front.md:205` | Settings: fixed height = header + 600 body + footer (~750px) under an 84px bar overflows 768-tall and short (~480px) windows. Ship picker height unstated | Spec short-viewport behavior (body scroll inside a fixed frame, or similar) |
| B15 | `settings-window.md` | No accessibility (dialog role, tablist/tab/tabpanel, focus in/return), unlike 1.1:222, 2.1:78 | Add |
| B16 | `settings-window.md:25` | Reset / Abandon "two-step confirm" states not described; Abandon's exit (→ 1.3 / prior page) not linked | Add state rows |
| B17 | `3.4-lobby.md:37`, `:59–60` | Missing: play slot state in a lobby; invite link opened while queued; Leave after arriving by invite link ("page you came from" doesn't exist); after the match → front page (ruling) not stated here | Add states/behaviors (ask Eric where unruled) |
| B18 | `3.4-lobby.md` | Step 08: no `<title>`, meta or index decision for `/lobby/CODE` | Ask: noindex? Add a title template |
| B19 | `plain-pages.md:31–39`, `:49–60` | Step 08: no title/meta templates; 404 needs an HTTP 404 status + noindex; News posts need title/meta/OG; unknown `/news/<slug>` behavior missing | Add templates (words at build) and the 404 / bad-slug rules |
| B20 | `2.3-guide.md:97`, `:106` | Step 08: per-page titles/descriptions "to write", with no template | Add a title/description template; words at build |
| B21 | `1.2-game-page.md:43` | URL open; no states (loading, connection lost), no index rule | Close the URL question; add states |
| B22 | `1.1:160–165, 173, 185, 236–237, 262–263, 273, 348–349`; `2.2:83, 107, 124, 146`; `settings-window:20–29`; `plain-pages:23–29, 56–58`; `2.3:57–72, 83–84`; `2.1:49–51`; `3.4:39–47` | Step 07 CRITICAL: hex codes and px values inline; the design system has no color tokens (`00-design-system.md:189`) | Define color tokens and component sizes in D-Design-System; specs reference tokens/components. Fixed sizes stay, but in the component definitions |
| B23 | `plain-pages:24–27`, `2.3:59–60`, `settings-window:22, 29`, `plain-pages:57–58` | Type sizes 17, 40, 48px are off the type scale (`00-design-system.md:165–175`) | Add tokens (e.g. a page-title size) or map to existing ones |
| B24 | `2.2:29`, `3.1:25`, `2.4:29` | Step 07: iteration history in specs (strike-throughs, "Was parked") | Remove; the log keeps history |
| B25 | `00-ux-scenarios.md:52–55` | Step 10: template/guide paths `./resources/...` don't exist in this repo | Point at `.claude/skills/wds-4-ux-design/templates/…` |
| B26 | `3.4-lobby.md:19`; `3.1-lobbies-home/prototypes/lobby-entry-options.html` | 3.4 names only an artifact URL, not its local `prototypes/lobby-options.html`; `lobby-entry-options.html` is referenced nowhere | Name the local file; note or remove the orphan mock |

Open states already tracked as Open Questions are not counted as defects: 2.2 "Can't join" (2.2:178), sign-in failure (2.1:85), empty name (1.1:396), invite to a dead lobby (3.4:78).

---

## C · Shared components (extract to `D-Design-System/components/`)

1.1:63 says to extract the top bar and footer "when the second page uses them". Every component below is used on 2+ pages, and none is extracted yet (`00-design-system.md:251`).

| # | Component | Used by | Differences / gaps between uses |
|---|---|---|---|
| C1 | **Site top bar** (`front-top-bar`, 84px) | 1.1:152; plain-pages:21; News plain-pages:60; 2.3:24/35 (Guide dropdown); 3.4:37; 2.2 (opened from it); 2.1 (account icon); settings (gear) | Fixed/sticky only stated in plain-pages:23 ("page scrolls under the fixed top bar"), not in 1.1. Gradient background designed over the capture (1.1:161); undefined over plain dark pages. Lobby state (ship disabled, 3.4:37) is not a 1.1 state. Guide dropdown missing from 1.1. Menu still has Lobbies (A5) |
| C2 | **Setup (ship) button** 240×52 | 1.1:189; 3.4:37 (disabled in lobby) | Disabled-in-lobby is a state only 3.4 names |
| C3 | **Play slot** 300×52 (Idle / Queued + 52px X) | 1.1:224; every page (2.2:36, 2.3:93, plain pages) | No state for "in a lobby" (B17) |
| C4 | **Server status icon + tooltip** | 1.1:242; all pages via top bar | — |
| C5 | **Account icon** 44×44 + **gear** 44×44 | 1.1:255/267; 2.1:30–31 (opens panels); settings-window:4 | — |
| C6 | **Main menu + Guide nested dropdown** | 1.1:176; 2.3:24, :35; News "lit" plain-pages:60 | The dropdown is only in 2.3; its size and float rules are unstated |
| C7 | **Site footer** (`front-footer`, 56px) | 1.1:341; plain-pages:22; News plain-pages:60; 2.3 and 3.4 silent | Current-page-white state only in plain-pages:22. "Black 65% over the capture" is undefined on pages without a capture |
| C8 | **Modal window shell** (centered, page dimmed, X + Esc, focus trap) | queue modal 2.2:118 (520w); ship picker 1.1:205 (880w); settings window settings-window:20 (900w, fixed height) | Dim: 55% (2.2:83) vs 72% (settings:21) vs unstated (picker). Fixed height only in settings. Surface/edge/corners (#0d1013, 1px, 8px) only in 2.2:124. X size 40px in 2.2/settings, unstated in picker |
| C9 | **Anchored panel / popover** (no dim, floats, never pushes layout) | sign-in-panel 2.1:49; sign-out-panel 2.1:61 (380w); Guide dropdown 2.3:24; server tooltip 1.1:250 | Width only for the sign-in panels |
| C10 | **Control box 240×44** (dropdown, switch box, slider box, color box) | settings-window:29; ship picker Name/Special/Horn 1.1:209, :214–217 ("three equal fields", size unstated); lobby seed field + bot-fill switch 3.4:44–45; 2.2 Join-code field (2.2:61) | Only settings fixes 240×44; the picker, lobby and join field give no size |
| C11 | **Text field** | picker Name (14 max, counter "4/14", placeholder) 1.1:214; lobby Map seed (32 max, "Optional") 3.4:44; Join code (6 letters) 2.2:61 | Counter only on Name; sizes unstated |
| C12 | **Switch** | settings switch box (value word + switch) settings-window:29; lobby bot-fill 3.4:45 ("one fixed size") | Lobby size and look unstated; should be the same box |
| C13 | **Tabs, horizontal** / **side tabs** | 2.2:61 (Matchmaking \| Private lobby, two equal); settings-window:23–24 (vertical, 200px column, 48px rows, 3px phosphor bar) | Two orientations; define both under one tabs component |
| C14 | **Selected-row list with a left phosphor bar** | settings tabs (200px, 3px bar) settings-window:24; guide side menu (240px, "phosphor left rule") 2.3:57; News post list (300px, 3px bar + faint fill) plain-pages:57 | Column widths 200/240/300; bar thickness 3px vs unstated; fill only on News |
| C15 | **Buttons**: primary (phosphor), secondary (white), outline, choice/option, text | PLAY 300×52 (1.1:236); Let's go full×56 (2.2:165); Start now full×52 (3.4:46); sign-out Confirm full×56 white (2.1:63); Ready 52 white, Leave 52 outline (3.4:46); Reset red outline 200×44 and Abandon 200×44 (settings:25); kind buttons 56h (2.2:142); provider buttons full×56 (2.1:51); Copy invite link text button (3.4:42); "How to play →" link (1.1:336) | Same roles at 44 / 52 / 56px heights; one height per role needed |
| C16 | **Icon button / close X** | account + gear 44 (1.1:261, :273); X 40 (2.2:133, settings:22, 2.1:50); play-slot X 52 (1.1:237); picker X unstated | 40 vs 44 vs 52 |
| C17 | **Ad gutter** (reserved 300px column, 300×600 unit, empty until filled) | plain frame plain-pages:23, :29; News plain-pages:56; guide unspecified (B11) | Gap 80px (plain) vs 40px (News) |
| C18 | **Ship stat block** (hull + five-point shape + stat table) | ship picker 1.1:209; guide ship page 2.3:83–86 (declares it shared) | Sizes only on the guide (hull 150h, shape 360, table 280); the picker's "dashed average shape" is not mentioned on the guide; damage formula conflict (A12) |
| C19 | **Page heading + body text styles** | plain H1 48px (plain-pages:24); guide H1 48px (2.3:59); News H1 40px (plain-pages:58); body 18px (plain-pages:27) vs guide lead 17px (2.3:60) | News 40 vs 48; body 18 vs 17 |
| C20 | **Key caps** | settings Controls key list (settings-window:44); guide Controls topic (2.3:75) | — |
| C21 | **State patterns**: disabled (40% + `aria-disabled`), picked, reserved message line, two-step confirm | Disabled: ship button 1.1:197, Ranked 2.2:146, Start now "dim" 3.4:57 (unspecified). Picked: kind 2px edge + 12% fill (2.2:145), ship row "phosphor" (1.1:215), queued slot 14% tint + 1px edge (1.1:237). Reserved line: 3.4:41, :43, :47, join failure 3.4:69. Confirm: sign-out panel 2.1:55 vs settings Reset/Abandon two-step (settings:25) | Start now's dim level unstated; picked fills 12% vs 14%; two different confirm patterns |

Link styles also differ: white underlined (plain-pages:28), phosphor crumbs (2.3:58), phosphor Copy invite link (3.4:42), white 600 "How to play →" (1.1:336), footer #A4ABB6 (1.1:349). One link-style rule is needed (ties to A9).

---

## D · Product decisions not traceable to the design log

| # | File:line | Decision | Fix |
|---|---|---|---|
| D1 | `00-design-log.md` (Log) | The 2026-12-07 lobbies rulings have no Log entry: Private lobby tab "C, over boxes and side by side", no public list, `/lobby/CODE` invite link, 3.4 two-column layout. They appear only in Design Loop Status rows 44–47 and in 2.2:61, 3.1:29–31, 3.4:19–31 | Append a Log entry with Eric's rulings and both mock links (play-lobby-split, lobby-options) |
| D2 | `1.3-ad-break.md:37` | "(or Abandon match)" also draws a marble: stated as a rule, not ruled | Mark as an agent default or ask Eric |
| D3 | `1.3-ad-break.md:40` | "Before ad approval… the draw still happens so the numbers are real": unlabeled rule | Mark as an agent default or ask |
| D4 | `1.3-ad-break.md:43` | Every match kind draws (custom lobby included); bag kept per browser; no-ads package skips the draw (labeled agent defaults, not in the log) | Log as open-to-confirm |
| D5 | `1.2-game-page.md:31` | No site top bar during a match (labeled agent default) | Confirm |
| D6 | `2.2-play-dialog.md:61` | "Agent default: opens on Matchmaking" sits inside the Eric Decisions table | Move it to the agent-default line (2.2:66) |
| D7 | `2.2-play-dialog.md:66`, `:156` | Opens on the last pick; the last ticked size can't be unticked (labeled) | Confirm |
| D8 | `2.3-guide.md:57` | "Always the whole tree, never collapses" is stated as spec; 2.3:25 calls it an agent default | Label it the same in both places, or confirm |
| D9 | `2.3-guide.md:71` | km precision: two decimals under 1 km, one decimal from 1 km up (Eric ruled km; the precision is the agent's) | Confirm or label as an agent default |
| D10 | `3.4-lobby.md:37` | Ship button disabled while in a lobby ("as while queued") | Label as an agent default or ask |
| D11 | `3.4-lobby.md:70` | Invite-link failure layout (word in left column, berths empty, Leave only), labeled agent default | Resolve with Open Q3 (3.4:78) |
| D12 | `plain-pages.md:29` | Ad gutter "Sticky: no (one impression, one place)" | Label as an agent default or ask |
| D13 | `plain-pages.md:39` | 404 holds "links to Home and the Guide" (log: only "custom page with navigation") | Label as an agent default or ask |
| D14 | `settings-window.md:24` | Opens on Display, remembers nothing (labeled agent default) | Confirm |
| D15 | `2.1-sign-in.md:70`, `:72`, `:74` | Popup sign-in, redirect fallback (loses the queue), guest setup carries over. In the log as "Agent defaults to confirm" (log:99), still unconfirmed | Get Eric's confirmation; the redirect losing a queue matters for scenario 02 |
| D16 | `1.1-front.md:240`, `:336`; `plain-pages.md:25` | Draft words written as settled, without a draft mark: "Leave the queue", "How to play →", "Last updated …" | Mark as draft (words settle at build) |

---

## Component Usage Report (WDS Phase 4 [M], 2026-12-07)

Extraction from the live specs and their picked mocks. "Consistent" = every live use now names the component and its tokens with no conflicting inline value. Normalizations N1–N20 and new gaps #57–#61 are in `00-design-log.md` → "Agent defaults pending Eric" (#37–#61).

| Component | Defined | Pages used | Consistent | Issues |
|---|---|---|---|---|
| Top bar (C1) | `D-Design-System/components/navigation/top-bar.md` | every page but the game: 1.1, 2.1, 2.2, 2.3, 3.4, plain pages, News | ✓ | N1: solid black everywhere; front A drew a gradient (Eric may want it back on Front) |
| Setup button (C2) | `components/interactive/setup-button.md` | 1.1 (all pages), 3.4 | ✓ | hover look is an agent default (#58) |
| Play slot (C3) | `components/interactive/play-slot.md` | 1.1 (all pages), 2.2, 2.3, 3.4 | ✓ | — |
| Server status (C4) | `components/feedback/server-status.md` | 1.1 (all pages) | ✓ | icon tint with several servers still 🔴 Open (1.1) |
| Icon button (C5, C16) | `components/interactive/icon-button.md` | top bar; 2.1, 2.2, ship picker, settings (X) | ✓ | N14: queue mock's borderless X folded |
| Main menu + Guide dropdown (C6) | `components/navigation/main-menu.md` | 1.1, 2.3, News | ✓ | the dropdown is undrawn; its look is an agent default (#57) |
| Footer (C7) | `components/layout/footer.md` | 1.1, plain pages, News; 2.3 and 3.4 by agent default (#60) | ✓ | N1 (Front's 65% black folded) |
| Modal window (C8) | `components/layout/modal-window.md` | 2.2 (520), ship picker (880), settings (900) | ⚠ | **ship picker width: spec 880, locked mock v2 1040** (kept 880 as instructed; Eric to confirm). N8 dim 72%, N11 8px corners |
| Anchored panel (C9) | `components/layout/anchored-panel.md` | 2.1 sign-in / sign-out, server tooltip, Guide dropdown | ✓ | tooltip corners 6 → 8 (N11) |
| Control box (C10) | `components/form/control-box.md` | settings rows, ship picker fields | ✓ | N17: picker fields 48-tall thirds → 240 × 44 (the locked mock differs) |
| Tick box (C10) | `components/form/tick-box.md` | 2.2 | ✓ | N18: equal 140 × 44 (mock: text-width) |
| Text field (C11) | `components/form/text-field.md` | ship picker name, 2.2 join code, 3.4 seed | ✓ | N19: the join code and seed keep the mocks' 52-tall full-width boxes, not 240 × 44 |
| Switch (C12) | `components/form/switch.md` | settings, 3.4 bot-fill | ✓ | N12 one switch size; N19 the bot-fill box is 52 full-width |
| Tabs (C13) | `components/interactive/tabs.md` | 2.2 (`tabs-top`), settings (`tabs-side`) | ✓ | — |
| Side list (C14) | `components/navigation/side-list.md` | settings, 2.3, News | ✓ | N16: guide's 2px no-fill bar → 3px + fill |
| Button (C15) | `components/interactive/button.md` | 2.1, 2.2, 3.4, ship picker, settings | ✓ | N13 heights 52/44 (provider 56 kept, Eric's pick); N15 choice look; N20 labels 18/700 |
| Ad gutter (C17) | `components/layout/ad-gutter.md` | plain pages, News | ✓ | guide pages still 🔴 Open (2.3 Q7) |
| Ship stat block (C18) | `components/content/ship-stat-block.md` | ship picker, 2.3 ship pages | ✓ | sizes per use differ by layout (picker panel vs 360/280 on the guide), by design |
| Headings and text (C19) | `components/content/headings-and-text.md` | every page | ✓ | N9 folds (13, 17, 22, 26); `title-post` 40 is a named variant |
| Key caps (C20) | `components/content/key-caps.md` | settings, 2.3 Controls | ✓ | — |
| Shared states (C21) | `components/feedback/states.md` | 1.1, 2.1, 2.2, 3.4, settings | ✓ | two two-step-confirm patterns kept apart on purpose (both picked); failure-line color is an agent default (#61) |
| Links (C21) | `components/navigation/links.md` | plain pages, News, 2.3, 1.1, 3.4, footer | ✓ | — |

**B22 (inline hex/px for shared looks):** closed. The live specs (1.1, settings window, 2.1, 2.2, 2.3, 3.4, plain pages) now name tokens and components; the remaining px values are page-specific layout (column widths, gaps, the plain-frame and News grids). 1.2 and 1.3 had no shared values to repoint.
**B23 (off-scale type):** closed. 40 and 48 are now `title-post` and `title-page`; 17 folds to 18 (N9).
**Still inconsistent:** none. The ship picker width is 1040, as in the locked mock v2 (the 880 came from a wrong brief; fixed 2026-12-07). Everything else that differed is normalized and listed for Eric.

