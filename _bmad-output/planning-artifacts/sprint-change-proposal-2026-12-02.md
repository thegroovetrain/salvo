# Sprint Change Proposal — 2026-12-02: Hosting — Docker images, the dev build-out on Render, production to Vultr this month

**Status:** APPLIED in this PR on Eric's instruction 2026-12-02 (*"I DO want you to redo the correct course though"*); takes effect when Eric merges the PR (gds-correct-course, batch mode, addendum to `sprint-change-proposal-2026-11-30.md`)
**Amends:** `sprint-change-proposal-2026-11-30.md` (approved 2026-12-01; epic-13 amendment 9) — its §3 hosting and cost table, Story 13.3, and the "Render only" constraint. Everything else in it stands.
**Author:** Developer agent with Eric

---

## 1. Issue Summary

The approved plan built all three services on Render in two Render environments, with Render Key Value as Redis. On 2026-12-02 Eric looked at moving hosts to Vultr and then ruled how the build-out and the move happen.

**Rulings (Eric, 2026-12-02, verbatim):**
- (a) *"Lets say that I want to move hosts from render to Vultr. Since we are splitting this into three parts now, lets look at what that looks like in terms of our needs."*
- (b) *"I don't think we need to do the migration immediately, but docker images is a solid idea."*
- (c) *"I certainly think we do the migration this month. I just dont wanna pay for it immediately. So we can go ahead and get this going on render in the dev environment, downgrade the production server to the cheaper instance, leave the prod server pointing to the current version until the dev servers are ready and the transfer is complete."*
- (d) *"We end up with one $25 standard production server, one $25 standard dev game server right now. We build the static site on render in our dev environment. we set up another $25 standard server on the dev environment for the meta API and matchmaker redis. we build them as docker images like you suggested so that we can just transfer right over. We don't need managed redis, it can just run on the same image as the meta API."*
- (e) *"Do NOT merge that PR into main. Delete it altogether. I will manually make the change on render myself, and have the blueprint updated to reflect render's new naming scheme on my own in another session."* (PR #398, the agent's `render.yaml` `pro` → `standard` change on `main`, was closed unmerged and its branch deleted.)

**What changes, in one line each:**
1. **Production moves to Vultr this month** on the same Docker images — new **Story 13.9 The Move to Vultr**, built right after 13.3.
2. **Until then, production is frozen:** one Render `standard` server ($25) running today's code (0.20.15). No release to `main` until the transfer. Eric resizes it on Render and updates the Blueprint himself.
3. **The dev build-out is on Render:** game server `standard` $25 (the old staging service), Meta API `standard` $25 **with Redis inside the same container** (no managed Redis, no Key Value), the Portal as a Render Static Site ($0). **$75/mo in total, production included**, against $110 before.
4. **Both server roles ship as ONE Docker image** (`HC_ROLE=meta|game`; every other setting from env), so the move is "run the same image on Vultr". The Portal is not Dockerized — it is the `vite build` folder on a static host, and stays free of host-specific header / redirect rules.

## 2. Impact Analysis

| Artifact | Change |
|---|---|
| `epics.md` | Epic 13 standing constraint "Render only" → "Render for the dev build-out; production moves to Vultr (13.9)"; **Story 13.3 rewritten** (dev build-out on Render, one Docker image, Redis in the Meta API container, the private-network check first, production untouched); **new Story 13.9 The Move to Vultr** (built after 13.3) |
| GDD `gdd.md` | E13 row: production moves to Vultr this month on the same images |
| `game-architecture.md` | + § Amendment 2026-12-02 (hosting); the 2026-12-01 topology's Render Key Value, two Render environments and cost table superseded |
| `epic-13-context-amendments.md` | + amendment 10 (rulings a–e verbatim) |
| `sprint-status.yaml` | + `13-9-the-move-to-vultr`; epic-13 stamp; `last_updated` |
| `gds-workflow-status.yaml` | `last_updated`, `correct-course`, `next_expected` |
| `sprint-change-proposal-2026-11-30.md` | a one-line "amended by" note under its status |
| `render.yaml` | **none from this proposal** — Eric owns the Blueprint changes (ruling e); 13.3 declares the new dev services in it |

Epic 14 is unchanged (the Meta API owns accounts wherever it runs). `PROTOCOL_VERSION` unchanged. No build cycle.

## 3. The plan

### Now → end of 13.3 (all on Render)

| Service | Env | Render | $/mo |
|---|---|---|---|
| Today's server, 0.20.15, frozen | prod | `standard` 1 CPU / 2 GB (Eric resizes) | 25 |
| Game server (the old staging service) | dev | `standard` | 25 |
| Meta API + Redis in the same container | dev | `standard` | 25 |
| Portal | dev | Static Site | 0 |
| **Total** | | | **75** |

**Redis inside the Meta API container:** the container runs our Node server and `redis-server` under a small process manager; Redis binds only to Render's private network, with a password. The game server must reach it over the private network — **the first thing 13.3 proves**; if Render does not expose that port between services, Redis runs on the game server box instead. One consequence: the Meta API stays ONE copy while Redis lives inside it (each copy would carry its own Redis).

**Production is frozen:** no release to `main` until 13.9 lands. `development` keeps taking stories and cycles as usual; they reach players at the transfer.

### 13.9 — the move to Vultr (this month)

Production moves onto Vultr running the 13.3 images; a recommended starting layout from the 2026-12-02 research (Vultr's public plans API; prices to re-check at create-story):

| Service | Vultr | $/mo |
|---|---|---|
| Game server | **dedicated** vCPU ("CPU Optimized") 1 vCPU / 2 GB — the 20 Hz tick must not share a core with other tenants | 28 |
| Meta API + Redis | shared vCPU 1 vCPU / 2 GB | 12 |
| Portal | stays a static site (Render Static Site or Cloudflare Pages, free) — decided at 13.9's create-story | 0 |

- On a Vultr VM a game server can run one process per core behind a small router (Caddy or nginx, path `/<processId>/<roomId>`) — the Render-only "one process per service" limit falls away; dedicated cores cost $20 each from 2 vCPU up.
- Deploys: **Terraform** (official Vultr provider) declares the VMs, firewall and DNS; **Kamal** deploys the Docker images over SSH with zero-downtime switching and automatic TLS; GitHub Actions runs it on merge. A game server drains (no new matches, current ones finish) before it restarts.
- What we take on that Render did for us: OS updates, disk, a dead VM, logs, DDoS protection (+$10 per VM, off by default).
- **Whether the dev environment also moves** (one shared 2 vCPU / 4 GB VM ≈ $24 against Render's $50) and when the Render production service is deleted are 13.9's create-story decisions, with the 13.3 measurements in hand.

### Unverified (carried into 13.3 / 13.9)
Render private-network access to a non-HTTP port; Vultr managed Postgres / Valkey prices (not needed — Redis is self-hosted); Vultr load-balancer WebSocket support (not needed yet); whether Vultr VPC and firewalls are free.

## 4. Detailed Change Proposals

Applied in this PR, file by file, as listed in §2. Story 13.3's and 13.9's full text is in `epics.md`.

## 5. Implementation Handoff

**Scope: Moderate** — one story rewritten, one added, no code. Next: `gds-create-story 13-3` (dev build-out on Render, Docker image) and `gds-create-story 13-2` (the design pass) in parallel; 13.9 after 13.3.

**Success criteria:** every artifact says: production frozen on Render until 13.9; dev build-out on Render with Redis in the Meta API container; one Docker image for both server roles; production to Vultr in 13.9; no managed Redis; `render.yaml` changes for production are Eric's.
