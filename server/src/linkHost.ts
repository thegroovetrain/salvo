// "HOST THIS MATCH" ON THE GAME SERVER (Story 13.3, AC 16) — the three
// matchmaker calls the old queue and lobby rooms made (formArena.ts, deleted
// with them), run when the request arrives over the link:
//
//   matchMaker.createRoom  →  reserveMultipleSeatsFor  →  buildSeatReservation
//
// and the seats go back as data rather than down a socket.
//
// THREE RULES LIVE HERE.
//   1. SANITIZE WHAT ARRIVES. The link is trusted (it replaces the lobby trust
//      ticket), and every field is still run through the arena's own
//      sanitizers — `sanitizeHostRequest` here, then `sanitizeRoomOptions` in
//      ArenaRoom.onCreate, which admits the bag under the link ticket.
//   2. THE SHIFT RIDES THE SEAT'S SERVER-ONLY `auth`, never `options` (Story
//      8.14 / 10.4) — ArenaRoom.onJoin reads it back off `client.auth`.
//   3. ONE ARENA PER REQUEST ID. `HostLedger` remembers the answer to each id;
//      a request that arrives twice is answered twice with the SAME reply and
//      creates nothing the second time.
//
// The matchmaker is reached through `ArenaMaker` so the rules above are tested
// without a Colyseus process.

import {
  CONFIG,
  LINK_MATCH_MODES,
  LINK_VERSION,
  DEFAULT_BOT_DIFFICULTY,
  isBotDifficulty,
  isLinkId,
  sanitizeClassId,
  sanitizeHornId,
  type BotDifficulty,
  type HostMatchReply,
  type HostRefusal,
  type LinkMatchMode,
  type LinkSeat,
  type ShiftId,
} from '@salvo/shared';
import { linkSeedText, mapSeedFromText, seedResolver, type SeedResolver } from './linkSeed.js';
import { linkTicket } from './rooms/linkTicket.js';
import { sanitizeName, sanitizeShift, type JoinOptions, type RoomOptions } from './rooms/roomOptions.js';

/** The room name every arena is defined under (app.config.ts) and created by. */
export const ARENA_ROOM = 'arena';

/** One captain, sanitized: the identity options that ride the seat, and the
 *  shift that rides its `auth`. */
export interface HostedCaptain {
  options: JoinOptions;
  shift: ShiftId;
}

/** A "host this match" request after sanitizing. */
export interface HostRequest {
  id: string;
  metaId: string;
  mode: LinkMatchMode;
  botFill: boolean;
  mapSeed: number | undefined;
  /** A private lobby host's seed text, cleaned; '' = none. Turned into the map
   *  seed here, at host time (linkSeed.ts). */
  seedText: string;
  /** A Solo vs AI's bot tier (epic-13 amendment 59), when the request named a
   *  valid one; anything else is dropped (the room's default applies). */
  botDifficulty: BotDifficulty | undefined;
  /** A private lobby's bots, one tier each, in berth order (Eric 2026-12-14):
   *  only the valid tiers, trimmed to the berths the captains leave; absent on
   *  every other mode and when none survive. */
  botTiers: BotDifficulty[] | undefined;
  captains: HostedCaptain[];
}

/**
 * What reading a raw request yields.
 *   ok           a request to act on
 *   refused      well-addressed (it has an id and an asker) but not a request
 *                this server can host: the asker is told `bad-request`
 *   unreadable   no usable id or asker — nobody to answer; logged and dropped
 */
export type HostRequestRead =
  | { kind: 'ok'; request: HostRequest }
  | { kind: 'refused'; id: string; metaId: string }
  | { kind: 'unreadable' };

type Bag = Record<string, unknown>;

function isBag(v: unknown): v is Bag {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sanitizeCaptain(raw: unknown): HostedCaptain | undefined {
  if (!isBag(raw)) return undefined;
  return {
    options: {
      name: sanitizeName(raw.name),
      cls: sanitizeClassId(raw.cls),
      horn: sanitizeHornId(raw.horn),
    },
    shift: sanitizeShift(raw.shift),
  };
}

/** The captains, or undefined when the list is not 1..playerCap captain bags. */
function sanitizeCaptains(raw: unknown): HostedCaptain[] | undefined {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > CONFIG.map.playerCap) return undefined;
  const out: HostedCaptain[] = [];
  for (const entry of raw) {
    const captain = sanitizeCaptain(entry);
    if (captain === undefined) return undefined;
    out.push(captain);
  }
  return out;
}

function sanitizeMode(raw: unknown): LinkMatchMode | undefined {
  return LINK_MATCH_MODES.find((m) => m === raw);
}

/** A private lobby's bot list: one bot per entry, an unknown tier read as
 *  the default (never dropped, never a refusal — the host asked for a bot
 *  there), at most the berths `captains` leave; none → undefined. */
function sanitizeBotTiers(raw: unknown, mode: LinkMatchMode, captains: number): BotDifficulty[] | undefined {
  if (mode !== 'private' || !Array.isArray(raw)) return undefined;
  const tiers = raw
    .slice(0, Math.max(0, CONFIG.map.playerCap - captains))
    .map((t: unknown) => (isBotDifficulty(t) ? t : DEFAULT_BOT_DIFFICULTY));
  return tiers.length > 0 ? tiers : undefined;
}

/** The body of a request whose id and asker are already known good. */
function sanitizeBody(raw: Bag, id: string, metaId: string): HostRequest | undefined {
  const captains = sanitizeCaptains(raw.captains);
  const mode = sanitizeMode(raw.mode);
  if (captains === undefined || mode === undefined) return undefined;
  // The count the asker states must be the count it sent: a disagreement is a
  // malformed request, never a boarding gate waiting on captains who have no seat.
  if (raw.expectedCaptains !== captains.length) return undefined;
  // Solo vs AI is one captain, by definition.
  if (mode === 'soloVsAi' && captains.length !== 1) return undefined;
  return {
    id,
    metaId,
    mode,
    botFill: raw.botFill === true,
    // Shape only; sanitizeRoomOptions owns the value check.
    mapSeed: typeof raw.mapSeed === 'number' ? raw.mapSeed : undefined,
    seedText: linkSeedText(raw.seedText),
    botDifficulty: isBotDifficulty(raw.botDifficulty) ? raw.botDifficulty : undefined,
    botTiers: sanitizeBotTiers(raw.botTiers, mode, captains.length),
    captains,
  };
}

/** Read one raw link message as a "host this match" request. Pure. */
export function sanitizeHostRequest(raw: unknown): HostRequestRead {
  if (!isBag(raw) || !isLinkId(raw.id) || !isLinkId(raw.metaId)) return { kind: 'unreadable' };
  const { id, metaId } = raw;
  if (raw.v !== LINK_VERSION) return { kind: 'refused', id, metaId };
  const request = sanitizeBody(raw, id, metaId);
  return request === undefined ? { kind: 'refused', id, metaId } : { kind: 'ok', request };
}

/**
 * The arena's room-create options for a request, stamped with the link ticket
 * so `sanitizeRoomOptions` admits bot fill, the private mode and a pinned map.
 * `mapSeed` is the seed the request's seed text resolved to, when it had one.
 * A private lobby's bot list rides as `botTiers` (sanitizeBody keeps it on
 * private requests only).
 * Solo vs AI uses the arena's own `solo` flag: it derives the one-captain
 * cohort and the full bot roster itself, exactly as the solo door does today —
 * at the request's bot difficulty, the one mode that carries one.
 */
export function createOptionsFor(request: HostRequest, mapSeed: number | undefined = request.mapSeed): RoomOptions {
  const base: RoomOptions = { linkTicket: linkTicket(), mapSeed };
  if (request.mode === 'soloVsAi') return { ...base, solo: true, botDifficulty: request.botDifficulty };
  return {
    ...base,
    expectedCaptains: request.captains.length,
    botFill: request.botFill ? true : undefined,
    mode: request.mode === 'private' ? 'private' : undefined,
    botTiers: request.botTiers,
  };
}

/** The matchmaker's arena handle: metadata, never a Room instance. */
export interface ArenaHandle {
  roomId: string;
}

/** What Colyseus's `buildSeatReservation` returns. */
export interface BuiltSeat {
  name: string;
  sessionId: string;
  roomId: string;
  /** Colyseus types it optional; in practice always the creating process. */
  processId?: string;
}

/** The three matchmaker calls, the session id mint, and the one way an arena
 *  nobody will board is ended at once. */
export interface ArenaMaker<H extends ArenaHandle = ArenaHandle> {
  create(options: RoomOptions): Promise<H>;
  reserve(
    arena: H,
    seats: Array<{ sessionId: string; options: JoinOptions; auth: { shift: ShiftId } }>,
  ): Promise<boolean[]>;
  seat(arena: H, sessionId: string): BuiltSeat;
  newSessionId(): string;
  /** End the arena `roomId` now (its asker gave up before the seats could be
   *  handed over), freeing its place under the hard cap. */
  dispose(roomId: string): Promise<void>;
}

/** Who is answering, stamped on every reply and every seat. */
export interface HostIdentity {
  /** This server's id — Colyseus's process id, the one a seat's `processId` is. */
  serverId: string;
  /** This server's public address: a bare host[:port]. */
  address: string;
}

export function refusal(id: string, serverId: string, reason: HostRefusal): HostMatchReply {
  return { v: LINK_VERSION, id, ok: false, serverId, reason };
}

/** The seat as it crosses the link: exactly Colyseus's fields, naming this server. */
function linkSeat(built: BuiltSeat, who: HostIdentity): LinkSeat {
  return {
    name: built.name,
    sessionId: built.sessionId,
    roomId: built.roomId,
    processId: built.processId ?? who.serverId,
    publicAddress: who.address,
  };
}

/**
 * Create the arena and reserve one seat per captain. A seat the arena refused
 * is null in its captain's slot (reserveMultipleSeatsFor answers per seat);
 * a throw from the create or the reservation is a `failed` refusal.
 * Never rejects.
 *
 * A seed text that cannot be resolved is reported to `onSeedError` (by default
 * `onError`) and the match is hosted on a random map — exactly what the old
 * LobbyRoom did (`lobby.seedFailed`, then no seed): a started lobby still gets
 * its match.
 */
export async function hostMatch<H extends ArenaHandle>(
  request: HostRequest,
  maker: ArenaMaker<H>,
  who: HostIdentity,
  onError: (err: unknown) => void = () => undefined,
  resolveSeed: SeedResolver = seedResolver(),
  onSeedError: (err: unknown) => void = onError,
): Promise<HostMatchReply> {
  try {
    // The host's seed text names the map; a request with none keeps whatever
    // seed it pinned (the dev route) or lets the arena roll one.
    const mapSeed = mapSeedFromText(request.seedText, resolveSeed, onSeedError) ?? request.mapSeed;
    const arena = await maker.create(createOptionsFor(request, mapSeed));
    const sessionIds = request.captains.map(() => maker.newSessionId());
    const reserved = await maker.reserve(
      arena,
      request.captains.map((c, i) => ({ sessionId: sessionIds[i], options: c.options, auth: { shift: c.shift } })),
    );
    const seats = sessionIds.map((sessionId, i) => (reserved[i] ? linkSeat(maker.seat(arena, sessionId), who) : null));
    return { v: LINK_VERSION, id: request.id, ok: true, serverId: who.serverId, roomId: arena.roomId, seats };
  } catch (err) {
    onError(err);
    return refusal(request.id, who.serverId, 'failed');
  }
}

/** How long an answer is remembered. Far longer than any asker waits. */
const LEDGER_TTL_MS = 60_000;
const LEDGER_MAX = 1024;

/**
 * THE IDEMPOTENCY LEDGER: request id → the answer being (or already) worked
 * out. `once` runs `work` for an id it has never seen and hands every later
 * caller of that id the SAME promise — so a request delivered twice creates
 * one arena and is answered twice with one reply. Entries expire, and the
 * ledger is bounded: the oldest entry goes first.
 */
export class HostLedger<T> {
  private readonly entries = new Map<string, { at: number; answer: Promise<T> }>();

  constructor(private readonly now: () => number = Date.now) {}

  once(id: string, work: () => Promise<T>): Promise<T> {
    this.sweep();
    const known = this.entries.get(id);
    if (known !== undefined) return known.answer;
    const answer = work();
    this.entries.set(id, { at: this.now(), answer });
    return answer;
  }

  get size(): number {
    return this.entries.size;
  }

  /** Map iteration is insertion order, so the oldest entries come first. */
  private sweep(): void {
    const cutoff = this.now() - LEDGER_TTL_MS;
    for (const [id, entry] of this.entries) {
      if (entry.at > cutoff && this.entries.size < LEDGER_MAX) break;
      this.entries.delete(id);
    }
  }
}
