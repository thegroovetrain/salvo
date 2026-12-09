// THE LINK TICKET (Story 13.3, AC 16) — how an arena knows its room-create
// options came from the link ("host this match", server/src/link.ts) and not
// from a dev-door script's own `client.create('arena', {...})` — the only
// other way an arena is ever created.
//
// Options that arrive over the link are TRUSTED: the Meta API is the only
// writer, and it may ask for bot fill, a private mode and a pinned map. But a
// room-create bag reaches ArenaRoom.onCreate from every door alike, so the
// link stamps its bag with this ticket — a random string minted once per
// process at module load, known only to server modules, never sent anywhere
// and never echoed into a sanitized bag. It never crosses Redis either: the
// link handler adds it AFTER the request has been read and sanitized, in the
// same process that then creates the room.
//
// It is the ONLY trusted path into an arena's room-create options: the lobby
// trust ticket it stood beside left the game server with the queue and lobby
// rooms (Story 13.3).

import { randomBytes } from 'node:crypto';

/** 32 random bytes as hex — unguessable, and minted once per process. */
const TICKET = randomBytes(32).toString('hex');

/** This process's link ticket. Server-only: never put it on any wire. */
export function linkTicket(): string {
  return TICKET;
}

/** True only for this process's exact link ticket. */
export function isLinkTicket(x: unknown): boolean {
  return typeof x === 'string' && x === TICKET;
}
