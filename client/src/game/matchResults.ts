// THE PERSONAL SCORE AND THE RESULTS SCREEN (amendments 22/23): sunk and the
// sinking window, the elimination and match results, and the missed-death
// check after a resume.

import { CONFIG, type ResultsMsg } from '@salvo/shared';
import { relationStroke } from '../hullArt/relationColor.js';
import { founderDue, isSinkingNow } from '../sim/sinkingWindow.js';
import { OPEN_LATCHES } from '../sim/abilityLatch.js';
import { showBanner } from '../util/banner.js';
import {
  type ResultsOwn,
  type ResultsView,
  resultsVisible,
  showResults,
  updateResultsScore,
  winnerBanner,
} from '../ui/results.js';
import {
  canOpenElimination,
  isLiveRival,
  matchTimeMs,
  missedEliminationAction,
  personalScore,
  type PersonalScore,
  personalScoreFromResults,
  recordElimination,
  recordSunk,
  refinePlacement,
} from '../score.js';
import { hideResultsAd, showResultsAd } from '../ads/resultsAd.js';
import { returnToPort, sendMatchEndOnce } from './wayOut.js';
import type { Game } from './gameTypes.js';
import { rosterNameOrNull } from './matchChrome.js';
import { publicState } from './ownState.js';

// --- personal score + the results modal (amendments 22/23) ---------------------

/**
 * Live CONTESTANT count excluding the local player — the placement input
 * (k rivals still floating ⇒ you place k+1). Read off the public roster, which
 * IS the contestant list since Story 5.6: fleet hulls hold no rows in it
 * (amendment 39), so the drone exclusion that used to be a hue test is now
 * structural and `isLiveRival` no longer takes a sentinel to test against.
 */
function othersAlive(g: Game): number {
  const players = publicState(g).players;
  if (!players) return 0;
  let n = 0;
  players.forEach((meta: { id?: string; alive?: boolean }) => {
    if (isLiveRival(meta, g.state.net.sessionId)) n += 1;
  });
  return n;
}

/**
 * THE FIELD SIZE — the `OF 14` of `9TH OF 14` (Story 5.3, amendment 29). Every
 * CAPTAIN on the roster, alive or sunk — which since Story 5.6 is every ROW on
 * the roster, because fleet hulls hold none (amendment 39). The hue test this
 * used to run is retired with the sentinel it read: keeping it would now drop a
 * real captain whose colour byte had not patched in yet, since 255 no longer
 * means "drone" and only ever meant "hue not assigned" besides.
 *
 * Deliberately the LIVE roster rather than a match-start tally: a captain who
 * quits is removed outright (`Match.onPlayerLeave` → `removeShip`), so a field
 * that shrinks mid-match is what the roster actually knows. The game-end modal
 * does not use this — it derives the field from the results table's own rows,
 * which include departed captains and are the authoritative record.
 */
function captainCount(g: Game): number | null {
  const players = publicState(g).players;
  if (!players) return null;
  let n = 0;
  players.forEach(() => {
    n += 1;
  });
  return n > 0 ? n : null;
}

/** Has the ROSTER caught up with our own sinking? While it hasn't, the alive
 *  count it reports is a patch-lagged snapshot and the placement derived from
 *  it is provisional (see score.ts refinePlacement). */
function ownRosterSettled(g: Game): boolean {
  return publicState(g).players?.get(g.state.net.sessionId)?.alive === false;
}

/** The own roster kill tally (server-authoritative, public — CAPTAINS ONLY since
 *  Story 5.6, because amendment 38 stopped a PvE sinking incrementing it at the
 *  source; the client filters nothing here and never did). */
export function ownKills(g: Game): number {
  return publicState(g).players?.get(g.state.net.sessionId)?.kills ?? 0;
}

/** Did the local player win? (Public match plane, once finished.) */
function isWinner(g: Game): boolean {
  return publicState(g).winnerId === g.state.net.sessionId;
}

/**
 * MATCH TIME (T+) for the results card — `serverNow − zoneStartT`, the exact
 * derivation the BR chrome bar has used since Story 3.3, so the MATCH LOG's
 * stamps and the bar's clock can never disagree. Null until the timeline is
 * anchored (`zoneStartT` is 0 in the ready room), which is what lets the modal
 * drop the TIME AFLOAT tile rather than print a zero (Story 5.3, amendment 28).
 */
function ownMatchTime(g: Game): number | null {
  return matchTimeMs(g.clock.serverNow(), publicState(g).zoneStartT ?? 0);
}

/** Assemble the modal's personal-score block from the accumulator + roster. */
function ownScore(g: Game): PersonalScore {
  return personalScore(g.score, g.state.net.you?.cards, ownKills(g), isWinner(g), ownMatchTime(g));
}

/**
 * The modal's OWN-IDENTITY block (Story 5.3): callsign · class in the own
 * relation color, plus the build it is reviewing. Every field is already in
 * hand — the roster for the name, and `net.you` for class/cards/ammo, which is NEVER
 * cleared on death (roomBindings: "the wreck's last pose survives the entire
 * spectate period"), so this costs no wire and no PROTOCOL_VERSION bump.
 * Null when either half is unresolved: the modal then simply omits the line.
 */
function ownResultsIdentity(g: Game): ResultsOwn | null {
  const you = g.state.net.you;
  const name = rosterNameOrNull(g, g.state.net.sessionId);
  if (!you || name === null) return null;
  return {
    name,
    cls: you.cls,
    hue: relationStroke('own'),
    cards: you.cards ?? [],
    // THE LOADOUT BLOCK (Story 8.21) reads the SAME replayed loadout and fold
    // the hotbar paints from: `applyOwnStats` rewrites `g.ownSlots` and
    // `g.ownStats` in the frame handler that advances `net.you`, so they are
    // coherent with it at death and at game end alike — no second fold.
    slots: g.ownSlots,
    stats: g.ownStats,
  };
}

/**
 * EVERY observed sinking (own included) folds into the score accumulator: a kill
 * credited to us adds the victim to the sunk-contestant roll AND to the MATCH
 * LOG (PvE fleet hulls excluded from BOTH since Story 5.6, amendment 38 — the
 * feed line, the kill flash, the settle and the XP all still fire; it is the
 * persistent RECORD that empties), and OUR OWN sinking during a LIVE match
 * latches the elimination placement and opens the results modal immediately —
 * the ratified replacement for the old silent auto-spectate.
 */
export function handleSunkObserved(
  g: Game,
  victimId: string,
  killerId: string | null,
): void {
  g.score = recordSunk(
    g.score,
    // rosterNameOrNull, never rosterName: a victim who has already LEFT the
    // roster has no callsign, and the id fallback would print a session id into
    // "SHIPS YOU SANK". A nameless kill still counts in the roster tally.
    {
      victimId,
      victimName: rosterNameOrNull(g, victimId),
      killerId,
      // The MATCH LOG's stamp and killer name (Story 5.3, amendment 28). Both
      // are resolved HERE, at fold time, because both are perishable: the T+
      // clock only means anything at the moment the sinking is observed, and a
      // killer who leaves the roster later would no longer resolve to a name.
      // The same resolver the kill feed uses, so both surfaces agree.
      tMs: ownMatchTime(g),
      killerName: killerId === null ? null : rosterNameOrNull(g, killerId),
    },
    g.state.net.sessionId,
  );
  if (victimId !== g.state.net.sessionId) return;
  // THE WINDOW IS THE HULL'S BEAT, NOT THE MODAL'S (review fix). This used to
  // sit BELOW the canOpenElimination gate, which made the going-down banner and
  // the founder-time keyboard hygiene reachable only in the ACTIVE phase — so a
  // hull sinking in the ready room got a full five-second window with no banner
  // and never reverted its primed weapon for the next life, the exact opposite
  // of the shipped intent. Production-unreachable (`damageEnabled` is active-
  // only and `respawnEnabled` is ready-room-only, so no hull reaches 0 hp
  // outside a live match) and fixed anyway, because the two latches answer two
  // different questions and only one of them is about a debrief.
  const sinking = openSinkingWindow(g);
  // The three ways an own-sinking is NOT an elimination-modal moment: a
  // ready-room respawn, an own-`sunk` racing in behind the game-end results
  // broadcast, and a duplicate of a sinking already latched. See
  // score.ts canOpenElimination for the full reasoning on each.
  if (!canOpenElimination(publicState(g).matchPhase ?? 'waiting', g.resultsFinal, g.score.eliminated)) return;
  // The PLACEMENT is latched HERE, at sink-entry, even when the modal is held
  // back: the outcome is decided the instant the hull hits 0 (amendment 14), so
  // the number must be read off the roster at that instant, not five seconds
  // later once rivals have died behind us. updateOpenResults' pure refine keeps
  // converging it on server truth through the window (see refinePlacement).
  g.score = recordElimination(g.score, othersAlive(g));
  if (sinking) {
    g.pendingElimination = true; // the modal waits for founder — see below
    return;
  }
  showEliminationResults(g);
}

/**
 * THE GOING-DOWN BEAT (Story 5.2, amendments 11/16). Our own `sunk` has landed;
 * is this a sinking window rather than an immediate death — and if so, open it.
 *
 * The banner is Eric's own words, verbatim: *"killee gets a 'GOING DOWN WITH
 * THE SHIP!' notification and gets 5 seconds of sinking"*. It rides the
 * existing single banner slot on the standing discipline (`if (!g.reconnecting)`
 * — the persistent RECONNECTING banner owns that slot for up to 60s and a
 * transient must never displace it), and auto-hides on the SHARED window
 * constant, so the notification's life is the beat's life by construction
 * rather than by a second feel number.
 *
 * `pendingFounder` — the window latch — is set HERE and is PHASE-AGNOSTIC: it
 * says "a hull of ours is going down", which is true wherever it happens. The
 * modal's own latch (`pendingElimination`) stays gated by canOpenElimination in
 * the caller, so the debrief rules are untouched.
 */
function openSinkingWindow(g: Game): boolean {
  if (!isSinkingNow(g.state.net.you, g.clock.serverNow(), g.state.spectating)) return false;
  // Latched, exactly like the elimination it used to share a flag with: this
  // now runs ABOVE canOpenElimination (which carries the never-twice clause),
  // so a duplicate/replayed `sunk` inside one window must not re-banner.
  if (g.pendingFounder) return true;
  g.pendingFounder = true;
  if (!g.reconnecting) showBanner('GOING DOWN WITH THE SHIP!', { autoHideMs: CONFIG.ship.sinkingWindowMs });
  return true;
}

/**
 * FOUNDER: the deferred beat is over. Called once per sinking window from the
 * render loop, keyed on the window itself rather than on a spectate frame's
 * arrival, so a dropped or late frame can never strand a captain with no
 * debrief.
 *
 * The two keyboard resets moved here WITH the modal (they fire at sink-entry
 * today, in roomBindings.handleSunk): clearing the engine order would stop the
 * hull the window exists to keep sailing, and reverting the prime would steal
 * the primed torpedo a captain went down intending to fire. Both are the
 * shipped hard-boundary hygiene — they just belong at the boundary that is now
 * five seconds later. enterSpectateVisuals repeats resetThrottle when the
 * spectate frame lands; both are idempotent.
 *
 * TWO LATCHES, NOT ONE (review fix). The HYGIENE rides `pendingFounder` — every
 * window ends a life, in any phase — while the DEBRIEF rides
 * `pendingElimination`, which only a live match ever sets. A ready-room sinking
 * therefore resets its orders and its prime and shows no results table, which
 * is what a respawn wants.
 */
function tickSinkingWindow(g: Game): void {
  if (!founderDue(g.pendingFounder, isSinkingNow(g.state.net.you, g.clock.serverNow(), g.state.spectating))) return;
  g.pendingFounder = false;
  resetOwnOrders(g);
  g.keyboard.revertToGun();
  if (!g.pendingElimination) return; // a ready-room founder: hygiene only, no debrief
  g.pendingElimination = false;
  // THE GAME-END TABLE IS NEVER REPLACED: results and your own founder can
  // land on the SAME tick. Since the amendment-17 REVERSAL (Eric veto
  // 2026-08-12) the server holds the match open for every sinking captain's
  // window — the outcome is still decided at sink-entry, only the transition
  // waits — so when YOUR window is the last one (the 1v1 loser, the
  // revenge-sunk winner, the same-tick-wipe draw) `finish()` fires on your
  // founder tick and the final debrief may already be up when this runs. This
  // is the same clause canOpenElimination enforces at sink-entry, restated at
  // the deferred end because the state can change BETWEEN the two moments.
  // The resets above still run: the life is over either way.
  if (g.resultsFinal) return;
  showEliminationResults(g);
}

/**
 * THE HARD-BOUNDARY ORDER RESET — own spawn, own founder, the match-activation
 * teleport. Extracted from the roomBindings `resetThrottle` dep (which is still
 * its only other caller) because Story 5.2 gave it a SECOND call site: the
 * boundary moved off sink-entry and onto founder for a sinking hull, and the
 * two paths must do byte-identical work or a life would end differently
 * depending on whether it ended in a window.
 *
 * Drops any queued-but-unconsumed ability press (FINDING A) so a press queued
 * in one life (or mashed while dead/spectating) never fires into the next;
 * consumed counters stay monotonic (clearActivations leaves them), mirroring
 * the server's un-reset lastActSeq.
 */
export function resetOwnOrders(g: Game): void {
  g.keyboard.resetThrottle();
  g.keyboard.clearActivations();
  // Story 2.9: the own-fire latch dies at that same boundary. A claim is a
  // promise about the next reveal on our own bow, and death/respawn breaks it —
  // the shot it describes either splashed unseen or belongs to a hull that no
  // longer exists, so letting it stand would dress the FIRST reveal of the next
  // life (quite possibly somebody else's shell, landing where we just spawned)
  // as our own barrage. An unclaimed reveal reads generic, the honest fallback.
  g.ownFire.clear();
  // Reset the denial dedup at the SAME boundary (Story 1.10): dropping queued
  // presses without advancing actCount would otherwise let the next press reuse
  // a still-marked (slot, seq), suppressing a genuine later server denial as an
  // echo.
  g.denialDedup.clear();
  g.abilityLatch = OPEN_LATCHES;
}

/** The elimination modal: personal score + placement, SPECTATE + RETURN TO PORT. */
function showEliminationResults(g: Game): void {
  presentResults(g, {
    // IGNORED AT AN ELIMINATION and deliberately empty: `bannerText()` owns the
    // death register (amendment 29 — the banner reads SUNK, with the placement
    // on its second line, per mockup F3 and EXPERIENCE.md's dry-naval voice).
    // The field carries GAME-END copy only (VICTORY / WINNER: NAME / DRAW).
    banner: '',
    victory: false,
    score: ownScore(g),
    rows: null,
    ownId: g.state.net.sessionId,
    canSpectate: true,
    own: ownResultsIdentity(g),
    fieldSize: captainCount(g),
  });
}

/**
 * The game-end modal: the same score card plus the full placement table.
 *
 * Winner, placement and kills come from the RESULTS MESSAGE, never from the
 * polled schema: the broadcast lands before the patch that sets `winnerId`, so
 * a schema-derived victory flag made the actual winner read "ELIMINATED —
 * PLACE #n" under a VICTORY banner until the patch caught up.
 */
export function showMatchResults(g: Game, msg: ResultsMsg): void {
  const score = personalScoreFromResults(g.score, g.state.net.you?.cards, msg, g.state.net.sessionId, ownKills(g), ownMatchTime(g));
  presentResults(g, {
    banner: winnerBanner(msg, g.state.net.sessionId),
    victory: score.winner,
    score,
    rows: msg.rows,
    ownId: g.state.net.sessionId,
    canSpectate: false, // nothing left to watch
    own: ownResultsIdentity(g),
    // No fieldSize: the results table's own rows ARE the field (captains only,
    // departed captains included), so the module derives it for free.
  });
}

/**
 * One entry point for both modal moments: the refit modal never stays painted
 * under it (no stacking, either direction), the settings overlay closes for the
 * same reason, held helm keys are dropped (a focused overlay owns the input, and
 * axes() reads LATCHED keys the keydown-only suppression never sees released),
 * and the key-arming grace restarts so a keypress aimed at whatever was on
 * screen a frame ago can't instantly dismiss it.
 */
function presentResults(g: Game, view: ResultsView): void {
  // FUNNEL: match_end (Eric ruling R5 — "the player's own exit from play,
  // elimination or results, whichever comes first, once per match"). This is
  // the ONE point both openers pass through (`showEliminationResults` and
  // `showMatchResults`), so a single latch here needs no second detector to
  // drift against. Latched because a spectating survivor reaches it twice.
  sendMatchEndOnce(g);
  g.offerGroup.hide();
  g.whiteout.hide(); // the score screen is never under white (gate fix F7)
  g.settingsOverlay.close();
  g.keyboard.clearKeys();
  g.resultsShownAt = performance.now();
  g.lastResultsView = view;
  // THE DISPLAY UNIT'S ONLY OPENER (Eric ruling 2026-08-19). It hangs off THIS
  // funnel rather than off either caller, so there is exactly one path from
  // "the score screen is up" to "an ad column is beside it" — and none at all
  // from live play. SPECTATE is what takes it away, and since amendment 17 ESC
  // from spectate lands back here and puts it up again; the unit itself pushes
  // only on the first of those, so a toggled ESC is CSS, not impressions.
  showResults(view, { onSpectate: () => hideResultsAd(), onReturn: () => returnToPort(g) });
  showResultsAd();
}

/**
 * ESC from spectate: put the score screen back (Eric ruling 2026-08-19).
 *
 * Two sources, and which one is correct depends on whether the match is over —
 * see `Game.lastResultsView` for why a snapshot is right for the game-end table
 * and wrong for an elimination placement. Guarded on having something to show
 * at all: a spectator who somehow never saw a modal gets nothing rather than an
 * empty one.
 */
export function reopenResults(g: Game): void {
  if (g.resultsFinal) {
    if (g.lastResultsView) presentResults(g, g.lastResultsView);
    return;
  }
  if (g.score.eliminated) showEliminationResults(g);
}

/**
 * Converge the elimination placement on server truth as roster patches land
 * (fixes both the multi-death-tick placement inflation and the mutual-kill
 * tally race). Cheap by construction: the pure refine is a no-op once the
 * roster has applied our own sinking, and updateResultsScore compares a
 * signature before it touches the DOM. The game-end table is never re-derived
 * here — its numbers came from the results message, which is already final.
 *
 * THE REFINE RUNS WHETHER OR NOT THE MODAL IS ON SCREEN (Story 5.2). It used to
 * be gated on `resultsVisible()` because elimination and modal were the same
 * instant; with the modal deferred to founder, that gate would freeze the
 * placement at its provisional sink-entry value for the whole five seconds and
 * then open the modal on a number the roster had already corrected. Only the
 * DOM write stays behind the visibility check — there is nothing on screen to
 * update until founder, and the pure state is what the modal reads when it
 * finally opens.
 */
function updateOpenResults(g: Game): void {
  if (g.resultsFinal || !g.score.eliminated) return;
  g.score = refinePlacement(g.score, othersAlive(g), ownRosterSettled(g));
  if (resultsVisible()) updateResultsScore(ownScore(g));
}

/**
 * The elimination debrief's whole per-frame upkeep, in the ONE order that is
 * correct: converge the placement on roster truth FIRST, then check for founder
 * — so a modal deferred through a sinking window opens on the refined number
 * rather than on the provisional one latched at sink-entry. Both halves are
 * no-ops for a captain who has not been eliminated.
 */
export function updateEliminationUx(g: Game): void {
  checkMissedElimination(g);
  updateOpenResults(g);
  tickSinkingWindow(g);
}

/**
 * THE DEATH THAT HAPPENED WHILE WE WERE AWAY (Story 6.7, ruling R7): synthesized
 * client-side, with NO WIRE.
 *
 * A captain whose hull sank during a disconnect got their own `sunk` delivered to
 * nobody — the room had no socket to send it down — so on a fresh-page resume
 * they would otherwise spectate forever with no ELIMINATED modal and no
 * placement, which reads as the game having quietly forgotten them. Everything
 * needed to reconstruct it is already in hand: the frame says `spec`, and the
 * public roster says our own row is no longer alive.
 *
 * IT WAITS FOR THE ROSTER, not for a particular frame. The schema patch and the
 * first frame arrive independently, so "check on the first resumed frame" would
 * read an empty `players` map about half the time; the latch clears only once
 * there is a row to read, and then exactly once.
 *
 * THE PLACEMENT IS APPROXIMATE and says so — `othersAlive` counts who is afloat
 * NOW, which is a lower bound on who outlived us if anyone sank during the
 * outage. R7 authorized exactly that ("an approximate placement"); the exact
 * number would need a wire field, and no wire field is authorized in this cycle.
 *
 * EVERY SUPPRESSION IS `canOpenElimination`'s, unchanged and re-used rather than
 * restated: not in a live match (a resume into `finished` — including the case
 * where the server's `lastResults` re-send has already landed and set
 * `resultsFinal`, which on a resume arrives BEFORE the welcome), and never twice
 * — so a real `sunk` replayed behind this cannot re-open the modal, because
 * `recordElimination` has already latched `eliminated`.
 */
function checkMissedElimination(g: Game): void {
  if (!g.resumeDeathCheck) return;
  const s = publicState(g);
  const action = missedEliminationAction({
    spectating: g.state.spectating,
    ownAlive: s.players?.get(g.state.net.sessionId)?.alive,
    phase: s.matchPhase ?? 'waiting',
    resultsFinal: g.resultsFinal,
    alreadyEliminated: g.score.eliminated,
  });
  if (action === 'wait') return; // nothing has landed that can answer yet
  g.resumeDeathCheck = false; // one shot, whichever way it answered
  if (action !== 'open') return;
  g.score = recordElimination(g.score, othersAlive(g));
  showEliminationResults(g);
}
