// THE LANE NUDGE (Story 10.9 "Airdrops", epic-10 amendment 18; spec
// Boundaries "Bots", orchestrator ruling W4-1) — bots take a drop on their
// line, nothing more (Story 10.12 tunes the appetite).
//
// WHAT A BOT KNOWS: `PerceptionView.drops` — the SIGHTED crates only (human
// parity; a crate's radar blip is never plotted, ai/plot.ts
// `isCrateSizedPaint`). No port widening.
//
// WHAT IT DOES: in the non-combat bearings only (idle / patrol / a supply
// run, Story 12.4 — ai/tactics.ts `postureBearing`), the nearest sighted crate
// lying AHEAD along the bearing the bot already wants, within
// `CONFIG.bots.dropAheadU` along that line and `CONFIG.bots.dropLaneU` either
// side of it, becomes this tick's waypoint. No posture, no goal state: the
// crate stays in the lane as the bot closes on it (its along / lateral
// offsets shrink together), and once it is collected or out of sight the
// bearing falls back to the goal's. Supply-drop crates (Story 12.4) are
// ordinary crates once down: this lane takes them like any other.
//
// Pure functions over plain data: no world import, no rng, no clock read.

import { CONFIG, type DropView, type Vec2 } from '@salvo/shared';
import type { PerceptionView } from '../perception.js';

/** u — added to the radius a reader asks `sightedNear` for. The view's query
 *  cuts by squared distance and the readers by their own arithmetic; the pad
 *  keeps the asked disc a superset of every reader's own test, which each
 *  reader still applies itself — so the pad can never change an answer. */
const NEAR_PAD_U = 1;

/**
 * THE SIGHTED CRATES A READER NEEDS (perception.ts `CrateQuery`): those of the
 * bot's view within `r` (padded) of `c`, in the view's own order — asked on
 * demand of a bot's live view, so only the crates near `c` are ever put to
 * the sight gate. A view with no query (a hand-built one) hands back its
 * whole `drops` list: every reader filters for itself, so a superset reads
 * the same. Null view = none.
 */
export function sightedNear(view: PerceptionView | null, c: Vec2, r: number): readonly DropView[] {
  if (view === null) return [];
  return view.crates === undefined ? view.drops : view.crates.near(c.x, c.y, r + NEAR_PAD_U);
}

/** The sighted crates `laneDrop` can pick from `self`: every crate in the
 *  lane lies within the lane's corner distance of the hull. */
export function laneSighted(view: PerceptionView | null, self: Vec2, cfg: DropLaneCfg = CONFIG.bots): readonly DropView[] {
  return sightedNear(view, self, Math.hypot(cfg.dropAheadU, cfg.dropLaneU));
}

/** The lane dials (`CONFIG.bots` by default — a test may pass its own). */
export interface DropLaneCfg {
  /** u — how far ahead along the goal bearing a crate may lie. */
  dropAheadU: number;
  /** u — how far either side of the goal line a crate may lie. */
  dropLaneU: number;
}

/**
 * The nearest sighted crate in the bot's lane: its offset from `self`
 * projected on `goalBearing` lies in (0, `dropAheadU`] and its perpendicular
 * offset is within `dropLaneU`. Null = none.
 */
export function laneDrop(
  self: { x: number; y: number; heading?: number },
  goalBearing: number,
  drops: readonly DropView[],
  cfg: DropLaneCfg = CONFIG.bots,
): DropView | null {
  const ux = Math.cos(goalBearing);
  const uy = Math.sin(goalBearing);
  let best: DropView | null = null;
  let bestD = Infinity;
  for (const d of drops) {
    const dx = d.x - self.x;
    const dy = d.y - self.y;
    const along = dx * ux + dy * uy;
    if (!(along > 0) || along > cfg.dropAheadU || Math.abs(dx * uy - dy * ux) > cfg.dropLaneU) continue;
    const dist = Math.hypot(dx, dy);
    if (dist < bestD) {
      best = d;
      bestD = dist;
    }
  }
  return best;
}
