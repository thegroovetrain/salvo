// THE ADMISSION GATE (epic-13 amendment 15 (a)–(b), Eric 2026-12-08): "a
// combination of a hard cap on the maximum number of concurrent rooms based on
// ideal conditions, and a dynamic tick time gate."
//
// The hard cap is HC_CAPACITY (serverSettings.ts, enforced in link.ts). This
// file is the other half: the gate a game server judges FOR ITSELF from its own
// tick time. It only ever decides whether a NEW match is taken — the matches
// already running are never touched.
//
// PURE: a state and a reading in, a state out. The reading is the whole
// server's tick (metrics.ts `serverLoad`); the link re-judges on its announce
// beat, off the tick (link.ts).

/**
 * The owner's two lines (epic-13 amendment 15 (b)): a game server stops taking
 * new matches when its tick p95 passes `closeAboveMs` and reopens when it falls
 * under `reopenBelowMs`. OPS ADMISSION LINES, not gameplay tunables: they are
 * not in `CONFIG`, no client reads them, and there is no env override.
 */
export const ADMISSION_GATE = {
  /** Tick p95, ms: above this the server closes to new matches. */
  closeAboveMs: 30,
  /** Tick p95, ms: below this a closed server reopens. */
  reopenBelowMs: 20,
} as const;

export type GateState = 'open' | 'closed';

/** What the gate reads: the whole server's tick p95 (ms) and how many tick
 *  periods it was measured over. No samples = an idle server. */
export interface GateReading {
  p95: number;
  samples: number;
}

/**
 * The gate's next state. Closes ABOVE the upper line, reopens BELOW the lower
 * line, and HOLDS between the two (and exactly on either): the gap is what
 * stops a server on the edge flapping open and shut every beat. An idle server
 * — nothing measured — is open.
 */
export function nextGate(state: GateState, reading: GateReading): GateState {
  if (reading.samples <= 0) return 'open';
  if (reading.p95 > ADMISSION_GATE.closeAboveMs) return 'closed';
  if (reading.p95 < ADMISSION_GATE.reopenBelowMs) return 'open';
  return state;
}
