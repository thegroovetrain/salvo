---
title: 'Private lobby: host-managed bots (autofill, add, tier, remove) and removing players'
type: 'feature'
created: '2026-12-14'
status: 'done'
final_revision: 'd2c80cec'
baseline_revision: '20270051f7d8f485625de3ecf66cf8cc67cfa9e8'
review_loop_iteration: 0
context:
  - '{project-root}/design-artifacts/C-UX-Scenarios/03-sasha-opens-a-lobby/3.4-lobby/3.4-lobby.md'
  - '{project-root}/_bmad-output/implementation-artifacts/spec-bot-difficulty-tiers.md'
warnings: ['oversized']
---

<intent-contract>

## Intent

**Problem:** A private lobby has one Bot-fill switch, so a host can only fill every empty berth with Normal bots, and only when the match starts. Eric (2026-12-14) wants the host to build the lobby: choose bots of each difficulty, change them, take them out, and also remove players.

**Approach:** Bots become lobby members that hold berths. Each bot has an id, a slot and a tier (easy|normal|hard). The host can **autofill** every empty berth with one tier, **add** one Normal bot to a chosen empty berth, **change** a bot's tier from a small menu on its berth, and **remove** a bot or a player with ×. A removed player can't rejoin that lobby. The game server builds exactly the listed bots with their tiers. The look is the one Eric approved: https://claude.ai/artifact/S1t2SyPiaKaAj93GiNrYk7 (screens 1–4). His one change: the left label reads **"Autofill with bots"**.

## Boundaries & Constraints

**Always:**
- Fixed geometry: nothing resizes or shifts. Every berth's tier box and × cell exist in the served markup for every viewer. The non-host sees the autofill row as an empty reserved space (`visibility:hidden`), the bot tiers as plain text, and no ×.
- The tier menu sits in normal layout flow, under its button, with a negative bottom margin so it overlays the berths below. No absolute positioning. It closes on a pick, on Esc, or on a click outside.
- Only the host may manage bots or remove anyone, and only while the phase is `open`. The host can never remove themselves.
- A start is legal with 2 or more captains, or with 1 captain and at least 1 bot. The count line shows captains + bots out of 16.
- Bots are always ready. A bot change re-checks the countdown the way today's `onBotFill` does: a count that is no longer legal stops; an all-ready lobby that becomes legal arms.
- Bots hold their berths. `joinRefusal` treats `seats + bots >= 16` as LOBBY FULL. A joiner takes the lowest slot that neither a captain nor a bot holds.
- A removal is today's leave (`depart`) plus a ban recorded on the lobby. **The ban is on the BROWSER (Eric 2026-12-14, after review):** each browser sends a random lobby id (`browser`) on create and join; the seat keeps its SHA-256 hash, and a removal adds it to the lobby's `removed` list. A join from a banned browser is refused with `LOBBY_REFUSAL.removed` ('REMOVED FROM THE LOBBY'), checked before full. The removed captain's stream gets `LOBBY_EVENT.removed` and their page goes to the front page with those words. No address is used.
- Older stored lobby records with no `bots` load as `bots: []`. Their `botFill` is dropped.
- The queue's own bot fill (`HC_QUEUE_BOT_FILL`, `queueFill.ts`, `/dev/host` `botFill`) is untouched.
- Copy is draft words; Eric settles them at build time.
- Every new function stays at complexity 10 or below.
- PROTOCOL_VERSION goes 125 → 126. LINK_VERSION is unchanged because the new link field is optional.

**Block If:** the build needs a rule Eric has not given, beyond the rulings written here.

**Never:**
- No change to bot AI, tiers' dials, the Play dialog, or the in-match UI.
- A host cannot choose a bot's ship. The game server picks it, as today.
- A captain who never arrives (a no-show) is not replaced by a bot. The `fillNoShows` bot fill stays only for the queue's `botFill`.
- No new HTTP error codes beyond the refusal.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected | Error handling |
|---|---|---|---|
| Autofill | host, `POST /lobby/bot/fill {tier:'hard'}`, 3 captains + 2 bots | 11 new Hard bots in every empty slot; 16/16 | non-host / not open → `applied:false` |
| Add | host, `POST /lobby/bot/add {slot:7, tier:'normal'}`, slot 7 empty | Normal bot at slot 7 | slot taken / out of 0..15 / bad tier → `applied:false` |
| Tier | host, `POST /lobby/bot/tier {bot, tier:'easy'}` | that bot becomes Easy, same slot | unknown bot → `applied:false` |
| Remove bot | host, `POST /lobby/remove {id: botId}` | bot gone, berth empty | — |
| Remove player | host, `POST /lobby/remove {id: captainId}` | captain departs, their stream gets `removed`, their browser is banned | id == host → `applied:false` |
| Removed rejoins | banned browser, `POST /lobby/join` | 403 `{kind:'lobby', error:'REMOVED FROM THE LOBBY'}` | — |
| Kicked client | stream `removed` | front page, Play dialog lobby tab shows the refusal (today's `deadInvite`) | — |
| Full by bots | 2 captains + 14 bots, newcomer joins | LOBBY FULL | — |
| Start legality | 1 captain + 1 bot | Start now lit | 1 captain + 0 bots → dim + hint |
| Formed | 2 captains + bots [easy, hard, hard] | host request `botTiers:['easy','hard','hard']`, `botFill:false`; game server builds 3 bots of those tiers | server trims the list to `playerCap - expectedCaptains`; anything but a tier is dropped |

</intent-contract>

## Code Map

- `shared/src/metaApi.ts` -- route header; `LobbyBot`, the bot/remove request types; `LobbyStateEvent.bots` replaces `botFill`; `LOBBY_REFUSAL.removed`
- `shared/src/link.ts` -- `HostMatchRequest.botTiers?: BotDifficulty[]` (private only)
- `shared/src/index.ts` -- PROTOCOL_VERSION 126 + history line
- `meta/src/lobby.ts` -- `LobbyPolicy`: `bots`, `botSeq`; slot sharing, eligibility, and the add, fill, tier and remove-bot methods
- `meta/src/lobbyPort.ts` -- the seat record's `addrHash`; the lobby record's `removed: string[]`
- `meta/src/lobbyService.ts` -- the actions, the kick, the ban in `joinRefusal` and `join`, `lobbyState`
- `meta/src/lobbyRoutes.ts` -- routes; pass `req.ip` into create and join; 403 for `removed`
- `meta/src/lobbyForming.ts` -- `freeze` carries `botTiers` (in slot order)
- `meta/src/formMatch.ts` -- `FormRequest.botTiers`; `askOne` forwards it for private
- `server/src/linkHost.ts`, `server/src/rooms/roomOptions.ts`, `server/src/rooms/botTiers.ts`, `server/src/rooms/ArenaRoom.ts` -- sanitize, trusted-key list, list dealer, build the bots, `doorMinHumans`
- `client/src/net/lobbyApi.ts` -- `LobbyStateLike.bots`
- `client/src/site/pages.ts` -- served markup: the autofill row in place of the switch box; each berth's tier and × cells
- `client/src/site/lobby/view.ts` (+ a new `client/src/site/lobby/berths.ts` if view.ts passes about 500 LOC) -- paint, the menu, actions
- `client/src/site/lobby/page.ts` -- wire the new actions
- `client/src/site/copy.ts`, `client/src/site/playStyles.ts` -- words and styles
- `server/scripts/lobbySmoke.mjs` -- bot routes in place of `/lobby/botfill`

## Tasks & Acceptance

**Execution:**
- [x] `shared/src/{metaApi,link,index}.ts` -- the contract above; PV 126 -- the one contract both sides import
- [x] `meta/src/{lobby,lobbyPort,lobbyService,lobbyRoutes,lobbyForming,formMatch}.ts` + tests -- the policy, the actions, the kick and ban, the refusal, and `botTiers` on the host request -- the Meta API side
- [x] `server/src/{linkHost.ts,rooms/roomOptions.ts,rooms/botTiers.ts,rooms/ArenaRoom.ts}` + tests -- `botTiers` sanitized (trusted link only, tiers only, trimmed to the cap). For private: a list dealer; `buildBotFleet(botTiers.length)`; `doorMinHumans` is 1 when bots are listed; no-shows are not filled -- the game server builds the listed bots
- [x] `client/src/{net/lobbyApi.ts,site/pages.ts,site/lobby/view.ts,site/lobby/page.ts,site/copy.ts,site/playStyles.ts}` + `siteLobby.test.ts` -- the approved look (screens 1–4); the actions -- the page
- [x] `server/scripts/lobbySmoke.mjs` -- swap `/lobby/botfill` for `/lobby/bot/fill` and assert `bots` -- the smoke still covers a bot-filled lobby
- [x] records -- the `3.4-lobby.md` Decisions row + sections (bot berths, autofill, remove); the design-log row; a new epic-13 amendment (its number is picked at PR time); CHANGELOG; VERSION/package.json 0.20.36; one-line stamps in both trackers -- records

**Acceptance Criteria:**
- Given the host at 1366×768, when they autofill, add, open a tier menu, or remove, then no box on the page changes size or moves.
- Given a non-host member, when the host changes bots, then their berths show the bots and tiers as text, with no controls.
- Given a removed player, when they open the invite link again, then they land on the front page with "REMOVED FROM THE LOBBY" in the Play dialog's lobby tab.
- Given a formed lobby with bots, when the game server hosts it, then the match has exactly those bots with those tiers.

## Design Notes

A kicked captain's stream gets `removed` and the page goes straight to `deadInvite` with the refusal words (a `gone` + re-join route showed NO SUCH LOBBY for most captains). Bot ids are minted by the Meta API, e.g. `b<botSeq>`, and must not collide with captain public ids.

## Verification

**Commands:**
- `npm test -w shared`, `npm test -w meta`, `npm test -w server`, `npm test -w client` -- expected: all pass
- `npm run check:changed` -- expected: lint (complexity ≤ 10), types and tests pass

## Auto Run Result

Status: done. Cycle 278, 0.20.36, PV 126, epic-13 amendment 60.

**Built:** the lobby's Bot-fill switch is gone. The host fills every empty berth with Easy, Normal or Hard bots ("Autofill with bots"), adds one Normal bot with "+ Add bot" on an empty berth, changes a bot's tier from a small menu on its berth, and removes bots or players with ×. A removed player's page goes to the front page with REMOVED FROM THE LOBBY, and that browser cannot rejoin the lobby. Bots hold berths (16 = LOBBY FULL); one captain plus one bot can start. The game server builds exactly the listed bots at their tiers; a private lobby's no-shows are not filled. Look as approved (https://claude.ai/artifact/S1t2SyPiaKaAj93GiNrYk7).

**Files:** shared (`metaApi.ts` LobbyBot, bot/remove requests, `bots` in state, LOBBY_REFUSAL/LOBBY_EVENT `removed`, `browser`; `link.ts` botTiers; `index.ts` PV 126); meta (`lobby.ts` bots in the policy, `lobbyService.ts` actions + browser ban, `lobbyPort.ts`/`lobbyRedis.ts` removed mark, `lobbyStreams.ts` removed event, `lobbyRoutes.ts` routes, `lobbyForming.ts`/`formMatch.ts` botTiers); server (`linkHost.ts`, `rooms/roomOptions.ts`, `rooms/botTiers.ts` list dealer, `rooms/ArenaRoom.ts`); client (`site/lobby/berths.ts` new, `view.ts`, `page.ts`, `pages.ts`, `copy.ts`, `playStyles.ts`, `play/storage.ts` browser id, `play/flow.ts`, `net/lobbyApi.ts`); `server/scripts/lobbySmoke.mjs`; tests beside each; records (3.4-lobby.md, design log, amendment 60, trackers, 0.20.36).

**Review:** Blind Hunter + Edge Case Hunter (Fable) and Codex. 1 intent gap (Eric ruled: ban the browser), 12 patches applied, 4 rejected (Esc in the instant a menu drops at the start, client display of an impossible slot collision, a redundant read in remove, shared-NAT collateral — gone with the address ban).

**Verification:** `npm run check:changed` exit 0 — lint 0 errors; shared 1400, meta 483, server 2771, client 4654 tests. The Compose test stack was stopped by the system for low memory before it came up (not restarted); instead, Eric approved a Redis-only check: the real Meta API on a real Redis 7, 30/30 HTTP checks (add/tier/fill/full/remove bot/remove player, `removed` stream event, same-browser and held-ticket 403, a new browser joins, ready/seed/leave still write, the code dies when empty).

**Residual risks:** the game-server half of a lobby with bots (a real formed match) and the other smokes did not run on the stack this cycle; `lobbySmoke.mjs` was updated but not run. Words are drafts.
