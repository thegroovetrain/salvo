---
title: 'Bot difficulty tiers: Easy, Normal, Hard (limited attention)'
type: 'feature'
created: '2026-12-13'
status: 'done'
final_revision: '343f2d22'
baseline_revision: '97c3cf87'
review_loop_iteration: 0
context:
  - '{project-root}/design-artifacts/C-UX-Scenarios/02-rory-queues-ranked/2.2-play-dialog/2.2-play-dialog.md'
warnings: ['oversized']
---

<intent-contract>

## Intent

**Problem:** Vs AI bots are far too deadly: they take in the whole fogged picture every tick (every contact's heading, the best target, every mine) and land main-battery hits from 134–172 hm, where a player has to zoom far out and lose aim to even see both ships. Eric (2026-12-13) wants today's bots kept as the hardest tier and easier opponents added.

**Approach:** Three tiers, Eric's rulings verbatim: **Hard** = Perfect Attention (today's bot, unchanged). **Normal** = Limited Attention for GUNS ONLY. **Easy** = Limited Attention for EVERYTHING plus "just worse" (wider aim error, slower reaction). Limited Attention = one focused target; acquiring or switching focus costs a delay; main-battery aim starts wide on a new focus and tightens the longer it stays; so no instant salvo at the whistle. The player picks the tier for Vs AI in the Play dialog (layout A: a third "Difficulty" row, VISIBLE ONLY under Vs AI; under other kinds its space stays reserved and empty). Casual bot fill rolls each bot's tier from a weighted mix (mostly Normal). Private lobbies get Normal until the lobby session adds its own choice.

## Boundaries & Constraints

**Always:** Bot state with no tier behaves exactly as today (Hard), so the batch-sim harness and existing bot tests are untouched. Every new timing/mix value is a `[DRAFT]` dial in `CONFIG.bots` (Eric tunes by play). Determinism: no `Math.random`; no new draw on `mind.rng` or `fleetRng`; a new seeded stream for the casual mix. The bot still calls `observe()` exactly once per tick; attention filters what the brain ACTS on, never what perception delivers. New brain logic lives in a new `ai/attention.ts` (tactics.ts/utility.ts are over the size cap); no function over complexity 10. PROTOCOL_VERSION 124 → 125 (the join body gains `difficulty`). Supersedes the E1/E2 "NOT a difficulty ladder" ruling: amendment 59 records it and the CONFIG comment is corrected.

**Block If:** a ruled behavior cannot be built without inventing a new mechanic Eric has not ruled on (e.g. adding torpedo-dodging steering that does not exist today).

**Never:** No change to Hard bots, to profiles (temperament stays a separate axis), to private-lobby UI, or to any in-match HUD/copy. No difficulty shown in match. No tests that restate a dial value.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Vs AI pick | Dialog Vs AI + Easy, Let's go | `POST /queue/join {kind:'vsai', difficulty:'easy'}`; every bot in that match is Easy | — |
| Casual | Dialog Casual | Difficulty row hidden (space kept), not sent; bot fill rolls each bot from the mix | — |
| Old stored pick | localStorage pick without difficulty | Loads with Normal | fails closed as today |
| Bad body | `difficulty:'insane'` or on Casual | treated as absent → Vs AI gets Normal | no error |
| Requeue | "Again" after a Vs AI match | rejoins with the same difficulty | — |
| Lobby / dev host | no difficulty on the request | bots Normal | — |
| Hard bot | difficulty hard or absent | identical decisions to today | — |

</intent-contract>

## Code Map

- `shared/src/metaApi.ts` -- `QueueJoinRequest`, `QueueKind`; add `BOT_DIFFICULTIES`, `BotDifficulty`, `isBotDifficulty`, optional `difficulty`
- `shared/src/link.ts` -- `HostMatchRequest` (+ optional `botDifficulty`); LINK_VERSION unchanged (optional field)
- `shared/src/index.ts` -- PROTOCOL_VERSION + history line
- `shared/src/constants.ts` -- `bots` block: E1/E2 comment, new `tiers` + `casualMix` dials
- `meta/src/play.ts` (`captainFrom`), `queueRoutes.ts`, `queueService.ts` (`freeze`), `formMatch.ts` (`FormRequest`/`askOne`) -- carry a Vs AI captain's difficulty to the host request
- `server/src/linkHost.ts`, `server/src/rooms/roomOptions.ts`, `server/src/rooms/ArenaRoom.ts` (`buildBotFleet`, `fillNoShows`) -- sanitize, then pick each bot's tier
- `server/src/game/world.ts` (`addBot`), `ai/botDriver.ts` (`enroll`), `ai/types.ts` (`BotMind`) -- thread + store tier
- `server/src/game/ai/attention.ts` (new) -- focus, switch delay, settle factor, threat notice
- `ai/tactics.ts` (`deliberateNow`, `situationOf`), `ai/battery.ts` (`heldScatter`, `clearsHitBar`), `ai/doctrine.ts`, `ai/utility.ts` (`isActionable`), `ai/navigate.ts` (`avoidMines`), `ai/torpedoThreat.ts` (`torpedoInbound`), `ai/tacticKit.ts` (`scatterOffset` callers) -- hook points
- `client/src/site/play/{dialog,storage,flow}.ts`, `client/src/site/{copy,playStyles}.ts`, `client/src/net/queue.ts`, `client/src/play/mountContract.ts` -- the row, the pick, the body, requeue

## Tasks & Acceptance

**Execution:**
- [x] `shared/src/metaApi.ts`, `shared/src/link.ts`, `shared/src/index.ts` -- difficulty type + guard, optional join/host fields, PV 125 -- one contract both sides import
- [x] `shared/src/constants.ts` -- replace the E1/E2 paragraph with the tier ruling; add `bots.tiers.{normal,easy}` (`focusSwitchMs`, `settleMs`, `settleScatterMult`, `scatterMult`, `reactionMs`, `threatNoticeMs`, Easy only >0) and `bots.casualMix` weights, all `[DRAFT]` -- dials Eric tunes
- [x] `server/src/game/ai/attention.ts` (+ `types.ts`, `botDriver.ts`, `world.ts`) -- `BotMind.difficulty` (absent = hard) + focus seats reset per life; pure helpers: `focusGate` (pending key must hold `focusSwitchMs` before it becomes the focus; from empty at the whistle too), `aimFactor(age)` (settleScatterMult → 1 over `settleMs`) × tier `scatterMult`, `reactionMsOf`, `threatNoticed(firstSeen, now)` -- the attention model
- [x] `ai/tactics.ts`, `battery.ts`, `doctrine.ts`, `utility.ts`, `tacticKit.ts` -- target = gated focus; held unit scatter scaled by `aimFactor` at use; hit bar and band priced at the tier's base scatter (quantized, memo-safe) through a per-bot hit cfg on `BotSituation`; Easy's `aimScatterU` × `scatterMult`; reaction per tier -- guns attention (Normal + Easy)
- [x] `ai/navigate.ts`, `ai/torpedoThreat.ts` -- Easy only: a mine or torpedo counts only once it has been seen `threatNoticeMs` -- Easy's "everything"
- [x] `meta/src/play.ts`, `queueRoutes.ts`, `queueService.ts`, `formMatch.ts` -- keep a valid `difficulty` on a vsai captain; host request carries `botDifficulty` for soloVsAi only -- the wire
- [x] `server/src/linkHost.ts`, `rooms/roomOptions.ts`, `rooms/ArenaRoom.ts` -- sanitize (trusted link only); solo → that tier (default normal); standard bot fill → per-bot roll from `casualMix` on a new seeded stream; private → normal -- room picks per bot; `game/` never learns the door
- [x] `client/src/site/{copy,playStyles}.ts`, `site/play/{dialog,storage,flow}.ts`, `net/queue.ts`, `play/mountContract.ts` -- layout A row (`queue-modal-difficulty`, btn-choice ×3, hidden with space kept under Casual), pane height raised so every kind/tab stays one size; pick saved with back-compat; body sends `difficulty` for vsai; requeue keeps it
- [x] tests beside each touched module -- behaviors in the matrix + attention helpers (gate holds then switches, factor tightens monotonically, hard is identity, mix roll deterministic and always a valid tier)
- [x] `2.2-play-dialog.md` Decisions row + Difficulty section; `epic-13-context-amendments.md` amendment 59 (cycle 277); `VERSION`/`package.json` 0.20.35; both trackers one-line stamps -- records

**Acceptance Criteria:**
- Given a Normal bot with a visible target at the whistle, when the match goes live, then it does not fire before `focusSwitchMs` has passed.
- Given a Normal bot focused on A, when B becomes the better target, then it keeps A until B has stayed the pick for `focusSwitchMs`.
- Given a Normal or Easy bot on a newly acquired target, when it fires repeatedly, then its aim error shrinks toward the tier's base over `settleMs`.
- Given an Easy bot, when a mine first appears close ahead, then its helm ignores it until `threatNoticeMs` has passed.
- Given a Hard (or tierless) bot, when any scenario runs, then its decisions match today's code exactly.
- Given the dialog at 1366×768, when switching Casual ↔ Vs AI ↔ Private lobby, then the dialog box keeps one size.

## Spec Change Log

- 2026-12-13, Eric in chat mid-build: the Difficulty row is not visible under Casual (or future Ranked), only under Vs AI. Intent and matrix amended from "greyed, not pickable" to "hidden, space kept". KEEP: the row's space stays reserved so the dialog never resizes and Let's go never moves.

## Review Triage Log

### 2026-12-13 — Review pass
- intent_gap: 0
- bad_spec: 0
- patch: 8: (high 2, medium 3, low 3)
- defer: 2: (medium 1, low 1)
- reject: 10: (medium 2, low 8)
- addressed_findings:
  - `[high]` `[patch]` Normal's focus gate drove the helm and posture too (B1, E3, B12) — Normal now steers at the raw pick (`mind.targetKey`) and aims every shot at its focus (`gunKeyOf`/`gunTargetOf`); Easy's target is its focus.
  - `[high]` `[patch]` Two near-equal picks trading places every deliberation never matured into a focus (E1) — the switch clock now runs from the first deliberation the pick differed from the focus.
  - `[medium]` `[patch]` One empty deliberation threw a settled focus away (B3) — a null pick keeps a live focus.
  - `[medium]` `[patch]` A mine flickering out of an Easy bot's view restarted its notice clock (B4, E4) — mines are remembered first/last seen for `contactMemoryMs`.
  - `[medium]` `[patch]` A stray or null difficulty on a stored pick threw the whole stored list away (E7) — the tier is dropped, the pick kept (storage.ts, matchContext.ts).
  - `[low]` `[patch]` Easy's secondaries swept mines its helm had not noticed (E5) — the sweep filters by `mineNoticed`.
  - `[low]` `[patch]` A hit-chance cfg object per bot per situation (B10) — cached per dial set.
  - `[low]` `[patch]` "fish" for a torpedo and British "Behaviour" (B11) — fixed in torpedoThreat.ts and botAttention.test.ts.

## Design Notes

The hit bar keeps pricing the bot's *skill*, not its momentary error (Story 11.9's rule: "the bot knows its skill, not its own error"). So during settle the bar uses the tier's base scatter while the real wobble is wider, and early shots miss more. That is the intent, and it keeps `barRangeU`'s memo bounded (one entry per tier). Torpedo threat today only feeds the HUNKER cue; there is no torpedo-dodging steering, so Easy's torpedo blindness acts there and nowhere else (no new steering is invented).

## Verification

**Commands:**
- `npm test -w server`, `npm test -w meta`, `npm test -w client`, `npm test -w shared` -- expected: all pass
- `npm run check:changed` -- expected: lint (complexity ≤ 10) + types + tests pass

## Auto Run Result

Status: done. Cycle 277, 0.20.35, PV 125, epic-13 amendment 59.

**Built:** three bot tiers. Hard = today's bot (and every tierless bot, so the batch-sim harness still measures Hard). Normal = limited attention for its guns: every shot waits for a focus that a new pick must hold `focusSwitchMs` to win (no salvo on the whistle), and its main-battery aim settles from 3x to 1x over `settleMs`; its helm and posture follow the raw pick. Easy = limited attention for everything (target, mines, torpedo cue, mine sweep) plus wider aim and slower reaction. The Play dialog shows a Difficulty row (Easy, Normal, Hard) only under Vs AI, its space kept under Casual; the pick rides the join body through Meta to the game server; Casual fill rolls each bot from `casualMix` on its own seeded stream; private lobbies get Normal.

**Files:** shared (`metaApi.ts` tier type, `link.ts` host field, `index.ts` PV 125, `constants.ts` draft dials + E1/E2 superseded); server `game/ai/attention.ts` (new) + hooks in tactics/battery/doctrine/utility/tacticKit/equipment/navigate/torpedoThreat/types/botDriver, `world.ts` addBot, `rooms/botTiers.ts` (new), `rooms/ArenaRoom.ts`, `rooms/roomOptions.ts`, `linkHost.ts`; meta `play.ts`, `queueRoutes.ts`, `queueService.ts`, `formMatch.ts`; client `site/play/{dialog,storage,flow,queueClient}.ts`, `site/{copy,playStyles}.ts`, `net/queue.ts`, `play/mountContract.ts`, `game/matchContext.ts`; tests beside each; records (amendment 59, design spec 2.2, trackers, 0.20.35).

**Review:** 8 patches applied (2 high), 2 deferred (deferred-work.md), 10 rejected (incl. Normal's settled range equal to Hard's: Eric's draft dial).

**Verification:** `npm run check:changed` twice, exit 0 — lint 0 errors; shared 1400, meta 459, server 2756, client 4632 tests passed.

**Residual risks:** not played in a browser or run against the Compose stack this cycle (headless smokes now meet mixed-tier bots); all timing/mix values are `[DRAFT]`.
