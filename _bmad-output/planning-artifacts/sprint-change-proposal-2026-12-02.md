# Sprint Change Proposal — 2026-12-02: the three services are built as ONE new stack, the dev environment in `render.yaml`; production stays as it is; Docker images on Render Standard, managed Key Value and managed Postgres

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

1. **The code keeps running as one service.** Production keeps deploying the same code as a single process until Eric migrates. So "every role in one process" stays a supported, tested mode: Portal files and versioned client builds served by `express.static`, the Meta API routes and the game rooms in one process, same origin, memory presence. Local dev and the tests already run like that. 13.4 and 13.5 must keep it working, not only the split.
2. **QA on dev no longer tests production's shape.** The dev environment runs split; production runs one process. The one-process mode is covered locally by the smokes and tests, not by a hosted QA box.
3. **`render.yaml` reaches Render only from `main`** (the Blueprint tracks `main`). The new dev services are created when 13.3's `render.yaml` change reaches `main`; until then the staging service keeps serving `development`. Render does not delete a service that is dropped from a Blueprint, so `hullcracker-dev` is deleted by Eric when he is ready (13.3 confirms the behavior).

### Epic and story impact

| Item | Change |
|---|---|
| Epic 13 entry + standing constraints | one new dev stack beside today's production, replacing staging in `render.yaml`; Docker images; this epic does not change the production service. |
| **13.3 Three Services** | Rewritten ACs (§4.1): one dev stack in `render.yaml` replacing staging, Docker images, production untouched, one-process mode kept. |
| 13.4 The Site Shell | The Static Site is the new stack's Portal; production keeps serving the same Portal build from its one process. |
| 13.5 The Play Flow | Must work both split (the new stack) and as one process (production, local). |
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

Amend the approved plan in place: 13.3's ACs, the architecture amendment, the cost table and the dated notes below. Story order, the design pass and Epic 14's re-pointing are unchanged. Risk: unchanged in kind (a new topology, proven by 13.3's opening test), plus keeping the one-process mode working. Effort: slightly less than before (one stack, no production work).

## 4. Detailed Change Proposals

### 4.1 `epics.md` — Story 13.3 (rewritten ACs; the 2026-12-01 text kept, struck through)

Quote line added: **Eric (2026-12-02):** *"Our current production server is basically going to stay as-is. We're splitting into 3 services in the dev environment. … becomes a docker image that runs on a Render standard server … the database used by the meta API will be a managed Postgres. we'll have render build the images based on Dockerfiles in the repo."* — at approval: *"Changed my mind on redis. Lets use render's option."* (epic-13 amendment 10)

User story → *I want the Portal, the Meta API, the game server and Redis apart, built as a new dev stack beside today's production, so that lobby traffic never touches the tick, capacity grows by adding a game server, and Eric can move production onto it when he chooses.*

**Given** `render.yaml` with production (`hullcracker`, left as it is) and staging (`hullcracker-dev`, replaced)
**When** the new stack lands
**Then** an opening test on the new stack proves: Render Key Value carries Colyseus's presence / driver (pub/sub); the matchmaker-only Meta API works across two instances; a reconnect after reload reaches the right game server; CORS from the Portal origin to the Meta API; loading a versioned client from the Portal against the seated server; and how many full 16-hull matches one Standard game server holds (`tickCost.mjs` and a live load run on it; recorded in the spec and `docs/deploy.md`) — any failure halts and is surfaced before the split
**And** two Dockerfiles in the repo, built by Render: the Meta API image and the game server image, from the one server codebase
**And** one server codebase runs as META, GAME, or every role in one process by env, with `HC_REGION` (today `us`); Redis presence / driver and `publicAddress` from env (memory and same-origin when unset); the one-process mode is what production, local dev and the tests run, and it keeps working; nothing placed on the Meta API (`selectProcessIdToCreateRoom`); `/liveness` and `/metrics` count across every server
**And** the game server posts the `MatchRecord` as one signed `POST /internal/match-result` to the Meta API at match end (logged until 14.1 gives it a store); the game server never opens a database connection
**And** `render.yaml` describes the new dev environment in place of the `hullcracker-dev` block: Portal (Static Site), Meta API (Docker, Standard), one game server (Docker, Standard, `numInstances: 1`, own subdomain), Key Value, all from `development`; the managed Postgres is added when 14.1 needs it; adding a game server is a documented service block + subdomain; game servers never autoscale
**And** the production `hullcracker` block and service are unchanged; the file's header notes are updated to the new layout; `stagingGate.ts` retires with the staging service
**And** the new stack's door: until 14.2, a shared key checked at its Meta API (no queue, lobby or arena join without it), replacing `stagingGate.ts`; its Portal sends `noindex`
**And** `docs/deploy.md` and `project-context.md` describe the new dev environment beside today's production; the minimal edit of CLAUDE.md's Deploy section (its staging lines) is proposed to Eric and applied in this PR once he OKs it and lifts the protection hook for it
**And** `matchSmoke` / `weaponsSmoke` pass first-try both as one process and split locally (Meta API + two game processes + Redis, from the same Dockerfiles); `tickCost.mjs` unchanged per arena; `PROTOCOL_VERSION` unchanged.

### 4.2 `epics.md` — Epic 13 list entry + body standing constraints

"…in two environments (production; dev, its own account realm)" → "…built as a new dev stack (its own account realm) beside today's production, which Eric migrates when he chooses *(amended 2026-12-02 — `sprint-change-proposal-2026-12-02.md`)*".
Standing constraints: after "game servers never autoscale (one instance each)" add "; services are Docker images built by Render from the repo's Dockerfiles (the Portal is a Static Site); the new stack replaces staging in `render.yaml`; this epic does not change the production service".

### 4.3 `epics.md` — dated notes on 13.4, 13.5, 13.8, 14.1, 14.2

- **13.4** *(2026-12-02: the Static Site is the new stack's Portal; production keeps serving the same Portal build from its one process.)*
- **13.5** *(2026-12-02: the play flow works split and as one process.)*
- **13.8** *(2026-12-02: "on production" is whichever production Eric runs at that time; migration is his.)*
- **14.1** *(2026-12-02: the store is a managed Render Postgres in the new stack, provisioned with this story.)*
- **14.2** *(2026-12-02: the dev realm is the new stack.)*

### 4.4 `game-architecture.md` — § Amendment 2026-12-01

Topology heading → "the new stack, from `development` (production unchanged until Eric migrates — amended 2026-12-02)"; Meta API and game server rows add "Docker image built by Render from the repo's Dockerfile, Render Standard"; Rule 6 → one new stack (the dev realm, account-only) beside today's production, replacing staging in `render.yaml`; production unchanged by Epic 13. New rule 8: every role in one process stays a supported mode (production, local, tests) until Eric migrates. Database: managed Render Postgres for the Meta API (from 14.1).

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
