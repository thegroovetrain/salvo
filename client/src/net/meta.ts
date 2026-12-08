// THE META API, FROM THE BROWSER (Story 13.3, AC 18). Everything before a match
// is asked of the Meta API at `VITE_META_URL`; the answer to "let me play" is a
// SEAT that names a game server, and the browser connects straight to it.
//
// This file is the play request and the two small address helpers around it.
// It knows nothing of rooms or sockets — net/connection.ts consumes the seat.

import type { LinkSeat, PlayErrorResponse, PlaySeatResponse } from '@salvo/shared';
import { devKey } from './devKey.js';

/** How long a play request may take. The Meta API itself waits a bounded few
 *  seconds for the game server's seats; this only has to outlast that. */
const PLAY_TIMEOUT_MS = 10_000;

/**
 * The join gate's error code on the old Colyseus door (`ErrorCode.AUTH_FAILED`).
 * A version refusal from the Meta API carries the same code so the home's
 * status line picks the same sentence it always has (`connectErrorStatus`).
 */
const VERSION_GATE_CODE = 525;

/** The Meta API's base URL, no trailing slash. Baked in at build time — a
 *  build without it does not complete (vite.config.ts). */
export function metaUrl(): string {
  const raw = (import.meta.env?.VITE_META_URL as string | undefined)?.trim();
  if (!raw) throw new Error('VITE_META_URL is not set');
  return raw.replace(/\/+$/, '');
}

/** A play request the Meta API refused. `code` is set only for the version
 *  gate (see VERSION_GATE_CODE). */
export class MetaError extends Error {
  readonly code: number | undefined;
  constructor(message: string, code?: number) {
    super(message);
    this.name = 'MetaError';
    this.code = code;
  }
}

/** A bare host[:port][/path] — what a seat's `publicAddress` must be. */
const BARE_ADDRESS = /^[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?$/;

export function isGameAddress(v: unknown): v is string {
  return typeof v === 'string' && BARE_ADDRESS.test(v);
}

/**
 * The WebSocket endpoint for a game server's address. The address is a bare
 * host; the scheme follows the page's own — a page served over https can only
 * open a secure socket.
 */
export function gameEndpoint(address: string): string {
  const secure = typeof location !== 'undefined' && location.protocol === 'https:';
  return `${secure ? 'wss' : 'ws'}://${address}`;
}

/**
 * EVERY request to the Meta API goes through here — the calls and the pushed
 * streams alike — and this is the ONE place the dev key (AC 19, net/devKey.ts)
 * is attached: `Authorization: Bearer <key>` when this browser holds one,
 * nothing otherwise (and nothing on the opaque server probe, see below). The key goes to the Meta API's own URL and nowhere else;
 * nothing that talks to a game server comes through here.
 */
export function metaFetch(path: string, init: RequestInit = {}): Promise<Response> {
  // An opaque `no-cors` ping (the server probe) can carry no such header — a
  // browser drops it — and asks an open route, so it is sent bare.
  const key = init.mode === 'no-cors' ? null : devKey();
  if (key === null) return fetch(`${metaUrl()}${path}`, init);
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${key}`);
  return fetch(`${metaUrl()}${path}`, { ...init, headers });
}

/** True for a seat a game server could have issued: Colyseus's own fields, and
 *  a bare address — never a URL a hostile answer could point elsewhere. */
export function isSeat(v: unknown): v is LinkSeat {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Record<string, unknown>;
  const texts = [s.name, s.sessionId, s.roomId, s.processId];
  return texts.every((f) => typeof f === 'string' && f !== '') && isGameAddress(s.publicAddress);
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown;
  } catch {
    return undefined;
  }
}

function refusalOf(body: unknown, status: number): MetaError {
  const refusal = body as Partial<PlayErrorResponse> | undefined;
  const message = typeof refusal?.error === 'string' ? refusal.error : `play request failed (${status})`;
  return new MetaError(message, refusal?.kind === 'version' ? VERSION_GATE_CODE : undefined);
}

/**
 * POST a JSON body to a Meta API route and resolve its JSON answer. Throws a
 * `MetaError` on a refusal and whatever `fetch` throws when the Meta API cannot
 * be reached (or does not answer in time).
 */
export async function metaPost(path: string, body: Record<string, unknown>): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PLAY_TIMEOUT_MS);
  try {
    const res = await metaFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const payload = await readJson(res);
    if (!res.ok) throw refusalOf(payload, res.status);
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask the Meta API for a seat. `path` is the play route (`/play/solo`); `body`
 * is the join options, `pv` included. Resolves the seat; throws as `metaPost`
 * does.
 */
export async function requestSeat(path: string, body: Record<string, unknown>): Promise<LinkSeat> {
  const seat = ((await metaPost(path, body)) as Partial<PlaySeatResponse> | undefined)?.seat;
  if (!isSeat(seat)) throw new MetaError('the play request returned no seat');
  return seat;
}
