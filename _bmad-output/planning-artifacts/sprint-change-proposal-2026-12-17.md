# Sprint Change Proposal — 2026-12-17: game servers move to Vultr, defined in code, and finish their games before they update

**Status:** APPROVED by Eric 2026-12-17 and applied (epic-14 amendment 1). His change to the draft: the work is its own epic. *"Lets make a new epic for this work. I intend to finish epic 13 with the site text. This can be inserted before accounts."* So it is **Epic 14: Game Servers on Vultr**, and The Account moves from Epic 14 to **Epic 15** with its text unchanged (14.N → 15.N). Older proposals, retros and amendments are dated history and keep the old numbers.
**Trigger:** Eric, 2026-12-17: *"we are moving the game servers to vultr. there's a forged idea where some preliminary research was done. we need a plan for infrastructure-as-code for defining the server, for deployment, etc. We need the ability to stop a server worker from accepting new games so it can let its current games finish, update, and then restart cleanly."*
**Builds on:** `_bmad-output/forge/vultr-game-servers/forged-idea.md` (hardened 2026-12-13, PR #451).
**Mode:** batch, one recommended plan.

A **worker** here is one running copy of the game server program. One machine runs several.

---

## 1. Issue Summary

- **Updating a game server ends every match on it.** On a stop signal, Colyseus disconnects all rooms at once (`server/src/index.ts`, the shutdown comment). Eric asked for the opposite on 2026-12-09 (`deferred-work.md`, "Drain before deploy").
- **Render cannot wait long enough.** It kills a service at most 300 seconds after asking it to stop. A full match runs about 18 minutes: the storm closes at 16:00, then the last hulls sink, then 45 seconds of results.
- **The plan of record says otherwise.** Epic 13 says "Render only", and the architecture says "one process on one 1-CPU service each; no multi-process box". Eric's 2026-12-13 decisions replace both.

**Type:** strategic change by the stakeholder, plus a known technical limit.

### Already decided by Eric (2026-12-13, not reopened)

- Game servers go to Vultr before launch. The Portal, the Meta API and Redis stay on Render.
- Production is one 4-CPU machine with 3 or more workers. Each worker is its own named game server with its own address.
- Dev gets its own small Vultr machine and the same pipeline.
- Vultr's DDoS protection is on for production and off for dev.
- The Redis password is set on the machine and never in a repo file.

## 2. The Plan

### 2.1 How a worker closes

One action does it: the normal stop signal.

1. The worker stays connected to Redis but announces itself **closed**. The Meta API already skips closed servers.
2. A match request already on its way is refused with `stopping`. The Meta API already holds such a match and tries another server.
3. Running matches play on to the end, results screen included. A player who drops can still reconnect.
4. When its last match is gone, the worker sends the remaining results and exits.

**Why this is a small change.** Colyseus waits for our own "before shutdown" step before it closes anything (`Server.mjs`, `gracefullyShutdown`). Today that step takes the worker out of the registry and returns. It will now also wait for the match count to reach zero. `ArenaRoom` and the sim do not change.

- **Time limit.** A new setting, `HC_DRAIN_MAX_S`, caps the wait so one stuck match cannot block updates forever. It is 1800 (30 minutes) on Vultr. Unset means today's behavior, so local reload-on-save is not held up.
- **Crashes** still stop the worker at once, as today.
- **Player counts stay right.** Closing the server today removes it from the live counts. A closing worker will keep announcing, so its players still count in PLAYERS ONLINE.

### 2.2 How an update runs

Each machine has two sets of worker slots, **A** and **B**. One set is live and the other is empty.

1. Start the new version in the empty set.
2. Check that each new worker runs the right build and has reached Redis.
3. Check that the Meta API speaks the same protocol version. If it does not yet, wait for Render to finish deploying it.
4. Tell the old workers to close. New matches go to the new set.
5. The old workers finish their games and exit. That set is now empty for the next update.

If step 2 or 3 fails, the new workers are stopped, the old ones keep running, and the deploy shows red.

**Why two sets rather than updating each worker in place.** In-place updating matches Eric's words most literally: close, finish, update, restart. It has one serious problem. When an update changes the protocol version, the Meta API switches within minutes, but the old workers cannot switch until their games end. For up to 18 minutes nobody could start a match. With two sets, players can start a match throughout, apart from the short gap while Render switches the Meta API. Each worker still closes, finishes its games and exits cleanly.

**The limits:**
- A second update waits for the first one's old workers to finish, so up to about 18 minutes, 30 at the cap.
- Both sets share the CPUs during the changeover. The existing tick-time gate closes a worker that falls behind.

### 2.3 Manual control

A **Game servers** button in GitHub Actions, per environment:

| Action | What it does |
|---|---|
| `status` | Lists each worker: version, open or closing, matches running |
| `close` (one worker or all) | Stops new games, lets current ones finish, then stops the worker |
| `open` (one worker or all) | Starts it again |
| `deploy` (a commit) | Runs the update above with that version; this is also the rollback |

A rollback across a protocol change also needs the Meta API rolled back on Render.

### 2.4 The machine, in code

A new `infra/game/` folder:

| File | Job |
|---|---|
| `terraform/` | The machines, fixed IP addresses, firewall, DDoS setting |
| `cloud-init.yaml` | First boot: Docker, the deploy user, automatic security patches |
| `compose.yml` | The worker slots and Caddy |
| `Caddyfile` | HTTPS certificates and one address per worker |
| `env/production.env`, `env/dev.env` | Public settings only: region, capacity, site address |
| `gs` | The script on the machine that runs `status`, `close`, `open` and `deploy` |

- **Terraform** describes the machines and creates them. Vultr publishes the official provider, and Terraform is already installed on Eric's Mac.
- **Eric runs Terraform, not the pipeline.** A Vultr key cannot be limited and controls the whole account, so it stays on his Mac. Terraform only runs when a machine changes, which is rare.
- **Terraform's record of what exists** goes in a free HCP Terraform account, so every worktree sees the same record. If sign-up is a problem, it goes in one fixed folder on the Mac, outside the repo.
- **Machines are a list.** Adding a second one is one new entry. Replacing one means adding its successor and closing the old one.
- **The IP address is attached separately from the machine.** Setting it on the machine itself makes Terraform rebuild the machine whenever the address changes.
- **Caddy's settings never change during a deploy.** All slot addresses are fixed up front, because reloading Caddy drops open game connections.
- **Security patches install by themselves, with two limits:** they never reboot the machine, and they never touch Docker. Either would end matches.

### 2.5 The pipeline

GitHub Actions, for pushes to `development` (dev) and `main` (production):

1. Runs only when `server/`, `shared/`, `tsconfig.base.json` or `infra/game/` changes. Tests are ignored, as in Render's rules today.
2. Builds the existing `server/Dockerfile` and stores the image in GitHub's own registry, tagged with the commit.
3. Logs into the machine over SSH and runs `gs deploy <commit>`.

**Safety, because the repo is public:**
- The pipeline's SSH key can run `gs` and nothing else.
- `gs` only accepts commits already on that environment's branch, so a stolen key cannot run someone else's code.
- The production key is only readable from `main`, and no workflow runs on pull requests.
- The update runs on the machine itself, so a dropped GitHub connection cannot interrupt it.
- The SSH port is open to the internet, key only, because GitHub's addresses change.

### 2.6 Addresses, Redis and the server list

- **Addresses:** `a1.us1.hullcracker.io` and so on, with `us1-dev` for dev. Eric adds one wildcard DNS record per machine at GoDaddy, once.
- **Redis:** `render.new.yaml` allows each machine's IP on that environment's store. Outside connections are encrypted and always need the password. Dev goes first, because Render's docs do not say whether changing the list restarts the store.
- **Server list on the site:** all workers on a machine share one name and show as **one row, as today**. If every worker is closing, the row shows the existing "maintenance" state.

### 2.7 Size and cost

Vultr's prices, read 2026-12-17. The DDoS and fixed-IP prices come from the 2026-12-13 forge.

| | Machine | Extras | Per month |
|---|---|---|---|
| Production | 4 shared fast CPUs, 8 GB (`vhp-4c-8gb-amd`), $48 | DDoS $10, IP about $3 | about $61 |
| Dev | 1 shared CPU, 2 GB (`vc2-1c-2gb`), $10 | IP about $3 | about $13 |

- Render's production game server costs $25 a month today.
- The same production size with dedicated CPUs is $80 instead of $48. **Start on shared.** The capacity run decides whether dedicated is worth it.
- **Region: Seattle.** It is the closest Vultr city to the Render services in Oregon, and it offers every plan above plus DDoS protection.

### 2.8 Not included

Autoscaling, more regions, uptime alerts, and moving anything else off Render.

## 3. Impact Analysis

| Checklist item | Status | Finding |
|---|---|---|
| 1 Trigger and evidence | [x] | §1 |
| 2.1–2.2 Current epic | [x] | Epic 13 closes with the site text; its "Render only" constraint gets a dated note |
| 2.3–2.4 Other epics | [x] | New Epic 14 inserted; The Account becomes Epic 15 with its text unchanged, and its database stays on Render |
| 2.5 Order | [x] | 14.1 → 14.2 → 14.3, after Epic 13, before launch and before accounts |
| 3.1 GDD | [N/A] | No game rule, number or screen changes |
| 3.2 Architecture | [!] | Services table, rules 5 and 6 |
| 3.3 UX | [N/A] | Existing screens kept |
| 3.4 Other | [!] | `render.new.yaml`, `docs/deploy.md`, `CLAUDE.md` Deploy section, trackers, `deferred-work.md` |
| 4.1 Direct adjustment | Viable | **Chosen.** Effort medium, risk medium |
| 4.2 Rollback | Not viable | Nothing to undo; 13.3 built what this needs |
| 4.3 Reduce scope | Not viable | Eric ruled the move happens before launch |

**Protocol version:** unchanged. The additions are one optional field on the server's announcement and two fields on `/health`.

**Main risks**

| Risk | Answer |
|---|---|
| A worker looks healthy but cannot reach Redis, so it never gets a match | `/health` reports the link; old workers are not closed until the new ones are linked |
| The link now crosses the internet | A Redis outage already never touches a running match; dev proves it first |
| A shared CPU slows the 20-per-second sim | Capacity run on the real machine before cutover |
| Machine lost | It holds nothing but the Redis password. Rebuild with Terraform, set the password, deploy |

## 4. Detailed Change Proposals

### 4.1 `epics.md`: new Epic 14, three stories

**Story 14.1: Finish the Games, Then Stop**
As the operator, I want a game server told to stop to refuse new games and finish its current ones, so that an update never ends a match.

- **Given** a worker with matches running and `HC_DRAIN_MAX_S` set, **when** it gets the stop signal, **then** it announces itself closed, refuses new matches with `stopping`, plays its matches to the end, sends their results and exits with code 0.
- **And** a player who drops during this can reconnect to their match.
- **And** a match being created when the signal arrives is either hosted to its end or refused, never lost.
- **And** at the time limit the worker logs how many matches it is ending and exits.
- **And** with the setting unset, or on a crash, it behaves as today.
- **And** closing workers count in the live player numbers but are not offered as servers; workers sharing a name show as one row; with none open the row shows "maintenance".
- **And** `/health` on the game server reports `pv` and `linked`, and on the Meta API `pv`.
- **And** a smoke on the local test stack stops one of two servers mid-match and proves all of this.

**Story 14.2: Dev on Vultr**
As the operator, I want the dev game server defined in code and deployed by a pipeline, so that production is rehearsed first.

- **Given** `infra/game/`, **when** Eric runs Terraform with his key, **then** the dev machine, its fixed IP and its firewall exist, and a second run changes nothing.
- **And** a push to `development` that touches the game server runs the §2.2 update with no match ended.
- **And** a new version that fails to start, link or match the Meta API's protocol leaves the old workers serving and the deploy red.
- **And** `status`, `close`, `open` and `deploy` work from GitHub Actions.
- **And** the SSH key can run nothing but `gs`, and `gs` refuses a commit that is not on the environment's branch.
- **And** a rehearsal passes: a full match played across an update, a protocol-version change, a rollback, and a machine rebuilt from nothing.
- **And** dev's Render game server is removed once the Vultr one has hosted matches.

**Story 14.3: Production on Vultr**
As the operator, I want production's games hosted on the Vultr machine, so that we launch on it.

- **Given** 14.2 done, **when** Eric runs Terraform for production, **then** the 4-CPU machine exists in Seattle with DDoS protection on.
- **And** the capacity run is done on it (at most 99 matches, with Eric's go-ahead) and its number replaces the placeholder `HC_CAPACITY` of 8. This closes 13.3's open acceptance item.
- **And** Eric picks shared or dedicated CPUs from that result.
- **And** the Vultr workers serve beside the Render one first; the Render one is then shut down while it has no matches.
- **And** `docs/deploy.md` describes the new flow, including rebuild, rollback and planned reboot.

### 4.2 `epics.md`: renumbering and constraints

- Epic 14 The Account → Epic 15; stories 14.N → 15.N; each heading says what it was.
- Epic 14's standing constraints are written with the epic.
- Epic 13's "Render only" (both places) gets a dated note that the game servers move in Epic 14.

### 4.3 `game-architecture.md`

- **Services table, Game servers.** OLD: one Render Web Service each, 1 CPU / 2 GB. NEW: several workers per Vultr machine, each one process with its own address, behind Caddy.
- **Rule 5.** OLD: *"one process on one 1-CPU service each. No in-container router; no multi-process box."* NEW: *"Capacity grows by adding workers, then machines. One process per container; never several behind one address."*
- **Rule 6.** Add: game servers run on Vultr in both environments.
- **New rule 8.** *"A game server told to stop finishes its matches first. New and old versions overlap during an update."*

### 4.4 Other files

| File | Change | When |
|---|---|---|
| `epic-14-context-amendments.md` | New file. Amendment 1: Eric's words, the 2026-12-13 rulings, this plan | Applied |
| GDD epic table, `project-context.md`, DD-002 / 003 / 005, TS-002 / 005 | Account numbers 14 → 15 | Applied |
| `sprint-status.yaml`, `gds-workflow-status.yaml` | Three backlog stories, one-line stamps | Applied |
| `deferred-work.md` | "Drain before deploy" points to 14.1; the capacity run points to 14.3 | Applied |
| `docs/deploy.md` | Correct the line saying running matches finish on a stop; they do not yet | Applied |
| `render.new.yaml` | Allow the machine's IP on each store; remove each game server after its cutover | 14.2, 14.3 |
| `CLAUDE.md` Deploy section | Correct the lines that become wrong | 14.3 |

## 5. Handoff

**Scope: moderate.** A new epic of three stories. Next step: create-story for 14.1, which needs no Vultr account.

**Eric's hands-on steps**, each needed only when its story starts:

1. Vultr account, the credit, and an API key kept on his Mac (14.2).
2. HCP Terraform account, free (14.2).
3. Run Terraform when asked (14.2, 14.3).
4. One DNS record per machine at GoDaddy (14.2, 14.3).
5. Put each store's password on its machine, once (14.2, 14.3).
6. Add each environment's SSH key to GitHub (14.2, 14.3).

**Success:** an update during a live match ends no match, and players can start new ones while it runs.

**Not verified:** the credit's exact terms; whether Render bills the store's outside traffic; whether changing the store's allow list restarts it; whether HCP Terraform's free sign-up is open (a competitor reports it closed on November 20 and reopened on December 2).

## Sources

- [Vultr Terraform provider, instance resource](https://raw.githubusercontent.com/vultr/terraform-provider-vultr/master/vultr/resource_vultr_instance.go)
- Vultr public API: [plans](https://api.vultr.com/v2/plans), [regions](https://api.vultr.com/v2/regions)
- Render: [Key Value](https://render.com/docs/key-value), [Blueprint spec](https://render.com/docs/blueprint-spec)
- Caddy: [reverse_proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)
- HCP Terraform: [plans](https://developer.hashicorp.com/terraform/cloud-docs/overview), [Scalr on the free tier](https://scalr.com/learning-center/hcp-terraform-free-tier-is-being-discontinued-what-you-need-to-know)
- `@colyseus/core` as installed: `build/Server.mjs`, `build/MatchMaker.mjs`
