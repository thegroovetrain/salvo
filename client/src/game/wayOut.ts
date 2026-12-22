// EVERY WAY OUT OF THE LIVE MATCH (Story 13.5, R8-R11), moved out of main.ts:
// RETURN TO PORT / ABANDON MATCH (the marble, the ad break, the remembered
// page), the collapse requeue (handed back to the site), and a connection that
// ended on its own. Each one ends in ONE full navigation, which is the
// teardown of the Pixi scene, the loop, the listeners and the net state.

import { analytics } from '../analytics/index.js';
import { destroyResultsAd } from '../ads/resultsAd.js';
import { createBreakSignal, waitForAdBreak } from '../app/adBreakWait.js';
import { drawMarble } from '../app/marbleBag.js';
import { makeRequeue } from '../app/requeue.js';
import { makeReturnToPort } from '../app/returnToPort.js';
import { releaseSessionLock } from '../app/sessionLock.js';
import { CLIENT_CONFIG } from '../config.js';
import { clearResumeToken } from '../net/resumeToken.js';
import { hideResults } from '../ui/results.js';
import { hideBanner, showBanner } from '../util/banner.js';
import { collapseHandBack, matchContext, saveLastReturnTo, wayOutDestination, writeRequeue } from './matchContext.js';
import type { Game } from './gameTypes.js';
import { haltShipAudio } from './matchAudio.js';
import { hideWaitingLine } from './waitingLine.js';
import { cancelZoomFogRebake } from './zoom.js';

/** How long the DISCONNECTED banner shows before the page leaves the match. */
const DISCONNECT_MENU_DELAY_MS = 3000;

/** Has the requested break's ad started? Marked by the ad layer's `beforeAd`
 *  hook, which game/mount.ts wires when it builds the portal adapter. */
export const breakSignal = createBreakSignal();

/** Leave the game page for the remembered page (the front page after a private
 *  match). A full navigation that REPLACES the `/play/<id>` entry; the
 *  destination is also kept as the tab's last way out, so a dead `/play/<id>`
 *  reached later (Back into the Back guard's entry) lands there too (main.ts). */
function leaveToPage(): void {
  const dest = wayOutDestination(matchContext);
  saveLastReturnTo(dest);
  location.replace(dest);
}

/**
 * Report the player's own exit from play, at most once per match (Eric ruling
 * R5), and ONLY if this page load reported the start. Both real exits route
 * here: the results/elimination modal, and a deliberate leave that never opens
 * one. The two navigations that leave with no player action never call it.
 */
export function sendMatchEndOnce(g: Game): void {
  if (!matchContext.funnelStartSent || g.analyticsEndSent) return;
  g.analyticsEndSent = true;
  analytics.matchEnd();
}

/** The bounded ad-break wait for a black marble (app/adBreakWait.ts). */
function adBreak(g: Game | null): Promise<void> {
  if (!g) return Promise.resolve();
  breakSignal.reset();
  return waitForAdBreak({
    request: () => g.portal.requestAdBreak(),
    started: breakSignal.started,
    startWaitMs: CLIENT_CONFIG.ads.breakStartWaitMs,
  });
}

/**
 * The Game's way-out action (app/returnToPort.ts owns the chain and the
 * latch): the marble → leave() raced against a timeout, and for a black marble
 * the bounded ad break → the remembered page. Late-bound over gRef exactly
 * like onSpendClick: the deps are read at activation time, never captured at
 * construction.
 *
 * THE DRAW IS AT THE BUTTON (13.5 AC: "Return to Port or Abandon match draws
 * one marble"): drawn here, never when the score screen opens, so a captain
 * who closes the tab on the results spends no marble. One chain per Game, and
 * the chain is latched, so it is one marble per match — any kind, a resumed
 * match included. The collapse requeue never draws.
 */
export function makeGameReturnToPort(getG: () => Game | null): () => void {
  return makeReturnToPort({
    drawMarble: () => (getG() ? drawMarble() : 'white'),
    adBreak: () => adBreak(getG()),
    leaveRoom: () => getG()?.room.leave() ?? Promise.resolve(),
    navigate: leaveToPage,
    onStart: (marble) => {
      const g = getG();
      if (!g) return;
      // FUNNEL: requeue (Eric ruling R6's fifth moment). It fires HERE, before
      // the chain's navigation, and by beacon transport — an ordinary request
      // would be killed by it. The two exits that leave with NO player action
      // (the passive room disposal and the disconnect timeout, both at
      // `handleRoomLeave`) never enter this chain, so they are excluded
      // structurally rather than by a check that could rot. ABANDON MATCH does
      // arrive here, deliberately: it is a player choosing to leave.
      // ABANDON MATCH reaches here without ever opening a results modal, so the
      // end is reported here too — latched, so the ordinary results path that
      // already reported it does not double-fire. `requeue` carries this
      // exit's marble as `break` (R9).
      sendMatchEndOnce(g);
      analytics.requeue(marble);
      g.returning = true; // handleRoomLeave: the navigation is already on its way
      // A DELIBERATE LEAVE IS NEVER UNDONE BY A LATER REFRESH (Story 6.7). The
      // ad break can keep this page up for a while, and a reload of
      // `/play/<id>` means RESUME — so the stored token has to go with the
      // decision that made it meaningless. RETURN TO PORT and ABANDON MATCH
      // both arrive here, which is exactly the pair amendment 19 names as the
      // only sanctioned ways out.
      clearResumeToken();
      // THE SINGLE-SESSION LOCK is released HERE rather than left to the
      // navigation: the ad break can legitimately run for tens of seconds, and
      // the port is free the moment this session ends.
      releaseSessionLock();
      // THE DISPLAY UNIT'S TEARDOWN, and it has to be here rather than at the
      // button: this latched hook is the ONE point RETURN TO PORT, results-phase
      // Enter and ABANDON MATCH all pass through, and it runs BEFORE the ad
      // break, so an interstitial never plays over a live display column.
      destroyResultsAd();
      cancelZoomFogRebake(g); // no trailing re-bake against a torn-down stage
      // The page stays up under a black marble's ad, so nothing drawn at a
      // TRUE world position may linger on it: the smoke, the flames that ride
      // the same pulses (cycle 162), the foghorn chevrons (Story 4.5) and the
      // wake ribbons (Story 4.12).
      g.smoke.clear();
      g.fire.clear();
      g.foghorn.clear();
      g.effects.clearWake();
    },
  });
}

/**
 * RETURN TO PORT: reached from the results button AND from results-phase
 * Enter/ESC (UX-DR27) — one path.
 */
export function returnToPort(g: Game): void {
  if (g.returning) return; // handleRoomLeave latched first — its navigation is underway
  g.returnToPort();
}

/**
 * The arena's cohort-collapse signal reached us (Story 6.3): hand the requeue
 * back to the site, with no press from the captain.
 *
 * The `returning` guard is the outer half of the double-exit defence — if the
 * player has already left (abandon, return-to-port, a drop that gave up) that
 * exit owns the teardown and this one must not start a second. The inner half
 * is the chain's own latch, which covers the ordinary case: the signal, then
 * the socket close a beat behind it.
 */
export function requeueAfterCollapse(g: Game): void {
  if (g.returning) return;
  g.requeue();
}

/** The hand-back itself. The mount calls it alone for a match that collapsed
 *  before its game was built: there is no session to tear down then, and it has
 *  already let go of the room. */
export function handBackCollapse(): void {
  writeRequeue(collapseHandBack(matchContext));
  leaveToPage();
}

/**
 * THE COLLAPSE REQUEUE (Story 6.3, epic-6 amendment 18; Story 13.5, R11): the
 * arena told us this lobby is gone and can never refill.
 *
 * Same late-binding shape as `makeGameReturnToPort` and the same latch, but a
 * different terminal action: the queues this match came from are written for
 * the site's boot (a private match writes none), and the page goes to the
 * remembered page. No marble, no ad. `onStart` is the synchronous teardown of
 * the session, run while the leave that follows could still be re-read as a
 * dropped connection.
 */
export function makeGameRequeue(getG: () => Game | null): () => void {
  return makeRequeue({
    leaveRoom: () => getG()?.room.leave() ?? Promise.resolve(),
    handBack: handBackCollapse,
    onStart: () => {
      const g = getG();
      if (!g) return;
      g.returning = true; // handleRoomLeave: this exit is already owned
      clearResumeToken(); // the lobby is gone — nothing here to resume into
      releaseSessionLock(); // the site's next seat must not find the port held
      endSession(g);
    },
  });
}

/**
 * Detach everything the live session attached OUTSIDE the Pixi app, and drop
 * the DOM chrome a match owns, ahead of the collapse hand-back's navigation.
 * The input chokepoints and the loop go FIRST — a sim tick or a keypress
 * landing after `room.leave()` would send into a socket that is gone.
 */
function endSession(g: Game): void {
  cancelZoomFogRebake(g);
  g.keyboard.detach();
  g.mouse.detach();
  for (const dispose of g.disposers) {
    try {
      dispose();
    } catch (err) {
      console.warn('[app] session teardown step failed', err);
    }
  }
  g.disposers.length = 0;
  hideWaitingLine(); // a match that ended before its first frame
  hideResults(); // an elimination modal must not survive the teardown
  destroyResultsAd(); // ...nor the ad column beside it
  hideBanner();
  g.offerGroup.hide();
  g.flyout.hide();
  g.settingsOverlay.close();
}

/** The room connection ended (server disposal, network death, or own leave). */
export function handleRoomLeave(g: Game): void {
  if (g.returning) return; // we initiated it; the exit is already on its way
  hideWaitingLine(); // a match that ended before its first frame
  haltShipAudio(g); // Story 10.13 review P1: no more frames are coming — nothing may drone on
  g.returning = true;
  g.reconnecting = false; // the reconnect window closed (retries exhausted / fast-fail)
  // THE RESUME-RETRY LOOP GUARD (Story 6.7). Getting to this function at all
  // means the socket is gone by a route that cannot be resumed: the SDK
  // exhausted its retries past the 60s grace, the seat was fast-failed, or the
  // server disposed the room. There is nothing left for the token to address,
  // so it goes — and the page then LEAVES for the remembered page rather than
  // reloading: a reload of `/play/<id>` with no token only bounces off the
  // front page (Story 13.5, R3). A genuine reload mid-match does not pass
  // through here (unchanged since Story 6.7: a dropped socket goes to the SDK's
  // reconnect first, and the document is discarded with it), so its token is
  // still in storage and the reload resumes.
  clearResumeToken();
  releaseSessionLock(); // the session is over — free the port before the delayed navigation
  cancelZoomFogRebake(g); // same teardown hygiene as returnToPort
  if (g.state.matchOver) {
    // Expected: the server disconnects resultsSeconds after the finish.
    leaveToPage();
    return;
  }
  showBanner('DISCONNECTED', { error: true });
  setTimeout(leaveToPage, DISCONNECT_MENU_DELAY_MS);
}
