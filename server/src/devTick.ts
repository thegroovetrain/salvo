// A DEV-ONLY WAY TO MOVE THE ADMISSION GATE — `POST /dev/tick`, mounted ONLY
// when HC_DEV_OPTIONS=1 (the server's existing dev-door convention; never in
// production, never on the dev stack unless that is set). A smoke uses it to
// shut and reopen a game server's gate (admission.ts) without having to load
// the server until its tick really passes the line.
//
//   POST /dev/tick   { "p95": <number> | null }
//     →   { ok: true, p95, lines: { closeAbove, reopenBelow } }
//
// `lines` are the gate's two lines, read from admission.ts, so a smoke picks
// values above / between / below them without restating the numbers.
//
// A number OVERRIDES what the gate reads and what the announcement's `load`
// carries (p50 = p95 = max = that number, and it stands even with no match);
// null clears it. Anything else is a 400. The link picks it up on its next
// announce beat.

import type { Application, Request, Response } from 'express';
import { ADMISSION_GATE } from './admission.js';
import { setDevTickOverride } from './metrics.js';

/** The biggest body the route reads; a real one is a few bytes. */
const BODY_MAX = 1024;

/** THE MOUNT DECISION: exactly the string '1', as everywhere else the dev door
 *  is checked (fail closed on any other value). */
export function devRoutesEnabled(env: { HC_DEV_OPTIONS?: string }): boolean {
  return env.HC_DEV_OPTIONS === '1';
}

/** What a good `/dev/tick` answers: the override now in force, and the gate's
 *  two lines. */
export interface DevTickAnswer {
  ok: true;
  p95: number | null;
  lines: { closeAbove: number; reopenBelow: number };
}

export function devTickAnswer(p95: number | null): DevTickAnswer {
  return {
    ok: true,
    p95,
    lines: { closeAbove: ADMISSION_GATE.closeAboveMs, reopenBelow: ADMISSION_GATE.reopenBelowMs },
  };
}

export type DevTickRead = { ok: true; p95: number | null } | { ok: false };

/** Read a `/dev/tick` body (the raw text). Pure; never throws. */
export function readDevTick(raw: string): DevTickRead {
  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    return { ok: false };
  }
  if (typeof body !== 'object' || body === null) return { ok: false };
  const p95 = (body as { p95?: unknown }).p95;
  if (p95 === null) return { ok: true, p95: null };
  if (typeof p95 === 'number' && Number.isFinite(p95) && p95 >= 0) return { ok: true, p95 };
  return { ok: false };
}

function handleDevTick(req: Request, res: Response): void {
  let raw = '';
  let tooBig = false;
  req.setEncoding('utf8');
  req.on('data', (chunk: string) => {
    if (raw.length + chunk.length > BODY_MAX) tooBig = true;
    else raw += chunk;
  });
  req.on('end', () => {
    const read: DevTickRead = tooBig ? { ok: false } : readDevTick(raw);
    if (!read.ok) {
      res.status(400).json({ ok: false, error: 'expected { "p95": <number >= 0> | null }' });
      return;
    }
    setDevTickOverride(read.p95);
    res.json(devTickAnswer(read.p95));
  });
}

/** Mount the dev routes — or nothing at all. Returns whether it mounted. */
export function mountDevRoutes(app: Pick<Application, 'post'>, env: { HC_DEV_OPTIONS?: string }): boolean {
  if (!devRoutesEnabled(env)) return false;
  app.post('/dev/tick', handleDevTick);
  return true;
}
