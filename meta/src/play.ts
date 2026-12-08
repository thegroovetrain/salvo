// THE PLAY ROUTES (Story 13.3, AC 10 / AC 18) — where a browser asks to play
// and is handed a seat. T2 serves Solo vs AI: "the same path with one captain".
// The queue and the lobbies join it in their own tasks, through the same
// `MatchFormer`.
//
// NOTHING A BROWSER SENDS REACHES THE LINK AS IT CAME. The body is read field
// by field through the same sanitizers the game server runs (and runs again on
// arrival): a captain is exactly { name?, cls, horn, shift }, nothing else.

import type { Request, RequestHandler, Response, Router } from 'express';
import express from 'express';
import {
  DEFAULT_SHIFT,
  FORM_FAILED_ERROR,
  isShiftId,
  protocolVersionError,
  sanitizeClassId,
  sanitizeHornId,
  sanitizeName,
  type HostCaptain,
  type PlayErrorKind,
  type PlayErrorResponse,
  type PlaySeatResponse,
} from '@salvo/shared';
import type { FormRequest, FormResult } from './formMatch.js';

/** The one thing the play routes need from match forming. */
export interface Former {
  form(request: FormRequest): Promise<FormResult>;
}

export interface PlayDeps {
  former: Former;
  /** THE DOOR (AC 7) — runs before every play route. Today it lets everyone
   *  through; the dev key and the per-IP create throttle are mounted here. */
  door: RequestHandler;
}

/** The door until AC 7 is built: open. */
export const openDoor: RequestHandler = (_req, _res, next) => next();

type Bag = Record<string, unknown>;

function isBag(v: unknown): v is Bag {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** One captain from a play request's body. Pure; fails open to the defaults
 *  exactly as the arena's own door does, never a refusal. */
export function captainFrom(body: Bag): HostCaptain {
  return {
    name: sanitizeName(body.name),
    cls: sanitizeClassId(body.cls),
    horn: sanitizeHornId(body.horn),
    shift: isShiftId(body.shift) ? body.shift : DEFAULT_SHIFT,
  };
}

function refuse(res: Response, status: number, kind: PlayErrorKind, error: string): void {
  const body: PlayErrorResponse = { error, kind };
  res.status(status).json(body);
}

/** `POST /play/solo` — body: today's solo join options, `pv` included. */
function soloHandler(former: Former) {
  return async (req: Request, res: Response): Promise<void> => {
    const body: unknown = req.body;
    if (!isBag(body)) return refuse(res, 400, 'bad-request', FORM_FAILED_ERROR);
    // The protocol gate runs FIRST, as it does on every door.
    const stale = protocolVersionError(body.pv);
    if (stale !== null) return refuse(res, 409, 'version', stale);
    const result = await former.form({ mode: 'soloVsAi', botFill: true, captains: [captainFrom(body)] });
    const seat = result.ok ? result.seats[0] : null;
    if (seat === null || seat === undefined) return refuse(res, 503, 'unavailable', FORM_FAILED_ERROR);
    const ok: PlaySeatResponse = { seat };
    res.json(ok);
  };
}

export function playRouter(deps: PlayDeps): Router {
  const router = express.Router();
  router.use(deps.door);
  // A play request is a handful of short strings.
  router.use(express.json({ limit: '4kb' }));
  router.post('/solo', soloHandler(deps.former));
  return router;
}
