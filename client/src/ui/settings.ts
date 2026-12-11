// THE GAME'S SURFACE RULES for the settings window (Story 2.3; since Story
// 13.6 the window itself is `settings/window/`, one component shared with the
// site's gear). What stays here is game-side only: the uniform ESC law, the
// no-stacking rule, the wheel-scroll rule and where Abandon match belongs.
// All pure.

/** Which surfaces are currently up, topmost-first in the ratified order.
 *  (Story 10.10 retired the Tab refit modal — the offer group is never a
 *  surface ESC closes.) */
export interface OpenSurfaces {
  /** The elimination / game-end results modal. */
  results: boolean;
  /** This overlay. */
  settings: boolean;
}

/** What ESC does, given the open surfaces. */
export type EscapeAction =
  | 'closeResults'
  | 'closeSettings'
  | 'openSettings'
  | 'reopenResults';

/**
 * Pure: THE uniform ESC law (amendment 23). ESC closes the TOPMOST open surface
 * — results modal, then this overlay — and only opens/toggles
 * settings when nothing is open at all. Consequences of note, all encoded here:
 *   • settings NEVER opens over another surface (no stacking, ever);
 *   • ESC never returns to port — closing the results modal equals pressing
 *     SPECTATE, and leaving is RETURN TO PORT or ABANDON MATCH;
 *   • from spectate (nothing open) ESC REOPENS THE SCORE SCREEN — see below.
 *
 * ERIC RULING 2026-08-19: *"when you have been eliminated and see the score
 * screen, if I click spectate, I would like the score screen to open back up,
 * rather than the regular menu."* SPECTATE only ever HID the score screen (its
 * handler was a literal no-op), and nothing in the client could bring it back —
 * ESC from spectate opened SETTINGS, which is the "regular menu" he means, the
 * home gear being pre-join only. ESC is now a TOGGLE while spectating: score
 * screen ⇄ the water.
 *
 * THE CONSEQUENCE, TAKEN DELIBERATELY: settings is no longer reachable while
 * spectating, because ESC was its only in-match opener. That does NOT trap
 * anyone — the score screen's own RETURN TO PORT is a better-signposted exit
 * than settings' ABANDON MATCH ever was, and it is the button the player just
 * came from. What is genuinely lost is mid-spectate access to volume/motion
 * settings; if that matters it wants its own key, not this one back.
 */
export function escapeAction(open: OpenSurfaces, spectating = false): EscapeAction {
  if (open.results) return 'closeResults';
  if (open.settings) return 'closeSettings';
  return spectating ? 'reopenResults' : 'openSettings';
}

/**
 * Pure: may a surface OPEN right now? Nothing stacks — settings cannot open
 * over the results screen (the I/O matrix's "Never stack" row).
 */
export function canOpenSurface(surface: keyof OpenSurfaces, open: OpenSurfaces): boolean {
  return !Object.entries(open).some(([k, v]) => v && k !== surface);
}

/**
 * Pure: does a WHEEL tick belong to an open SCROLLABLE surface rather than to
 * the camera? The results modal and the settings overlay are both scrollable
 * DOM panels; while either is up, a wheel is the player scrolling that panel,
 * never a zoom (Eric 2026-10-01, cycle 162: *"if the ESC menu is open in-game,
 * the scroll wheel does NOT zoom in/out … the intent of the user when that is
 * open is to scroll that menu"*; the results half is the cycle-100 review
 * finding this generalizes). The one `window` wheel listener
 * (main.ts bindWheelZoom) consults this before touching either zoom path.
 */
export function wheelScrollsSurface(open: OpenSurfaces): boolean {
  return open.results || open.settings;
}

/**
 * Pure: may ABANDON MATCH be offered right now? Amendment 19 renders it "only
 * while in a live match", which rules out one state: `finished` / matchOver —
 * the match is over and the results modal's RETURN TO PORT is the one way home;
 * a second, `danger`-styled leave button next to it just invites a mis-click
 * into an identical outcome.
 *
 * `waiting`, `gathering`, and `countdown` DO keep it, deliberately: the
 * weapons-safe ready room is where a solo captain can sit indefinitely (the
 * countdown needs two humans, and the gathering join window is still pre-match),
 * and the spec's leaving law is "the modal's RETURN TO PORT or
 * settings' ABANDON MATCH — never ESC, never a page refresh". Hiding it there
 * would leave a ready-room captain with no sanctioned way back to port at all.
 *
 * AND `returning` IS NOT A REASON TO HIDE IT (playtest 2026-08-20). It used to
 * be, on the reading that "the leave is already in flight" — but the flight can
 * be long (the ad break held it ~37s in production), and for that whole window
 * the player was still on the water, still in the match, watching the only exit
 * they know about DISAPPEAR from the menu they had just used it in. Eric hit
 * exactly that during a countdown and read it as the button having eaten itself.
 * A press while a leave is in flight is a latched no-op (`main.ts` returnToPort
 * guards on `g.returning`, and the chain latches besides), and a no-op exit is
 * strictly better than a vanished one: THE WAY OUT MUST NEVER LEAVE THE SCREEN
 * WHILE THE PLAYER IS STILL IN A MATCH.
 */
export function canAbandon(phase: string, matchOver: boolean): boolean {
  return !matchOver && phase !== 'finished';
}
