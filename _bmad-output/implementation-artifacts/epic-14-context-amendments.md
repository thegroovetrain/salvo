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

## Build cycle 279 — the tick takes about 40% of the time (0.20.37, PV 126 unchanged; `spec-tick-time-halved.md`)

2. **THE SERVER TICK IS MORE THAN TWICE AS FAST, AND NOTHING IN THE GAME CHANGED.**
   - (a) **The ask, verbatim** (Eric, 2026-12-19): *"make it twice as fast … Taking 50% of the time. Or more! You get bonus points for exceeding expectations without sacrificing the game quality!"*
   - (b) **Measured** (16 hulls, 120 s, compiled build, three alternating runs on one machine, a comparison and not a host verdict): mean 7.6 → 2.9 ms (seed 7), 7.2 → 2.8 ms (seed 11); p99 about 20 → 7 ms. Over the first 60 s the saving is about half; it grows as crates fill the water.
   - (c) **Built, every item strictly equivalent:** bots ask about crates on demand (`observeBot`, `CrateQuery`); each observer remembers an island line's answer with the distance both ends may move before it must be asked again (`sightMemory.ts`, `clearSlack` / `blockedSlack`); one rain walk can prove a whole hull hidden; bots are offered only the world events they read (`BOT_EVENT_KINDS`); the beam test runs before the terrain march; smaller culls.
   - (d) **`server/src/game/hmac32.ts` is hand-written HMAC-SHA256 (first 32 bits only)**, kept on Eric's word: *"the custom hmac32.ts is probably fine in this case, its not like im running a bank or a casino here. if it ever becomes an issue, we can look at it."* Its test holds it to `node:crypto`.
   - (e) **What will bite:**
     - A bot's view is readable only inside its own observe pass. Reading `drops`, `crates`, `burnZones` or `foulZones` after the bot writes, or on a later tick, THROWS inside the step.
     - A bot that starts reading a new world event kind must add it to `BOT_EVENT_KINDS`, or it silently never sees one.
     - Island geometry must never be edited in place: the island index and the sight memory notice a replaced island or outline, not a moved vertex.
     - `Hmac32` throws on a message over 55 bytes (the longest today is 41).
     - A change here is proven by comparing every ship and every frame with the old commit tick by tick, Easy and Normal bots included, not by the test suite alone.

## Build cycle 280 — game messages are binary (0.20.38, PV 127; `spec-binary-wire.md`)

3. **FRAMES AND INPUTS ARE PLAIN BINARY, AND THE CLIENT GETS EXACTLY THE SAME DATA.**
   - (a) **The ask, verbatim** (Eric, 2026-12-19): *"it should ideally be just a basic binary message that can be parsed quickly without needing to parse text encoding … Whatever changes you make must be idempotent … double my network efficiency if possible, with bonus points for going above and beyond."*
   - (b) **Measured** (whole socket messages, offline bot matches, seeds 7 and 21): a fogged frame 1,340 → 140 and 1,015 → 150 bytes; a spectator frame 8,063 → 349 and 4,328 → 289; an input 123 → 37 and 126 → 40; the welcome 8,549 → 79. Every one of 87,072 frames decoded bit-exact. Encoding and decoding are both faster than MessagePack. `HC_DEV_OPTIONS=1 node server/scripts/wireSize.mjs --seed 7` measures it again.
   - (c) **Built:** `shared/src/wire/` (one `FrameEncoder` per client, one `FrameDecoder` per connection, `encodeInput` / `decodeInput`). A frame leaves out what that client already holds; whatever is sent is the new value in full, never an amount to add, so a message decoded twice changes nothing. Nothing is rounded. The welcome's `config` copy is gone: no client code read it.
   - (d) **The codec runs after `buildFrame`.** It sees only frames already built for that client, and its slot and string numbers are per client, so it says nothing the old frame did not.
   - (e) **What will bite:**
     - The stream is stateful. A frame encoded for a client and not sent needs `frameWire.reset(id)`, or that client's decoder throws. A script that reads frames must decode every one, in order, with one `FrameDecoder` per room.
     - A new field or event kind on the wire types must be added to `shared/src/wire/schema.ts` (it will not compile otherwise). Line order there is the wire order: any edit needs a `PROTOCOL_VERSION` bump.
     - The encoder throws on a required field that is missing or the wrong type; MessagePack sent it silently. That counts as a tick error.
     - The Colyseus SDK's `sendBytes` (0.18.2) queues a view of its one scratch buffer while the socket is down. `client/src/net/inputSend.ts` copies it; re-check on an SDK bump.
     - A client that cannot decode a frame closes its socket so the normal reconnect brings a keyframe.

## Build cycle 281 — a hidden website tab lets go of its live stream (0.20.39, PV 127 unchanged; `spec-hidden-tab-live-stream.md`)

4. **A WEBSITE TAB HIDDEN FOR 5 MINUTES CLOSES ITS LIVE STREAM; IT REOPENS AS SOON AS THE TAB IS VISIBLE.**
   - (a) **The ask, verbatim** (Eric, 2026-12-20): *"does it ever time out, or could someone just open fifty million tabs and leech my bandwidth forever?"* Answer before this cycle: no — `/liveness/stream` had no time limit, no ticket and no per-address limit, and the client reconnected forever.
   - (b) **Rulings** (Eric, 2026-12-20, in chat): a hidden tab closes the stream "after a while hidden", the while = **5 minutes** (`LIVENESS_STREAM.hiddenGrace`, client only); **no per-address cap** on streams.
   - (c) **Built:** `startLivenessStream` (`client/src/net/liveness.ts`) parks after 5 minutes hidden (the request or backoff wait is aborted, the count reads "—", nothing is asked while parked) and connects at once on return. The server drops the tab's presence when the stream closes, so a long-hidden tab stops counting as online.
   - (d) **What will bite:**
     - The queue and lobby streams (`client/src/net/metaStream.ts`) are deliberately NOT parked: closing one drops a waiting captain's place.
     - This only stops honest forgotten tabs. A script ignores the client; with no per-address cap (Eric's ruling), the Meta API still accepts any number of live streams from one address.

## Build cycle 284 — the map is one fixed size (0.20.42, PV 128; `spec-fixed-map-size.md`)

5. **THE OCEAN IS ONE FIXED SIZE. NOTHING ABOUT IT DEPENDS ON PLAYER COUNT, AND THE CODE THAT COULD MAKE IT DEPEND IS DELETED.**
   - (a) **The ruling, verbatim** (Eric, 2026-12-21): *"That was supposed to be fucking deleted AGES ago. The map is a fixed size, it is not dependent on player count."* He had already ruled it on 2026-08-15 (epic-6 amendment 11: *"We won't be scaling the map size"*); an agent kept the formula "deliberately". That part of amendment 11, and the deferred-work note that says the same, are void.
   - (b) **Deleted:** `CONFIG.map.capRef`, `mapRadius()`, the `playerCap` argument of `generateMap` and of `World`, `WelcomeMsg.playerCap` (hence PV 128). The radius is `CONFIG.map.baseRadius`.
   - (c) **Same oceans:** 12 seeds hashed before and after are identical, height field included.
   - (d) **What will bite:** `CONFIG.map.playerCap` still sets the lobby size and the number of spawn slots (`SPAWN_CANDIDATES`). Changing it re-spaces the start ring and nothing else about the map.

## Build cycle 285 — twelve players (0.20.43, PV 129; `spec-twelve-players.md`)

6. **A MATCH IS 12 PLAYERS, NOT 16.**
   - (a) **The ruling, verbatim** (Eric, 2026-12-22): *"lets just go ahead and adjust the game to 12 players in solo."* His reason (2026-12-21): *"12 divides by 2 and 3 cleanly into 6 and 4 teams without changing the number of players in the game."*
   - (b) **Built:** `PLAYER_CAP` 16 → 12 (and the harness lobby size `match.fillTo`). The queue, Vs AI, bot fill, private lobby berths, spawn slots and room size all read it. Private lobbies are 12 too: they play the same solo match. The lobby page shows two columns of six.
   - (c) **Not changed:** the ocean (10,000 u), storm, supply drops, airdrops, and every ship and weapon number. Duos and trios are not built.
   - (d) **Measured before the change** (`batch-sim-evidence-2026-12-21.md`): match time unchanged; 74 % of ships alive at 4:00 against 69 %; Warspite's win share read 38 % (28–47), not proven against its 25 % at 16. Watch it.
   - (e) **What will bite:** the balance-sim skill's defaults (`--bots 16`, its 16-ship targets) are untracked files outside this repo's history; run it with `--bots 12`. No `--spawn-rings` flag is needed any more.

## Build cycle 286 — the map maker and the loading stage (0.20.44, PV 130; `spec-map-maker.md`)

7. **MAPS ARE MADE BY THEIR OWN SERVICE, AND A MATCH EXISTS BEFORE ITS MAP.**
   - (a) **The rulings** (Eric, 2026-12-22, in chat): *"Yeah, I think we make the map service."* The stock: *"its 10 + (10 \* N) where N is the number of game servers. So 3 workers = 40 build-to."* The loading stage: *"What if, when the match is ready, players immediately join it, and then the map generates? … once everything is loaded and ready, THEN the upgrade options and countdown timer are presented"*; start without a slow player after about 15 s: *"It sounds about right."* No map making on a separate thread of the game server, and nothing that interrupts other rooms. The plan: *"Settled, plan approved."*
   - (b) **The cause it fixes:** map generation (0.7–4.8 s at 0.5 CPU, one draw is already slow; reseeding is about 3 % of draws) ran synchronously in room creation, and `decideInTime` destroyed arenas finished between 3.5 s and 5 s while the Meta API still waited.
   - (c) **Browser-side failures** still reach no server log. Eric will set up Sentry or similar himself; do not build an error route.
   - (d) **Later, its own piece:** the loading screen that shows the map being generated (Eric: *"kinda fun as a player to watch the map get generated"*).
   - (e) **While a match waits for its map** the captain sees "Synchronizing game state...", centered on the black page, in the style the boarding screen already uses, WITHOUT the x/y count (nobody knows it yet). Eric picked it 2026-12-22 over keeping the website up and over leaving the page black. It stands until the loading screen in (d) replaces it.
   - (f) **What will bite:**
     - **The map maker must be running before, or with, a game server of this version.** With no stock and no map maker, a linked server's matches wait 30 s and end.
     - **`MAP_VERSION` (`shared/src/mapStock.ts`) must be bumped whenever a seed's map changes**, tuning of `CONFIG.map` included. A stocked map outlives a deploy, and browsers build theirs from the seed: without the bump they play on different oceans. The digest test in `mapStock.test.ts` fails and says so.
     - **While a room is loading there is no `world` and no `match`.** Anything new in `ArenaRoom` that reads either checks `this.loading` first.
     - **A headless client must send `MSG.loaded`** (`sayLoaded` in `server/scripts/stackLib.mjs`), or every formed match it boards waits 15 s.
     - A dev-door room with a pinned `mapSeed` on a linked server gets its map on request (1–3 s), never from the stock.
   - (g) **NEXT CHANGE, ruled by Eric 2026-12-22 (chat): browsers get the full map the server uses**, instead of building it from the seed. It is its own change after this one ships; until then (a browser gets only the seed) stands. Known going in: the map alone is about 150 KB gzipped; the stock's `v8.serialize` bytes are Node-only, so the map needs a format both sides read; sending it must not hold up a game server's running matches. It retires the "islands never travel on the wire" invariant.
