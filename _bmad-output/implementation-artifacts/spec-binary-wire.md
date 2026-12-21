---
title: 'Binary game messages at less than half the bytes'
type: 'refactor'
created: '2026-12-19'
status: 'done'
final_revision: '3f8da81be8d239550ff9c3eb7ddcc2138b000606'
baseline_revision: 'c62b8636'
review_loop_iteration: 0
context: ['{project-root}/_bmad-output/project-context.md']
warnings: ['oversized']
---

<intent-contract>

## Intent

**Problem:** Every game frame and every input travels as a MessagePack object: field names are sent as text in every message, 20 times a second, and unchanged data (cards, mines, zones, timers) is sent again each tick. Measured on three bot matches (seeds 7, 21, 33): a fogged frame is about 1,025 bytes, a spectator frame 4,300 to 5,250, an input 132, the welcome 8,549. Eric: *"it should ideally be just a basic binary message that can be parsed quickly without needing to parse text encoding … Whatever changes you make must be idempotent … double my network efficiency if possible, with bonus points for going above and beyond."*

**Approach:** One hand-written binary codec in `shared/` for the frame and the input, sent as raw bytes. Parts of a frame that have not changed for that client are left out. The welcome loses its unread `config` copy.

## Boundaries & Constraints

**Always:**
- **Lossless.** The frame the client code receives is deep-equal to the frame `buildFrame` made: same numbers to the last bit (`Object.is`), same strings, same array order, same optional keys present or absent. Same for the input the server receives.
- **Idempotent.** A left-out part means "unchanged"; a present part carries final values, never an amount to add. Decoding the same message twice in a row gives the same frame and leaves the decoder in the same state. Encoding a decoded keyframe gives the same bytes.
- The codec runs AFTER `buildFrame`: `frames.ts` / `perception.ts` stay the only source of what a client may know, and the encoder reads nothing but the frame it is given and what it already sent to that client. Per-client numbering must not reveal anything (no shared or global index on the wire).
- `sanitizeInput` stays the trust boundary: the input decoder never throws, reads no more than the bytes it is given, and returns null on anything malformed; a null still counts against the rate cap.
- A new client, a reconnect, or a skipped tick gets a keyframe (everything, held state cleared).
- A new field or event kind added to the wire types and forgotten in the codec is a COMPILE error, not a silent loss.
- `PROTOCOL_VERSION` 127, with its log entry. ESLint complexity ≤ 10. `shared/` stays pure, with no Node-only API.

**Block If:** 50% cannot be reached without rounding or a lower send rate.

**Never:** Change the 20 Hz rate, round any value, change a tunable or any behaviour, use transport compression, or add a dependency. No test may pin a byte count.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Any recorded frame | Encode, decode in sequence | Deep-equal to the original | No error expected |
| Same frame message decoded twice | Decoder already holds it | Same result, same held state | No error expected |
| Unchanged cards, mines, zones | Next tick | Not on the wire; present in the decoded frame | No error expected |
| Reconnect or skipped tick | Encoder reset | Next message is a keyframe that clears the old state | No error expected |
| Fogged → spectator and back | `you` gone, `spec` set | Decodes exactly, no stale `you` | No error expected |
| `drops` absent vs `[]` | Sent-on-change rule (epic-12 amendment 10) | The difference survives | No error expected |
| −0, whole numbers, huge counters | Any numeric field | Exact | No error expected |
| Truncated, oversized, random input bytes | Server | Dropped, counted by the rate cap | null, no throw |
| Truncated frame, or a first message that is no keyframe | Client | No frame applied | Throws a plain error |
| Encoder throws mid-frame | Half-updated state | Next message is a keyframe | State reset, error rethrown |

</intent-contract>

## Code Map

- `shared/src/types.ts` -- `FrameMsg`, `OwnShip`, `Contact`, `GameEvent`, the zone/mine/crate rows, `InputMsg`, `WelcomeMsg`
- `shared/src/wire/` -- NEW: byte writer/reader, frame encoder/decoder, input codec; exported from the barrel
- `server/src/game/frames.ts` -- `buildFrame`, `DropSendLedger` (the existing sent-on-change rule for crates, kept)
- `server/src/rooms/ArenaRoom.ts` -- `afterStep` sends frames; `onInputMessage`; `onReconnect`, `dropSends.reset/forget`; `buildWelcome`
- `client/src/net/connection.ts` -- `outfitArena` frame handler; `client/src/game/session.ts` -- input send
- `server/scripts/*.mjs`, `scripts/stackSmoke.mjs` -- smokes that read frames or send inputs
- `server/scripts/batchsim/wireSize.ts` -- the size probe (draft in place)
- Colyseus 0.18: `client.sendBytes` / `room.sendBytes`, server `onMessageBytes`; the SDK hands bytes to the ordinary `onMessage` as a subarray

## Tasks & Acceptance

**Execution:**
- [x] `shared/src/wire/*`, `shared/src/index.ts` -- codec, exports, PV 127 and its log entry
- [x] `shared/src/__tests__/wire*.test.ts` -- property tests for every matrix row
- [x] `server/scripts/batchsim/wireSize.ts`, `server/scripts/wireSize.mjs` -- probe: old size, new size, encode and decode time, exactness of every frame
- [x] `server/src/game/frameWire.ts`, `server/src/rooms/ArenaRoom.ts` -- per-client encoder and crate memo reset together; bytes out, bytes in; `config` off the welcome
- [x] `client/src/net/connection.ts`, `client/src/game/session.ts` -- decode frames, encode inputs; a fresh decoder per room, kept across the SDK's own reconnect
- [x] smokes -- speak the new wire
- [x] records -- epic-14 amendment 3, both trackers, `VERSION` and `package.json` 0.20.38

**Acceptance Criteria:**
- Given the three recorded matches, when every frame is encoded and decoded in order per client, then each decoded frame deep-equals the original and the mean fogged, spectator and input sizes are each at most 50% of the MessagePack size.
- Given the same frames, when encode plus decode time is compared with MessagePack on one machine, then the server's encode is not slower.
- Given a live room, when a client joins, plays, drops and resumes, then it receives a keyframe first each time and no decode error.
- Given `npm run check`, when it runs, then it passes.

## Design Notes

Frame layout, every section's presence in one leading flag field:

- `tick` and `ackSeq` as varints; `t` only when it is not `tick × CONFIG.tick.simDtMs`.
- **Own ship:** a change mask against the last `you` sent; changed values written whole. Turret, ammo, launcher and rack entries are compared leaf by leaf. `x`, `y`, `heading`, `sweep` are raw 64-bit floats. `xp` may be written as a whole number over `CONFIG.xp.levelMs` only when dividing gives back the exact same value.
- **Contacts:** each frame lists the contacts; each has a change mask against the last row sent for that id.
- **Lists that rarely change** (mines, the three zone kinds, clouds, crates): removed ids plus added or changed rows; the full list when that would not give the same order.
- **Events:** kind byte, fixed fields, flags for optionals; event `t` only when it differs from the frame's.
- **Ids:** `s123` style ids are a prefix code and a number; every other string goes once with an explicit per-client index (`index = text`), then by index. Reset by a keyframe.
- **Numbers that may be whole or fractional:** one tag bit; whole → varint, else 64-bit float (32-bit only when exact).

## Verification

**Commands:**
- `npm run check` -- expected: exit 0
- `HC_DEV_OPTIONS=1 node server/scripts/wireSize.mjs --seed 7` -- expected: zero mismatches, sizes ≤ 50%
- `npm run stack:test`, `npm run stack:smokes`, `npm run stack:test:down` -- expected: pass

## Review Triage Log

### 2026-12-20 — Review pass (two Fable reviewers, one Codex)
- intent_gap: 0
- bad_spec: 0
- patch: 3: (high 0, medium 2, low 1)
- defer: 0
- reject: 2: (high 0, medium 0, low 2)
- addressed_findings:
  - `[medium]` `[patch]` A throw while rows were matched to slots left a scratch map filled, so the recovery keyframe could be unreadable. Cleared on reset; the new test fails without it. No live frame could trigger it.
  - `[medium]` `[patch]` A client that failed to decode froze on a live socket. It now closes the socket so the normal reconnect brings a keyframe.
  - `[low]` `[patch]` `matchSmoke.mjs` and `fogSmoke.mjs` used the codec without importing it; found by the live run.

Rejected: log-and-continue on one client's encoder throw (a `buildFrame` throw is a tick error today, and this keeps it so); a run-time check for fields missing from the schema (the compiler already refuses them).

## Auto Run Result

Status: done

- **Change:** frames and inputs are binary and leave out what the client already holds; the welcome no longer carries the unread config. Version 0.20.38, PV 127.
- **Sizes** (mean bytes, seed 7 / seed 21): fogged 1,340 → 140 / 1,015 → 150; spectator 8,063 → 349 / 4,328 → 289; input 123 → 37 / 126 → 40; welcome 8,549 → 79. 87,072 frames decoded bit-exact.
- **Time** (µs, seed 7): fogged encode 21.8 → 15.7, decode 33.8 → 19.6.
- **Verified live** on the Compose test stack: every stack smoke, the fog, prediction and netcode smokes, and a real Chromium match (`playCheck.mjs`).
- **Files:** `shared/src/wire/*` (codec), `server/src/game/frameWire.ts` (per-client state), `ArenaRoom.ts`, `client/src/net/{connection,inputSend}.ts`, the smokes, `server/scripts/wireSize.mjs` (probe).
- **Residual risk:** `inputSend.ts` reaches into the SDK's offline queue; re-check it on an SDK bump.
