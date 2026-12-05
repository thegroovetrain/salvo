# Design Log

**Project:** Hullcracker.io website
**Started:** 2026-12-04
**Method:** Whiteport Design Studio (WDS)

---

## Backlog

> Business-value items. Add links to detail files if needed.

- [x] Complete product brief — Phase 1 (2026-12-04)
- [x] Define trigger map — Phase 2 (2026-12-04)
- [ ] Create user scenarios — Phase 3

---

## Current

| Task | Started | Agent |
|------|---------|-------|
| — | — | — |

**Rules:** Mark what you start. Complete it when done (move to Log). One task at a time per agent.

---

## Design Loop Status

> Per-page design progress. Updated by agents at every design transition.

| Scenario | Step | Page | Status | Updated |
|----------|------|------|--------|---------|

**Status values:** `discussed` → `wireframed` → `specified` → `explored` → `building` → `built` → `approved` | `removed`

**How to use:**
- **Append a row** when a page reaches a new status (do not overwrite — latest row per page is current status)
- **Read on startup** to see where the project stands and what to suggest next

---

## Log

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
**Deviations from the WDS templates (Eric's rulings win):** objectives unranked (no "THE ENGINE" tier, no primary-goal highlight); no target numbers; persona documents lean — template sections needing invented detail (background, image prompt, personality) left out; persona docs list full driver sets, the diagram shows Eric's top 3. The diagram was checked by hand; a Mermaid CLI render was not run (a permission check blocked the tool download).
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
