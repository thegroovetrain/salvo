// WHO IS ABOARD THIS GAME SERVER'S MATCHES (Story 13.3, AC 11 / AC 16) — the
// humans and the per-mode split a game server announces over the link, so the
// Meta API's `/liveness` can answer for the whole stack. COUNTS ONLY: nothing
// per-ship, no callsign, no room id leaves this fold.
//
// The source is each arena's own listing metadata (`{ mode, humans }`,
// published by ArenaRoom on change) — the numbers `/liveness` has always been
// built from, and for the same reason: the matchmaker's raw `clients` is a
// room's SEAT LEDGER, which counts a reserved seat before its captain arrives
// and keeps counting a captain for the whole reconnect grace after they left.
// `humans` is the room's live socket count. A listing that publishes none
// falls back to the seat ledger: wrong but bounded, never absent.
//
// PURE: a plain array in, plain counts out. The adapter (index.ts) hands it the
// matchmaker's arena listings.

import type { LinkModeCount } from '@salvo/shared';

/** The fields of an arena listing this fold reads. */
export interface ArenaListing {
  clients: number;
  metadata?: unknown;
}

/** What the listings add up to. */
export interface LinkCensus {
  /** Humans connected to any match, a private one included. */
  players: number;
  /** The operator's split. A private match is in neither bucket. */
  modes: { standard: LinkModeCount; soloVsAi: LinkModeCount };
}

type Bag = Record<string, unknown>;

function bagOf(metadata: unknown): Bag | null {
  return typeof metadata === 'object' && metadata !== null ? (metadata as Bag) : null;
}

function count(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : null;
}

/** Humans in one arena: its published count, else its seat ledger, else 0 —
 *  one bad listing may not poison the totals with a NaN. */
function humansOf(room: ArenaListing): number {
  return count(bagOf(room.metadata)?.humans) ?? count(room.clients) ?? 0;
}

/** An arena's bucket. Untagged or unrecognized counts as standard: only solo
 *  and private arenas are ever tagged otherwise. */
function bucketOf(metadata: unknown): 'standard' | 'soloVsAi' | null {
  const mode = bagOf(metadata)?.mode;
  if (mode === 'private') return null;
  return mode === 'soloVsAi' ? 'soloVsAi' : 'standard';
}

export function emptyCensus(): LinkCensus {
  return { players: 0, modes: { standard: { players: 0, games: 0 }, soloVsAi: { players: 0, games: 0 } } };
}

/** Fold this server's arena listings into the announced counts. Pure. */
export function foldArenaLoad(arenas: readonly ArenaListing[]): LinkCensus {
  const census = emptyCensus();
  for (const arena of arenas) {
    const humans = humansOf(arena);
    census.players += humans;
    const bucket = bucketOf(arena.metadata);
    if (bucket === null) continue;
    census.modes[bucket].players += humans;
    census.modes[bucket].games += 1;
  }
  return census;
}
