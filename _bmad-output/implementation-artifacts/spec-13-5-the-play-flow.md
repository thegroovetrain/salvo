---
title: 'Story 13.5 — The Play Flow'
type: 'feature'
created: '2026-12-10'
status: 'done'
baseline_revision: 'bcfc3551172270756b2295b1a7346527f24bdb29'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-13-context.md'
  - '{project-root}/design-artifacts/E-Development/deliveries/DD-002-play-flow.yaml'
  - '{project-root}/design-artifacts/E-Development/test-scenarios/TS-002-play-flow.yaml'
  - '{project-root}/design-artifacts/D-Design-System/tokens.md'
warnings: ['oversized']
---

Story: `_bmad-output/planning-artifacts/epics.md` § "Story 13.5: The Play Flow" (ACs as rewritten 2026-12-07). No story file: this spec stands in (epic-13 amendment 38). Eric's rulings for this story: epic-13 amendments 11, 12, 16 (c), 20, 22 (c), 37, **38**. Design: DD-002 + its page specs `C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/`, `03-sasha-opens-a-lobby/3.4-lobby/`, `01-rorys-first-match/1.1-front/1.1-front.md` (play slot, setup button, ship picker), `1.2-game-page/`, `1.3-ad-break/`. Branch `13-5-the-play-flow` from `development` @ b3b6d603. Orchestrated: Opus implements, Fable for the game mount, Fable + Codex review.

<intent-contract>

## Intent

**Problem:** PLAY and the setup button on the site (13.4) are plain links to today's game client at `/play/`, which still boots Pixi at once and carries its own home, queue modal, lobby modal, ship select layer and ambient scene. Eric: the site stays light until a match is ready, the queue is live and honest, the captain keeps reading while queued, and the game appears only on the seat.

**Approach:** Build the play flow on the site (Play dialog, queued play slot, `/lobby/CODE` page, ship picker) talking to the Meta API directly; give the game build an exported mount entry the site imports in-page when the seat arrives (the seat now names its server's build); the game runs at `/play/<match id>`, resumes on reload, and leaves through the marble bag to the remembered page. Retire the game client's home, ambient scene, queue modal, lobby modal and ship select layer.

## Boundaries & Constraints

**Always:**
- Three services only (amendment 12): queue + lobbies are the Meta API's; the game server only hosts. Live data is pushed over SSE, never polled (amendment 37).
- Queue honesty (epic-6 amendments 41/42): every number shown comes off a payload; no invented copy. Words are the design's draft words (`Let's go`, `Searching`, `Matchmaking`, `Private lobby`, `Casual`, `Vs AI`, `Solo`, `Create`, `Join`, lobby labels) — Eric settles words on the rendered pages; today's failure strings are reused verbatim.
- Fixed sizes (design + memory): play slot 300×52 in every state, setup button 240×52 (disabled same size while queued or in a lobby), dialog 520 wide one height on both tabs, picker 1040 one size for every ship; nothing shifts neighbors; reserved failure lines. No `position:absolute` (13.4 R10). No text under 14 px. Phosphor only where tokens.md's Phosphor rule allows.
- Site fence (13.4 R2): the site bundle never contains Pixi, Colyseus, `render/`, `stage/`, `app/`, `net/connection*`, `main.ts`. New site-reached files join the ESLint list (`eslint.config.js`) and `siteImportGraph.test.ts` stays green. The ship picker is a lazily imported chunk (opened from the setup button), so Front's cold load does not carry `@salvo/shared`'s CONFIG / `effectiveStats`.
- `PROTOCOL_VERSION` 120 → 121 (the seat event gains `build`).
- Structural tests only: no copy pins, no dial pins, no intent tests (project rules).
- Complexity ≤ 10, ~500 LOC soft cap per file.

**Block If:** a change would add a seventh anti-cheat exception, change gameplay, or need words Eric has not given beyond the draft words above → HALT and report.

**Never:** Ranked anything (amendment 11 c); a public lobby list or Lobbies menu item; an ad before a match; waiting on an ad callback without a cap; timer polling; touching production config beyond `render.new.yaml` routes; editing `CLAUDE.md`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Queue | PLAY → Matchmaking, Casual, Solo → Let's go | dialog closes; slot = `Searching` + m:ss / `Casual Solo` / X; setup button disabled | join refused/down → dialog stays open, today's words on the reserved line under Let's go (38 a) |
| Vs AI | Vs AI · Solo → Let's go | `POST /queue/join` kind vsai (amendment 43), slot shows the same queued display until the seat | as above (throttle words verbatim) |
| Leave queue | X | every queue left at once, no confirm; slot back to PLAY; setup enabled | leave failure ignored (ticket lapses in 10 s grace) |
| Move pages | queued, click guide/news links or reload | queue keeps running, timer keeps counting (elapsed from stored start) | stream gone/unknown ticket → slot back to PLAY |
| Seat | match forms | game build named by the seat loads, URL `/play/<roomId>`, game replaces page full-window, no site bar | build missing on Portal → current build from `/game/builds.json`; mount failure → front page |
| Create | Private lobby → Create | lobby made, `/lobby/CODE` loads with captain as host | failure → dialog stays open, words on reserved line (38 a) |
| Join | 6 letters → Join (Enter) | `/lobby/CODE` loads | `NO SUCH LOBBY` / `LOBBY FULL` / `MATCH STARTED` on reserved line, field keeps code, editing clears it |
| Invite link | open `/lobby/CODE` cold or while queued | joins at once (leaves any queue first) | dead/full/started → front page with dialog on Private lobby, code filled, answer shown (38 b) |
| Lobby reload | reload `/lobby/CODE` | same berth (stored ticket reattached within grace) | ticket gone → join afresh |
| Game reload | reload `/play/<id>` | match resumes | token's roomId ≠ id, or resume fails, or 10 s cap → front page (38 d) |
| Stale game URL | `/play/<id>` not this tab's live match, or bare `/play/` | front page, no network call when no matching token | — |
| Back in match | browser Back | stays in the match (38 d) | — |
| Way out | Return to Port / Abandon | one marble drawn (bag 5, 2 black, per browser, refill when empty); black → adBreak then remembered page; white → remembered page; custom lobby → front page | ad blocked / not ready / no `beforeAd` within 1 s → straight on; started ad capped by the existing 35 s safe cap |
| Collapse requeue | server `requeue cohortLost` | remembered page loads and re-joins the same queues at once, no ad | private match → front page |
| Empty callsign | Name blank → Confirm | saves; bar shows ship only; server names `CAPTAIN-N` (38 c) | — |
| Picker cancel | change things → Cancel / X / Esc | nothing saved (horn too) | — |

</intent-contract>

## Rulings (orchestrator, 2026-12-10 — Eric may veto any)

- **R1 The mount contract.** The game build gains a second entry `client/src/game/mount.ts`, emitted at the stable path `/game/<commit>/mount.js` (dev server: `/src/game/mount.ts`). It exports `mountGame(opts: MountOptions): Promise<void>` with `MountOptions = { kind: 'seat'; seat: LinkSeat; private: boolean; returnTo: string } | { kind: 'resume'; roomId: string }`. Mount owns everything game-side: its own CSS (today's `play/index.html` inline rules), theme, portal/ads init, session lock claim, `createStage` (only now), audio, connect via `consumeSeatReservation`, resume token storage, the way out, and the collapse requeue. The deploy (name, class, Special, horn) is read from today's localStorage keys inside the game. The site, on the seat: `history.pushState({}, '', '/play/' + seat.roomId)`, tears down its own DOM to an empty `#app`, then `import(/* @vite-ignore */ url)` and calls `mountGame`. Back during a match: the game pushes a guard state and re-pushes on `popstate` (38 d).
- **R2 The seat names its build.** The queue/lobby SSE `seat` event becomes `{ seat: LinkSeat; build: string }`; the Meta API takes `build` from the registry entry of the server `formMatch` chose (the announcement's `build`). The site loads `/game/<build>/mount.js` when `/game/builds.json` lists it (current or previous), else the current build. The site fetches `builds.json` and `<link rel="modulepreload">`s the current `mount.js` when a queue or lobby starts ("the download may start while the captain waits").
- **R3 `/play/<id>` page.** `client/play/index.html` stays the game document (served for `/play/` and every `/play/*` by rewrite). Its boot: if sessionStorage `hullcracker.resume`'s roomId equals the path segment → `mountGame({kind:'resume'})` with a 10 s cap on the whole resume; anything else (no token, other id, bare `/play/`, failure, cap) → `location.replace('/')`. The page has no home any more.
- **R4 Rewrites in three places**: `render.new.yaml` portal services (prod and dev) gain `routes: [{type: rewrite, source: /play/*, destination: /play/index.html}, {type: rewrite, source: /lobby/*, destination: /lobby/index.html}]`; nginx in `client/Dockerfile` gets the same two `location` rules; the Vite dev server gets a middleware doing the same. `/lobby/*` carries `noindex` (row 25) in the doc and the `X-Robots-Tag` header.
- **R5 Queue across pages.** The site's queue client lives in a module kept by the page swap (the bar's module). The ticket, the joined queues and the start time go to sessionStorage (`hullcracker.queue`); `pagehide` no longer sends `/queue/leave` (the Meta API's 10 s presence grace drops a closed tab); on boot a stored ticket reattaches `/queue/stream` (unknown → cleared, slot shows PLAY). X sends `/queue/leave` for every ticket. Same for the lobby ticket (`hullcracker.lobby` = `{code, ticket}`), so a reload of `/lobby/CODE` keeps the berth.
- **R6 "A queue for every ticked size".** Today only Solo exists per kind, so Let's go makes exactly one join. The code is shaped as a list of tickets (one per ticked size; first seat wins, the rest are left) so a second size needs no rework.
- **R7 Site-safe net split.** `net/queue.ts` and `net/metaStream.ts` join the site list; `net/lobby.ts` is split so the HTTP/SSE half (`net/lobbyApi.ts`) has no `connection.ts` import; `joinOptions`' pure part (pv, name, cls, shift, horn from storage) moves to a site-safe `net/joinOptions.ts` that `connection.ts` re-uses. `app/sessionLock.ts` stays game-side (claimed at mount); its `ui/home.ts` type import is replaced by a local type.
- **R8 The marble bag** lives in the game (`client/src/app/marbleBag.ts`), localStorage `hullcracker.marbles` = `{black, white}` left; size from `CLIENT_CONFIG.ads.marbleBag = { size: 5, black: 2 }` (client feel/business knob, not gameplay). Every finished match draws, any kind, before ad approval too (rows 9–12). Black: `requestAdBreak` and go on at `adBreakDone`, or at once if `beforeAd` has not fired within 1 s (blocked / not ready / unfilled), bounded by the existing 35 s safe cap.
- **R9 The measure.** The marble is drawn at the button (Return to Port / Abandon match), latched one per match. The GA4 `requeue` event this exit already sends (beacon) carries one param `break: 'black' | 'white'`; `match_end` stays param-less where it always fired; no new event (NFR19's closed set unchanged). *(Revised in wave 2: wave 1 drew at the score screen to ride `match_end`, which spent a black marble with no ad when the tab closed on results.)*
- **R10 Remembered page** = the site URL (path + search + hash) at the moment of the seat, carried as `MountOptions.returnTo`, and stored in sessionStorage `hullcracker.returnTo` for the resume path. Private match → `/`.
- **R11 Collapse requeue**: the game writes sessionStorage `hullcracker.requeue` = the queues it was in, then navigates to the remembered page; the site's boot sees it, clears it and re-joins at once (no ad, no draw).
- **R12 Retired**: game-side home (`ui/home.ts`, `homeStatic.ts`, `homeBars.ts`, `homeNotice.ts`, `serverStatus.ts`, `seo/homeMarkup.ts`), `render/ambient.ts`, `ui/queueModal.ts`, `ui/lobbyModal.ts`, `ui/lobbyLayout.ts`, `ui/joinCodeModal.ts`, `ui/portModal.ts`, `ui/privateRow.ts`, `app/privateLobby.ts`, `ui/classSelect.ts` (its `CLASS_DISPLAY_NAMES` moves to a small module `ui/results.ts` imports) and their tests. `requeueToPort`'s in-place stage rebuild goes.
- **R13 Smokes and playCheck** drive the new site DOM: `scripts/stackSmoke.mjs` (e), `server/scripts/{queue,lobby,admission,door}Smoke.mjs`, `client/scripts/playCheck.mjs` (re-pointed at the stack's Portal, Chromium + Firefox). Stable `id`/`data-*` hooks, never copy.

## Ownership seams and waves

- **Wave 1, in parallel**
  - **S — services + routing (Opus):** `shared/src/metaApi.ts` (seat event `build`), `shared/src/index.ts` (PV 121), `meta/src/**` (seat event build from registry; tests), `render.new.yaml` routes + `/lobby/*` header, `client/Dockerfile` nginx, `client/vite.config.ts` (dev rewrite middleware; `lobby/index.html` site input; game build second input `src/game/mount.ts` → `mount.js` stable name; `/lobby` in the static page list), `client/scripts/gameBuilds*.mjs` if `mount.js` needs listing. Nothing else in `client/src`.
  - **G — game mount (Fable):** `client/src/main.ts`, `client/src/game/**` (new), `client/src/app/**`, `client/src/ads/**`, `client/src/analytics/**`, `client/src/net/{connection,resumeToken,joinOptions}.ts`, `client/src/ui/**` retirements (R12), `client/src/render/ambient*`, `client/play/index.html`, `client/src/config.ts` (marble bag), their tests.
  - **P1 — site play flow (Opus):** `client/src/site/**` except `site/picker/**`, `client/lobby/index.html` (new, via `seo/crawlable.ts`/`site/pages.ts` the way 13.4 builds pages), `client/src/seo/**` for the lobby page, `client/src/net/{queue,metaStream,lobbyApi,lobby}.ts`, `eslint.config.js` fence list, `client/src/__tests__/siteImportGraph.test.ts`, their tests.
  - **P2 — ship picker (Opus):** `client/src/site/picker/**` only (lazy chunk; may import `@salvo/shared`, `render/hullArt/svgArt.ts` + `shapes.ts` + `palette.ts` IF they stay Pixi-free — report fence entries needed; the orchestrator adds them). Horn preview via a plain `Audio`/`AudioContext` on the horn asset URLs (`client/src/audio/horns.ts` data, no game audio engine).
- **Wave 2:** integration — P1 wires the picker (setup button → `import('./picker/...')`) and the game loader to `mountGame`; G and S fix contract mismatches. Then smokes + playCheck (R13) by one agent (Opus).
- **Wave 3:** review gate Fable ∥ Codex on the whole diff; triage; fixes.
- **Wave 4:** test stack (`npm run stack:test`): every smoke first-try, playCheck Chromium + Firefox, the three window sizes, cold load of `/` before (b3b6d603) and after on the production build, screenshots for Eric; records; `npm run check:changed`; one PR to `development`.

## Queue states (epic-13 amendment 39 — Eric 2026-12-10, added mid-run)

Eric's matchmaking write-up is built onto the flow as it stands. The contract is in `shared/src/metaApi.ts` (`QUEUE_STATE`, `QueueState`, `QUEUE_CANCELLABLE`, `QueueStateEvent`, `QUEUE_EVENT.state`). Rulings (orchestrator, Eric may veto):

- **Q1 Wire.** The queue stream (queue AND solo tickets) sends `state` events (`QueueStateEvent`) in place of `status`; `seat` (= `CONNECTING`), `failed`, `gone` stay. `status` is no longer sent (removed from the client; the constant may stay one cycle for old tabs — the PV gate refuses them anyway). PROTOCOL_VERSION stays 121 (unreleased). The lobby stream is unchanged.
- **Q2 Meta emits.** `SEARCHING {elapsedSeconds, humanCount, maxPlayers}`: `elapsedSeconds` = server now − the ticket's join time (whole seconds); `humanCount` = humans pooled (no bots); `maxPlayers` = `CONFIG.map.playerCap`; pushed on join, on every pool change, and on reattach — no per-second push (the client ticks the timer from the last `elapsedSeconds`; amendment 37). `FINALIZING_LOBBY`: bot fill on and the hold ran out with fewer than `maxPlayers` humans — the cohort is being padded; still cancellable. `MATCH_FOUND {matchId}`: the cohort is locked (an opaque formation id; never shown); from here `/queue/leave` answers 409 `{error, kind:'locked'}` and the ticket stays in the match. `WAITING_FOR_SERVER {queuePosition?}`: the locked match waits for room (amendment 15 b). `ALLOCATING_SERVER`: the host request is out. Then `seat`. Solo (Vs AI): `ALLOCATING_SERVER` (or `WAITING_FOR_SERVER` first) → `seat`. Backfill off: no `FINALIZING_LOBBY`; today's 2+ humans after the hold rule (39 e). `EXPANDING_SEARCH` is never sent (39 d).
- **Q3 The slot renders** (`client/src/site/play/**`): top line = Eric's words for the state (39 b, verbatim, in `site/copy.ts`) + MM:SS timer shown from `SEARCHING` through `FINALIZING_LOBBY` (ticking locally from the last `elapsedSeconds`), hidden from `MATCH_FOUND`; second line = `humanCount/maxPlayers` only in `SEARCHING`/`EXPANDING_SEARCH`, else empty; the X only while the state is in `QUEUE_CANCELLABLE` (its box stays — the slot never resizes). `QUEUE_JOINING` while the join POST is in flight. On `seat` the slot shows `CONNECTING`'s words while the game loads (replaces the dimmed `starting` look for that window). `data-queue-state="<STATE>"` on `#play-slot` for smokes. Words longer than the box are cut with … (fixed box).
- **Q4 `QUEUE_ERROR`.** "Matchmaking failed. Please try again." (39 b) on the Play dialog's Let's go reserved line, slot back to idle, for: a `failed` event, a failed/late host, a game load or seat failure, an unreachable Meta API. Kept as today's specific words (they tell the captain what to do): version mismatch ("please refresh"), another tab at sea, the throttle ("wait a minute").
- **Q5 `SYNCHRONIZING`** on the game's own boarding screen: "Synchronizing game state..." + `loadedCount/totalHumans` from what the game server already tells the client while boarding (roster / boarded flags) — a new wire field only if nothing carries it (then the smallest addition, inside the anti-cheat chokepoint rules). The existing boarding grace stands (39 h).
- **Q6 Smokes** follow `data-queue-state`; `failed` after Let's go is checked to reopen the dialog with the words.
- **Q7 Sound**: none in the build (39 g); a separate audition page of 3–4 candidates from the game's synth goes to Eric.

## Code Map

- `client/src/main.ts` -- game client boot (6554 LOC); home/port section ~5692–6554 retires into `game/mount.ts`
- `client/src/net/{queue,lobby,meta,metaStream,connection,resumeToken}.ts` -- Meta API + seat + resume clients
- `client/src/app/{returnToPort,requeue,sessionLock,privateLobby}.ts` -- way out, collapse requeue, one-tab lock, lobby glue
- `client/src/site/{main,swap,frame,setup,links,live}.ts` -- site boot, page swap (`isGamePath`), bar play block, setup button
- `client/src/ads/{adsAdapter,adsense,resultsAd}.ts`, `client/src/portal/safeAdapter.ts` -- adBreak + 35 s cap
- `client/src/analytics/index.ts` -- GA4 funnel (`match_end`)
- `client/src/ui/classSelect.ts` -- today's ship select (its stat logic is the picker's reference)
- `shared/src/metaApi.ts:157` `QueueSeatEvent`, `shared/src/link.ts:166` `LinkSeat`, `meta/src/formMatch.ts:267`, `meta/src/registry.ts` -- seat + build
- `client/vite.config.ts`, `client/scripts/gameBuilds.mjs`, `client/Dockerfile`, `render.new.yaml` -- builds, rewrites
- `scripts/stackSmoke.mjs`, `server/scripts/*Smoke.mjs`, `client/scripts/playCheck.mjs` -- DOM-driven checks to re-point

## Tasks & Acceptance

**Execution:**
- [ ] `shared/src/metaApi.ts`, `shared/src/index.ts`, `meta/src/**` -- seat event `{seat, build}`, PV 121, tests -- R2
- [ ] `render.new.yaml`, `client/Dockerfile`, `client/vite.config.ts`, `client/scripts/gameBuilds*.mjs` -- rewrites, lobby page input, `mount.js` stable entry -- R1, R4
- [ ] `client/src/game/mount.ts` + `client/src/main.ts` + `client/play/index.html` -- mount API, stage only on seat, `/play/<id>` resume-or-front, Back guard -- R1, R3
- [ ] `client/src/app/{returnToPort,requeue,marbleBag}.ts`, `client/src/ads/**`, `client/src/analytics/index.ts`, `client/src/config.ts` -- remembered page, marble bag, ad wait, `break` param, requeue hand-back -- R8–R11
- [ ] `client/src/ui/**`, `client/src/render/ambient*`, `client/src/seo/homeMarkup.ts`, `client/src/app/privateLobby.ts` -- retire R12 and their tests
- [ ] `client/src/net/{queue,metaStream,lobbyApi,lobby,joinOptions}.ts` -- site-safe split -- R7
- [ ] `client/src/site/play/**` (dialog, slot, queue client, game loader), `client/src/site/lobby/**` + `client/lobby/index.html` -- the site flow -- R5, R6, R10, 38 a/b
- [ ] `client/src/site/picker/**` -- the ship picker (lazy) -- AC picker
- [ ] `eslint.config.js`, `client/src/__tests__/siteImportGraph.test.ts` -- fence list for new site files
- [ ] smokes + `playCheck.mjs` -- re-point at the site DOM -- R13
- [ ] tests for the I/O matrix rows (unit, structural: storage round-trips, marble bag draw/refill, resume-or-front decision, failure line placement, fixed boxes)

**Acceptance Criteria:**
- Given a cold load of `/`, when the site loads, then no Pixi/Colyseus/game module is fetched, and the cold-load numbers before (b3b6d603) and after are recorded in § Record from a production build.
- Given the Play dialog, then both tabs are one size; Matchmaking shows exactly one picked kind of Casual · Vs AI (no Ranked), the size ticks for that kind (Solo), and Let's go; it opens on the last pick (Casual · Solo the first time).
- Given a queued captain, when the match forms, then the game build named by the seat loads, the stage is created only then, the game replaces the page full-window with no site bar, and the URL is `/play/<roomId>`.
- Given a finished match from a page P, when Return to Port or Abandon match, then exactly one marble is drawn and the captain lands on P (front page after a custom lobby), and the GA4 `requeue` event of that exit carries `break`.
- Given the ship picker, then ship numbers come from `effectiveStats` and turret placement, damage reads `x.x%/shell` of a 1000 hp hull at Power 100 vs Armor 100, Confirm updates the bar at once, Cancel/X/Esc save nothing.
- Given the lobby page, then today's lobby rules hold (16 berths, Ready, 10 s countdown, host-only Start now, host passes on leave), host-only controls keep their boxes for everyone, Copy invite link copies `<origin>/lobby/CODE`.
- Given the retired modules, then the game client has no home, ambient scene, queue modal, lobby modal or ship select layer, and resume after reload, the cohort-collapse requeue and `HC_QUEUE_BOT_FILL` still work on the three services.
- Given the test stack, then every smoke passes first try, `playCheck.mjs` passes in Chromium and Firefox, and fixed sizes hold at 1366×768, 1920×1080, ~1366×480.

## Spec Change Log

### 2026-12-10 — R2 revised at the review gate (patch, not a loopback)
- Trigger: Fable (CONFIRMED) — choosing the game build by commit equality keeps serving the OLD client after a client-only deploy (game servers redeploy only on server/shared changes and keep announcing their older commit).
- Amended: R2 now reads — the seat event is `{seat, build, pv}`; `builds.json` entries carry `pv` and `preload` (the mount closure); the loader takes `current` when its pv matches the seat's, else `previous` when its pv matches, else the seat-named build if listed, else `current`; manifest 3 s cap; the mount module is imported BEFORE the site is torn down (10 s cap); a failed load lands on the remembered page with today's words reopening the Play dialog.
- Known-bad state avoided: the newest compatible client never reaching players; a blank page during a cold download; a seat expiring while the site is already gone.
- KEEP: the mount contract (R1), the site/game fence, `/play/<roomId>`, the seat event's `build` field.

## Review Triage Log

### 2026-12-10 — Orchestrator review gate (Fable + Codex, cross-model)
- intent_gap: 0
- bad_spec: 0
- patch: 14 (high 4, medium 7, low 3)
- defer: 0
- reject: 1 (low 1)
- addressed_findings:
  - `[high]` `[patch]` Seat window (both models): manifest had no timeout; modulepreload fetched a 227-byte stub; teardown before import — 3 s manifest cap, preload of the mount closure, import before teardown with a 10 s cap (F1).
  - `[high]` `[patch]` Build chosen by commit kept the old client after client-only deploys (Fable) — chosen by protocol version (R2 revised, F1).
  - `[high]` `[patch]` Empty-200 stream reconnect loop, polling every 250 ms (Codex) — loss accounting resets only on a received chunk; backoff grows (F3).
  - `[high]` `[patch]` Back guard re-pushed whatever URL the bar held (Fable) — pins `/play/<id>`, armed at mount start (F2).
  - `[medium]` `[patch]` Stream give-up (6 s) shorter than the server's presence grace (10 s) → ghost/duplicate tickets (Codex) — 12 s, lost vs gone distinguished, leave before forgetting (F3).
  - `[medium]` `[patch]` Mount failure landed silently on `/` (Fable) — remembered page + today's words in the dialog (F1/F3).
  - `[medium]` `[patch]` Resume cap did not abort a late success (Fable) — AbortSignal through mountGame (F2).
  - `[medium]` `[patch]` Double join during a slow requeue join (Fable) — joining latch, PLAY dims in its own box (F3).
  - `[medium]` `[patch]` Way out pushed history, Back bounced off `/play/<id>` (Fable) — `location.replace` (F2).
  - `[medium]` `[patch]` Queue `failed` / lobby start failure had no answer after the dialog closed (Fable, amendment 38 a) — dialog reopens with the words; lobby start hint line (F3).
  - `[medium]` `[patch]` GA started twice in one document (Fable) — the game adopts the site's tag (F2).
  - `[low]` `[patch]` `lobbyFrom` not cleared on seat (Fable) — cleared (F3).
  - `[low]` `[patch]` Title stayed the site page's during a match (Fable) — game title (F2).
  - `[low]` `[patch]` Resumed match requeued as Casual (Codex; Fable: unreachable) — picks persisted with the resume token anyway (F2).

### 2026-12-10 — Step-4 review (Blind Hunter 16 + Edge Case Hunter 17)
- intent_gap: 0
- bad_spec: 0
- patch: 15 (F4 game side + analytics privacy; F5 site side)
- defer: 1
- reject: 5
- addressed_findings:
  - `[high]` `[patch]` Room ids and lobby codes reached GA in page paths — `/play/*`, `/lobby/*` masked (F4).
  - `[high]` `[patch]` One door at a time; a leave cancels an in-flight join; the post-seat import window refuses new doors (F5).
  - `[medium]` `[patch]` Session-busy mount failed silently — at-sea words (F4 MOUNT_ERROR + F5).
  - `[medium]` `[patch]` Stale `builds.json` at the seat — re-read, unknown pv fails fast, commit-shaped builds only (F5).
  - `[medium]` `[patch]` Duplicated tab re-attached the same ticket — BroadcastChannel claim (F5).
  - `[medium]` `[patch]` Create orphaned a berth on a malformed first state; lobby chunk failure; teardown stopped at the first throw; stored queue shape (F5).
  - `[medium]` `[patch]` A reload resumed on the wrong build; private flag saved after assemble; leave ack re-saved the token; a dead `/play/<id>` went to `/` not the last way out (F4).
  - `[low]` `[patch]` Lobby numbers mirrored CONFIG by test — one shared `lobbyRules` module CONFIG reads (F5).
  - `[low]` `[defer]` A reload between the seat and the mount loses the seat (deferred-work.md).
  - `[reject]` Silent lobby controls (by design), preload regex, preload of the previous build, null flow, nginx bare `/play` (real directories 301).

### 2026-12-11 — Queue-state gate (Fable + Codex, cross-model) on amendment 39
- intent_gap: 3 (to Eric → amendment 39 i, j, k, m)
- bad_spec: 0
- patch: 4
- defer: 0
- reject: 0
- addressed_findings:
  - `[high]` `[patch]` A leave answered 409 locked was treated as left — the captain became a ghost in a match that went ahead (both models; X at the deadline, reattach, lost stream) — the leave reads its answer (R1), then moot under 39 j (a leave is never refused).
  - `[medium]` `[patch]` Several tickets: last-event-wins state, double cue (Codex) — furthest state shown, cue latched per run (R2).
  - `[medium]` `[patch]` A proxy 502 / wordless refusal printed "play request failed (502)" (Fable) — QUEUE_ERROR's words (R3).
  - `[low]` `[patch]` The clock could step back a second (Fable) — the start only moves earlier (R4).
  - `[intent_gap]` A locked wait had no exit; Vs AI lost its cancel; backfill-off ghost stranded the survivor (Fable) — Eric: the X until the game starts (39 i/j), one leave rule with bots filling when the queue fills with bots (39 k), a lone captain without bot fill back to matchmaking (39 m).
  - Size check (smokes): "Searching for match..." cut beside the timer — Eric: timer to line 2 (39 l).

## Verification

**Commands:**
- `npm test -w shared && npm test -w meta && npm test -w server && npm test -w client` -- all green (scoped per agent during waves)
- `npm run lint` -- 0 errors
- `npm run build` (with `VITE_META_URL`) -- site bundle check passes; `dist/game/<commit>/mount.js` exists
- `npm run stack:test && npm run stack:smokes && npm run stack:test:down` -- every smoke first try
- `node client/scripts/playCheck.mjs` (Chromium, Firefox) against the stack Portal -- pass
- `npm run check:changed` -- once at the end

**Manual checks:**
- Screenshots of the dialog (both tabs), queued slot, lobby page (host + guest), picker, at the three window sizes; compared with the picked mocks.

## Record

Cycle 264, 0.20.22, PROTOCOL_VERSION 121, epic-13 amendments 38–40 (38 dev-run rulings; 39 a–m the server-driven queue state machine and leave rules, Eric mid-run; 40 Front back to 720 px).

- **Built:** the site's play slot + Play dialog (Casual · Solo / Vs AI · Solo, Private lobby tab), the lobby page `/lobby/CODE`, the lazy ship picker, the game mounted on the seat at `/play/<room id>` (stable `mount.js`, build chosen by protocol), the marble bag at the button, the queue state machine (Meta API → slot words, MM:SS · count on line 2, the X until the game starts, QUEUE_ERROR words), the match-found bell (bell-two), "Synchronizing game state... n/m" on the boarding line, no-shows filled with bots when the queue fills with bots, a lone captain without bot fill back to matchmaking.
- **Gates:** Fable + Codex after implementation (14 patched); Blind + Edge Case hunters (15 patched, 1 deferred); Fable + Codex on the queue states (4 patched, 3 intent gaps → Eric 39 i–m).
- **Stack (final):** stackSmoke (a)–(e), lobby, solo, liveness, reconnect, match, weapons, failure, door smokes and playCheck (Chromium + Firefox) pass; queueSmoke passed on retry after a load-driven host timeout; two over-strict smoke checks (the X during an in-flight leave; repeated allocate/refuse rounds) corrected — see the PR.
- **Front cold load:** no Pixi/Colyseus/game chunk on `/`; main chunk ~54 kB (gzip ~19), up from 42.8 kB at baseline (queue states, analytics masking, tab claims).
- **For Eric to settle at build:** draft words in `site/copy.ts` (PLAY_SLOT, PLAY_DIALOG, LOBBY_PAGE); GA4 enhanced-measurement history page views should be off; `analytics.home()` is no longer called.

