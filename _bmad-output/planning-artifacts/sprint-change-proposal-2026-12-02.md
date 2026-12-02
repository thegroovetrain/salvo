# Sprint Change Proposal — 2026-12-02: the three services are built as ONE new stack (dev); production stays as it is; Docker images on Render Standard, Redis inside the Meta API, managed Postgres

**Status:** DRAFT — awaiting Eric's approval (gds-correct-course, batch mode)
**Trigger:** Eric, 2026-12-02: `/gds-correct-course we just did a course correct outlining a plan to split into 3 services. I need to amend that plan. I'm planning to move hosts. Our current production server is basically going to stay as-is. We're splitting into 3 services in the dev environment. 1) Portal - becomes a render static site 2) Meta API/Matchmaking Redis - becomes a docker image that runs on a Render standard server, it runs its own redis because we do not need managed redis at this time. 3) Game Server - becomes a docker image that runs on a render standard server. the database used by the meta API will be a managed Postgres. we'll have render build the images based on Dockerfiles in the repo. When the new everything is ready I will look into migrating. You don't need to worry about it. But that is what we're going to build.`
**Amends:** `sprint-change-proposal-2026-11-30.md` (approved 2026-12-01, epic-13 amendment 9) — §3 (the architecture), Story 13.3, and the cost table. Everything else in it stands.
**Author:** Developer agent with Eric

---

## 1. Issue Summary

The approved plan built the three services twice: a production set from `main` and a dev set from `development`, each with Render Key Value as Redis, a small autoscalable Meta API, and production resized to 1 CPU. Eric's amendment:

- (a) **Production stays as it is.** The current single service (`hullcracker`, from `main`) and its Blueprint are not touched by this epic. *"When the new everything is ready I will look into migrating. You don't need to worry about it."* Migration is Eric's, outside the stories.
- (b) **The three services are built once, as the dev environment.** *"We're splitting into 3 services in the dev environment."*
- (c) **Portal** — a Render Static Site (unchanged).
- (d) **Meta API + matchmaking Redis** — ONE Docker image on a Render **Standard** instance; Redis runs inside that container. *"we do not need managed redis at this time."*
- (e) **Game server** — a Docker image on a Render **Standard** instance.
- (f) **The Meta API's database is a managed Postgres.**
- (g) **Render builds the images from Dockerfiles in the repo.**

**Issue type:** stakeholder change to the hosting plan. No work lost: 13.3 is `backlog`.

## 2. Impact Analysis

### What changes in the approved architecture (`sprint-change-proposal-2026-11-30.md` §3)

| Approved 2026-12-01 | Now |
|---|---|
| Two environments, each a full set (production from `main`, dev from `development`) | **One new stack, the dev environment**, from `development`. Production keeps its one service until Eric migrates. |
| Redis = Render Key Value, shared by every server | **Redis runs inside the Meta API container.** Game servers reach it over Render's private network. |
| Meta API: smallest instance, stateless, may autoscale | **Render Standard; one instance; never autoscaled** — a second instance would bring a second, separate Redis. If it ever needs more than one instance, Redis moves out to managed Key Value first (an Eric call then). |
| Services built by Render's Node runtime | **Docker images built by Render from Dockerfiles in the repo** (`runtime: docker`). |
| Game server 1 CPU / 2 GB | Same size: Render Standard (1 CPU / 2 GB), now as a Docker image. |
| Postgres per environment, priced at 14.1 | **Managed Render Postgres** for the dev stack's Meta API; provisioned when 14.1 first stores something. |
| `render.yaml` declares both environments | **The live `render.yaml` stays untouched** (it is production's Blueprint, autoSync on `main`). The new stack is declared in its own Blueprint file, which Eric connects wherever he hosts it. |
| Production resized to 1 CPU / 2 GB (ruling k, "1 main and 1 dev") | Not in this epic — production stays as it is. |
| The staging password gate is replaced by the dev Meta API's key | The new stack's door is the key at its Meta API (unchanged). **The current staging service stays as it is**, as production's QA gate, until Eric migrates. |

### New consequences (the agent's reading — what will bite)

1. **The code keeps running as one service.** Production and today's staging keep deploying the same code as a single process until Eric migrates. So "every role in one process" stays a supported, tested mode: Portal files and versioned client builds served by `express.static`, the Meta API routes and the game rooms all in one process, same origin, memory presence. Local dev and the tests already run like that. 13.4 and 13.5 must keep it working, not only the split.
2. **Redis lives as long as the Meta API container.** Every deploy or restart of the Meta API starts an empty Redis. The game servers' registrations, room listings and counts are gone at that moment. A Meta API redeploy must not need a game server restart and must not drop a match in progress: the game server re-registers when its Redis connection comes back. 13.3's opening test proves this, including a deploy where Render briefly runs the old and new Meta API containers side by side. No Redis persistence (presence is short-lived by nature); Redis is password-protected, because the private network is shared by the workspace.
3. **The game server reaches Redis on the Meta API's private hostname and Redis port.** The opening test proves this on Render before anything else is built on it.
4. **The Meta API stops being "stateless HTTP that may autoscale."** It stays stateless in what it stores (no sessions, no match state) but runs as exactly one instance.

### Epic and story impact

| Item | Change |
|---|---|
| Epic 13 standing constraints | "Render only; game servers never autoscale" → add "the Meta API runs one instance; production is not changed by this epic". |
| **13.3 Three Services** | Rewritten ACs (§4.1): one dev stack, Docker, Redis in the Meta API container, its own Blueprint file, production untouched, one-process mode kept. |
| 13.4 The Site Shell | Says the Portal is a Static Site in the new stack; production and staging keep serving the same Portal build from the one process. |
| 13.5 The Play Flow | Must work both split (the new stack) and as one process (production, staging, local). |
| 13.8 Publisher Approval | "the website on production" — whichever production Eric is running then; the agent does not migrate. |
| 14.1 | The store is managed Render Postgres in the new stack (provisioned then). |
| 14.2 | "the dev realm requires a dev-realm account" — the dev realm is the new stack. |
| GDD E13 row | "in production and dev" → "built as a new dev stack; production migrates when Eric chooses". |

### Cost (Render list price — Eric checks when he creates the services)

| Service | New stack (dev) |
|---|---|
| Portal (Static Site) | $0 |
| Meta API + Redis (Standard, Docker) | $25 |
| Game server (Standard, Docker) | $25 |
| Postgres (managed; from 14.1) | plan picked at 14.1 |
| **Total** | **$50/mo + Postgres** |

Production ($85) and staging ($25) continue unchanged until Eric migrates.

## 3. Recommended Approach — Direct Adjustment

Amend the approved plan in place: 13.3's ACs, the architecture amendment, the cost table and the dated notes below. Story order, the design pass, and Epic 14's re-pointing are unchanged. Risk moves from "two sets of services" to "Redis inside a container that restarts on deploy" — covered by consequence 2 and 13.3's opening test. Effort: slightly less than before (one stack, no production work).

## 4. Detailed Change Proposals

### 4.1 `epics.md` — Story 13.3 (rewritten ACs; old text struck through and kept)

Add the quote line: **Eric (2026-12-02):** *"Our current production server is basically going to stay as-is. We're splitting into 3 services in the dev environment. … Meta API/Matchmaking Redis - becomes a docker image that runs on a Render standard server, it runs its own redis … Game Server - becomes a docker image that runs on a render standard server. the database used by the meta API will be a managed Postgres. we'll have render build the images based on Dockerfiles in the repo."* (epic-13 amendment 10)

User story → *I want the Meta API (with its Redis), the game server and the Portal apart, built as a new dev stack beside today's production, so that lobby traffic never touches the tick, capacity grows by adding a game server, and Eric can move production onto it when he chooses.*

**Given** one Render service each for production and staging today, both left as they are
**When** the new stack lands
**Then** an opening test on the new stack proves: the game server reaches the Redis inside the Meta API container over Render's private network; Colyseus presence / driver work through it; a Meta API redeploy (including the moment Render runs old and new containers together) does not drop a match in progress and needs no game server restart — the game server re-registers by itself; a reconnect after reload reaches the right game server; CORS from the Portal origin to the Meta API; loading a versioned client from the Portal against the seated server; and how many full 16-hull matches one Standard game server holds (`tickCost.mjs` and a live load run on it; recorded in the spec and `docs/deploy.md`) — any failure halts and is surfaced before the split
**And** two Dockerfiles in the repo, built by Render: the **Meta API image** runs Redis (password-protected, no persistence) and the Meta API process in one container, and the container exits if either dies; the **game server image** runs the game process only
**And** one server codebase runs as META, GAME, or **every role in one process** by env, with `HC_REGION` (today `us`); Redis presence / driver and `publicAddress` from env (memory and same-origin when unset); the one-process mode is what production, staging, local dev and the tests run, and it keeps working; nothing placed on the Meta API (`selectProcessIdToCreateRoom`); `/liveness` and `/metrics` count across every server
**And** the game server posts the `MatchRecord` as one signed `POST /internal/match-result` to the Meta API at match end (logged until 14.1 gives it a store); the game server never opens a database connection
**And** the new stack is declared in its own Blueprint file (not `render.yaml`): Portal (Static Site), Meta API (Docker, Standard, `numInstances: 1`), one game server (Docker, Standard, `numInstances: 1`, own subdomain), all from `development`; the managed Postgres is added when 14.1 needs it; adding a game server is a documented service block + subdomain; neither the Meta API nor a game server ever autoscales
**And** the live `render.yaml`, the production service and the staging service (`stagingGate.ts` included) are unchanged
**And** the new stack's door: until 14.2, a shared key checked at its Meta API (no queue, lobby or arena join without it); its Portal sends `noindex`
**And** `docs/deploy.md` and `project-context.md` describe the new stack beside today's production and staging; CLAUDE.md's Deploy section stays right while production is unchanged — no CLAUDE.md edit is proposed until Eric migrates
**And** `matchSmoke` / `weaponsSmoke` pass first-try both as one process and split locally (Meta API container with Redis + two game processes, via the same Dockerfiles); `tickCost.mjs` unchanged per arena; `PROTOCOL_VERSION` unchanged.

### 4.2 `epics.md` — Epic 13 list entry + body standing constraints

"…three services — Portal, a stateless Meta API, and game servers per region sharing one Redis — in two environments (production; dev, its own account realm)" → "…three services — Portal, a Meta API that carries its own Redis, and game servers per region — built as a new dev stack (its own account realm) beside today's production, which Eric migrates when he chooses *(amended 2026-12-02 — `sprint-change-proposal-2026-12-02.md`)*".
Standing constraints: "game servers never autoscale (one instance each)" → "game servers and the Meta API never autoscale (one instance each); this epic does not change the production or staging services".

### 4.3 `epics.md` — dated notes on 13.4, 13.5, 13.8, 14.1, 14.2

- **13.4** *(2026-12-02: the Static Site is the new stack's Portal; production and staging keep serving the same Portal build from their one process.)*
- **13.5** *(2026-12-02: the play flow works split and as one process.)*
- **13.8** *(2026-12-02: "on production" is whichever production Eric runs at that time; migration is his.)*
- **14.1** *(2026-12-02: the store is a managed Render Postgres in the new stack, provisioned with this story.)*
- **14.2** *(2026-12-02: the dev realm is the new stack.)*

### 4.4 `game-architecture.md` — § Amendment 2026-12-01

Topology table: heading "per environment: production from `main`, dev from `development`" → "the new stack, from `development` (production unchanged until Eric migrates — amended 2026-12-02)"; Meta API row → "Docker image, Render Standard, one instance, never autoscaled; runs Redis inside its container"; Redis row → "inside the Meta API container (no managed Redis for now); reached by game servers over the private network"; game server row adds "Docker image, Render Standard". Rule 6 → "One new stack (the dev realm, account-only) beside today's production; production and staging unchanged by Epic 13." New rule 8: "Redis restarts with the Meta API; game servers re-register on reconnect; a Meta API deploy never drops a match." New rule 9: "Every role in one process stays a supported mode (production, staging, local, tests)." A dated line: "Amended 2026-12-02 — `sprint-change-proposal-2026-12-02.md`."

### 4.5 GDD `gdd.md` — E13 row

"…three services — Portal, a stateless Meta API, game servers per region sharing Redis — in production and dev…" → "…three services — Portal, a Meta API carrying its own Redis, game servers per region — built as a new dev stack; production moves onto it when Eric chooses *(amended 2026-12-02)*…".

### 4.6 `sprint-change-proposal-2026-11-30.md`

One line under its Status: *"Amended 2026-12-02 — `sprint-change-proposal-2026-12-02.md` (one new dev stack; production unchanged; Docker on Render Standard; Redis inside the Meta API; managed Postgres)."*

### 4.7 `epic-13-context-amendments.md` — amendment 10 (append-only)

Rulings (a)–(g) verbatim from §1; the change table; consequences 1–4; supersessions: amendment 9 (f) "sharing one Redis" / "Can scale on its own horizontally", (g) the production resize, (i) "Two environments", and the staging gate replacement.

### 4.8 `sprint-status.yaml`

`13-3-three-services: backlog  # new dev stack: Portal static, Meta API + its own Redis (Docker, Standard), game server (Docker, Standard); production unchanged; runs with 13-2` and a one-line stamp on `epic-13`.

### 4.9 `gds-workflow-status.yaml`

`last_updated` and `correct-course` one-line stamps; `next_expected` unchanged (13-2 and 13-3 create-story, in parallel).

## 5. Implementation Handoff

**Scope: Moderate** — one story rewritten and a hosting decision amended; no epic re-cut. Documentation only, applied by the Developer agent on `worktree-correct-course-dev-stack`, one PR to `development`, never merged without Eric.

| Who | Does |
|---|---|
| Developer agent, now | Apply §4.1–4.9 on approval |
| `gds-create-story 13-3` → `gds-dev-story` | The opening test, then the new stack |
| Eric | Creates the Render services from the new Blueprint file wherever he hosts them; migration of production, when he chooses |

**Success criteria:** epics.md, the architecture amendment, the GDD row, amendment 10 and both trackers agree: one new dev stack; production and staging untouched; Portal static; Meta API + its Redis in one Docker image on Standard, one instance; game server Docker on Standard; managed Postgres for the Meta API; images built by Render from repo Dockerfiles; the live `render.yaml` unchanged; nothing still says the Meta API autoscales or that Redis is Render Key Value.
