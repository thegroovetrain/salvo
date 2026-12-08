// THE DOOR'S KEY (Story 13.3, AC 7). With HC_DEV_KEY set, EVERY play, queue
// and lobby request — the POSTs and the pushed streams alike, and the dev-only
// routes — must carry `Authorization: Bearer <key>`; anything else is answered
// 401 in the API's own refusal shape. With no key set the door is open: that is
// the local stack. `/health`, `/liveness` and `/metrics` are never behind it.
//
// The key rides a HEADER, never a URL: a query string ends up in logs, proxies
// and browser history. That is also why the streams are read with `fetch`
// rather than EventSource, which cannot send one.
//
// THE COMPARE IS CONSTANT-TIME, and length-blind: both sides are hashed first,
// so the comparison always runs over two digests of the same size and says
// nothing about how long the real key is.
//
// A browser's preflight (OPTIONS) carries no Authorization by design; CORS
// answers it before this runs (app.ts mounts CORS first).

import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { FORM_FAILED_ERROR, type PlayErrorResponse } from '@salvo/shared';

const BEARER = /^Bearer ([\x21-\x7E]+)$/;

/** The token of an `Authorization: Bearer <token>` header, or undefined. Pure. */
export function bearerOf(header: string | undefined): string | undefined {
  return header === undefined ? undefined : BEARER.exec(header)?.[1];
}

function digest(text: string): Buffer {
  return createHash('sha256').update(text).digest();
}

/** True when `candidate` is the key. Constant-time. */
export function keyMatches(candidate: string | undefined, key: string): boolean {
  if (candidate === undefined) return false;
  return timingSafeEqual(digest(candidate), digest(key));
}

/** The door until a key is set: open. */
export const openDoor: RequestHandler = (_req, _res, next) => next();

/** The door for this deployment: open with no key, key-gated with one. */
export function keyDoor(devKey: string | undefined): RequestHandler {
  if (devKey === undefined) return openDoor;
  return (req, res, next) => {
    if (keyMatches(bearerOf(req.headers.authorization), devKey)) {
      next();
      return;
    }
    // The sentence is the one every other failed play request already carries;
    // the client reads the `kind`.
    const body: PlayErrorResponse = { error: FORM_FAILED_ERROR, kind: 'unauthorized' };
    res.status(401).json(body);
  };
}
