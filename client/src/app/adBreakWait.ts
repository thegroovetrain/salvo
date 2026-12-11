// THE AD BREAK WAIT (Story 13.5, R8): how long a black marble may hold the
// captain between a match and the remembered page.
//
// Two bounds, and no path without one:
//   1. THE START. The break is requested, and if the ad has not STARTED
//      (`beforeAd`) within `startWaitMs` the wait is over: the ad is blocked,
//      not ready or unfilled. This is the case Eric measured on production
//      (2026-08-20): a page with no H5 placement API fires no callback at all,
//      and the button sat dead for the whole cap.
//   2. THE END. An ad that did start is waited for until the request settles
//      (`adBreakDone`), which the portal seam caps on its own
//      (portal/safeAdapter.ts).
//
// The wait never rejects and never throws.

/** Whether the requested break's ad has started, fed by the ad layer's
 *  `beforeAd` hook. One per page; `reset()` before each request. */
export interface BreakSignal {
  mark(): void;
  reset(): void;
  started(): boolean;
}

export function createBreakSignal(): BreakSignal {
  let on = false;
  return {
    mark: () => {
      on = true;
    },
    reset: () => {
      on = false;
    },
    started: () => on,
  };
}

export interface AdBreakWaitDeps {
  /** The portal seam's `requestAdBreak()`: settles when the break is done. */
  request: () => Promise<void>;
  /** Has the ad started? Read once, `startWaitMs` after the request. */
  started: () => boolean;
  /** ms: how long the ad has to start. */
  startWaitMs: number;
}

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

function startedSafely(started: () => boolean): boolean {
  try {
    return started();
  } catch {
    return false;
  }
}

/** Request the break and resolve when the captain may go on. */
export function waitForAdBreak(deps: AdBreakWaitDeps): Promise<void> {
  const done = settle(deps.request);
  const startCheck = delay(deps.startWaitMs).then(() => (startedSafely(deps.started) ? done : undefined));
  return Promise.race([done, startCheck]);
}
