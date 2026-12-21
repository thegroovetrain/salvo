// WHAT AN OBSERVER'S EYE LAST FOUND ON ONE LINE — cost only.
//
// An eye asks about the same hulls and crates tick after tick, and a hull
// moves a unit or two a tick: the island line between the two has almost
// always the answer it had. So each (observer, subject) pair
// keeps its last island answer with the SLACK both ends may move by and the
// answer still be certain (`IslandIndex.blockedSlack` / `clearSlack`). Inside
// the slack the question is not asked again; outside it the real test runs. Nothing here can say
// what the test would not say, and nothing but the sight gates (signals.ts)
// reads it. It lives outside the ship record, in weak maps: a ship that
// leaves or a crate taken off the water takes its memories with it.

import type { IslandIndex, Vec2 } from '@salvo/shared';

/** One pair's last island answer, the ends it was asked at, and the squared
 *  slack (-1: not certain past this very line; `wait` then counts the asks
 *  left before a slack is looked for again). */
export interface SightLine {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  clear: boolean;
  slack2: number;
  wait: number;
}

interface Lines {
  index: IslandIndex;
  of: WeakMap<object, SightLine>;
}
const LINES = new WeakMap<object, Lines>();
/** The observer asked last (observers are scanned one after another). */
let last: { me: object; lines: Lines } | null = null;

/** A slack (u) below this is not worth keeping: the two hulls' own way would
 *  spend it within a tick or two. */
const MIN_SLACK_U = 3;
/** Asks a line without a slack waits before one is looked for again. */
const SLACK_RETRY_ASKS = 10;
/** Shades the squared slack under its float dust. */
const SLACK_SHADE = 1 - 1e-9;

/** This observer's lines against `index` — a new index (the islands changed)
 *  starts an empty store. */
function linesOf(me: object, index: IslandIndex): Lines {
  if (last !== null && last.me === me && last.lines.index === index) return last.lines;
  let lines = LINES.get(me);
  if (lines === undefined || lines.index !== index) {
    lines = { index, of: new WeakMap() };
    LINES.set(me, lines);
  }
  last = { me, lines };
  return lines;
}

/** The memory of `me`'s line to `subject` (its own long-lived object), made on first use. */
export function sightLineOf(me: object, subject: object, index: IslandIndex): SightLine {
  const { of } = linesOf(me, index);
  let line = of.get(subject);
  if (line === undefined) {
    line = { ax: 0, ay: 0, bx: 0, by: 0, clear: false, slack2: -1, wait: 0 };
    of.set(subject, line);
  }
  return line;
}

/** Is the remembered answer certain for a->b — has neither end moved past the slack? (NaN: no.) */
export function lineHolds(line: SightLine, a: Vec2, b: Vec2): boolean {
  const ax = a.x - line.ax;
  const ay = a.y - line.ay;
  const bx = b.x - line.bx;
  const by = b.y - line.by;
  return ax * ax + ay * ay <= line.slack2 && bx * bx + by * by <= line.slack2;
}

/** Remember the island test's answer for a->b. */
export function noteLine(line: SightLine, index: IslandIndex, a: Vec2, b: Vec2, clear: boolean): void {
  if (line.wait > 0 && line.clear === clear) {
    line.wait -= 1;
    return;
  }
  const slack = clear ? index.clearSlack(a, b) : index.blockedSlack(a, b);
  const sure = slack >= MIN_SLACK_U;
  line.ax = a.x;
  line.ay = a.y;
  line.bx = b.x;
  line.by = b.y;
  line.clear = clear;
  line.slack2 = sure ? slack * slack * SLACK_SHADE : -1;
  line.wait = sure ? 0 : SLACK_RETRY_ASKS;
}
