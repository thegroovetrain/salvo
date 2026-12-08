# Sprint Change Proposal — 2026-12-02: the three services are built as ONE new stack, the dev environment in `render.yaml`; production stays as it is; Docker images on Render Standard, managed Key Value and managed Postgres

> **READ FIRST — 2026-12-08 (Eric; epic-13 amendment 12).** Only Eric's QUOTED words in this document are his. Its architecture mechanism was written by an agent and the wrong parts have been removed. SERVICE BOUNDARIES (Eric, 2026-12-08; epic-13 amendment 12) — total separation of concerns. Three services, three separate programs, each its own package, start file and image: (1) the Web Portal — a static site, the pages and the game client, no server code; (2) the Meta API / Matchmaking — a web app + Redis: the door, the queue, private lobbies, forming a match, choosing the game server, live counts, match results, and (Epic 14) accounts and the database; (3) the Game servers — one or more; a game server ONLY hosts games: no queue, no lobby, no public join door, no pages, no database. They are linked through Redis. No service contains another's job; there is no all-in-one / single-process mode and no role switch in a shared codebase. Eric: *"this is JUST THE GAME SERVER. THATS IT. IT HAS NO OTHER CONCERNS."*

**Status:** APPROVED by Eric 2026-12-02 with one revision (Redis): *"Changed my mind on redis. Lets use render's option. The host I plan to move to does have that option as well. Pricing is fine."* (gds-correct-course, batch mode; applied in the same PR — epic-13 amendment 10). **Corrected the same day:** *"Wrong: the current render file gets updated to reflect the new dev environment."* — the new stack replaces the staging service in `render.yaml`, not a separate Blueprint file.
**Trigger:** Eric, 2026-12-02: `/gds-correct-course we just did a course correct outlining a plan to split into 3 services. I need to amend that plan. I'm planning to move hosts. Our current production server is basically going to stay as-is. We're splitting into 3 services in the dev environment. 1) Portal - becomes a render static site 2) Meta API/Matchmaking Redis - becomes a docker image that runs on a Render standard server, it runs its own redis because we do not need managed redis at this time. 3) Game Server - becomes a docker image that runs on a render standard server. the database used by the meta API will be a managed Postgres. we'll have render build the images based on Dockerfiles in the repo. When the new everything is ready I will look into migrating. You don't need to worry about it. But that is what we're going to build.`
**Amends:** `sprint-change-proposal-2026-11-30.md` (approved 2026-12-01, epic-13 amendment 9) — §3 (the architecture), Story 13.3, and the cost table. Everything else in it stands.
**Author:** Developer agent with Eric

---

## 1. Issue Summary

The approved plan built the three services twice: a production set from `main` and a dev set from `development`, and resized production to 1 CPU. Eric's amendment:

- (a) **Production stays as it is.** The current single service (`hullcracker`, from `main`) and its block in `render.yaml` are not touched by this epic. *"When the new everything is ready I will look into migrating. You don't need to worry about it."* Migration is Eric's, outside the stories.
- (b) **The three services are built once, as the dev environment.** *"We're splitting into 3 services in the dev environment."*
- (c) **Portal** — a Render Static Site (unchanged).
- (d) **Meta API** — a Docker image on a Render **Standard** instance. **Redis is Render's managed Key Value** — revised at approval: *"Changed my mind on redis. Lets use render's option. The host I plan to move to does have that option as well. Pricing is fine."* (supersedes the trigger's *"it runs its own redis"*).
- (e) **Game server** — a Docker image on a Render **Standard** instance.
- (f) **The Meta API's database is a managed Postgres.**
- (g) **Render builds the images from Dockerfiles in the repo.**
- (h) **`render.yaml` is updated to describe the new dev environment** (Eric's correction): its `hullcracker-dev` staging block is replaced by the new stack; the production block stays.

**Issue type:** stakeholder change to the hosting plan. No work lost: 13.3 is `backlog`.

## 2. Impact Analysis

### What changes in the approved architecture (`sprint-change-proposal-2026-11-30.md` §3)

| Approved 2026-12-01 | Now |
|---|---|
| Two environments, each a full set (production from `main`, dev from `development`) | **One new stack, the dev environment**, from `development`. Production keeps its one service until Eric migrates. |
| Services built by Render's Node runtime | **Docker images built by Render from Dockerfiles in the repo** (`runtime: docker`); the Portal stays a Static Site. |
| Meta API: smallest instance, stateless, may autoscale | **Render Standard**, Docker; still stateless and still may autoscale; starts at one instance. |
| Game server 1 CPU / 2 GB | Same size — Render Standard (1 CPU / 2 GB) — as a Docker image; one instance, never autoscaled. |
| Redis = Render Key Value | Unchanged: Render Key Value (Eric, at approval). |
| Postgres per environment, priced at 14.1 | **Managed Render Postgres** for the new stack's Meta API; provisioned when 14.1 first stores something. |
| `render.yaml` declares both environments | **`render.yaml` keeps the production block as it is; its dev side becomes the new stack**, replacing the `hullcracker-dev` staging block (Eric's correction). |
| Production resized to 1 CPU / 2 GB (ruling k, "1 main and 1 dev") | Not in this epic — production stays as it is. |
| The staging password gate is replaced by the dev Meta API's key | Unchanged: the new stack is the dev environment and the QA gate; its door is the key at its Meta API, replacing `stagingGate.ts`. |

### New consequences (the agent's reading — what will bite)

*[Removed 2026-12-08 on Eric's order (epic-13 amendment 12): the text that stood here was an agent's mechanism — a shared server codebase run by role, the queue and lobbies on the game servers, an all-in-one mode kept alive. It contradicted Eric and is not to be built or cited. Git history has it.]*
3. **`render.yaml` reaches Render only from `main`** (the Blueprint tracks `main`). The new dev services are created when 13.3's `render.yaml` change reaches `main`; until then the staging service keeps serving `development`. Render does not delete a service that is dropped from a Blueprint, so `hullcracker-dev` is deleted by Eric when he is ready (13.3 confirms the behavior).

### Epic and story impact

| Item | Change |
|---|---|
| Epic 13 entry + standing constraints | one new dev stack beside today's production, replacing staging in `render.yaml`; Docker images; this epic does not change the production service. |
| **13.3 Three Services** | Rewritten 2026-12-08 from Eric's words (epic-13 amendment 12): three separate services. |
| 13.4 The Site Shell | The Static Site is the Portal; nothing else serves pages. |
| 13.5 The Play Flow | Runs on the three services; the queue and lobbies are the Meta API / Matchmaking's. |
| 13.8 Publisher Approval | "the website on production" — whichever production Eric runs then; the agent does not migrate. |
| 14.1 | The store is a managed Render Postgres in the new stack (provisioned then). |
| 14.2 | The dev realm is the new stack. |
| GDD E13 row | "in production and dev" → "built as a new dev stack; production moves onto it when Eric chooses". |

### Cost (Render list price — Eric checks when he creates the services)

| Service | New stack (dev) |
|---|---|
| Portal (Static Site) | $0 |
| Meta API (Standard, Docker) | $25 |
| Game server (Standard, Docker) | $25 |
| Redis (Key Value) | ~$10 |
| Postgres (managed; from 14.1) | plan picked at 14.1 |
| **Total** | **~$60/mo + Postgres** |

Production ($85) continues unchanged until Eric migrates; staging ($25) goes once Eric deletes it.

## 3. Recommended Approach — Direct Adjustment

Amend the approved plan in place: 13.3's ACs, the architecture amendment, the cost table and the dated notes below. Story order, the design pass and Epic 14's re-pointing are unchanged. Risk: unchanged in kind (a new topology, proven by 13.3's opening test). Effort: slightly less than before (one stack, no production work).

## 4. Detailed Change Proposals

### 4.1 `epics.md` — Story 13.3 (rewritten ACs; the 2026-12-01 text kept, struck through)

Quote line added: **Eric (2026-12-02):** *"Our current production server is basically going to stay as-is. We're splitting into 3 services in the dev environment. … becomes a docker image that runs on a Render standard server … the database used by the meta API will be a managed Postgres. we'll have render build the images based on Dockerfiles in the repo."* — at approval: *"Changed my mind on redis. Lets use render's option."* (epic-13 amendment 10)

User story → *I want the Portal, the Meta API, the game server and Redis apart, built as a new dev stack beside today's production, so that lobby traffic never touches the tick, capacity grows by adding a game server, and Eric can move production onto it when he chooses.*

**Given** `render.yaml` with production (`hullcracker`, left as it is) and staging (`hullcracker-dev`, replaced)
**When** the new stack lands
*[Removed 2026-12-08 on Eric's order (epic-13 amendment 12): the text that stood here was an agent's mechanism — a shared server codebase run by role, the queue and lobbies on the game servers, an all-in-one mode kept alive. It contradicted Eric and is not to be built or cited. Git history has it.]*

### 4.2 `epics.md` — Epic 13 list entry + body standing constraints

"…in two environments (production; dev, its own account realm)" → "…built as a new dev stack (its own account realm) beside today's production, which Eric migrates when he chooses *(amended 2026-12-02 — `sprint-change-proposal-2026-12-02.md`)*".
Standing constraints: after "game servers never autoscale (one instance each)" add "; services are Docker images built by Render from the repo's Dockerfiles (the Portal is a Static Site); the new stack replaces staging in `render.yaml`; this epic does not change the production service".

### 4.3 `epics.md` — dated notes on 13.4, 13.5, 13.8, 14.1, 14.2

- **13.4** *(2026-12-08: the Static Site is the Portal; nothing else serves pages.)*
- **13.5** *(2026-12-08: the play flow runs on the three services.)*
- **13.8** *(2026-12-02: "on production" is whichever production Eric runs at that time; migration is his.)*
- **14.1** *(2026-12-02: the store is a managed Render Postgres in the new stack, provisioned with this story.)*
- **14.2** *(2026-12-02: the dev realm is the new stack.)*

### 4.4 `game-architecture.md` — § Amendment 2026-12-01

*[Removed 2026-12-08 on Eric's order (epic-13 amendment 12): the text that stood here was an agent's mechanism — a shared server codebase run by role, the queue and lobbies on the game servers, an all-in-one mode kept alive. It contradicted Eric and is not to be built or cited. Git history has it.]*

### 4.5 GDD `gdd.md` — E13 row

"…in production and dev…" → "…built as a new dev stack; production moves onto it when Eric chooses *(amended 2026-12-02)*…".

### 4.6 `sprint-change-proposal-2026-11-30.md`

One line under its Status: *"Amended 2026-12-02 — `sprint-change-proposal-2026-12-02.md` (one new dev stack; production unchanged; Docker images on Render Standard; Key Value; managed Postgres)."*

### 4.7 `epic-13-context-amendments.md` — amendment 10 (append-only)

Rulings (a)–(g) verbatim from §1 (with the Redis revision); the change table; the consequences; supersessions: amendment 9 (g) the production resize and (i) "Two environments".

### 4.8 `sprint-status.yaml`

`13-3-three-services` comment → "new dev stack: Portal static, Meta API + game server (Docker, Standard), Key Value; production unchanged; runs with 13-2"; one-line stamp on `epic-13`.

### 4.9 `gds-workflow-status.yaml`

`last_updated` and `correct-course` one-line stamps; `next_expected` unchanged (13-2 and 13-3 create-story, in parallel).

## 5. Implementation Handoff

**Scope: Moderate** — one story rewritten and a hosting decision amended; no epic re-cut. Documentation only, applied by the Developer agent on `worktree-correct-course-dev-stack`, one PR to `development`, never merged without Eric.

| Who | Does |
|---|---|
| Developer agent, now | Apply §4.1–4.9 |
| `gds-create-story 13-3` → `gds-dev-story` | The opening test, then the new stack |
| Eric | OKs the CLAUDE.md Deploy edit 13.3 proposes; sets the dev key; deletes `hullcracker-dev` when ready; migration of production, when he chooses |

**Success criteria:** epics.md, the architecture amendment, the GDD row, amendment 10 and both trackers agree: one new dev stack in `render.yaml` in place of staging; production untouched; Portal static; Meta API and game server as Docker images on Standard, built by Render from repo Dockerfiles; Redis on Render Key Value; managed Postgres for the Meta API; the production block of `render.yaml` unchanged; nothing still says Epic 13 builds or resizes production.
