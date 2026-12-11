// THE WAY OUT OF A MATCH (Story 13.5, R8-R10), a pure factory over its
// side-effects so the whole chain is unit-testable with fake timers. RETURN TO
// PORT and ABANDON MATCH both run it.
//
// The chain, in order (each step's ordering is load-bearing):
//   1. LATCH: a second activation (double click, or a key after the click) is
//      a no-op; the first chain still runs to its one navigation.
//   2. THE MARBLE: one is drawn (app/marbleBag.ts). A throw reads as white.
//   3. onStart(marble): synchronous teardown hygiene (game/wayOut.ts marks the
//      game as returning, reports the funnel, clears the resume token, frees
//      the session lock and takes the results ad down).
//   4. leaveRoom() raced against `leaveTimeoutMs`. `room.leave()` never settles
//      when the socket is already gone (the server disposes the room
//      resultsSeconds after the finish), so the race is what guarantees the
//      chain reaches its navigation; a rejection is swallowed the same way.
//   5. BLACK ONLY, alongside the leave: adBreak(), the bounded wait of
//      app/adBreakWait.ts. White skips it.
//   6. navigate(): unconditional, exactly once, when 4 and 5 are both done.
//
// THE AD NEVER HOLDS THE CAPTAIN WITHOUT A BOUND (Eric 2026-08-20, restated
// by R8): an ad that has not started within a second is skipped, and one that
// did start is capped by the portal seam. A white marble never asks at all.

import type { Marble } from './marbleBag.js';

/** The side-effects the chain drives, injected so tests can observe them. */
export interface ReturnToPortDeps {
  /** Draw this exit's marble. A throw is treated as white. */
  drawMarble: () => Marble;
  /** The bounded ad-break wait, run for a black marble only. */
  adBreak: () => Promise<void>;
  /** Colyseus `room.leave()`: may reject, or never settle at all. */
  leaveRoom: () => Promise<unknown>;
  /** Go to the remembered page: a full navigation, which is the teardown. */
  navigate: () => void;
  /** Synchronous teardown hygiene, run once on the first activation. */
  onStart?: (marble: Marble) => void;
  /** ms: the leave() race window. Defaults to LEAVE_TIMEOUT_MS. */
  leaveTimeoutMs?: number;
}

/**
 * ms: how long the chain waits on `room.leave()` before going on anyway.
 * Long enough for a healthy socket's leave handshake, short enough that a dead
 * one is indistinguishable from an instant return.
 */
export const LEAVE_TIMEOUT_MS = 1000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Run `call` and resolve however it ends: sync throw, rejection, or value. */
function settle(call: () => Promise<unknown>): Promise<void> {
  try {
    return Promise.resolve(call()).then(
      () => undefined,
      () => undefined,
    );
  } catch {
    return Promise.resolve();
  }
}

function drawSafely(draw: () => Marble): Marble {
  try {
    return draw() === 'black' ? 'black' : 'white';
  } catch {
    return 'white';
  }
}

/**
 * Build the way-out action over its dependencies. The returned function is
 * idempotent (latched) and never throws; calling it always ends in exactly
 * one `navigate()`.
 */
export function makeReturnToPort(deps: ReturnToPortDeps): () => void {
  const leaveMs = deps.leaveTimeoutMs ?? LEAVE_TIMEOUT_MS;
  let returning = false;
  return () => {
    if (returning) return; // second activation: the first chain owns the navigation
    returning = true;
    const marble = drawSafely(deps.drawMarble);
    // The latch is already set, so a synchronous throw here would escape with
    // no chain behind it and strand the captain: swallow it and keep the
    // "always exactly one navigation" contract.
    try {
      deps.onStart?.(marble);
    } catch {
      /* teardown hygiene is best-effort; the navigation is the real teardown */
    }
    const left = Promise.race([settle(() => deps.leaveRoom()), delay(leaveMs)]);
    const shown = marble === 'black' ? settle(() => deps.adBreak()) : Promise.resolve();
    void Promise.all([left, shown]).finally(() => deps.navigate());
  };
}
