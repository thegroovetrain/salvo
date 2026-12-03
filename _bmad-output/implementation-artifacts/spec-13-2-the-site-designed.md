---
title: 'Story 13.2 — The Site, Designed (design pass, no code)'
type: 'feature'
created: '2026-12-03'
status: 'blocked'
baseline_revision: '2fdc6f2a'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-Hullcracker.io-2026-07-16/DESIGN.md'
  - '{project-root}/_bmad-output/planning-artifacts/ux-designs/ux-Hullcracker.io-2026-07-16/EXPERIENCE.md'
  - '{project-root}/_bmad-output/implementation-artifacts/epic-13-context-amendments.md'
warnings: []
---

<intent-contract>

## Intent

**Problem:** Hullcracker.io is one game canvas with a home overlay; Epic 13 turns it into a website (home, play flow, content pages, settings) that loads the game only when a match is filled and passes AdSense review. Nothing can be built (13.4–13.7) until Eric has SEEN the whole site and picked it.

**Approach:** Render the site as options on private artifact pages, in two rounds: (1) the site map and the page frame (header / menu, footer, the still background of water and islands); (2) every page and state on the picked frame. Eric picks or adjusts each; the picks are recorded in DESIGN.md (dated v5) and EXPERIENCE.md, and his rulings verbatim in the epic-13 amendments.

## Boundaries & Constraints

**Always:** DESIGN.md tokens (void `#050807`, panel `#0A0F0D`, hairline `#1B2621`, phosphor `#00FF88`, phosphor-bright `#7FFFC4`, amber `#FFB800`, text `#E2E8F0`, Geist / Geist Mono) and its port-chrome registers; the background is a still rendered from the real `generateMap` + `buildMap` island painter (water and islands only); desktop sizes only (1366×768, 1920×1080, ~1366×480); no tiny text; layouts in flex / grid flow (no `position:absolute` layout in what will be built); words on the candidates are Eric's existing words — any new word is marked as a draft for his redline; what ship select and settings offer stays unless Eric rules a change; Google's ad rules on every ad placement shown (content pages only, ≥150 px from Play buttons, never on queue / loading / game); the existing home look (A3 Banded Bars, amendment 4) is the starting point he loves.

**Block If:** a round's candidates are published and wait on Eric's pick (the run stops there and asks); Eric's words are needed for a new visible label; a pick contradicts a standing ruling.

**Never:** code changes to client / server / shared; a PR while a candidate waits on Eric's yes; asking design questions abstractly before a candidate is rendered; a mobile layout; inventing copy, mechanics or ad placements as decided.

</intent-contract>

## Code Map

- `client/src/ui/homeBars.ts` -- today's home frame (A3 Banded Bars: top band, console row, bottom band)
- `client/src/ui/home.ts`, `homeNotice.ts`, `serverStatus.ts` -- the console, status notice, server icon
- `client/src/ui/siteCopy.ts`, `taglines.ts`, `how-to-play/copy.ts`, `privacy/policyCopy.ts` -- the existing words the mocks reuse
- `client/src/ui/classSelect.ts`, `settings.ts`, `queueModal.ts`, `lobbyModal.ts`, `results.ts` -- today's ship select, settings, queue, lobby, results (inputs to round 2)
- `client/src/render/map.ts` `buildMap`, `shared/src/sim/map.ts` `generateMap` -- the background still's source
- Research page https://claude.ai/artifact/SV31HRN3GNNGZsL89DtDqz -- reference sites, AdSense rules

## Tasks & Acceptance

**Execution:**
- [x] Round 1 artifact page (https://claude.ai/artifact/1KLUURxnEU5GowZBcZHxkr, 2026-12-03: site map + A Banded Bars kept / B Top Menu / C Side Rail, on Home and How to Play over the seed-424242 still) -- the recommended site map + 2–3 frame options (header / menu, footer, background treatment), each shown on the Home and on a long content page (How to Play) at 1366×768, with today's home beside them -- the frame decides every later page
- [ ] Ask Eric to pick round 1 (AskUserQuestion naming the page) and record his words
- [ ] Round 2 artifact page(s) -- on the picked frame: Home (welcome, Latest News), play / queue / private lobby as a live thing with real numbers, the game-loading moment, results and return, How to Play, News and Updates (list, post), About, Contact, Terms, Privacy, Settings (site page + in-match overlay), Leaderboard scaffold, dev-realm sign-in; 2–3 options where open (home content, queue display, ad placement, settings organisation); patch-note format offered if Eric is ready, else parked
- [ ] Ask Eric to pick round 2 and record his words
- [ ] `_bmad-output/planning-artifacts/ux-designs/ux-Hullcracker.io-2026-07-16/DESIGN.md` -- dated v5 update: site frame, page template, background, the picked page designs (minimal edit per change signal)
- [ ] `_bmad-output/planning-artifacts/ux-designs/ux-Hullcracker.io-2026-07-16/EXPERIENCE.md` -- the site map; Journey A's first visit
- [ ] `_bmad-output/implementation-artifacts/epic-13-context-amendments.md` -- append Eric's picks verbatim (append-only)
- [ ] both trackers -- one-line stamps; one PR to `development` after the last pick

**Acceptance Criteria:**
- Given the round-1 page, when Eric opens it, then he sees the site map and each frame option on Home and How to Play at desktop size over the real water-and-islands still, beside today's home
- Given Eric's frame pick, when round 2 is rendered, then every page and state listed in the story appears on that frame, each open choice with 2–3 options, ad slots only where Google allows
- Given all picks, when the PR opens, then DESIGN.md / EXPERIENCE.md / amendments record them and no code file is changed

## Spec Change Log

### 2026-12-03 — Eric rejected the frame-only round 1
- Trigger, verbatim: *"You are too locked in with the old. Give me new. Rethink the entire experience. We can remove the animated background bit. We dont' have to be married to the button layout. RE THINK IT."*
- Amended: round 1 is now three whole-experience concepts (1 The Bridge, 2 The Docket, 3 The Chart), each a storyboard of front door / queue live / a text page — https://claude.ai/artifact/VuzKiTBH6ti1pr1mRzFsAh. The frame page (https://claude.ai/artifact/1KLUURxnEU5GowZBcZHxkr) is superseded.
- Avoids: re-skinning today's home (A3 console, live background) as the only starting point. KEEP: DESIGN.md tokens, real hull art, real-numbers-only queue, every play action (callsign, hulls, SOLO, SOLO VS AI, CREATE, JOIN), the Always / Never lists.

## Auto Run Result

Status: blocked. Paused by Eric 2026-12-03 (*"I don't honestly think you and I are going to get anywhere right now"*). No pick made; no PR.
Pages shown: frame options https://claude.ai/artifact/1KLUURxnEU5GowZBcZHxkr (rejected: "too locked in with the old"); three concepts https://claude.ai/artifact/VuzKiTBH6ti1pr1mRzFsAh (rejected: "None of them"); grey play-flow wireframes https://claude.ai/artifact/MUgKQF5ZjkWwo6FeYfAEPg (unanswered). Eric floated, did not rule: ship select moved to a pre-game pick after the match is found (Apex Legends style).

## Design Notes

The frame is decided before the pages because header, footer and background repeat on every page. Round 1 therefore shows each frame on the two hardest pages: the home (the welcome, no long text) and How to Play (long text, tables) — a frame that reads well on both carries the rest.

## Verification

**Manual checks:**
- `git diff --stat origin/development` shows only `_bmad-output/` files
- each candidate page renders at 1366×768 without horizontal scroll
