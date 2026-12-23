// THE DOORS' COMMON GATES (Story 13.3, AC 10 / AC 18) — what every route that
// takes a captain runs: the protocol gate, the create throttle and the captain
// read from the body. The routes themselves live with their families: the
// queue's one join (`POST /queue/join`, Vs AI and Casual by `kind` — Eric
// 2026-12-11) in queueRoutes.ts, the lobbies in lobbyRoutes.ts.
//
// NOTHING A BROWSER SENDS REACHES THE LINK AS IT CAME. The body is read field
// by field through the same sanitizers the game server runs (and runs again on
// arrival): a captain is exactly { name?, cls, horn, shift }, nothing else.

import type { Request, Response } from 'express';
import {
  DEFAULT_SHIFT,
  SOLO_CREATE_THROTTLE_ERROR,
  isBotDifficulty,
  isShiftId,
  protocolVersionError,
  sanitizeClassId,
  sanitizeHornId,
  sanitizeName,
  type BotDifficulty,
  type HostCaptain,
  type PlayErrorKind,
  type PlayErrorResponse,
} from '@salvo/shared';
import type { CreateGate } from './createThrottle.js';
import type { FormRequest, FormResult, StartIds } from './formMatch.js';

/** One ask of the game servers for one match (formMatch.ts). */
export interface Former {
  /** `ids` name the start in the log lines. */
  form(request: FormRequest, ids?: StartIds): Promise<FormResult>;
}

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

/** A Vs AI join's bot difficulty from its body (epic-13 amendment 59): a
 *  tier, or nothing. Absent, unknown or garbage is simply not carried — never
 *  a refusal; the host request's own default is what such a match gets. */
export function difficultyFrom(body: Bag): BotDifficulty | undefined {
  return isBotDifficulty(body.difficulty) ? body.difficulty : undefined;
}

/** Where a refusal's kind is left on the response for the route's one log line
 *  (queueRoutes.ts, `guarded`). */
export const REFUSED_KIND = 'refusedKind';

/** Turn a request away in the API's own shape. */
export function refuse(res: Response, status: number, kind: PlayErrorKind, error: string): void {
  const body: PlayErrorResponse = { error, kind };
  res.locals[REFUSED_KIND] = kind;
  res.status(status).json(body);
}

/**
 * THE PROTOCOL GATE AND THE CREATE THROTTLE, in that order — the one
 * implementation every door that starts something runs (`POST /queue/join`
 * with kind 'vsai', `POST /lobby/create`). Returns the request's bag, or undefined once the
 * request has been refused. `notARequest` is what a body that is not a bag is
 * told.
 */
export async function admitCreate(req: Request, res: Response, gate: CreateGate, notARequest: string): Promise<Bag | undefined> {
  const body = enterBody(req.body, res, notARequest);
  if (body === undefined) return undefined;
  if (await gate(req)) return body;
  refuse(res, 429, 'throttled', SOLO_CREATE_THROTTLE_ERROR);
  return undefined;
}

/**
 * THE PROTOCOL GATE — the one implementation every door runs FIRST (queue
 * join, lobby create, lobby join): a stale bundle is told to refresh
 * whichever door it knocks on. Returns the request's bag, or undefined once the
 * request has been refused.
 */
export function enterBody(raw: unknown, res: Response, notARequest: string): Bag | undefined {
  if (!isBag(raw)) {
    refuse(res, 400, 'bad-request', notARequest);
    return undefined;
  }
  const stale = protocolVersionError(raw.pv);
  if (stale !== null) {
    refuse(res, 409, 'version', stale);
    return undefined;
  }
  return raw;
}
