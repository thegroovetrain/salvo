# Sprint Change Proposal — 2026-12-02: Hosting — Docker images, the dev build-out on Render, Vultr when Eric says

**Status:** applied in this PR on Eric's instruction 2026-12-02 (*"I DO want you to redo the correct course though"*); takes effect when Eric merges it (gds-correct-course, batch mode, addendum to `sprint-change-proposal-2026-11-30.md`)
**Amends:** `sprint-change-proposal-2026-11-30.md` (approved 2026-12-01; epic-13 amendment 9) — its §3 hosting and cost table, Story 13.3, and the "Render only" constraint. Everything else in it stands.
**Author:** Developer agent with Eric

---

## 1. Issue Summary

The approved plan built all three services on Render in two Render environments, with Render Key Value as Redis. On 2026-12-02 Eric looked at moving hosts to Vultr and ruled how the build-out happens; the move itself is his to schedule.

**Rulings (Eric, 2026-12-02, verbatim):**
- (a) *"Lets say that I want to move hosts from render to Vultr. Since we are splitting this into three parts now, lets look at what that looks like in terms of our needs."*
- (b) *"I don't think we need to do the migration immediately, but docker images is a solid idea."*
- (c) *"I certainly think we do the migration this month. I just dont wanna pay for it immediately. So we can go ahead and get this going on render in the dev environment, downgrade the production server to the cheaper instance, leave the prod server pointing to the current version until the dev servers are ready and the transfer is complete."*
- (d) *"We end up with one $25 standard production server, one $25 standard dev game server right now. We build the static site on render in our dev environment. we set up another $25 standard server on the dev environment for the meta API and matchmaker redis. we build them as docker images like you suggested so that we can just transfer right over. We don't need managed redis, it can just run on the same image as the meta API."*
- (e) *"Do NOT merge that PR into main. Delete it altogether. I will manually make the change on render myself, and have the blueprint updated to reflect render's new naming scheme on my own in another session."* (PR #398, the agent's `render.yaml` `pro` → `standard` change on `main`, closed unmerged, branch deleted.)
- (f) *"13.9 is NOT the move to vultr. The move to vultr is probably after epic 14, because that is when all three services will be done and ready. More importantly, its whenever the fuck I say it is, not when YOU say it is."* (An agent-drafted "Story 13.9 The Move to Vultr, built right after 13.3" was withdrawn before merge.)

**What changes:**
1. **Both server roles ship as ONE Docker image** (`HC_ROLE=meta|game`; every other setting from env), so a later move is "run the same image elsewhere". The Portal is not Dockerized — it is the `vite build` folder on a static host and stays free of host-specific header / redirect rules.
2. **The dev build-out is on Render:** game server `standard` $25 (the old staging service), Meta API `standard` $25 **with Redis inside the same container** (no managed Redis, no Key Value), the Portal as a Render Static Site ($0).
3. **Production stays on today's version** until the dev servers are ready and the transfer is complete (ruling c): one Render `standard` server ($25). Eric resizes it on Render and updates the Blueprint himself (ruling e). **$75/mo in total.**
4. **The move to Vultr is not a story and has no date** (ruling f) — an open thread in `deferred-work.md`, likely after Epic 14, whenever Eric says.

## 2. Impact Analysis

| Artifact | Change |
|---|---|
| `epics.md` | Epic 13 standing constraint "Render only" → "Render for the dev build-out; the move to Vultr is Eric's to schedule (likely after Epic 14), not a story"; **Story 13.3 rewritten** (dev build-out on Render, one Docker image, Redis in the Meta API container, the private-network check first, production untouched) |
| GDD `gdd.md` | E13 row: built as one Docker image in a dev environment on Render; Vultr is Eric's to schedule |
| `game-architecture.md` | + § Amendment 2026-12-02 (hosting); the 2026-12-01 topology's Render Key Value, two Render environments and cost table superseded |
| `epic-13-context-amendments.md` | + amendment 10 (rulings verbatim) |
| `deferred-work.md` | + the move to Vultr as an open thread, with the research |
| `sprint-status.yaml` | epic-13 stamp; 13-3 row; `last_updated` |
| `gds-workflow-status.yaml` | `last_updated`, `correct-course`, `next_expected` |
| `sprint-change-proposal-2026-11-30.md` | a one-line "amended by" note under its status |
| `render.yaml` | **none** — production's entry is Eric's (ruling e); 13.3 declares the dev services |

Epic 14 unchanged. `PROTOCOL_VERSION` unchanged. No build cycle.

## 3. The plan

### The dev build-out (all on Render)

| Service | Env | Render | $/mo |
|---|---|---|---|
| Today's server, on today's version | prod | `standard` 1 CPU / 2 GB (Eric resizes) | 25 |
| Game server (the old staging service) | dev | `standard` | 25 |
| Meta API + Redis in the same container | dev | `standard` | 25 |
| Portal | dev | Static Site | 0 |
| **Total** | | | **75** |

**Redis inside the Meta API container:** the container runs our Node server and `redis-server` under a small process manager; Redis binds only to Render's private network, with a password. The game server must reach it over the private network — **the first thing 13.3 proves**; if Render does not expose that port between services, Redis runs on the game server box instead. While Redis lives inside it, the Meta API runs as ONE copy.

### The move to Vultr — when Eric says (an open thread, not a story)

Likely after Epic 14, when all three services are done (ruling f). Recorded so it is ready when he calls it — the starting layout from the 2026-12-02 research (Vultr's public plans API; prices to re-check then):

| Service | Vultr | $/mo |
|---|---|---|
| Game server | **dedicated** vCPU ("CPU Optimized") 1 vCPU / 2 GB — the 20 Hz tick must not share a core with other tenants | 28 |
| Meta API + Redis | shared vCPU 1 vCPU / 2 GB | 12 |
| Portal | a free static host (Render Static Site or Cloudflare Pages) | 0 |

- On a Vultr VM a game server can run one process per core behind a small router (Caddy or nginx, path `/<processId>/<roomId>`); dedicated cores cost $20 each from 2 vCPU up.
- Deploys: Terraform (official Vultr provider) for VMs, firewall and DNS; Kamal for the Docker images over SSH with zero-downtime switching and automatic TLS; GitHub Actions to run it. A game server drains (no new matches, current ones finish) before it restarts.
- Taken on from Render: OS updates, disk, a dead VM, logs, DDoS protection (+$10 per VM, off by default).

### Unverified
Render private-network access to a non-HTTP port (13.3 checks it first); Vultr VPC / firewall cost, load-balancer WebSocket support, managed Postgres price (for the move).

## 4. Detailed Change Proposals

Applied in this PR, file by file, as listed in §2. Story 13.3's full text is in `epics.md`.

## 5. Implementation Handoff

**Scope: Moderate** — one story rewritten, an open thread added, no code. Next: `gds-create-story 13-3` (dev build-out on Render, Docker image) and `gds-create-story 13-2` (the design pass), in parallel. The move to Vultr waits for Eric's word.

**Success criteria:** every artifact says: production on today's version until the dev servers are ready and the transfer is complete; dev build-out on Render with Redis in the Meta API container; one Docker image for both server roles; the move to Vultr unscheduled and Eric's to call; no managed Redis; production's `render.yaml` entry is Eric's.
