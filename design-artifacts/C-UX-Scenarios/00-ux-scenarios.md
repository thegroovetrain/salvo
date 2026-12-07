# UX Scenarios: Hullcracker.io website

> Design experiences, not screens — every page serves a user with a goal and an emotion.

**Created:** 2026-12-04
**Phase:** 3 (Scenario Outline) + Phase 4 (UX Design)
**Agents:** Saga (Scenario Outline), Freya (Page Specifications)

---

## What Belongs Here

Scenarios organize the product into meaningful user journeys. Each scenario groups related pages. Each page gets a full specification that a developer can build from.

**Folder structure per scenario:**
```
C-UX-Scenarios/
├── 00-ux-scenarios.md          ← This file (scenario guide + page index)
├── 01-scenario-name/
│   ├── 1.1-page-name/
│   │   ├── 1.1-page-name.md   ← Page specification
│   │   └── Sketches/           ← Wireframes and concepts
│   ├── 1.2-page-name/
│   │   ├── 1.2-page-name.md
│   │   └── Sketches/
│   └── ...
├── 02-scenario-name/
│   └── ...
├── Components/                  ← Shared component specs
└── Features/
    └── Storyboards/             ← Multi-step interaction flows
```

**Learn more:**
- WDS Course Module 08: Outline Scenarios — Design Experiences Not Screens
- WDS Course Module 09: Conceptual Sketching
- WDS Course Module 10: Storyboarding
- WDS Course Module 11: Conceptual Specifications
- WDS Course Tutorial 08: From Trigger Map to Scenarios

---

## For Agents

### Scenario Outline (Saga)
**Workflow:** `skill:wds-3-scenarios`
**Agent trigger:** `SC` (Saga)

### Page Specifications (Freya)
**Workflow:** `skill:wds-4-ux-design`
**Agent trigger:** `UX` (Freya)
**Page template:** `.claude/skills/wds-4-ux-design/templates/page-specification.template.md` (main checkout; worktrees lack `.claude/skills`)
**Scenario template:** `.claude/skills/wds-4-ux-design/templates/scenario-overview.template.md`
**Quality guide:** `.claude/skills/wds-4-ux-design/data/quality-guide.md`
**Object types:** `.claude/skills/wds-4-ux-design/data/object-types/`

### Specification Audit (Freya)
**Workflow:** `skill:wds-4-ux-design`
**Agent trigger:** `SA` (Freya)

**Before writing any page specification:**
1. Read `B-Trigger-Map/` — know the personas and their driving forces
2. Read the page specification template — use it as your scaffold, not memory
3. Discuss the page purpose with the user before filling in details
4. Each page folder needs a `Sketches/` subfolder for wireframes

**Harm:** Producing page specs from memory of what the template "roughly" contains. Plausible-looking specs that use wrong structure break the pipeline — developers can't trust them, audits can't validate them, and the user must correct what should have been right.

**Help:** Reading the actual template into context, discussing page purpose with the user, then filling the template with specific content. Specs that follow the template work across projects, pass audits, and give developers confidence.

---

## Scenario Summary

**Outlined:** 2026-12-05 · **Author:** Eric with Saga (WDS Phase 3, Suggest mode)

| ID | Scenario | Persona | Pages | Priority | Status |
|----|----------|---------|-------|----------|--------|
| 01 | Rory's First Match | Rory (primary) | 3 | ⭐ P1 | ✅ Specified |
| 02 | Rory Queues Ranked | Rory (primary) | 3 (2.4 removed 2026-12-06) | ⭐ P1 | ✅ Specified |
| 03 | Sasha Opens a Lobby | Sasha (secondary) | 1 page + the Play dialog's Private lobby tab (3.1–3.3 removed 2026-12-07) | ⭐ P1 | ✅ Specified |

**Eric's rule (2026-12-05):** a page with no real journey is a plain page. No story is invented to give a page a scenario. Phase 3 has only the three real journeys; the rest are listed under Pages Without a Scenario.

---

## Scenarios

### [01: Rory's First Match](01-rorys-first-match/01-rorys-first-match.md)
**Persona:** Rory — into a good match fast; fears sign-up walls and ad overload
**Pages:** Front, Game page (way in and out), Ad break
**User Value:** a live match from PLAY, then Let's go, after landing from a Reddit post; no account, no ad first
**Business Value:** a first match followed by a second (the "players come back" measure)

---

### [02: Rory Queues Ranked](02-rory-queues-ranked/02-rory-queues-ranked.md)
**Persona:** Rory — get better; fears dead lobbies
**Pages:** Sign-in, Play dialog, Guide (ends on a guide ship page; the Big ship window was removed 2026-12-06)
**User Value:** the ranked wait spent reading; the match starts from wherever Rory is
**Business Value:** an account made, a ranked queue that fires, a time-to-fire recorded

---

### [03: Sasha Opens a Lobby](03-sasha-opens-a-lobby/03-sasha-opens-a-lobby.md)
**Persona:** Sasha — play with viewers; fears viewers can't get in, dead air
**Pages:** the Play dialog's Private lobby tab (2.2), Lobby (3.4). Lobbies home, Create lobby and Join by code were folded into that tab (Eric 2026-12-07)
**User Value:** a match of their own viewers from one code, no sign-ups
**Business Value:** a wave of new players in one match

---

## Page Coverage Matrix

| Page | Scenario | Purpose in Flow |
|------|----------|----------------|
| Front | 01 | see what the game is (live player count); press PLAY |
| Game page | 01 | play; only the way in and out are site scope |
| Ad break | 01 | capped break after a match; back on the page left |
| Sign-in | 02 | Discord or Google, from the top menu (not the play dialog) |
| Play dialog | 02, 03 | two tabs: Matchmaking (pick Ranked and queue) and Private lobby (Create, Join by code) |
| Guide | 02 | read while queued; a ship page (`/guide/ships/<ship>`) is where the match is found |
| Lobby | 03 | `/lobby/CODE`, also the invite link; wait together; the host starts |

**Removed:** 2.4 Big ship window (2026-12-06, → guide ship pages); 3.1 Lobbies home, 3.2 Create lobby, 3.3 Join by code (2026-12-07, → 2.2 Private lobby tab). Their folders stay as history.

**Coverage:** 7 live pages in scenarios (Front, Game page, Ad break, Sign-in panel, Play dialog, Guide, Lobby); 6 plain pages at launch and 4 parked account pages (below), by Eric's rule. The settings window is a site-wide component (`01-rorys-first-match/1.1-front/settings-window.md`).

### Pages Without a Scenario

| Page | Why no scenario | When |
|------|-----------------|------|
| News (one reader: `/news` opens the newest post, `/news/<slug>` a post) | no real journey; plain reading page | launch |
| About, Contact, Privacy, Terms | trust pages for ad approval; no persona drives them | launch |
| 404 | custom not-found page with navigation (SEO) | launch |
| Leaderboard, Profile *(template)*, Match page / site results *(template, reached from match history, Eric 2026-12-07)*, Store | parked: outlined when accounts are designed | later |

### Open

- ✅ Results after a match: both — the in-game card stays, and a site results page is reached from match history, signed-in only (Eric 2026-12-07; see 1.2).
- ✅ Guest view of Ranked: greyed out, not pickable (Eric 2026-12-06; see 2.2).
- ✅ Lobbies: settings live on the lobby page as today; no public list; an invite link `/lobby/CODE` lands straight in the lobby (Eric 2026-12-07; see 2.2, 3.4).
- Casey has no scenario of their own; Casey arrives as a viewer in 03.

---

## Next Phase

These outlines feed **Phase 4: UX Design** (`/wds-4-ux-design`): page specs, sketches, components, interactions. Plain pages are designed there too, without a scenario.

---

_Created using Whiteport Design Studio (WDS) methodology_
