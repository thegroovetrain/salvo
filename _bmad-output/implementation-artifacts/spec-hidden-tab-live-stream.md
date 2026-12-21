---
title: 'A hidden tab lets go of the live stream after 5 minutes'
type: 'feature'
created: '2026-12-20'
status: 'done'
baseline_revision: '845537be'
final_revision: 'a86fea53'
review_loop_iteration: 0
context: []
warnings: []
---

<intent-contract>

## Intent

**Problem:** A website tab holds its live stream (`GET /liveness/stream`) open for as long as the tab exists, hidden or not, and reconnects forever if it drops. A tab forgotten in the background holds a Meta API connection (and a place in "online") for days.

**Approach:** `startLivenessStream` watches page visibility. Once the tab has been hidden for 5 minutes it closes the stream and stops reconnecting. When the tab is visible again it reopens the stream at once. The queue and lobby streams are unchanged.

## Boundaries & Constraints

**Always:**
- Eric's ruling (2026-12-20, chat): "Close after a while hidden", the while = **5 minutes**; reopen as soon as the tab is visible again.
- The 5 minutes are a client transport clock in `LIVENESS_STREAM` (`client/src/net/liveness.ts`), beside the existing ones.
- A tab that OPENS hidden (a background tab) starts the 5-minute clock at once.
- Coming back before 5 minutes changes nothing: the open stream (or its reconnect loop) carries on untouched.
- When the stream is let go, `null` is published (the count reads "—", the same as a dropped stream); the reopen is a normal connect (no backoff wait).
- `stop()` still ends everything: no timer, no listener and no request survive it, parked or not.
- Visibility is read through an injectable seam (default: `document`); with no `document` the stream behaves as before.

**Block If:**
- Anything would need a server, wire or `PROTOCOL_VERSION` change.

**Never:**
- No per-address cap on streams (Eric: "No cap").
- Do not touch the queue or lobby streams (`client/src/net/metaStream.ts`): closing them would drop a waiting captain's place.
- No new on-screen copy or UI.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Brief hide | visible → hidden 4 min → visible | stream stays open; no new request | — |
| Long hide | hidden for 5 min | the stream's request is aborted, `null` published, no reconnect while hidden | — |
| Return | parked, then visible | one new request at once; pushes published again | a failed reopen uses the normal backoff |
| Opens hidden | tab hidden at start | connects; after 5 min parks | — |
| Hidden during backoff | stream down, sleeping before retry, 5 min hidden pass | parks; no further retries until visible | — |
| Stop while parked | `stop()` | nothing more published, no request ever, visibility listener removed | — |

</intent-contract>

## Code Map

- `client/src/net/liveness.ts` -- `startLivenessStream`, `streamOnce`, `LIVENESS_STREAM` clocks; the only change site.
- `client/src/site/live.ts` -- the one caller (`startLiveCount`); its header says it ignores visibility: fix that comment line.
- `meta/src/liveStreams.ts` -- server: a closed stream drops its presence id at once (no change needed).
- `client/src/__tests__/liveness.test.ts` -- `startLivenessStream` tests with fake timers and an SSE response helper.

## Tasks & Acceptance

**Execution:**
- [x] `client/src/net/liveness.ts` -- add `hiddenGrace: 5 * 60_000` to `LIVENESS_STREAM`; add a `PageVisibility` seam (`isHidden()`, `onChange(cb) → unsubscribe`) to `LivenessStreamOpts` (default reads `document`, none when there is no `document`); make the reconnect loop park after `hiddenGrace` hidden (aborting the open request or the backoff sleep) and resume at once on visible; update the module header -- Eric's ruling.
- [x] `client/src/site/live.ts` -- replace "pays no attention to tab visibility" with the new behavior in one line -- the comment became wrong.
- [x] `client/src/__tests__/liveness.test.ts` -- cover every row of the I/O matrix with an injected visibility seam and fake timers -- the matrix is the spec.
- [x] records -- `VERSION` + root `package.json` (+ lock) 0.20.38 → 0.20.39; epic-14 amendment 4 (cycle 281); one-line stamps in both trackers.

**Acceptance Criteria:**
- Given a site page hidden for 5 minutes, when the clock passes, then the Meta API sees the stream close (presence drops) and no request is made until the tab is visible.
- Given `npm run check:changed`, when run, then lint, type-check and tests pass with every function at complexity ≤ 10.

## Spec Change Log

## Review Triage Log

### 2026-12-20 — Review pass
- intent_gap: 0
- bad_spec: 0
- patch: 1: (high 0, medium 0, low 1)
- defer: 0
- reject: 5: (high 0, medium 0, low 5)
- addressed_findings:
  - `[low]` `[patch]` An overdue hide timer (a page waking from sleep) could park a tab already visible again: `park()` now re-checks visibility; regression test added (fails without the fix).

## Design Notes

The park is a per-"wanted period" `AbortController`: parking aborts it (which ends `streamOnce`'s request or the backoff `sleep`), resuming makes a fresh one and wakes a promise the loop awaits while parked. `stop()` aborts the outer `cancel`, which also aborts the current period and wakes the parked wait.

## Auto Run Result

- **Change:** a website tab hidden for 5 minutes closes its live stream (`/liveness/stream`) and reopens it at once when visible; the queue and lobby streams are untouched; no per-address cap (Eric).
- **Files:** `client/src/net/liveness.ts` (hidden-tab gate, `LIVENESS_STREAM.hiddenGrace`), `client/src/site/live.ts` (comment), `client/src/__tests__/liveness.test.ts` (7 tests), records (VERSION 0.20.39, epic-14 amendment 4, trackers).
- **Review:** Fable Blind Hunter + Edge Case Hunter, Codex `gpt-5.6-sol`: no confirmed defects; 1 patch applied; rejected: a frozen tab may never park, a covered window is not "hidden", a two-copy presence blip on reconnect (pre-existing), a bfcache restore without `visibilitychange`, and the "—"/red icon for one round trip on return (as specified: a parked stream publishes null, like any drop; both reviewers noted it; told to Eric).
- **Verification:** `npm run check:changed` passed (211 files, 4663 tests); after the patch, eslint + `tsc -p client` clean and liveness tests 45/45.
- **Residual risk:** a script ignores the client, so with no per-address cap the Meta API still accepts unlimited live streams from one address.

## Verification

**Commands:**
- `npm test -w client -- liveness` -- expected: all pass
- `npm run check:changed` -- expected: green
