// THE COLLAPSE REQUEUE CHAIN (Story 6.3, epic-6 amendments 15/18; Story 13.5,
// R11): the sibling of app/returnToPort.ts, and deliberately its near-twin:
// the same latch, the same best-effort leave race, and exactly ONE terminal
// action that always runs.
//
// It fires on the arena's `rq` signal and on nothing else. A queue-formed room
// whose cohort falls below its minimum during the countdown is SEALED
// (amendment 10) and can never refill, so it collapses, and the survivor was
// one captain short through nobody's fault. Eric's ruling: they are queued
// again with no press of their own.
//
// SINCE 13.5 THE QUEUE IS THE SITE'S. The game cannot join one, so the terminal
// action is a HAND-BACK: the game writes the queues it came from where the
// site's boot finds them and navigates to the remembered page (game/wayOut.ts,
// game/matchContext.ts). A private match hands nothing back and goes to the
// front page.
//
// TWO THINGS THIS IS NOT:
//   - NOT the normal match-end disconnect. That goes to the remembered page and
//     waits for input, which is the whole reason the server has to signal this
//     case explicitly rather than let the client guess from a socket close.
//   - NOT a way out of a finished match: no marble is drawn and no ad is asked
//     for. This is a lobby that never started.
//
// The chain, in order (each step's ordering is load-bearing):
//   1. LATCH: a second activation is a no-op. The signal arrives and THEN the
//      socket closes behind it, so two independent routes reach this door.
//   2. onStart: synchronous teardown (the loop stops, the input listeners go
//      and the game is marked as returning, so the leave that follows cannot be
//      re-read as a dropped connection).
//   3. leaveRoom() raced against `leaveTimeoutMs`: `room.leave()` need not ever
//      settle when the server is already disposing the room.
//   4. handBack(): unconditional, in a finally.

/** The side-effects the chain drives, injected so tests can observe them. */
export interface RequeueDeps {
  /** Colyseus `room.leave()` — may reject, or never settle at all. */
  leaveRoom: () => Promise<unknown>;
  /**
   * Hand the requeue to the site and navigate to the remembered page. Runs
   * exactly once, whatever `leaveRoom` does.
   */
  handBack: () => void;
  /** Synchronous teardown, run once on the first activation. */
  onStart?: () => void;
  /** ms — the leave() race window. Defaults to REQUEUE_LEAVE_TIMEOUT_MS. */
  leaveTimeoutMs?: number;
}

/**
 * ms — how long the chain waits on `room.leave()` before handing back anyway.
 * The same value (and the same reasoning) as the return-to-port chain's race:
 * long enough for a healthy socket's leave handshake, short enough that a dead
 * one is indistinguishable from an instant return.
 */
export const REQUEUE_LEAVE_TIMEOUT_MS = 1000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Run `call` and resolve however it ends — sync throw, rejection, or value. */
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

/**
 * Build the auto-requeue action over its dependencies. The returned function is
 * idempotent (latched) and never throws; calling it any number of times always
 * ends in exactly one `handBack()`.
 */
export function makeRequeue(deps: RequeueDeps): () => void {
  const leaveMs = deps.leaveTimeoutMs ?? REQUEUE_LEAVE_TIMEOUT_MS;
  let requeuing = false;
  return () => {
    if (requeuing) return; // the socket close behind the signal must not re-enter
    requeuing = true;
    // The latch is already set, so a synchronous throw here would escape with no
    // chain behind it and strand the player on a frozen start line — swallow it
    // and keep the "always exactly one handBack" contract.
    try {
      deps.onStart?.();
    } catch {
      /* teardown is best-effort; getting back to port is the real guarantee */
    }
    void Promise.race([settle(() => deps.leaveRoom()), delay(leaveMs)]).finally(() =>
      deps.handBack(),
    );
  };
}
