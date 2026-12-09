// SERVER CHOICE (Story 13.3, AC 10; epic-13 amendment 15): "the live game
// server in the region with the most room under its HC_CAPACITY" — among the
// servers that are OPEN. A server judges its own tick-time gate and announces
// open or closed; a closed one is skipped here, exactly as a full one is. Pure —
// the registry reads, this decides.

import type { GameServerAnnouncement } from '@salvo/shared';

export interface ServerWanted {
  region: string;
  /** This stack's protocol version: captains are only ever sent to a game
   *  server that speaks it. */
  pv: number;
}

/** Matches a server can still take under its hard cap. */
export function roomOn(server: GameServerAnnouncement): number {
  return server.capacity - server.matches;
}

/**
 * Every server a match could go to, best first: in the region, speaking the
 * protocol, open, with room left; most room first. Ties go to the server with
 * fewer captains aboard, then by id so two Meta API copies rank alike.
 */
export function rankServers(servers: readonly GameServerAnnouncement[], want: ServerWanted): GameServerAnnouncement[] {
  return servers
    .filter((s) => s.region === want.region && s.pv === want.pv && s.open && roomOn(s) > 0)
    .sort((a, b) => roomOn(b) - roomOn(a) || a.players - b.players || a.id.localeCompare(b.id));
}

/** The one server a match goes to, or undefined when none can take it. */
export function chooseServer(servers: readonly GameServerAnnouncement[], want: ServerWanted): GameServerAnnouncement | undefined {
  return rankServers(servers, want)[0];
}

/** How many more matches the servers a match could go to say they can take. */
export function freeRooms(servers: readonly GameServerAnnouncement[], want: ServerWanted): number {
  return rankServers(servers, want).reduce((sum, s) => sum + roomOn(s), 0);
}
