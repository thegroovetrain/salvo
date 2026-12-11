// THE OFFER: spending a pick (latched until the server acks it), the mulligan,
// the offer group's view, and the ESC / Enter routing between the offer, the
// settings overlay and the results screen.

import { MSG, MULLIGAN_CHOICE } from '@salvo/shared';
import { CLIENT_CONFIG } from '../config.js';
import {
  canLatchSpend,
  frontOfferSignature,
  offerView,
  type OfferView,
  pickableChoice,
  redrawState,
  spendOutcome,
} from '../ui/offerCore.js';
import { isSinkingNow } from '../sim/sinkingWindow.js';
import { closeResultsAsSpectate, resultsVisible } from '../ui/results.js';
import { escapeAction, type OpenSurfaces } from '../ui/settings.js';
import { returnToPort } from './wayOut.js';
import { consoleLayoutNow } from './consoleHud.js';
import type { Game } from './gameTypes.js';
import { reopenResults } from './matchResults.js';
import { publicState } from './ownState.js';

/**
 * FINDING A: the single entry point for BOTH spend paths (Tab+digit picks and
 * the offer group's card clicks — both via handleOfferPick). Ignores a
 * second spend while one is already in flight — otherwise two rapid spends
 * within one server-tick+RTT (digit 1 then digit 2, or two card clicks) both
 * read the SAME client-side front offer, and the second lands after the
 * server's FIFO shift and applies an upgrade the client never displayed.
 * Snapshots the banked count AND the front offer at send time (separately —
 * see SpendLatch); cleared by updateSpendLatch() once the spend visibly lands
 * (or is ACKED by the server's `bn` event) or the fallback timeout elapses.
 *
 * Both gates live in the pure `canLatchSpend` — a second spend in flight, and a
 * pick that lands with NO own ship in the mirror (the frame that dropped `you`
 * has arrived but the group's hide is one rAF away): the latter would latch a
 * pts:0 / empty-signature snapshot that no later frame can ever satisfy, so it
 * is guaranteed to time out and fire a spurious denied pulse. Nothing is
 * spendable in that state, so the pick is dropped without even sending.
 */
function trySpend(g: Game, choice: number): void {
  const you = g.state.net.you;
  if (!canLatchSpend(g.spendInFlight, you)) return;
  sendLatchedSpend(g, choice);
}

/** Send one spend and latch it. `choice` rides the latch so a FAILED outcome
 *  can pulse exactly the control the player pressed (amendment 36's denied
 *  register — a card, or since Story 8.10 the REDRAW button). `acked` flips
 *  true if the server's self-private `bn` fitted event arrives first. */
function sendLatchedSpend(g: Game, choice: number): void {
  const you = g.state.net.you;
  g.room.send(MSG.spend, { choice });
  g.spendInFlight = { pts: you?.pts ?? 0, offerSig: frontOfferSignature(you), at: performance.now(), choice, acked: false };
}

/**
 * THE ONE FREE REDRAW (Story 8.10, amendment 60): throw the level-zero offer
 * back and draw another, once, while the match is in countdown.
 *
 * Gated on the VIEW's own `unspent` — which already carries the phase, the
 * offer's existence and the server's used flag (`you.rd`) — and then on the spend latch
 * a card pick uses, because the server processes both through `spendPoint` and
 * two in flight at once would race each other's offer. The sentinel travels as
 * `SpendMsg.choice`, the one negative the wire carries again (PV 55).
 */
export function tryMulligan(g: Game): void {
  if (currentOfferView(g)?.redraw !== 'unspent') return;
  if (!canLatchSpend(g.spendInFlight, g.state.net.you)) return;
  sendLatchedSpend(g, MULLIGAN_CHOICE);
}

/**
 * The server's own receipt for the spend in flight: the self-private `bn` (boon
 * fitted) event arrived on this frame (net/roomBindings → onSpendAck). It is the
 * ONLY direct evidence the spend landed — `pts`/front-offer inference can be
 * masked by a passive bank arriving in the same frame as a coincidentally
 * identical re-roll, which used to classify a SUCCESSFUL spend as 'failed' and
 * fire the denied pulse against the ◆ FITTED toast that had just appeared.
 * Ignored when no latch is in flight (a `bn` from a spend already classified).
 */
export function markSpendAcked(g: Game): void {
  if (g.spendInFlight) g.spendInFlight.acked = true;
}

/**
 * Clear the spend latch once spendOutcome() says it is no longer 'pending' —
 * the server ACKED it (markSpendAcked) or the bank shrank / the offer queue
 * shifted, or — for a REDRAW — the own row's `rd` reads used (Story 10.7 review
 * gate: the receipt even for an identical hand) ('success'), or the own ship is
 * gone / the fallback timeout elapsed
 * ('failed'). A pts INCREASE with an unchanged
 * front offer HOLDS the latch: Story 2.6's passive banking makes that routine
 * mid-flight, and the old "changed in ANY way" check released on it — re-opening
 * the very double-spend-against-a-shifted-FIFO hazard the latch exists to
 * prevent. Called once per render frame, on the same clock (`performance.now()`)
 * the render loop already uses for the denied-fire pulse — no new timer.
 *
 * Story 2.7 (amendment 36): the window no longer closes on a pick, so the two
 * released outcomes are now VISIBLY different — 'success' lets the next queued
 * offer render in place (or auto-close at 0 levels through update(null)), while
 * 'failed' fires the denied edge pulse on the picked card with the level still
 * banked. The release RULE is untouched; only the classification is new.
 *
 * Returns the card index to PULSE (a failed spend) or null. The pulse itself is
 * deliberately NOT fired here: releasing the latch flips `locked` false, which
 * makes the very next offerGroup.update() rebuild the cards — and a pulse
 * painted before that rebuild would be thrown away with the old buttons. The
 * caller pulses AFTER the update (see syncOfferGroup).
 */
function updateSpendLatch(g: Game): number | null {
  const inFlight = g.spendInFlight;
  if (!inFlight) return null;
  const outcome = spendOutcome(inFlight, g.state.net.you, performance.now());
  if (outcome === 'pending') return null;
  g.spendInFlight = null;
  return outcome === 'failed' ? inFlight.choice : null;
}

/**
 * Per-frame OFFER GROUP sync (Story 10.10, called from the render loop). Order
 * is load-bearing:
 *   1. clear the spend latch once it lands or times out — so a just-cleared
 *      latch un-dims the cards immediately, on this frame;
 *   2. render the group from this frame's view (null hides it: nothing banked,
 *      no offer, spectating, sinking) at the spine's offer rect;
 *   3. only THEN pulse a REJECTED pick — the un-dim in (2) rebuilds the cards,
 *      and a pulse painted before it would be discarded with the old buttons —
 *      and only into a group that is on screen.
 * There is no window and no lockout (R3): nothing opens, nothing is suspended.
 */
export function syncOfferGroup(g: Game): void {
  const deniedCard = updateSpendLatch(g);
  g.offerGroup.update(currentOfferView(g), consoleLayoutNow(g).offer, g.uiScale);
  if (deniedCard !== null && g.offerGroup.visible) g.offerGroup.pulseDenied(deniedCard);
}

/**
 * The spend view for THIS frame (null = nothing to show → the group hides).
 * The fourth flag is the third state (Story 5.2, amendment 10): the offer goes
 * INERT for the whole sinking window — "once sinking, you're done" — while the
 * weapons, the abilities and the horn stay live. This is the ONE seam that
 * closes it, and it is enough: every Tab+digit and card pick (handleOfferPick)
 * and the per-frame sync (syncOfferGroup) read the offer's state through here.
 */
function currentOfferView(g: Game): OfferView | null {
  const view = baseOfferView(g);
  if (view === null) return view;
  // The one seam where the MATCH PLANE reaches the refit view (Story 8.10,
  // amendment 60): `offerView()` stays phase-agnostic, so the countdown-only
  // rule is applied here; the pip reads the server's `you.rd` (Story 10.7, R4).
  return { ...view, redraw: redrawState(publicState(g).matchPhase ?? 'waiting', g.state.net.you) };
}

/** The phase-free half of `currentOfferView` — everything that is a fact about
 *  `you` alone. */
function baseOfferView(g: Game): OfferView | null {
  return offerView(
    g.state.net.you,
    g.state.spectating,
    g.spendInFlight !== null,
    isSinkingNow(g.state.net.you, g.clock.serverNow(), g.state.spectating),
    // The REPLAYED slot ids (Story 8.7, ruling 10): what `pickRefusal` reads
    // to decide whether an offered card can be taken at all. The same shared
    // predicate the server runs in `spendCard`, over ids derived the same way,
    // so a greyed card and a server refusal cannot disagree.
    g.ownSlots,
  );
}

/**
 * A PICK — Tab + digit 1–4 or a click on an offer card (Story 10.10, R3): pick
 * card `choice` and spend. There is NO window to check: the group is always
 * live while a level is banked, and a pick never suspends anything. The group
 * rides the queue (amendment 36 — the last spend empties the bank, which makes
 * currentOfferView() null and hides it). EVERY CHOICE IS AN OFFER INDEX (Story
 * 8.8), bounded by the offer it was dealt — a SHORT offer shows fewer cards, so
 * a digit past its count does nothing. A GREYED CARD SENDS NOTHING (Story 8.7,
 * ruling 10): the client refuses it first, with no MSG.spend, no latch and no
 * denied pulse. `pickableChoice` is the whole gate, and a locked view (a spend
 * in flight) is inert.
 */
export function handleOfferPick(g: Game, choice: number): void {
  if (!pickableChoice(currentOfferView(g), choice)) return;
  trySpend(g, choice);
}

/**
 * True once the results overlay has been up for the arming grace
 * (CLIENT_CONFIG.results.keyGraceMs). Before that, an ESC/Enter the player
 * aimed at the refit modal would land on the just-shown results screen and
 * instantly tear the match down. False while resultsShownAt is Infinity (no
 * results yet), so the keys can never fire early.
 */
function resultsKeysArmed(g: Game): boolean {
  return performance.now() - g.resultsShownAt >= CLIENT_CONFIG.results.keyGraceMs;
}

/** The surfaces the uniform ESC law arbitrates between, topmost-first (Story
 *  10.10 retired the refit surface, R3). */
export function openSurfaces(g: Game): OpenSurfaces {
  return { results: resultsVisible(), settings: g.settingsOverlay.visible };
}

/**
 * ESC — THE uniform topmost-close law (amendment 23; the decision itself is the
 * pure `escapeAction`). It closes the topmost open surface — results modal
 * (identically to pressing SPECTATE), then the settings overlay — and only
 * when NOTHING is open does it toggle settings on. ESC never
 * returns to port and settings never stacks over another surface.
 *
 * The results arming grace still binds: inside it an ESC the player aimed at
 * something else must not dismiss the just-shown results screen, so the close
 * is simply skipped (the modal stays up and the next ESC lands honestly).
 */
export function handleEscape(g: Game): void {
  const action = escapeAction(openSurfaces(g), g.state.spectating);
  if (action === 'closeResults') {
    if (resultsKeysArmed(g)) closeResultsAsSpectate();
    return;
  }
  if (action === 'closeSettings') g.settingsOverlay.close();
  else if (action === 'reopenResults') reopenResults(g);
  else openSettingsOverlay(g);
}

/**
 * Open the settings overlay from inside a match. Opening it is a FOCUSED-overlay
 * edge, so every held helm key is dropped the way entering spectate drops them:
 * the chokepoint's suppression is keydown-only while `axes()` reads the LATCHED
 * key set, so a rudder key held as the overlay opened would keep steering the
 * (never-paused) ship until a keyup that the suppression swallows. The telegraph
 * order is deliberately untouched — it is a set-and-forget order, not a held key.
 */
function openSettingsOverlay(g: Game): void {
  g.settingsOverlay.open();
  g.keyboard.clearKeys();
}

/**
 * ENTER — confirm the topmost surface. On the GAME-END results screen that is
 * RETURN TO PORT (UX-DR27, kept by amendment 22); on an elimination modal
 * mid-match there is nothing to confirm (leaving is the explicit button). On the
 * settings overlay it fires an ARMED danger action — amendment 19 rules the
 * confirm as "second click OR Enter", and the danger buttons never keep focus,
 * so the key has to arrive through this hook. Inert otherwise, and inside the
 * results arming grace.
 */
export function handleConfirm(g: Game): void {
  if (resultsVisible()) {
    if (g.state.matchOver && resultsKeysArmed(g)) returnToPort(g);
    return;
  }
  if (g.settingsOverlay.visible) g.settingsOverlay.confirmArmed();
}
