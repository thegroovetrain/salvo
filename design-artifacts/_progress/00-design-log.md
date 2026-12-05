# Design Log

**Project:** Hullcracker.io website
**Started:** 2026-12-04
**Method:** Whiteport Design Studio (WDS)

---

## Backlog

> Business-value items. Add links to detail files if needed.

- [x] Complete product brief — Phase 1 (2026-12-04)
- [ ] Define trigger map — Phase 2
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
