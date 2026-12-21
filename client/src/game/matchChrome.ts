// THE MATCH CHROME'S DATA: roster names, own/enemy relation colors, the bounty
// holder, the own nameplate and the chrome bar's view.

import { type Relation, relationOf, relationStroke } from '../hullArt/relationColor.js';
import { latchPlate, type PlateLook } from '../render/nameplates.js';
import { ownPlateBlocks } from '../render/hullBars.js';
import { bracketHalfPx } from '../render/brackets.js';
import type { ZoneView } from '../sim/zoneView.js';
import type { RenderPose } from '../sim/prediction.js';
import { barVisible, type BountyHolder, type ChromeBarView, fmtRingClock, type RingReadout, ringReadout } from '../ui/chromeBar.js';
import { bountyClaimLine, bountyToastLine, bountyTransition } from '../ui/bounty.js';
import { pushKillLine } from '../ui/killFeed.js';
import { pushUpgradeToast } from '../ui/upgradeToast.js';
import { afloatCount } from '../score.js';
import type { Game } from './gameTypes.js';
import { ownKills } from './matchResults.js';
import { publicState } from './ownState.js';

/** Roster name lookup (Story 1.13): the synced callsign or null — NEVER a
 *  raw-session-id fallback. Every consumer supplies its own null policy: the
 *  nameplates show no plate, the score card drops the name from the roll, and
 *  the kill feed substitutes its neutral UNKNOWN_VESSEL label — a session id
 *  is transport plumbing and must never print anywhere a player reads. */
export function rosterNameOrNull(g: Game, id: string): string | null {
  return publicState(g).players?.get(id)?.name ?? null;
}

/**
 * A ship id's RELATION to this client (Story 10.4, Eric's ruling R6 —
 * hullArt/relationColor.ts): own for our session id, enemy for everyone else.
 * The source of truth for every hull, wake, nameplate, kill-feed and contact-FX
 * color.
 */
export function relationFor(g: Game, id: string): Relation {
  return relationOf(id, g.state.net.sessionId);
}

/** Kill-feed name color for a vessel id: the captain's RELATION stroke (Story
 *  10.4), null for a roster miss (the feed leaves the name in text-secondary). */
export function feedColor(g: Game, id: string): number | null {
  if (publicState(g).players?.get(id) === undefined) return null; // roster miss
  return relationStroke(relationFor(g, id));
}

/**
 * THE BOUNTY REGISTER's payload (Story 4.6) — the holder's callsign + raw
 * relation color, or null.
 *
 * NULL ON A ROSTER MISS, deliberately: the whole segment (separator included)
 * is then omitted rather than printing `☠︎ UNKNOWN VESSEL` as a permanent
 * fixture of the bar. The kill feed's neutral label exists for a ONE-SHOT line
 * about a vessel that already left; a persistent register naming nobody is
 * just noise. The name resolves the frame the roster syncs.
 */
function bountyHolder(g: Game): BountyHolder | null {
  const id = publicState(g).bountyId ?? '';
  if (!id) return null; // vacant throne
  const name = rosterNameOrNull(g, id);
  const hue = feedColor(g, id);
  return name !== null && hue !== null ? { name, hue } : null;
}

/**
 * THE CLAIM REGISTER'S roster-miss stand-in — a CAPTAIN's, deliberately its own
 * constant rather than the kill feed's `UNKNOWN_VESSEL` (Story 7.6).
 *
 * The two labels answer two different questions and only happened to share a
 * string. The kill feed's is for a hull we cannot identify, and since Story 7.6
 * that can only ever be a PvE fleet hull — a captain is always nameable
 * (`syncRoster` mirrors every roster row to every client, and Story 6.7 keeps a
 * departing captain's row alive past their seat precisely so a departure does
 * not read as `UNKNOWN VESSEL`), and a never-seen fleet killer now arrives
 * named on the wire. THE KILL LEADER IS ALWAYS A CAPTAIN — the throne runs on
 * `captainKills` — so pointing this consumer at a drone-flavoured label would
 * print a register about a vessel class that can never hold the throne.
 *
 * Near-unreachable today (see the roster argument above) and kept because
 * `bountyTransition` reads an id off the schema and the name off the same
 * schema, with no ordering guarantee between the two patches.
 *
 * `PILOT`, NOT `CAPTAIN`, for a mechanical reason as well as a copy one: the
 * name segment runs through the shared 14-code-point display cap
 * (`util/text.ts` NAME_MAX), and `UNKNOWN CAPTAIN` is fifteen — it would render
 * mid-ellipsized as `UNKNOWN…APTAIN`. `pilot` is the register the codebase
 * already uses for a human captain (the pilot's text-safe hue), and it fits.
 */
const UNKNOWN_CAPTAIN = 'UNKNOWN PILOT';

/**
 * THE BOUNTY's two edge-driven surfaces (Story 4.6), fired ONCE per change of
 * holder: the public claim register in the kill feed, and — only when the
 * throne lands on the local player — the toast and its cue.
 *
 * The rule itself is the SERVER's (ui/bounty.ts only detects the edge): this
 * reads one authoritative scalar off the polled schema and never recomputes who
 * should hold it. A throne that VACATES changes but does not claim — the
 * sinking that emptied it already printed its own bounty-kill line, and a
 * second register saying nothing would be a duplicate.
 */
export function updateBounty(g: Game): void {
  const t = bountyTransition(g.bountyPrev, publicState(g).bountyId ?? '', g.state.net.sessionId);
  if (!t.changed) return;
  g.bountyPrev = t.holder;
  if (t.claimed) {
    const name = rosterNameOrNull(g, t.holder) ?? UNKNOWN_CAPTAIN; // never a raw session id
    pushKillLine(bountyClaimLine({ name, id: t.holder }), (id) => feedColor(g, id));
  }
  if (t.self) {
    pushUpgradeToast(bountyToastLine());
    g.audio.playCue('bounty');
  }
}

/**
 * Own truesight nameplate (Story 1.13): resolve + latch the own callsign plate
 * once the roster syncs the own name + hue (the SAME roster source as the hull
 * color — own callsign comes from the roster, never localStorage), then float it
 * above the own hull at screen space, full alpha. The
 * caller (renderOwn) runs this after camera.update so the projection matches the
 * hull; the plate hides whenever the hull hides (spectate / forceSnap gap).
 */
/**
 * THE OWN WRECK'S POSE while spectating, or null when there is no wreck to draw
 * (never sank, or no `you` was ever received). `net.you` is deliberately never
 * cleared on death — "the wreck's last pose survives the entire spectate
 * period" — so the hull's final resting position is simply the last one the
 * server sent. Mirrors `enterSpectateVisuals`'s `=== false` test so the two can
 * never disagree about whether a wreck exists.
 */
export function ownWreckPose(g: Game): RenderPose | null {
  const you = g.state.net.you;
  if (!you || you.alive !== false) return null;
  return { x: you.x, y: you.y, heading: you.heading, speed: you.speed };
}

export function updateOwnPlate(g: Game, pose: RenderPose): void {
  const id = g.state.net.sessionId;
  if (!g.ownPlated) {
    const r = latchPlate(false, rosterNameOrNull(g, id), relationStroke('own'));
    if (r.plate) g.nameplates.set(id, r.plate.text, r.plate.color);
    g.ownPlated = r.latched;
  }
  const sc = g.camera.worldToScreen(pose);
  // Story 12.3: name + hull bar stack on the own bracket's top edge; the own
  // bar's blocks come from `OwnShip.hp` through the shared `hullBlocks` — no
  // bar once the own hull is down (sinking, sunk, spectating its wreck).
  const you = g.state.net.you;
  OWN_PLATE_LOOK.zoom = g.camera.zoom;
  OWN_PLATE_LOOK.halfPx = bracketHalfPx(g.ownView.drawnLengthU() * g.camera.zoom);
  OWN_PLATE_LOOK.blocks = ownPlateBlocks(you, g.ownStats.maxHp);
  g.nameplates.place(id, sc.x, sc.y - OWN_PLATE_LOOK.halfPx, 1, OWN_PLATE_LOOK);
}

/** The own plate's look scratch (Story 12.3), rewritten per frame. */
const OWN_PLATE_LOOK: PlateLook = { halfPx: 0, zoom: 1, blocks: null };

/** Ms left in the pre-match COUNTDOWN, or null outside it (or before the
 *  schema carries its deadline). */
function countdownMs(g: Game, now: number): number | null {
  const s = publicState(g);
  if ((s.matchPhase ?? 'waiting') !== 'countdown') return null;
  const end = s.countdownEndT ?? 0;
  return end > 0 ? Math.max(0, end - now) : null;
}

/** The countdown rides the Match Status bar's ring slot, "MATCH STARTS IN m:ss"
 *  (Eric 2026-12-21, epic-13 amendment 68); the clock holds at T+00:00 until
 *  go-live. Null outside the countdown. */
function countdownRing(g: Game, now: number): RingReadout | null {
  const ms = countdownMs(g, now);
  return ms === null ? null : { text: `MATCH STARTS IN ${fmtRingClock(ms)}`, urgent: false };
}

/**
 * THE BR CHROME BAR's per-frame payload (Story 3.3) — `n AFLOAT · n KILLS ·
 * T+mm:ss · <ring readout>`. Assembled here from data the client already holds
 * and composed in ui/chromeBar.ts; this function stays a wiring point.
 *
 * The visibility gate is the ZONE TIMELINE, not the match phase: the zone
 * anchors at the exact moment the match goes active, `zoneStartT` is public
 * schema, and one gate therefore covers live, finished, spectate and reconnect
 * (and the pre-live ready room — waiting/gathering/countdown — where the timeline
 * is idle and the match-phase lines own top-center) without touching any of the
 * match plumbing.
 *
 * `matchMs` is DERIVED every frame from the server clock against the anchor, so
 * a reconnect mid-match shows the right T+ on its first frame — there is no
 * local accumulator that could have missed the outage.
 */
export function chromeBarView(g: Game, zv: ZoneView, now: number, tier1: boolean): ChromeBarView {
  const players = publicState(g).players;
  return {
    // The gate also requires a REAL anchor (barVisible): `zoneStartT` is 0 until
    // the server anchors the timeline, and a non-idle state presented against
    // that sentinel would print `now − 0` as the match clock.
    visible: barVisible(zv.state, zv.startT) || countdownMs(g, now) !== null,
    // The public-register cycle (superseding amendment 19): AFLOAT counts
    // CAPTAINS — and since Story 5.6 that is simply the roster, because fleet
    // hulls hold no rows in it (amendment 39). The LOCAL PLAYER is still
    // counted, unlike the rival count placement uses (score.ts isAfloatHull has
    // the full doctrine note).
    afloat: players ? afloatCount(players) : 0,
    kills: ownKills(g),
    matchMs: countdownMs(g, now) === null ? Math.max(0, now - zv.startT) : 0, // T+00:00 through the countdown
    // `closesInMs` is handed over verbatim — its dual meaning (to close START
    // pre-close, to close END while closing) is the composer's contract.
    ring: countdownRing(g, now) ?? ringReadout(zv.state, zv.closesInMs),
    // IDENTITY ONLY (Story 4.6): a callsign and a hue. This text register is
    // the bounty's only appearance on screen outside the feed and the toast —
    // nothing on the water, the scope included, is told the throne exists.
    bounty: bountyHolder(g),
    tier1,
  };
}
