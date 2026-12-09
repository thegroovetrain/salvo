// THE PLAY ROUTES (Story 13.3, AC 10 / AC 18; epic-13 amendment 15) — where a
// browser asks for a Solo vs AI. A solo is a READY MATCH OF ONE: it is put in
// the line every ready match waits in for a game server with room (line.ts),
// and the browser is handed a TICKET — then waits on the queue's own stream
// (`GET /queue/stream`, the ticket in its header) and cancels with the queue's
// own leave. When a server has room the seat is on the stream at once.
//
// NOTHING A BROWSER SENDS REACHES THE LINK AS IT CAME. The body is read field
// by field through the same sanitizers the game server runs (and runs again on
// arrival): a captain is exactly { name?, cls, horn, shift }, nothing else.

import type { Request, RequestHandler, Response, Router } from 'express';
import express from 'express';
import {
  DEFAULT_SHIFT,
  FORM_FAILED_ERROR,
  SOLO_CREATE_THROTTLE_ERROR,
  isShiftId,
  protocolVersionError,
  sanitizeClassId,
  sanitizeHornId,
  sanitizeName,
  type HostCaptain,
  type PlayErrorKind,
  type PlayErrorResponse,
  type QueueJoinResponse,
} from '@salvo/shared';
import type { CreateGate } from './createThrottle.js';
import type { FormRequest, FormResult } from './formMatch.js';

/** One ask of the game servers for one match (formMatch.ts). */
export interface Former {
  form(request: FormRequest): Promise<FormResult>;
}

export interface PlayDeps {
  /** Put a Solo vs AI for this captain in line; resolves their ticket
   *  (QueueService.solo). */
  solo: (captain: HostCaptain) => Promise<string>;
  /** THE DOOR (AC 7) — runs before every play route: the dev key (door.ts). */
  door: RequestHandler;
  /** THE PER-IP CREATE THROTTLE (createThrottle.ts) — asked after the protocol
   *  gate, so only a request that would start a match uses quota. */
  admitCreate: CreateGate;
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

function refuse(res: Response, status: number, kind: PlayErrorKind, error: string): void {
  const body: PlayErrorResponse = { error, kind };
  res.status(status).json(body);
}

/**
 * THE PROTOCOL GATE AND THE CREATE THROTTLE, in that order — the one
 * implementation every door that starts something runs (`POST /play/solo`,
 * `POST /lobby/create`). Returns the request's bag, or undefined once the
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
 * THE PROTOCOL GATE — the one implementation every door runs FIRST (solo,
 * queue join, lobby create, lobby join): a stale bundle is told to refresh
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

/** `POST /play/solo` — body: today's solo join options, `pv` included. */
async function solo(req: Request, res: Response, deps: PlayDeps): Promise<void> {
  const body = await admitCreate(req, res, deps.admitCreate, FORM_FAILED_ERROR);
  if (body === undefined) return;
  const ok: QueueJoinResponse = { ticket: await deps.solo(captainFrom(body)) };
  res.json(ok);
}

function soloHandler(deps: PlayDeps) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      await solo(req, res, deps);
    } catch {
      // Redis being away (the throttle's count, the line) is "could not start a match" —
      // never an unhandled rejection, never Express's HTML page.
      if (!res.headersSent) refuse(res, 503, 'unavailable', FORM_FAILED_ERROR);
    }
  };
}

export function playRouter(deps: PlayDeps): Router {
  const router = express.Router();
  router.use(deps.door);
  // A play request is a handful of short strings.
  router.use(express.json({ limit: '4kb' }));
  router.post('/solo', soloHandler(deps));
  return router;
}
