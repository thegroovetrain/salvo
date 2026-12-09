---
project_name: 'Hullcracker.io'
user_name: 'Eric'
date: '2026-10-06'
sections_completed:
  [
    'technology_stack',
    'engine_architecture_rules',
    'anticheat_perception_rules',
    'performance_rules',
    'code_organization_rules',
    'testing_rules',
    'platform_build_rules',
    'critical_dont_miss_rules',
  ]
existing_patterns_found: 14
status: 'complete'
rule_count: 41
optimized_for_llm: true
---

# Project Context for AI Agents

_This file contains critical rules and patterns that AI agents must follow when implementing game code in this project. Focus on unobvious details that agents might otherwise miss._

---

## Technology Stack & Versions

- **Engine:** Custom browser engine — no Unity/Unreal/Godot. TypeScript monorepo (npm workspaces), Node v22.
- **Workspaces (strict layering):** `shared` (pure deterministic sim, zero deps) → `meta` (the Meta API / Matchmaking: Express 4 + ioredis), `server` (the game server: Colyseus 0.18, @colyseus/schema 5.x, @colyseus/tools, Express 4, ioredis) and `client` (the Web Portal: PixiJS 8.19, @colyseus/sdk 0.18, Vite 6). Local stack: Docker Compose; Redis 7.
- **Language/tooling:** TypeScript ~5.7, ESLint 10 + typescript-eslint (complexity ≤ 10 enforced), Vitest (2.x shared/server, 4.x client + jsdom), tsx for server dev.
- **Version:** `0.18.X` from cycle 136 (Eric ruling 2026-09-15, epic-8 amendment 9): one-time move to 0.18.1, then X = +1 per landed build cycle across epics; the 2026-08-01 `0.17.X` freeze is superseded. `VERSION` + root `package.json`, single-sourced into the client by Vite.
- **Deploy:** Render, two Blueprint files. `render.yaml` (autoSync ON, read from `main`) is production: `hullcracker` from `main` = https://hullcracker.io/, FROZEN until Eric swaps it to the new stack (epic-13 amendment 12 (i)); the story changes nothing in it. `render.new.yaml` is the dev environment's own file (Eric 2026-12-09): the `hullcracker-dev-*` dev stack (Portal, Meta API, one game server, Key Value) from `development`, declared but not yet created. Feature work branches from `development` and is QA'd locally; nothing goes to `main` before the swap. Long form: `docs/deploy.md`.

## Critical Implementation Rules

### Engine & Architecture Rules

- The "engine" is three strictly layered workspaces: `shared` (pure deterministic sim) → `server` (Colyseus 0.18) and `client` (PixiJS 8). `shared` imports from neither side, ever.
- Both sides run the SAME shared sim functions (`stepShip`, `stepShell`, `generateMap`, zone math) at the same fixed 50ms dt. Any behavior change to the simulation goes in `shared/` — never fork logic per side, or prediction desyncs.
- `effectiveStats()` (`shared/src/sim/stats.ts`) is the ONLY legal path from (ship class + upgrade counts) to any derived stat. Never re-derive an upgraded value ad hoc, on either side.
- `CONFIG` (`shared/src/constants.ts`) is the single source of truth for every gameplay tunable. Client-only feel knobs live in `CLIENT_CONFIG` (`client/src/config.ts`); promote a value to shared CONFIG the moment it becomes gameplay-load-bearing.
- `PROTOCOL_VERSION` (`shared/src/index.ts`, 71 at the Epic 8 close) must be bumped on ANY wire-contract break (`shared/src/types.ts`).
- Colyseus schema syncs the roster (`ArenaState`/`PlayerMeta`), the map seed/radius, the revealed zone rings, `matchPhase` and `bountyId` and the live radio beacons (Story 10.8) — nothing PER-SHIP spatial. All spatial state travels in per-client frames. Never add per-ship spatial fields to the schema.
- `game/world.ts` and `game/match.ts` keep ZERO Colyseus imports; `ArenaRoom` stays a thin adapter. This is what keeps the sim unit-testable.
- No `Math.random()` or `Date.now()` in sim code — all randomness is seeded `mulberry32` streams; the map rebuilds deterministically from `mapSeed` (islands never travel on the wire); `World` owns the single server clock.
- Client one-way data flow: net (server mirror) → sim (prediction) → render views. `state.ts` is a leaf; render modules never drive net/sim.
- Canvas is Pixi; DOM is ONLY for chrome (menu, results, kill feed, upgrade menu, toasts). Never build tactical UI in DOM.

### Anti-Cheat & Perception Rules

- Everything spatial leaving the server goes through `frames.ts`, and its contacts/events come EXCLUSIVELY from `perception.observe()`. No other code path may emit spatial data to a client.
- The invariant: nothing outside (sight bubble ∪ this-tick radar paints) may appear in any frame. Property-style tests enforce it — new event types must be added to those invariants.
- Per-event visibility rules: projectiles materialize at the sight boundary with current pos/velocity ONLY — never add range-derivable fields to wire events (the muzzle becomes solvable); a boom's victim id is stripped unless the victim's center is sighted; damage is victim-private; upgrade/point events are self-private.
- Player intent enters the sim ONLY through `game/inputs.ts` (every field finite-checked, axes clamped, malformed silently dropped). New input fields must be validated there.
- Card offers are DRAWN at earn time from the one common pool (`shared/src/sim/offers.ts`; decks are gone since Story 8-14, amendment 89) and held server-side as a `BoonOffer` — reopening the refit window must NEVER reroll.

### Performance Rules

- Server runs a fixed 20Hz (50ms) tick over the declared, order-pinned `STEP_ORDER` table in `game/world.ts`. New systems get an explicit, deliberate position in that table.
- Client: use object pooling (`client/src/util/pool.ts`) for per-frame ephemera; avoid fresh allocations inside render-loop code paths.
- Fog is a pre-baked texture composite; phosphor blip decay is client-side render math from timestamps — the server keeps NO blip history. Don't move these costs server-side.
- Contacts render ~100ms behind (snapshot interpolation); own ship predicts forward with a reconcile-and-replay ring. Don't "fix" perceived lag by shortening buffers without understanding both mechanisms (`P` toggles prediction for debugging).

### Code Organization Rules

- Cyclomatic complexity ≤ 10 is an ESLint ERROR — refactor, never suppress. Standing directive: if the linter ever surfaces complexity errors, fix them immediately regardless of origin.
- ~500 LOC per file is a soft cap; exceed only when content is cohesive.
- `shared/src/index.ts` is the single barrel export for shared.
- New equipment implements the one `Equipment` interface (`server/src/game/equipment/`), a TOTAL registry keyed by `EquipmentId` in its `index.ts`; every fitted system's reload ticks every tick regardless of selection. `game/combat.ts` is a compatibility re-export — new code imports from `equipment/guns.ts`.
- File naming is lowerCamelCase (`roomOptions.ts`, `killFeed.ts`, `upgradeMenu.ts`).

### Testing Rules

- `npm run check` (lint + tsc for all three workspaces + all tests, the count changes every cycle) is the gate — it must pass before any ship.
- Perception invariant tests are property-style; any change touching `perception.ts`/`frames.ts` must keep them green and extend them for new events.
- The class and drone envelope tables are NOT pinned by an identity test any more (Eric 2026-10-22, Story 9.14, epic-9 amendment 213: a test that a stat is a certain number is useless; the generating relations are the contract). `shared/src/__tests__/shipClasses.test.ts` asserts structure and relations only (finite positive stats, class ordering, drone size ordering); a table change needs no test edit unless it breaks a relation.
- Headless smokes prove full flows over real sockets on the Compose TEST stack (`npm run stack:test` → `npm run stack:smokes` → `npm run stack:test:down`); `admissionSmoke` and `doorSmoke` need their own bring-up (their file headers, `docs/deploy.md`). The test stack runs with `HC_DEV_OPTIONS=1`. Always take a stack down after a run; never touch a container you did not start.
- Vitest versions differ: shared/server on 2.x, client on 4.x + jsdom — don't assume API parity across workspaces.
- A test asserts a CONTRACT of the function under test (Eric, epic-8 retro 2026-10-06, amendment 243). Never pin vocabulary or copy strings, wall-clock timing, or geometry standing in for a perf claim — such a test breaks for reasons unrelated to what it guards and is debt, not coverage. If a test cannot name the contract it would catch failing, do not write it. Applied to the whole suite by Story 9.14 (2026-10-22, `test-audit-2026-10-22.md`): also never a bare CONFIG / px / hex literal with no relation behind it, never a coincidence of two ruled numbers, never a skipped test, never a seed-produced number; a copy test keeps only its structural half (routing, counts, composer equality via the module's own pure formatter); the shape is unit tests on pure functions, integration tests on compositions, the socket smokes end to end.

### Platform & Build Rules

- Browser-only target. Build order matters: shared → meta → client → server (`npm run build`). The client build needs `VITE_META_URL` (it refuses to run without it).
- The server must boot from `server/` (or with `--tsconfig server/tsconfig.json`) — Colyseus schema decorators need that tsconfig.
- Dev-only room options (`matchOverride` incl. `fleetWaves`, `zoneOverride`, `mapSeed`, `fitOverride`, `spawnOverride`) are honored only under `HC_DEV_OPTIONS=1`; production behavior must never depend on them, and `sanitizeRoomOptions()` gates everything client-supplied. The headless smokes are SCRIPTED SCENARIOS (Story 9.15, epic-9 amendment 214): a smoke places hulls by dev option and drives them by scripted input — it never sails a heuristic pilot; matchSmoke and weaponsSmoke stay outside `npm run check` but must pass FIRST-TRY before every PR (Eric 2026-10-22).
- Versioning: `0.18.X` from cycle 136 — +1 per landed build cycle across epics (Eric ruling 2026-09-15); the `0.17.X` freeze is superseded. `VERSION` + root `package.json`, single-sourced into the client by Vite at build time.
- The standard queue's bot fill is ONE Meta API env switch, `HC_QUEUE_BOT_FILL` (Story 10.11, epic-10 amendment 20): a number of SECONDS — above 0, one captain arms the queue and that many seconds later the match forms bot-filled to `CONFIG.map.playerCap`; unset or 0 = off (two humans, `CONFIG.match.queueTimerMs`, no bots). `meta/src/queueFill.ts` is its only reader; `meta/src/queue.ts` stays pure; the arena receives `botFill` over the Redis link (trusted, still sanitized), never a mode. Declared in `render.yaml`.
- Dispersion (Story 11.1, epic-11 amendment 3): ONLY the server samples a shell's landing (`dispersedPoint` uses transcendentals — deterministic per engine, never across engines); the client may call `dispersionAxes` only. The shells of one salvo fly PARALLEL on the salvo bearing — never give two shells of a salvo converging or diverging velocities (an observer could solve the aim point and the hidden shooter's range); the perception suite pins it. The per-shell seed comes from the room's own `dispersionKey` by HMAC — never derive a stream a client can observe from the room-private seed by XOR. A mount's angle is DERIVED from the aim (`turretAngle` / `launcherAngle`); there is no traverse state, and the client's `correct()` keeps its local angle.
- Reach and sight (Story 11.2, epic-11 amendment 4): every reach is a hectometer fact written `hmToU(n)` in `CONFIG` (1 hm = 10,000 / 440 u; `shared/src/sim/hm.ts`) — never a multiple of another reach. Sight has TWO reaches: `sightRange` (crisp, name tag, identity-bearing events) and `hullSightRange` (where the distance haze has taken the hull — Story 11.6 removed the anonymous `PlainContact` / `pc` tier: between the two a hull is a full `Contact` that FADES, `fogHazeDepth`); a new eye gate names which fact it reads, and identity-bearing fields never leave the inner reach. Weather (Story 11.6, epic-11 amendment 13): every eye gate is optical depth τ = rain (`fogDepthAlong`) + the observer's HELD smoke clouds (`smokeDepthAlong`) + haze (hulls) ≤ T (`fogMaxDepth`); a hull passes on ANY point of its true-size `fogHullGrid`; no own-bank exemption; the rain field is a pure function of `fogSeed`, the match clock, the public ring ladder and the live ring center (raining from the start line). The radar and wake fuzz take a per-paint server-private salt (`paintSalt.ts`) — never make a mask replayable from public inputs. Client feel knobs are absolute sizes (`FEEL_SIGHT_U`), never multiples of an eye reach.
- Before a PR that touches rendering, sight, reach or shell counts (Story 11.2 follow-ups, epic-11 amendments 5–7 — PR #339 passed the gate and both smokes and was unplayable): `node server/scripts/tickCost.mjs` old vs new in the PR (a 16-hull tick), `node client/scripts/glBudget.mjs` (no GPU allocation over 2× the canvas backing) and `node client/scripts/playCheck.mjs` (a real match, steering and zooming, in Chromium and Firefox at device scale 2 — fails on a page error or a frozen loop). NEVER destroy or replace the texture source of a sprite that is, or ever was, a mask or filter input — redraw in place (`textures.ts`; Pixi's pooled mask effect keeps the source and throws inside Pixi's own render). Pixi's render runs inside `containAppRender` (`loop.ts`); do not add a second unguarded ticker listener. Every browser a script launches is muted (`perfLib.mjs` `launchMuted`).
- Sound (Story 10.13, epic-10 amendment 22): every layered sound goes through `Audio.playCue` — a cue is DROPPED, never queued, at a voice cap or on a non-running context. A new edge detector seeds on its first observation and is reset in `EngineMix.reseedEdges()`; a new continuous voice is released in `EngineMix.halt()`. The horn catalog is `HORN_IDS` (shared) + `HORNS` / `HORN_NAMES` (client), and a catalog change bumps `PROTOCOL_VERSION`. `node client/scripts/soundAudition.mjs` builds the shipped-set audition page.
- Deploy is Render auto-deploy on push to a service's own branch: `main` -> production (https://hullcracker.io/, FROZEN), `development` -> the dev stack once Eric creates it. BRANCH FROM `development`, NOT `main`; nothing merges to `main` until Eric's production swap. `render.yaml` is the live Blueprint source: make config changes there, never in the Render dashboard or API, and never edit the `hullcracker` production block. Local ports (`npm run dev`): Meta API `:2570`, game server `:2567`, Portal (Vite) `:5173`; the test stack uses `:2580`/`:2581`, `:2577`/`:2578`, `:5183`. Never start a stack in Eric's checkout (he manages that one); in your own worktree you may, and must take it down after (`npm run dev:down`, `npm run stack:test:down`); curl-check `:5173` before any browser-based work.

### Critical Don't-Miss Rules

- **SERVICE BOUNDARIES (Eric, 2026-12-08; epic-13 amendment 12) — total separation of concerns.** Three services, three separate programs, each its own package, start file and image: (1) the **Web Portal** — a static site, the pages and the game client, no server code; (2) the **Meta API / Matchmaking** — a web app + Redis: the door, the queue, private lobbies, forming a match, choosing the game server, live counts, match results, and (Epic 14) accounts and the database; (3) the **Game servers** — one or more; a game server ONLY hosts games: no queue, no lobby, no public join door, no pages, no database. They are linked through Redis. No service contains another's job; there is no all-in-one / single-process mode and no role switch in a shared codebase. Eric: *"this is JUST THE GAME SERVER. THATS IT. IT HAS NO OTHER CONCERNS."* Built in Story 13.3. Where an older document still shows one server doing everything, that is what was replaced, never a pattern to follow. Only Eric's own quoted words are rulings: an "agreed adjustment", acceptance criterion or architecture line an agent wrote is not his until he has seen it.
- **The three programs, as rules** (Story 13.3; long form `docs/deploy.md`):
  - `meta/` imports nothing from `server/` or `client/`, no Colyseus package, and from `@salvo/shared` only through the barrel — never `generateMap` or the seed resolvers (ESLint enforces all of it). A lobby's seed TEXT crosses the link; the game server names the map.
  - The game server gets no queue, lobby, public join door, page, `/liveness` or database. A captain enters a match only with a seat the game server issued on the Meta API's request, or by resuming. Its public door stays shut except the dev door under `HC_DEV_OPTIONS=1`.
  - Queue, lobby, line and per-address state lives in Redis, never in a Meta API copy's memory: a browser's stream and its POSTs land on different copies. Work that must happen once runs under a Redis lock or an atomic compare-and-set.
  - The Meta API and the game servers talk ONLY through Redis; the whole contract is `shared/src/link.ts` (types and key names, no Node code). A link-shape change bumps `LINK_VERSION`; anything the browser sees bumps `PROTOCOL_VERSION`.
  - Every link call on the game server runs off the tick, and a Redis failure logs and never touches a running match.
  - No public `/metrics` on either program (epic-13 amendment 14 (a)): game server `/health` only; Meta API `/health` and `/liveness` only. Ops numbers go to the logs and the key-gated `/dev/servers`.
  - Each program reads its environment in one settings module (`meta/src/settings.ts`, `server/src/serverSettings.ts`); a new setting goes there and in the `docs/deploy.md` table.
  - Never set `HC_DEV_OPTIONS` on a deployed service; never set the per-address limits to `0` there.

- Never invent game mechanics, balance values, or design decisions without consulting Eric — design questions go to the GDD, not improvisation.
- **Deleted docs:** root `TODOS.md` and root `DESIGN.md` were deleted at cycle 126 (Eric ruling 2026-08-21) — both were hex-era and the latter shared a filename with the real design source of truth, which is how a reader ends up in the wrong document. Git history preserves them, and an archival copy of the v0.16 root design doc lives at `_bmad-output/planning-artifacts/ux-designs/ux-Hullcracker.io-2026-07-16/imports/DESIGN-v0.16-root.md`. Design source of truth: `_bmad-output/planning-artifacts/ux-designs/ux-Hullcracker.io-2026-07-16/DESIGN.md` (+ `EXPERIENCE.md`); gameplay design: the GDD in `_bmad-output/planning-artifacts/gdds/gdd-Hullcracker.io-2026-07-16/`.
- Every completed gds-* phase updates `_bmad-output/gds-workflow-status.yaml` in the same PR as its artifacts.
- NO FRIENDLY FIRE: own ordnance never damages own hull (epic-8 amendments 54–55); the only exception is shooting your own mines to trigger them early. The old "torpedoes must outrun every hull" rule is retired.
- The win check counts afloat PARTICIPANTS (`role !== 'fleet'` — humans AND combat bots contest it; only PvE fleet hulls are excluded), and a sinking hull holds the transition open. Fleet hulls and bots are ordinary ships driven through the same input pipeline — never special-case their physics or visibility.
- Use the shared math primitives (`wrapPositive` for angles, `segCircleHit` for LOS) — don't hand-roll geometry that already exists.
- **Never pre-install a module for a future epic** (Eric, epic-9 retro 2026-10-24, amendment 217): a dependency lands in the story that mounts it. Story 8.0's unmounted `@colyseus/auth` / `@colyseus/database` dragged an account decision into the 9.17 dependency sweep and killed the story.
- **Numbers are taken at PR time** (Eric, epic-10 retro 2026-11-12, amendment 24): an amendment, cycle or version number is picked after `git fetch` when the PR is opened, never at story start; records and code comments use a placeholder until then. Parallel sessions took the same number in Stories 10.3, 10.5, 10.9 and 10.10.
- **The merge step stamps the story row `done` in both trackers** (same retro): a row left at `review` after its PR merged is a defect of that run. Eleven were found at the epic-9 retro, three at the epic-10 retro.
- **No PR opens while a rendered candidate is waiting on Eric's yes** (same retro): Stories 10.4 and 10.8 opened with a look he had not picked.
- **`epic-N-context-amendments.md` is append-only** (Eric, epic-11 retro 2026-11-16, amendment 21): a PR whose diff deletes lines from one does not open. PR #359 replaced the whole Epic 11 file with its one new amendment and deleted 1–19; the retro restored them from git.
- Plans are one unit of work — never split into multiple PRs without explicit advance approval; halt on ANY error and surface it rather than working around it.
- **Keep `CLAUDE.md` small** (Eric; the protection hook was removed 2026-12-07 on his order): never add to it or "sync" it as part of other work; edit it only when Eric asks, or to fix a line that has become wrong. New agent rules go HERE or to auto-memory; rulings to `epic-N-context-amendments.md`. Long-form context that used to live there is archived (not auto-loaded) in `docs/codebase-map.md`, `docs/key-decisions.md`, `docs/deploy.md`.

---

## Usage Guidelines

**For AI Agents:**

- Read this file before implementing any game code
- Follow ALL rules exactly as documented
- When in doubt, prefer the more restrictive option
- Update this file if new patterns emerge

**For Humans:**

- Keep this file lean and focused on agent needs
- Update when the technology stack or architecture invariants change
- Review periodically for outdated rules; remove rules that become obvious over time

Last Updated: 2026-12-08 (Story 13.3: the three programs, the local Compose stacks, production frozen). Before that 2026-11-16 (epic-11 retro: amendment files are append-only; Story 11.2: hectometer reach and two sight tiers; Story 11.1: the dispersion rule; epic-10 retro: numbers at PR time, merge stamps the row, no PR on an unjudged candidate)
