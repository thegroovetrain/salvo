# Epic 14 — Context Amendments (append-only)

Game Servers on Vultr. Rulings and "what will bite the next agent".

## Correct-course 2026-12-17 — the epic opens (no build cycle; `sprint-change-proposal-2026-12-17.md`)

1. **GAME SERVERS MOVE TO VULTR, DEFINED IN CODE, AND FINISH THEIR GAMES BEFORE THEY UPDATE.**
   - (a) **The ask, verbatim:** *"we are moving the game servers to vultr. there's a forged idea where some preliminary research was done. we need a plan for infrastructure-as-code for defining the server, for deployment, etc. We need the ability to stop a server worker from accepting new games so it can let its current games finish, update, and then restart cleanly."* Earlier, 2026-12-09: *"What I want is to be able to let running games finish and pause the queue so no one can join, then once all games finish, run the deploy."*
   - (b) **Decided 2026-12-13** (`forge/vultr-game-servers/forged-idea.md`): the move happens before launch; the Portal, the Meta API and Redis stay on Render; production is one 4-CPU machine with three or more workers, each its own named game server; dev gets its own small machine and the same pipeline; DDoS protection on for production, off for dev; the Redis password is set on the machine, never in a repo file.
   - (c) **The plan, approved 2026-12-17** (*"Okay. Approved."*), after he asked how the two sets of slots work and whether games normally do it that way: two sets of worker slots (A and B) so an update overlaps instead of restarting in place; Terraform run from his Mac; GitHub Actions for build and update; `status` / `close` / `open` / `deploy` by hand; Seattle; shared CPUs to start, shared or dedicated picked after the capacity run. The details in the proposal's §2 are the agent's plan that he approved, not his words.
   - (d) **Its own epic, verbatim:** *"Lets make a new epic for this work. I intend to finish epic 13 with the site text. This can be inserted before accounts."* The Account is Epic 15 with its text whole. Dated records keep the old numbers.
   - (e) **SUPERSEDES** "Render only" for game servers (Epic 13) and "one process on one 1-CPU service each; no multi-process box" (architecture rule 5).
   - (f) **What will bite:**
     - Colyseus awaits our `onBeforeShutdown` callback BEFORE it enters its shutting-down state. Waiting there keeps reconnects working; waiting later does not. An uncaught exception takes the same path and must not wait.
     - `tsx watch` stops the server on every save, so the wait must be off unless the setting is present.
     - A healthy `/health` does not prove the Redis link. An unlinked worker looks fine and never gets a match, so check the link before closing the old set.
     - If the protocol version changed, old workers close only after the Meta API has switched, or nobody can be seated.
     - A Caddy reload drops open game connections: no deploy may change its config.
     - In the Vultr provider, `reserved_ip_id`, `ssh_key_ids`, `hostname`, `os_id` and `region` on the instance force a rebuild. Attach the fixed IP from the `vultr_reserved_ip` side.
     - A Docker package upgrade or an automatic reboot ends matches: keep both out of unattended upgrades.
   - (g) **Not verified:** the credit's terms; Render's billing of the store's outside traffic; whether changing the store's allow list restarts it; HCP Terraform's free sign-up.
