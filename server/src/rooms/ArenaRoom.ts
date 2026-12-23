// Thin Colyseus adapter around the plain-TS World simulation + Match state
// machine. A ROOM EXISTS BEFORE ITS MAP (rooms/loadingStage.ts): onCreate
// returns at once and asks the map source for the map; the World, the Match,
// the bots and the timestep are built when it arrives (`installMap`), and the
// captains who joined meanwhile are admitted then, in join order.
// All game logic lives in game/ — this room only bridges: joins/
// leaves <-> roster schema + match roster notifications, "i" input bytes ->
// World's input store, fixed steps -> match update + per-client frames, and
// implements the Match side-effect hooks (lock/unlock/broadcast/disconnect).
// Story 0.3 adds the operability glue: structured lifecycle logging,
// match.end/match.abort telemetry, tick-error containment, metrics feeds,
// and the JOINING-deadline kick — all adapter-side (game/ stays pure).

import { ClientState, CloseCode, ErrorCode, Room, ServerError, generateId, type Client } from 'colyseus';
import {
  CONFIG,
  MSG,
  SHIP_CLASS_IDS,
  SUPPLY_WIRE_SLOTS,
  decodeInput,
  isAfloat,
  mulberry32,
  sanitizeClassId,
  sanitizeHornId,
  zoneGroups,
  isShiftId,
  type LoadingMsg,
  type RequeueMsg,
  type ResultsMsg,
  type MatchPhase,
  type Rng,
  type ShiftId,
  type ShipClassId,
  type WelcomeMsg,
} from '@salvo/shared';
import { ArenaState, PlayerMeta } from './schema/ArenaState.js';
import { World, type ShipRecord } from '../game/world.js';
import { freshDispersionKey } from '../game/dispersionKey.js';

import { buildFrame } from '../game/frames.js';
import { FrameWire } from '../game/frameWire.js';
import {
  Match,
  defaultTimings,
  dropPolicy,
  resolveTickErrorTolerance,
  shouldAbortOnTickError,
  type MatchHooks,
  type MatchTimings,
} from '../game/match.js';
import { createLogger, type LogFields, type Logger } from '../log.js';
import { buildMatchRecord, handCount } from '../game/matchRecord.js';
import { getAccountWriter, getGameVersion } from '../game/accountWriter.js';
import { registerRoom, type RoomMetricsHandle } from '../metrics.js';
import { RttEstimator } from '../game/rtt.js';
import {
  protocolVersionError,
  sanitizeShift,
  sanitizeName,
  sanitizeRoomOptions,
  type JoinOptions,
  type RoomOptions,
  type SanitizedRoomOptions,
  type SpawnPose,
} from './roomOptions.js';
import { tierDealerFor, type TierDealer } from './botTiers.js';
import { LoadingStage, type PendingCaptain } from './loadingStage.js';
import { getMapSource, type ReadyMap } from '../mapSource.js';

const SIM_DT_MS = CONFIG.tick.simDtMs; // 50ms fixed step (20Hz)
const INTERVAL_MS = 1000 / 60; // setTimestep cadence
const MAX_ACCUMULATED_MS = SIM_DT_MS * 5; // spiral-of-death cap
/**
 * Cap on unanswered ping nonces retained per client. With one ping per
 * CONFIG.net.pingIntervalMs and a CONFIG.net.rttWindowMs estimator window,
 * anything older than the window is useless anyway; 16 comfortably covers the
 * window at the 1s cadence while bounding a client that simply never echoes.
 */
const MAX_OUTSTANDING_PINGS = 16;
/** Telemetry mode tag (one room type today) carried on match.end/match.abort. */
const MODE = 'arena';

/**
 * The listing-metadata block this room publishes (Story 6.6): which door
 * created it, and how many humans are aboard RIGHT NOW (see publishListing for
 * why the driver's own `clients` count cannot answer that). Read by the link's
 * census (linkLoad.ts), which the Meta API's `/liveness` adds up (Story 13.3).
 */
export interface ArenaListingMeta {
  /** 'private' (cycle 167): formed by a private lobby — the link-ticketed
   *  create path, never a client bag (see sanitizeRoomOptions). */
  mode: 'standard' | 'soloVsAi' | 'private';
  humans: number;
}
/** The zeroed "unrevealed" next-ring mirror (r 0 = no reveal — see ArenaState). */
const ZERO_RING = Object.freeze({ cx: 0, cy: 0, r: 0 });
/**
 * Rejection message for a direct create or join (Story 6.1; every public door
 * since Story 13.3). Every captain arrives on a seat this server reserved at
 * the Meta API's request instead; the direct door is dev-only
 * (HC_DEV_OPTIONS=1) so the headless smokes can keep driving an arena straight.
 */
export const ARENA_DIRECT_JOIN_ERROR = 'this room is not joinable directly — use the queue';
/**
 * Bounded redraws when a joining captain's callsign collides with a bot's
 * (Story 6.5). One is normally enough — the pool is drawn without repeat — so
 * this only covers the unlucky case where the NEXT name also matches the
 * player. Bounded rather than looped-until-clear: a name search must never be
 * able to spin on a pathological pool.
 */
const CALLSIGN_REDRAWS = 4;

/**
 * Render a thrown value into log fields WITHOUT ever throwing ourselves:
 * `String(err)` itself throws for prototype-less values (`throw
 * Object.create(null)`), and a throw here would escape the tick-error
 * containment straight into core's bare setInterval. Errors keep their
 * message and a separate stack field for forensics.
 */
function describeError(err: unknown): LogFields {
  if (err instanceof Error) return { error: err.message, stack: err.stack };
  try {
    return { error: String(err) };
  } catch {
    return { error: 'unstringifiable' };
  }
}

/**
 * Close codes that earn the reconnect grace window (story 0.2, finding F1).
 * EXACTLY the set the @colyseus/sdk itself auto-reconnects on (verified against
 * @colyseus/sdk 0.18.2 Connection.onclose → handleReconnection) — genuine
 * abnormal/network drops. Every other code is a punitive or deliberate close
 * that must tear down immediately: WITH_ERROR 4002 (rate-limit / malformed-
 * message kick — verified as the code core passes onDrop from
 * #_forciblyCloseClient in @colyseus/core 0.18.13 Room.mjs:1432), SERVER_SHUTDOWN,
 * FAILED_TO_RECONNECT, etc. (CONSENTED 4000 never reaches onDrop — core routes
 * it straight to onLeave). Referenced by name off the CloseCode enum re-exported
 * from 'colyseus'.
 */
const RECONNECTABLE_CLOSE_CODES: ReadonlySet<number> = new Set([
  CloseCode.GOING_AWAY, // 1001
  CloseCode.NO_STATUS_RECEIVED, // 1005
  CloseCode.ABNORMAL_CLOSURE, // 1006
  CloseCode.MAY_TRY_RECONNECT, // 4010
]);

/**
 * Per-client RTT measurement state for the D1 ping loop ('p' channel). The
 * room sends MSG.ping every CONFIG.net.pingIntervalMs; the client echoes the
 * nonce; the elapsed REAL time (performance.now — this is the I/O adapter, not
 * the sim, so wall-clock is correct here) is one RTT sample. The estimator's
 * windowed min feeds World.setRtt after every sample.
 */
interface PingState {
  estimator: RttEstimator;
  /** Last nonce sent (incrementing per client). */
  nonce: number;
  /** Outstanding nonce -> real send time (performance.now ms); bounded. */
  outstanding: Map<number, number>;
}

// Colyseus 0.17 changed the Room generic from `Room<State>` to
// `Room<{ state: State }>` (the parameter is now a RoomOptions bag carrying
// state/metadata/client types — @colyseus/core 0.18.13 Room.d.ts:49 declares
// `RoomOptions`, :128 declares `Room<T extends RoomOptions = RoomOptions>`),
// so `this.state` types as ArenaState again.
/**
 * A roster row's `alive` projection. A row whose ship record is GONE reads
 * dead, never the schema default `true`: no reachable path leaves such a row
 * today (bots are never removed; a departed human's row is deleted with the
 * record), but a ghost row would otherwise hold "N AFLOAT" one too high for
 * the rest of the match — cycle 189 hardening after the 2026-10-14 "2 afloat"
 * investigation (epic-9 amendment 142 era).
 */
function rowAfloat(ship: ShipRecord | undefined): boolean {
  return ship !== undefined && isAfloat(ship.lifecycle);
}

export class ArenaRoom extends Room<{ state: ArenaState }> {
  maxClients = CONFIG.map.playerCap;
  autoDispose = true;
  // Transport-level input flood guard (0.17): breach = forced disconnect.
  // CONFIG.net.maxMessagesPerSecond is the single source of truth; the budget
  // is sized for burst DELIVERY after a wifi stall, not just the 20Hz send
  // cadence (see constants.ts for the arrival-window derivation). CAUTION: the
  // 1s window resets off room.clock, which only advances while the simulation
  // interval runs — if the sim is ever paused, this degrades into a cumulative
  // cap that kicks an honest 20Hz client after ~10s.
  maxMessagesPerSecond = CONFIG.net.maxMessagesPerSecond;

  /**
   * THE ARENA HAS NO PUBLIC DOOR (Story 13.3, AC 15). A captain reaches a
   * match one of two ways, and neither calls this method:
   *   - a SEAT this server reserved when the Meta API asked it to host the
   *     match ("host this match", linkHost.ts) — matchMaker
   *     .reserveMultipleSeatsFor calls the room's `_reserveSeat` directly and
   *     never invokes callOnAuth;
   *   - a RESUME — matchMaker.reconnect() never calls onAuth either (the
   *     reconnection token is the auth).
   * So everything that DOES arrive here — Colyseus's `/matchmake/create`,
   * `joinOrCreate`, `join` and `joinById` alike — is refused, the old
   * `solo: true` door included (solo vs AI is the Meta API's since Story 13.3).
   *
   * The one exception is the DEV DOOR: with HC_DEV_OPTIONS=1 a direct create
   * or join is let in, so the headless smokes can drive an arena straight.
   * Static onAuth runs at matchmake time — BEFORE room lookup or any socket
   * work (verified in @colyseus/core MatchMaker → callOnAuth) — and the PV gate
   * runs first, so a stale smoke bundle is told to refresh rather than told it
   * used the wrong door. A thrown ServerError surfaces to the SDK's matchmake
   * promise as a MatchMakeError carrying this exact message + code.
   */
  static async onAuth(_token: string, options?: JoinOptions): Promise<boolean> {
    const error = protocolVersionError(options?.pv);
    if (error) throw new ServerError(ErrorCode.AUTH_FAILED, error);
    if (process.env.HC_DEV_OPTIONS !== '1') {
      throw new ServerError(ErrorCode.AUTH_FAILED, ARENA_DIRECT_JOIN_ERROR);
    }
    return true;
  }

  private world!: World;
  /**
   * THE LOADING STAGE: non-null from onCreate until the room's map is
   * installed — and for good in a room that ended without one. WHILE IT IS
   * NON-NULL THERE IS NO `world` AND NO `match`: every method that reads either
   * and can run before the map checks this first. Null in a room a test built
   * by hand without onCreate.
   */
  private loading: LoadingStage<Client, JoinOptions> | null = null;
  /**
   * The room's BOT-FLEET stream — seeded ONCE per room from mapSeed
   * decorrelated by a fresh mixing constant (distinct from world.ts's
   * spawn/upgrade streams). Born as the Regatta hue stream (Story 1.12);
   * the hue wheel is gone (Story 10.4, R6), and what the stream still deals is
   * the bot fleet: the hull shuffle and each bot's Shift. Seeded, never
   * Math.random. (The KIT roll's separate stream left with the kit, Story 10.5.)
   */
  private fleetRng!: Rng;
  /**
   * WHICH TIER THE NEXT BOT GETS (epic-13 amendment 59, botTiers.ts): chosen
   * once per room by its door — solo at the join's tier, private at the
   * default, a standard fill rolling each bot from the casual mix on its OWN
   * seeded stream (never fleetRng, whose draws deal the hull order). Only the
   * per-bot tier crosses into the World; game/ never learns the door.
   */
  private botTiers!: TierDealer;
  /** Null only in sandbox mode (dev smokes) — see MatchOverride. */
  private match: Match | null = null;
  private accumulator = 0;
  private joinCounter = 0;
  /**
   * The one-time end-of-match results broadcast, cached when it fires (finding
   * F2). At drop time core removes the client from `this.clients`, so a captain
   * in grace misses the broadcast; if they resume during the results window we
   * re-send this so their results screen still renders. Null until the match
   * finishes — a normal mid-match resume then re-sends nothing.
   */
  private lastResults: ResultsMsg | null = null;
  /** Per-client D1 ping/RTT state; entries live from first ping to teardown. */
  private readonly pings = new Map<string, PingState>();
  /** What each client has been sent so far: frames leave out what has not changed. */
  private readonly frameWire = new FrameWire();
  /**
   * Seats whose captain has gone but whose SCUTTLED hull is still in its Story
   * 5.2 sinking window (Story 6.7, R5). The `PlayerMeta` row outlives the
   * client on purpose: `Match.onPlayerLeave` sinks the hull, but the resulting
   * `sunk` event is framed on a LATER tick, and every client resolves kill-feed
   * names from the live roster at event time — deleting the row with the seat
   * renders the departure as `UNKNOWN VESSEL`, which is exactly the "reads as
   * an ordinary sinking" ruling failing. `alive` is not special-cased: it is
   * projected from the hull's lifecycle by syncRoster, so a scuttled captain
   * shows as a sinking captain, which is what they are. Released by
   * releaseDeparted() once the hull is actually gone (Match.reapDeparted takes
   * it at the founder edge), and unconditionally at dispose so a seat can never
   * be held past the room.
   */
  private readonly departing = new Set<string>();

  // --- story 0.3 operability state -------------------------------------------
  /** Room-generated match identity (one match per room); '' until onCreate. */
  private matchId = '';
  /** Bound room logger; rebuilt in onCreate with {roomId, matchId, mode} + tick. */
  private log: Logger = createLogger({ mode: MODE });
  /** Which door created this room — the census's per-mode split (Story 6.6). */
  private mode: ArenaListingMeta['mode'] = 'standard';
  /** The listing metadata last written, so an unchanged room writes nothing. */
  private publishedListing: ArenaListingMeta | null = null;
  /** Metrics registry handle; null before onCreate and after dispose. */
  private metrics: RoomMetricsHandle | null = null;
  /** Consecutive failed sim steps (world.step + match.update + afterStep). */
  private consecutiveTickErrors = 0;
  /** Effective HC_TICK_ERROR_TOLERANCE, resolved ONCE in onCreate. */
  private tickErrorTolerance = 1;
  /** True once a tick-error abort fired — stops stepping until dispose lands. */
  private aborting = false;
  /** match.end emitted — an ended match must never also emit match.abort. */
  private matchEndEmitted = false;
  /** match.abort emitted — at most once, shared by tick-error + abandoned paths. */
  private matchAbortEmitted = false;
  /** match.activate logged (one-shot, observed AFTER the transition completes). */
  private matchActivateLogged = false;
  // HC_DEBUG once-per-second tick summary accumulators (cheap scalars only).
  private debugSteps = 0;
  private debugTotalMs = 0;
  private debugMaxMs = 0;
  private debugWindowStart = Date.now();

  onCreate(options: RoomOptions = {}): void {
    // SECURITY (findings C1/C2): matchOverride/zoneOverride arrive verbatim
    // from client-supplied joinOrCreate options. Only honor them when the
    // server process opts in via HC_DEV_OPTIONS=1 (smokes/tests only) —
    // otherwise a hostile client could trap joiners in a lifecycle-less
    // sandbox room, DoS via huge minHumans/countdownMs/resultsMs, or desync
    // the server's storm from what honest clients render.
    const devEnabled = process.env.HC_DEV_OPTIONS === '1';
    const { sanitized: input, rejectedKeys } = sanitizeRoomOptions(options, devEnabled);
    // SOLO VS AI (Story 6.5): a one-captain cohort. Both fields are DERIVED
    // here rather than taken from matchOverride — that is the dev-gated door,
    // and this is a production mode. expectedCaptains 1 is what makes the
    // boarding gate arm on the single human's join (and what locks the room at
    // birth); minHumans 1 is what lets the countdown arm at all.
    const sanitized: SanitizedRoomOptions = input.solo ? { ...input, expectedCaptains: 1 } : input;

    const stage = new LoadingStage<Client, JoinOptions>();
    this.loading = stage;
    // Registers the room's metrics: from here it counts under the hard cap,
    // map or no map.
    this.initOperability(rejectedKeys);

    // Core attaches its dispose handling only after onCreate returns — a
    // throw below would otherwise strand the metrics registration forever
    // (no onDispose ever runs for a room that failed to create).
    try {
      this.openRoom(sanitized);
      this.requestMap(stage, sanitized);
    } catch (err) {
      stage.over = true;
      this.metrics?.unregister();
      this.metrics = null;
      throw err;
    }
  }

  /**
   * Everything a room is BEFORE ITS MAP: its state, its lock, its listing and
   * its message handlers. No World, no Match and no timestep — those are
   * `installMap`'s.
   */
  private openRoom(sanitized: SanitizedRoomOptions): void {
    // A FORMED room is SEALED FROM BIRTH (Eric ruling 2026-08-15: "No more late
    // arrivals"). expectedCaptains is set by "host this match" (Story 13.3), and
    // it means the cohort was fixed at the instant the match formed — so the
    // room is locked here rather than at startCountdown, and Match never
    // unlocks it again.
    //
    // Locking does NOT interfere with the seats the link is about to reserve:
    // _reserveSeat checks maxClients and never consults `locked`, and the join
    // path consumes a reservation without testing it either. Verified against
    // @colyseus/core 0.18.13 (Room.mjs:1302-1304 — the only gate is
    // hasReachedMaxClients()).
    //
    // In production this is defence in depth — ArenaRoom.onAuth already refuses
    // every direct create or join without HC_DEV_OPTIONS — but it makes the guarantee
    // STRUCTURAL rather than a property of one door being shut.
    if (sanitized.expectedCaptains !== undefined) void this.lock();

    // mapSeed and mapRadius read 0 until the map is installed; the welcome a
    // captain is sent then carries both.
    this.state = new ArenaState();

    // LISTING metadata for the link's census (Story 6.6). This is the ONLY place the
    // arena's mode is written down, and it goes on the ROOM LISTING — never
    // into the World, the Match or anything under game/, which still never
    // learns what kind of door created it (Story 6.5's boundary).
    //
    // FREE at create time: setMetadata skips its driver.persist while
    // `_internalState` is CREATING, and core only flips that to CREATED after
    // onCreate returns (@colyseus/core 0.18.13 MatchMaker.mjs:307). It assigns
    // `_listing.metadata` in place on the live listing, and the create-time
    // `driver.persist(listing, true)`
    // that runs right after onCreate carries the metadata with it. So this
    // costs zero extra driver writes — one write, as before.
    this.mode = ArenaRoom.listingModeOf(sanitized);
    this.publishListing();

    this.onMessageBytes(MSG.input, (client: Client, bytes: unknown) => this.onInputMessage(client, bytes));
    this.onMessage(MSG.spend, (client: Client, raw: unknown) => this.onSpendMessage(client, raw));
    this.onMessage(MSG.ping, (client: Client, raw: unknown) => this.onPongMessage(client, raw));
    this.onMessage(MSG.loaded, (client: Client) => this.onLoadedMessage(client));
  }

  /**
   * Ask the map source for this room's map (mapSource.ts). A LINKED server's
   * source answers later, off this call: the room stays in its loading stage
   * meanwhile. A server with no Redis has the LOCAL source, which answers
   * before `request` returns — such a room is live when onCreate returns.
   *
   * mapSeed pins the deterministic map: dev-only (HC_DEV_OPTIONS-gated like
   * the other overrides) for latency-harness smokes, OR a trusted bag's. A
   * private lobby's host seed arrives as TEXT (cycle 167, ruling 3), admitted
   * only under the server's link ticket. Every other room gets a random map.
   */
  private requestMap(stage: LoadingStage<Client, JoinOptions>, sanitized: SanitizedRoomOptions): void {
    stage.creating = true;
    const cancel = getMapSource().request(
      { log: this.log, mapSeed: sanitized.mapSeed, seedText: sanitized.seedText },
      {
        seed: (seed) => this.onMapSeed(stage, seed),
        ready: (map) => this.onMapReady(stage, sanitized, map),
        unavailable: () => this.onMapUnavailable(stage),
      },
    );
    stage.creating = false;
    if (!stage.over) stage.cancel = cancel;
    // The local source installed the map inside the call and it threw: the
    // create fails, as it did when onCreate built the World itself.
    if (stage.failure !== undefined) throw stage.failure.error;
  }

  /** The seed is known (before the map, or changed): tell every captain held
   *  so far, so their browsers build the map meanwhile. */
  private onMapSeed(stage: LoadingStage<Client, JoinOptions>, seed: number): void {
    if (stage.over || stage.seed === seed) return;
    stage.seed = seed;
    for (const held of stage.captains) this.sendLoading(held.client, seed);
  }

  /** Best effort: a captain the seed could not be sent to still gets the
   *  welcome, whose seed is the one that counts. */
  private sendLoading(client: Client, mapSeed: number): void {
    try {
      const msg: LoadingMsg = { mapSeed };
      client.send(MSG.loading, msg);
    } catch (err) {
      this.warnQuietly('room.loadingSendFailed', err);
    }
  }

  /**
   * The map arrived. NOTHING MAY THROW OUT OF HERE: on a linked server this is
   * called from the map source's own promise chain. A room that was disposed or
   * gave up meanwhile ignores it.
   */
  private onMapReady(stage: LoadingStage<Client, JoinOptions>, sanitized: SanitizedRoomOptions, map: ReadyMap): void {
    if (stage.over) return;
    try {
      this.installMap(stage, sanitized, map);
    } catch (err) {
      stage.over = true;
      stage.failure = { error: err };
      if (stage.creating) return; // onCreate throws it (requestMap)
      try {
        this.log.error('room.installFailed', describeError(err));
      } catch {
        /* diagnostics are best-effort */
      }
      void this.disconnect();
    }
  }

  /** No map could be had (mapSource.ts logged `map.unavailable`): the room
   *  ends. A captain held here sees their connection close before any welcome,
   *  which the client already answers with its own words. */
  private onMapUnavailable(stage: LoadingStage<Client, JoinOptions>): void {
    if (stage.over) return;
    stage.over = true;
    void this.disconnect();
  }

  /**
   * The room's World: the map is one fixed size (CONFIG.map.baseRadius).
   * zoneOverride (dev-only) reshapes the storm timeline
   * for smokes/tests, undefined => shipped CONFIG.zone.
   *
   * zoneSeeds: per-room, PER-RING server-private nonces for the ring streams
   * (amendment 10 + review FIX 2). mapSeed rides the welcome, so ring offsets
   * must NOT be derivable from it — and each ring gets its OWN independent
   * nonce so a revealed ring's geometry cannot be brute-forced back into a
   * shared stream state to precompute later rings. Non-deterministic entropy
   * is legal HERE (the I/O adapter, like the random map seed — never in
   * game/); the World stays pure and just consumes the seeds. Deliberately NOT
   * a dev option: nothing needs to pin rolls (smokes assert ring structure,
   * not specific offsets). Split out of onCreate so tests can pin that the
   * world actually receives caller-supplied seed material.
   *
   * NOTHING ABOUT THE CARD ECONOMY COMES THROUGH HERE ANY MORE (Story 8.14):
   * the match pool, its seed and the three `deck.*` reporting seams are gone
   * with the deck itself (amendments 89a/94). The common pool is the catalog,
   * per-ship state is the only draw input, and the take ledger never leaves
   * the World.
   */
  private buildWorld(sanitized: SanitizedRoomOptions, ready: ReadyMap): World {
    const zoneCfg = sanitized.zoneOverride ?? CONFIG.zone;
    const zoneSeeds = Array.from({ length: zoneGroups(zoneCfg) }, () => (Math.random() * 0xffffffff) >>> 0);
    // The pseudonym seed is fresh per-room adapter entropy (the zoneSeeds
    // posture): track ids must never be derivable from the client-known
    // mapSeed.
    // drops (Story 10.9) and supplyDrops (Story 12.4) are read off the
    // SANITIZED matchOverride — the dev-gated door — not off the Match, so a
    // sandbox room (no Match) honours them too. Undefined on every production
    // room.
    return new World(ready.seed, zoneCfg, {
      // THE FINISHED MAP (and, from the map maker, its nav data): the World
      // generates nothing.
      map: ready.map,
      nav: ready.nav,
      zoneSeeds,
      pseudonymSeed: (Math.random() * 0xffffffff) >>> 0,
      // Story 11.1 review fix: the per-room DISPERSION KEY — 32 random bytes,
      // independent of the pseudonym seed and every other stream (a shooter
      // can brute-force one shell's 32-bit seed off its landing; under the
      // World's HMAC that reveals nothing else).
      dispersionKey: freshDispersionKey(),
      drops: sanitized.matchOverride?.drops,
      supplyDrops: sanitized.matchOverride?.supplyDrops,
      // Story 12.4 dev arm: `statRoll: false` = an empty die (no level rolls).
      statRoll: sanitized.matchOverride?.statRoll === false ? { ...CONFIG.xp.statRoll, faces: [] } : undefined,
    });
  }

  /**
   * Best-effort diagnostic: log a warning and swallow anything the logging
   * itself throws (the room.requeueBroadcastFailed posture — a report must
   * never become a second failure).
   */
  private warnQuietly(event: string, err: unknown): void {
    try {
      this.log.warn(event, describeError(err));
    } catch {
      /* diagnostics are best-effort */
    }
  }

  /**
   * Publish this room's listing metadata (read by the link's census,
   * linkLoad.ts) — ONLY WHEN A VALUE CHANGED. Never on a tick: setMetadata
   * persists to the matchmaker driver, and a 20 Hz room would turn that into a
   * write storm.
   *
   * WHY `humans` IS PUBLISHED AT ALL — the driver's own `clients` count is not
   * this room's population, it is its SEAT LEDGER, and it over-reports in two
   * ways that both land on the front page (verified in @colyseus/core 0.18.13
   * Room.mjs):
   *
   *   1. `#_decrementClientCount()` runs inside `#_onAfterLeave`, which for a
   *      room defining `onDrop` is deferred until the `allowReconnection()`
   *      promise settles. This room grants CONFIG.net.reconnectGraceSeconds
   *      (60), so a captain who closes their tab was still being counted as
   *      ONLINE a full minute later. That is the ordinary way a player leaves.
   *   2. `#_incrementClientCount()` runs inside `_reserveSeat` — the moment a
   *      seat is reserved, before its captain has connected — so every seat
   *      handoff counted a cohort early.
   *
   * `this.clients` answers both: core pushes into it in `_onJoin` and deletes
   * from it at the TOP of `_onLeave` (before onDrop/onLeave run), and a
   * reserved-but-unjoined seat is never in it. So the count published here is
   * the number of humans actually connected to this room, right now.
   *
   * Both keys are written together as ONE object every time, and since
   * Colyseus 0.18 that is a CORRECTNESS requirement rather than a tidiness
   * one: `setMetadata` REPLACES the whole metadata object outright
   * (`this._listing.metadata = meta`, @colyseus/core 0.18.13 Room.mjs:663-669)
   * where 0.17 shallow-merged into it. A partial write is therefore a SILENT
   * WIPE of every key it omits — so `publishListing` writes every key of
   * ArenaListingMeta on every call, and colyseus018.test.ts pins that.
   *
   * The catch is load-bearing, not decoration: a bare `void` on an async call
   * makes any failure an UNHANDLED REJECTION that fails the whole test file
   * around it. `setMetadata` dereferences core's `_listing`, which only the
   * matchmaker creates — so every unit test that constructs an ArenaRoom
   * directly (solo.test.ts et al) hits it — and against a remote driver a
   * persist can legitimately fail. A missing listing tag degrades the census's
   * per-mode split to 'standard' and its human count to the seat ledger; it
   * must never take the room down with it. Clearing the mirror on failure is
   * what makes the next change RETRY instead of believing it already published.
   */
  private publishListing(): void {
    const meta: ArenaListingMeta = { mode: this.mode, humans: this.clients.length };
    const prev = this.publishedListing;
    if (prev !== null && prev.mode === meta.mode && prev.humans === meta.humans) return;
    this.publishedListing = meta;
    void this.setMetadata(meta).catch((err: unknown) => {
      this.publishedListing = null;
      this.warnQuietly('room.modeMetadataFailed', err);
    });
  }

  /**
   * THE MAP IS IN: build everything a match is — the World on the finished
   * map, the Match, the bots — start the timestep, then admit the captains who
   * joined while the room was loading, in join order.
   */
  private installMap(stage: LoadingStage<Client, JoinOptions>, sanitized: SanitizedRoomOptions, ready: ReadyMap): void {
    const seed = ready.seed;
    this.world = this.buildWorld(sanitized, ready);
    // The bot-fleet stream (born as the Story 1.12 hue stream): one mulberry32
    // per room, decorrelated from mapgen/spawn/upgrade streams by a
    // fresh mixing constant.
    this.fleetRng = mulberry32((seed ^ 0xc2b2ae35) >>> 0);
    this.botTiers = tierDealerFor(sanitized, seed);
    if (!sanitized.matchOverride?.sandbox) {
      this.match = new Match(this.world, this.timings(sanitized), this.matchHooks(ArenaRoom.fillsNoShows(sanitized)));
    }
    this.state.mapSeed = seed;
    this.state.mapRadius = this.world.map.radius;
    // Idle full-map ring until the match activates and anchors the storm
    // timeline (center 0,0 is the schema default; next stays zeroed/unrevealed).
    this.state.zoneCurR = this.world.map.radius;

    // THE BOTS MUST BE IN THE WATER BEFORE THE FIRST TICK (Story 6.5). Not a
    // preference — a correctness requirement: Match.activate() snapshots its
    // participants from world.ships and checkWin() runs in that SAME update(),
    // so a roster holding only the human latches an instant victory, and any
    // bot arriving after that snapshot sinks unrecorded (recordSink refuses ids
    // outside it). Building here — before setTimestep below — is what
    // makes "before activate" structural rather than a race.
    //
    // TRUSTED BOT FILL — a bot-filled private lobby (cycle 167, ruling 4) or a
    // bot-filled standard match (Story 10.11, epic-10 amendment 20): fill the
    // seats the formed cohort does not take, to CONFIG.map.playerCap — at the
    // SAME point as solo, so the bots are in the water before activate() for
    // the same reason. Keyed on `botFill` alone, never on a mode:
    // sanitizeRoomOptions admits it only under the server's link ticket.
    //
    // A PRIVATE LOBBY'S LISTED BOTS (Eric 2026-12-14): exactly the host's
    // list, each at its own tier (the list dealer above) — same point, same
    // reason. See doorFleetSize.
    const fleet = ArenaRoom.doorFleetSize(sanitized);
    if (fleet > 0) this.buildBotFleet(fleet);

    // THE LOADING STAGE ENDS HERE: from this line the room has a World, and a
    // join takes the direct path.
    stage.over = true;
    this.loading = null;

    this.setTimestep((dt) => this.update(dt), INTERVAL_MS);
    // D1 RTT loop: ping every connected client on the room clock. The 'p'
    // channel rides the room-wide transport guard only (never the input store).
    this.clock.setInterval(() => this.sendPings(), CONFIG.net.pingIntervalMs);

    for (const held of stage.drain()) this.admitHeld(held);
  }

  /** Admit one captain who joined while the room was loading. One captain's
   *  failure costs that captain the seat, never the others theirs. */
  private admitHeld(held: PendingCaptain<Client, JoinOptions>): void {
    try {
      this.admit(held.client, held.options, held.loaded);
    } catch (err) {
      this.warnQuietly('client.admitFailed', err);
      held.client.leave(CloseCode.WITH_ERROR);
    }
  }

  /**
   * One ping sweep: send MSG.ping {n, t: world.now} to every fully-JOINED
   * client, recording the REAL send time per nonce (RTT is transport latency —
   * wall clock, not sim clock). The outstanding map is bounded: a client that
   * never echoes sheds its oldest nonces past MAX_OUTSTANDING_PINGS.
   *
   * Every sweep ALSO re-pushes the estimator's windowed min into the World, so
   * window expiry reaches the D1 clamp even when a client stops echoing
   * entirely (estimator drains to null => zero compensation) — staleness must
   * never be gated on the next pong that may never come.
   *
   * ACCEPTED RESIDUAL (flagged for Eric): a client that CONTINUOUSLY delays
   * only its pong echoes can present as a high-latency client and bank
   * compensation up to the ratified 150ms ceiling — bounded by design (AR3's
   * accepted envelope; indistinguishable from, and equivalent to, genuinely
   * routing through a slow link).
   */
  private sendPings(): void {
    if (this.loading !== null) return; // no World yet
    for (const client of this.clients) {
      if (client.state !== ClientState.JOINED) continue;
      const st = this.pingStateFor(client.sessionId);
      st.nonce += 1;
      st.outstanding.set(st.nonce, performance.now());
      while (st.outstanding.size > MAX_OUTSTANDING_PINGS) {
        const oldest = st.outstanding.keys().next().value;
        if (oldest === undefined) break;
        st.outstanding.delete(oldest);
      }
      client.send(MSG.ping, { n: st.nonce, t: this.world.now });
      // Estimator timestamps ride the sim clock (see onPongMessage's addSample),
      // so the expiry probe must too.
      this.world.setRtt(client.sessionId, st.estimator.minMs(this.world.now));
    }
  }

  private pingStateFor(sessionId: string): PingState {
    let st = this.pings.get(sessionId);
    if (!st) {
      st = { estimator: new RttEstimator(CONFIG.net.rttWindowMs), nonce: 0, outstanding: new Map() };
      this.pings.set(sessionId, st);
    }
    return st;
  }

  /**
   * PongMsg echo ('p'): pair the nonce with its recorded send time for one RTT
   * sample, then push the estimator's windowed min into the World for the D1
   * fire-time clamp. Unknown/stale/duplicate nonces (already consumed or
   * pruned) and malformed payloads are ignored — fail-closed, no state change.
   */
  private onPongMessage(client: Client, raw: unknown): void {
    if (this.loading !== null) return; // no World yet (and no ping was sent)
    const st = this.pings.get(client.sessionId);
    const n = (raw as { n?: unknown } | null)?.n;
    if (!st || typeof n !== 'number') return;
    const sentAt = st.outstanding.get(n);
    if (sentAt === undefined) return; // unknown or stale nonce
    st.outstanding.delete(n);
    st.estimator.addSample(performance.now() - sentAt, this.world.now);
    this.world.setRtt(client.sessionId, st.estimator.minMs(this.world.now));
  }

  /**
   * Story 0.3 wiring: match identity, the bound room logger (every line
   * carries roomId/matchId/mode plus the live tick), the console.warn →
   * logWarn migration for rejected dev options, metrics registration, and
   * the tick-error tolerance. process.env is read HERE, in the adapter —
   * never in game/ (resolveTickErrorTolerance stays pure).
   */
  private initOperability(rejectedKeys: string[]): void {
    this.matchId = generateId();
    this.log = createLogger(
      { roomId: this.roomId, matchId: this.matchId, mode: MODE },
      // A room in its loading stage has no World, so no tick to stamp.
      () => (this.loading === null ? { tick: this.world.tick } : {}),
    );
    if (rejectedKeys.length > 0) {
      this.log.warn('room.devOptionsRejected', { rejected: rejectedKeys });
    }
    this.metrics = registerRoom(this.roomId);
    this.tickErrorTolerance = resolveTickErrorTolerance(
      process.env.HC_TICK_ERROR_TOLERANCE,
      process.env.NODE_ENV === 'production',
    );
    this.log.info('room.create', { tolerance: this.tickErrorTolerance });
  }

  /** "i" input bytes → World's input store (fail-closed validation lives there;
   * undecodable bytes go in as null, so they are dropped AND counted by the cap).
   * The input rate cap counts ARRIVALS, so it gets this room's wall clock
   * (monotonic), never the sim clock: a sim that falls behind real time must
   * not turn an honest 20 Hz stream into a flood (game/inputs.ts header). */
  private onInputMessage(client: Client, bytes: unknown): void {
    if (this.loading !== null) return; // no World yet: nothing to steer
    this.world.submitInput(client.sessionId, decodeInput(bytes), performance.now());
  }

  /**
   * Discrete spend message (NOT on the per-tick InputMsg: latest-wins
   * coalescing would drop back-to-back spends; WS ordering gives FIFO for
   * free). All validation lives in spendPoint (fail-closed, unit-testable
   * without Colyseus); spends are bounded by banked points, so no per-channel
   * cap — only the room-wide transport guard (maxMessagesPerSecond) applies.
   */
  private onSpendMessage(client: Client, raw: unknown): void {
    if (this.loading !== null) return; // no World yet: nothing to spend
    this.world.spendPoint(client.sessionId, (raw as { choice?: unknown } | null)?.choice);
  }

  /**
   * "MY GAME IS BUILT" (`MSG.loaded`, no payload — anything sent with it is
   * never read). From a captain still held in the loading stage it is
   * remembered and counted at admission; from a seated captain it goes to the
   * Match's loaded gate, which counts it once. From anyone else it is nothing.
   */
  private onLoadedMessage(client: Client): void {
    if (this.loading !== null) this.loading.markLoaded(client.sessionId);
    else this.match?.captainLoaded(client.sessionId);
  }

  /**
   * The room's lifecycle timings. `expectedCaptains` is the ONE field that is
   * not an override: it arrives from the QUEUE at createRoom (already clamped
   * by sanitizeExpectedCaptains) and switches the room into amendment 8's
   * boarding behavior. Absent — which is every direct joinOrCreate, every
   * headless smoke and every test — the Match runs exactly as it shipped.
   */
  private timings(sanitized: SanitizedRoomOptions): MatchTimings {
    const override = sanitized.matchOverride;
    const base = defaultTimings();
    return {
      countdownMs: override?.countdownMs ?? base.countdownMs,
      resultsMs: override?.resultsMs ?? base.resultsMs,
      joinWindowMs: override?.joinWindowMs ?? base.joinWindowMs,
      minHumans: ArenaRoom.minHumansFor(sanitized),
      expectedCaptains: sanitized.expectedCaptains,
      boardingGraceMs: base.boardingGraceMs,
      // DEV ONLY (Story 8.10): sanitizeRoomOptions has already stripped the
      // whole override without HC_DEV_OPTIONS=1, so this is undefined in
      // production and the Match's arm stays dead.
      autoMulligan: override?.mulligan,
    };
  }

  /** ONE human is the whole cohort in a Solo vs AI room (Story 6.5), so the
   *  countdown must arm at one. minHumans is a PEOPLE count and stays one: the
   *  nineteen bots are participants, never humans, and never advance it. A dev
   *  matchOverride still wins, so no smoke's timings moved. (Split out of
   *  timings() for the complexity budget — Story 8.10 added a field.) */
  private static minHumansFor(sanitized: SanitizedRoomOptions): number | undefined {
    return sanitized.matchOverride?.minHumans ?? ArenaRoom.doorMinHumans(sanitized);
  }

  /** The door's own minHumans: one for solo, and one for any trusted BOT-FILLED
   *  arena — a private lobby with listed bots (Eric 2026-12-14 — the host may
   *  start alone with one bot) or the standard queue's (Story 10.11, epic-10 amendment
   *  20 — one captain arms it); undefined = the CONFIG default (an arena
   *  without bots needs CONFIG.match.minHumans people). */
  private static doorMinHumans(sanitized: SanitizedRoomOptions): number | undefined {
    if (sanitized.solo) return 1;
    return sanitized.botFill || ArenaRoom.listedBots(sanitized) > 0 ? 1 : undefined;
  }

  /** A private lobby's listed bots (Eric 2026-12-14): 0 on every other door.
   *  A lobby with any bot may start with one captain, like a bot-filled one. */
  private static listedBots(sanitized: SanitizedRoomOptions): number {
    return sanitized.mode === 'private' ? (sanitized.botTiers?.length ?? 0) : 0;
  }

  /** How many bots the door builds before the first tick: solo fills to the
   *  cap; a private lobby's list wins over bot fill (it IS the host's fill);
   *  a trusted botFill fills the berths the cohort leaves; else none. */
  private static doorFleetSize(sanitized: SanitizedRoomOptions): number {
    if (sanitized.solo) return CONFIG.map.playerCap - 1;
    const listed = ArenaRoom.listedBots(sanitized);
    if (listed > 0) return listed;
    return sanitized.botFill ? CONFIG.map.playerCap - (sanitized.expectedCaptains ?? 1) : 0;
  }

  /** A captain who never boards is replaced by a bot only in a bot-filled
   *  room WITHOUT a listed fleet: a private lobby's list is the host's whole
   *  fleet even when the request also says `botFill` (the rolling-deploy
   *  shape the Meta API sends, lobbyForming.ts `botFieldsOf`). */
  private static fillsNoShows(sanitized: SanitizedRoomOptions): boolean {
    return sanitized.botFill === true && ArenaRoom.listedBots(sanitized) === 0;
  }

  /** The listing tag for the census: which door formed this room. */
  private static listingModeOf(sanitized: SanitizedRoomOptions): ArenaListingMeta['mode'] {
    if (sanitized.solo) return 'soloVsAi';
    return sanitized.mode === 'private' ? 'private' : 'standard';
  }

  /** The Match state machine's side effects, implemented on the room.
   *  `botFill`: the match was formed with bot fill on, so a captain who never
   *  boards is replaced by a bot (epic-13 amendment 39 k); off, their berth
   *  stays empty. A private lobby's listed bots never fill a no-show (Eric
   *  2026-12-14): only the queue's botFill does. */
  private matchHooks(botFill: boolean): MatchHooks {
    return {
      fillNoShows: (missing: number) => {
        if (botFill) this.buildBotFleet(missing);
      },
      lock: () => void this.lock(),
      unlock: () => void this.unlock(),
      // (The drone-fill hook is GONE — Story 5.6, amendment 41 deleted the
      // match-start fill outright; Story 10.8 retired the PvE fleet itself.)
      broadcastResults: (msg: ResultsMsg) => {
        // Cache before broadcasting (finding F2): a captain in grace isn't in
        // this.clients, so onDrop's resume handler re-sends this to them.
        this.lastResults = msg;
        this.broadcast(MSG.results, msg);
        // Match.finish() is the only caller — the one finish hook, so this is
        // where match.end telemetry is emitted (story 0.3) — and the match
        // record handed over, under the SAME latch (Story 8.21, R3: a match
        // that aborted wrote no match.end and writes no record).
        if (this.emitMatchEnd() && this.match) this.handOverRecord(this.match);
      },
      // Story 6.3 (epic-6 amendments 15/17/18): the cohort-collapse signal, fired
      // by Match immediately BEFORE the disconnect it annotates. BEST-EFFORT AND
      // NEVER LOAD-BEARING — the broadcast is wrapped because the disconnect that
      // follows it is unconditional, and a transport failure here must not throw
      // out of notifyRosterChanged and strand a room that can never refill. An
      // undelivered signal costs the survivor a PLAY press and nothing else.
      requeue: () => {
        const msg: RequeueMsg = { reason: 'cohortLost' };
        try {
          this.broadcast(MSG.requeue, msg);
        } catch (err) {
          // THE HANDLER MUST BE TOTAL TOO (review gate). A guard whose CATCH
          // can throw is not a guard: `String(err)` itself throws for a
          // prototype-less or hostile value (`throw Object.create(null)`), and
          // so can a broken logger — either would escape notifyRosterChanged
          // ahead of the unconditional disconnect() and strand a sealed room
          // that can never refill, which is the ONE failure this wrapper
          // exists to prevent. `describeError` is the shipped total renderer
          // (see its docstring — the tick-error containment needs the same
          // property); the inner catch covers the log CALL, and is empty
          // because there is by then nothing left that can safely speak.
          try {
            this.log.warn('room.requeueBroadcastFailed', describeError(err));
          } catch {
            /* diagnostics are best-effort; the disconnect behind us is not */
          }
        }
      },
      disconnect: () => void this.disconnect(),
    };
  }


  /**
   * FILL THE ROSTER WITH AI CAPTAINS (Story 6.5) — the whole server side of
   * Solo vs AI. `count` is `CONFIG.map.playerCap - 1` for solo, and
   * `playerCap - expectedCaptains` for a bot-filled standard-queue arena
   * (Story 10.11), so the ocean holds a full lobby either way (a private
   * lobby's count is its host's list instead — doorFleetSize): the count is DERIVED from the cap rather than
   * being a new constant, which keeps it in step with the spawn lattice (also
   * exactly playerCap candidates).
   *
   * A BOT GETS A ROSTER ROW, and that is the point of the story. `syncRoster()`
   * walks `state.players`, and every identity surface downstream of it —
   * `n AFLOAT`, the death banner's placement, hull colour, nameplates, the kill
   * feed, the kill-leader register — reads that map. Without a row the player
   * meets nineteen amber-hollow, plateless UNKNOWN VESSELs while the chrome bar
   * insists `1 AFLOAT`. With one, every surface works unmodified.
   */
  private buildBotFleet(count: number): void {
    const order = this.shuffledClasses();
    for (let i = 0; i < count; i += 1) {
      // Bots draw from the SAME common pool a captain draws from (Story 8.14).
      // THE SHIFT is dealt by the bot controller at enrollment, weighted by
      // the personality it rolled (Story 10.12, Eric 2026-11-11, R5 —
      // ai/profiles.ts rollShift, off the controller's own seeded Shift
      // stream), so the room passes none. (It was one uniform draw per bot off
      // this room's bot-fleet stream from Story 10.4; that stream now carries
      // only the class shuffle above.) Never Math.random.
      // THE TIER is the room's to deal (botTiers.ts); the World hears only it.
      const rec = this.world.addBot(order[i % order.length], undefined, undefined, this.botTiers());
      const meta = new PlayerMeta();
      meta.id = rec.id;
      meta.name = rec.name;
      this.state.players.set(rec.id, meta);
    }
    this.log.info('room.botFleet', { bots: count });
  }

  /**
   * The class-dealing order for a bot fleet: every hull (the four battleships
   * since Story 10.4), shuffled ONCE per room off the room's bot-fleet stream.
   * Dealt round-robin, this fields every silhouette in every solo match —
   * which matters because this mode is most players' first match, and
   * cap − 1 independent uniform draws land lopsided often enough. The shuffle
   * is what keeps the same class from always taking the odd seat (whenever
   * cap − 1 is not a multiple of the class count), and it is seeded (never
   * Math.random) like every other roll the room makes.
   */
  private shuffledClasses(): ShipClassId[] {
    const out = [...SHIP_CLASS_IDS];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = this.fleetRng.int(0, i);
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }


  /**
   * Redraw any BOT whose callsign matches the joining captain's (Story 6.5),
   * case-insensitively. The redraw walks the controller's without-repeat order,
   * so it lands on a name nothing else is flying; the bounded retry covers the
   * degenerate case where the very next name also matches the player. The bot's
   * hull, mind, profile and deck are untouched — this is a name and nothing
   * else, and the roster row is re-pointed at the new one.
   */
  private resolveCallsignCollision(name: string): void {
    const key = name.toUpperCase();
    const id = this.botIdNamed(key);
    if (id === null) return;
    for (let i = 0; i < CALLSIGN_REDRAWS; i += 1) {
      const next = this.world.renameBot(id);
      if (next === null || next.toUpperCase() !== key) break;
    }
    const meta = this.state.players.get(id);
    const rec = this.world.ships.get(id);
    if (meta && rec) meta.name = rec.name;
  }

  /** The id of a bot flying `upper` (an already-uppercased callsign), or null. */
  private botIdNamed(upper: string): string | null {
    for (const s of this.world.ships.values()) {
      if (s.role === 'bot' && s.name.toUpperCase() === upper) return s.id;
    }
    return null;
  }

  /**
   * The WelcomeMsg payload, built identically for BOTH doors (Story 6.7): the
   * join at `onJoin`, and the RE-SEND at `onReconnect` that lets a refreshed
   * page render at all. Everything here is either per-seat-immutable
   * (`sessionId`, `mapSeed`, `mapRadius`, the two radar modes) or
   * read live at send time (`t` off `this.world.now`), so the payload is valid
   * mid-match on either path. Nothing phase-dependent belongs here — match
   * phase, countdown, zone, roster and bounty all live in `ArenaState`, which
   * core re-sends in full on the resume ack.
   *
   * NO WIRE CHANGE: this is the shipped message, byte-identical, reached from a
   * second lifecycle hook (PROTOCOL_VERSION stays 40 — amendment-24 precedent,
   * matching the MSG.results re-send in onDrop's resume branch).
   *
   * DELIBERATELY NOT a shared join helper: the ship-spawn half of onJoin
   * (`world.addShip`, the roster row) must stay EXCLUSIVELY on
   * the join path. Core calls onReconnect INSTEAD OF onJoin, and re-running any
   * of it would spawn a second hull for one captain.
   */
  private buildWelcome(sessionId: string): WelcomeMsg {
    return {
      sessionId,
      mapSeed: this.state.mapSeed,
      mapRadius: this.world.map.radius,
      // The rain field's seed — public weather; the client builds the same
      // shared field from it (Story 9.10; since Story 11.6 every other input is
      // the zone clock and the revealed rings, already on the schema).
      fogSeed: this.world.fogSeed,
      t: this.world.now,
    };
  }

  /**
   * A captain's socket joined. WHILE THE ROOM IS LOADING the captain is held —
   * no hull, no roster row — and told the seed if it is known, so the browser
   * builds the map meanwhile; `installMap` admits the held captains in join
   * order. Once the map is in, a join is admitted at once (and is sent no
   * `MSG.loading`: its welcome follows in the same breath).
   *
   * The JOINING deadline and the listing are the SOCKET's, so they are armed
   * and published here, once, whichever path the captain takes; everything
   * about the captain's SEAT is `admit`'s, also once.
   */
  onJoin(client: Client, options: JoinOptions = {}): void {
    const stage = this.loading;
    if (stage === null) {
      this.admit(client, options, false);
    } else {
      stage.hold(client, options);
      if (stage.seed !== undefined) this.sendLoading(client, stage.seed);
      this.log.info('client.hold', { sessionId: client.sessionId });
    }
    this.armJoiningDeadline(client);
    // The census (Story 6.6): the population moved. Publish-on-change, so a room
    // whose roster is stable never writes to the driver again.
    this.publishListing();
  }

  /**
   * SEAT A CAPTAIN IN THE MATCH — the one path every captain takes, whether
   * they joined a live room or were held through its loading stage. `loaded`:
   * the captain already said their game is built, while held.
   */
  private admit(client: Client, options: JoinOptions, loaded: boolean): void {
    const classId = sanitizeClassId(options.cls);
    // A PRESENT-BUT-UNKNOWN class (the three retired ids included) is logged
    // once, the coerced-option style of the other doors (Story 10.4).
    if (options.cls !== undefined && options.cls !== classId) this.log.warn('join.clsCoerced', { to: classId });
    // Foghorn variant (Story 4.5): sanitized HERE like cls — a plain identity
    // option, never a dev override — and handed straight to the ship record.
    // Fail-open to 'standard'; no roster/PlayerMeta field (amendment 52).
    const horn = sanitizeHornId(options.horn);
    // THE SEAT'S SHIFT (Story 10.4 — the seat gun's successor) and the dev
    // spawn fit — both resolved BEFORE anything is spawned or written. Neither
    // can refuse a join: a bad Shift coerces to DEFAULT_SHIFT and a dev fit
    // outside HC_DEV_OPTIONS=1 is stripped.
    // (A legacy `kit` option or `auth.kit` — Story 10.1 — is never read since
    // Story 10.5: silently ignored, never refused.)
    const shift = this.resolveJoinShift(client, options);
    const { devFit, devPose } = this.resolveDevJoin(client, options);
    // THE JOIN ORDINAL IS ROOM STATE, so it is bumped only once the join can
    // no longer be refused. Incrementing it first BURNED an ordinal on every
    // refusal: the next nameless captain came aboard as CAPTAIN-2 with no
    // CAPTAIN-1 in the room.
    this.joinCounter += 1;
    // SECURITY (Story 2.3, deferred-work 127/130): options.name arrives verbatim
    // from joinOrCreate. sanitizeName type-guards it (a non-string used to THROW
    // on .trim()), trims it, and caps it at NAME_MAX code points; undefined ⇒
    // the CAPTAIN-n fallback.
    const name = sanitizeName(options.name) ?? `CAPTAIN-${this.joinCounter}`;
    // A bot fleet was drawn BEFORE this captain arrived (Story 6.5), so its
    // callsigns were picked without knowing the player's. A shared name would
    // print two identical hulls in one kill feed with no way to tell them
    // apart — redraw the bot, never the player.
    this.resolveCallsignCollision(name);

    // A joining CLIENT is always a captain (Story 6.3's role seam, amendment
    // 13): the socket is the proof. Story 6.4's AI captains never reach this
    // door either.
    // `devFit` (Story 8.10, amendment 65) is EMPTY on every production path —
    // the dev gate strips `fitOverride` and the link never forwards it — so
    // this is the shipped spawn unless a smoke asked for a pre-fitted weapon.
    // `devPose` (Story 9.15) likewise: undefined unless a smoke posed the hull.
    this.world.addShip(client.sessionId, name, 'captain', classId, horn, undefined, shift, devFit, devPose);

    // Sandbox mode only (dev smokes): pre-lifecycle interim behavior — the
    // storm starts when the 2nd ship joins. The real lifecycle anchors the
    // zone at the countdown->active transition instead (game/match.ts).
    if (!this.match && this.world.ships.size >= 2) this.world.startZone();

    const meta = new PlayerMeta();
    meta.id = client.sessionId;
    meta.name = name;
    // (No hue: the Regatta wheel is removed everywhere — Story 10.4, R6.)
    this.state.players.set(client.sessionId, meta);

    client.send(MSG.welcome, this.buildWelcome(client.sessionId));

    if (loaded) this.match?.captainLoaded(client.sessionId);
    this.match?.notifyRosterChanged();

    // The seat's Shift rides the join line (Story 10.4, replacing the gun):
    // ops-only, and a captain's OWN pick — never another client's.
    this.log.info('client.join', { sessionId: client.sessionId, shift });
  }

  /**
   * THE SEAT'S SHIFT AT THE ARENA DOOR (Story 10.4 — the seat gun's door,
   * Story 8.14 amendment 95, re-pointed), in precedence order:
   *
   *   1. THE SEAT'S `auth.shift` — the value "host this match" (linkHost.ts)
   *      sanitized and FROZE when it reserved this captain's seat. It rides the
   *      server-only `auth` payload (core surfaces it as `client.auth` in
   *      onJoin), so a seated captain's Shift is one a client cannot reshape
   *      between the Meta API and the arena.
   *   2. THE JOIN OPTION, sanitized here — the dev direct door, which carries
   *      no seat.
   *   3. `DEFAULT_SHIFT`, which is what both of the above fail open to anyway.
   *
   * NOTHING REFUSES. `sanitizeShift` coerces rather than throwing; a malformed
   * seat value is simply not a ShiftId and falls through to the option, then
   * to the default. The legacy `gun` option / `auth.gun` are never read.
   */
  private resolveJoinShift(client: Client, options: JoinOptions): ShiftId {
    const auth: unknown = client.auth;
    const seated: unknown = typeof auth === 'object' && auth !== null ? (auth as { shift?: unknown }).shift : undefined;
    if (isShiftId(seated)) return seated;
    return sanitizeShift(options.shift, this.log);
  }

  /**
   * THE DEV SPAWN FIT at the arena door (Story 8.10, amendment 65; re-homed in
   * 8.14 when the deck door was deleted). `sanitizeRoomOptions` owns the dev
   * gate and the shape check, so this is the same admission every other dev
   * knob gets — and EMPTY on every production path, because the env is unset
   * and the link never forwards the key.
   *
   * THE REJECTIONS ARE LOGGED (Story 8.14 review, F6), once, on the same
   * `devOptionsRejected` event `onCreate` writes for the ROOM's options — the
   * roomOptions contract promises a rejected dev key is announced rather than
   * silently swallowed, and until now this door threw `rejectedKeys` away, so a
   * smoke that mistyped `fitOverride` saw a ship spawn bare with no line saying
   * why. `sessionId` distinguishes it from the room-create line.
   *
   * THE DEV SPAWN POSE (Story 9.15) rides the same admission: `spawnOverride`,
   * dev-gated and value-sanitized there, undefined on every production path.
   */
  private resolveDevJoin(client: Client, options: JoinOptions): { devFit: readonly string[]; devPose: SpawnPose | undefined } {
    const { sanitized, rejectedKeys } = sanitizeRoomOptions(options as RoomOptions, process.env.HC_DEV_OPTIONS === '1');
    if (rejectedKeys.length > 0) {
      this.log.warn('join.devOptionsRejected', { rejected: rejectedKeys, sessionId: client.sessionId });
    }
    return { devFit: sanitized.fitOverride ?? [], devPose: sanitized.spawnOverride };
  }

  /**
   * Resume door (Story 6.7). Core calls this INSTEAD OF onJoin on the
   * reconnection branch (verified in @colyseus/core 0.18.13 Room.mjs:1063-1090 —
   * `isWaitingReconnection` short-circuits the onJoin path entirely), so the
   * seat, the ship, the roster row and the input store all still exist
   * and NOTHING here may re-create any of them: a second `world.addShip` would
   * give one captain two hulls.
   *
   * All this does is RE-SEND the welcome. Until Story 6.7 the payload was
   * unreachable outside onJoin, so a client whose JS heap died — a page refresh
   * — resumed into a socket that would never tell it its own sessionId or the
   * map seed, and could render nothing. An in-page resume gets it too (core
   * makes no distinction) and ignores it idempotently.
   *
   * Sending to a still-RECONNECTING/JOINING client is safe: the message
   * enqueues and flushes on the JOIN_ROOM ack, exactly like the MSG.results
   * re-send in onDrop's resume branch.
   *
   * TOTAL BY CONSTRUCTION. Core wraps this rethrow-true (Room.mjs:1129-1130)
   * and its own catch answers a throw with `_onLeave(FAILED_TO_RECONNECT)` — so
   * an exception here does not degrade the resume, it ABORTS it. A captain who
   * reconnected successfully must never lose the seat to a diagnostic failure,
   * so this takes the warnQuietly posture every other room hook uses.
   */
  onReconnect(client: Client): void {
    // A captain held in the loading stage is granted no reconnection (onDrop),
    // so this cannot run before the map; were it to, there is no welcome yet.
    if (this.loading !== null) return;
    this.frameWire.reset(client.sessionId); // a resumed client (maybe a fresh page) holds nothing: keyframe
    try {
      client.send(MSG.welcome, this.buildWelcome(client.sessionId));
    } catch (err) {
      this.warnQuietly('client.resumeWelcomeFailed', err);
    }
  }

  /**
   * JOINING-deadline kick (story 0.3, deferred-work pickup). Core pushes the
   * client into `this.clients` BEFORE onJoin runs, and the client stays
   * ClientState.JOINING until its JOIN_ROOM ack arrives over the wire
   * (verified in @colyseus/core 0.18.13 Room._onJoin → _onMessage) — so a client
   * that never completes the handshake holds a roster slot and an unbounded
   * `_enqueuedMessages` buffer forever. Arm an unconditional per-client
   * deadline and decide at FIRE time (race-free: a client that reached JOINED
   * is untouchable, and one that already left fails the `this.clients` check).
   * No explicit clearing needed: room clock timers are cleared by core on
   * dispose (`#_dispose` → `clock.clear()`), and a story-0.2 resume never
   * re-runs onJoin (core's reconnection branch calls onReconnect only), so a
   * resumed client never arms a fresh deadline.
   */
  private armJoiningDeadline(client: Client): void {
    this.clock.setTimeout(
      () => this.kickIfStillJoining(client),
      CONFIG.net.joiningDeadlineSeconds * 1000,
    );
  }

  private kickIfStillJoining(client: Client): void {
    if (client.state === ClientState.JOINED || !this.clients.includes(client)) return;
    this.log.warn('client.joiningKick', { sessionId: client.sessionId });
    // Punitive close: WITH_ERROR (4002) is NOT in RECONNECTABLE_CLOSE_CODES,
    // so onDrop routes the kick straight to teardown — no grace window, the
    // roster slot and enqueued-message buffer are freed immediately.
    client.leave(CloseCode.WITH_ERROR);
  }

  /**
   * Reconnect gate (story 0.2). With onDrop defined, Colyseus routes EVERY
   * non-consented close here first, passing the WebSocket close code as the 2nd
   * argument. Only GENUINE abnormal/network drops (RECONNECTABLE_CLOSE_CODES —
   * exactly the set the SDK auto-reconnects on) earn a grace window; PUNITIVE
   * closes get NO grace (finding F1). A rate-limit / malformed-message kick
   * closes WITH_ERROR 4002 — since matchMaker.reconnect() bypasses onAuth, a
   * kicked client still holding its reconnectionToken could otherwise walk
   * right back in, or stall the endgame as a headless ghost; so 4002 (and
   * server shutdown, etc.) falls through to immediate teardown. Consented
   * leaves (room.leave(true) → 4000) skip onDrop entirely and go straight to
   * onLeave.
   *
   * Policy (pure, see game/match.ts dropPolicy): a reconnectable-close,
   * active-match participant whose hull is still afloat gets a grace window —
   * the ship keeps sailing under its last stored input (only World.removeShip
   * clears the input store) as a visible, huntable participant that still
   * counts in the win check. Everyone else falls through to immediate teardown.
   *
   * Teardown ordering, verified against the installed @colyseus/core 0.18.13
   * Room.mjs (_onLeave :1442 → #_onAfterLeave :1472):
   * - 'teardown': we do NOTHING here — core always invokes onLeave right
   *   after an onDrop that set up no reconnection.
   * - 'hold': core defers; on grace expiry / rejection / room dispose it
   *   invokes onLeave (running the teardown), while a successful resume marks
   *   the old client RECONNECTED and skips onLeave entirely. Server side of a
   *   resume is otherwise a no-op: the same-Room client kept its listeners
   *   and per-tick frames resume via afterStep once the ack lands (state
   *   JOINED). Two things the ack alone does NOT carry are re-sent by hand:
   *   the one-time results broadcast (finding F2, below — a captain who
   *   resumes during the results window missed it), and the welcome
   *   (onReconnect, Story 6.7 — a PAGE REFRESH lost its JS heap and has no
   *   sessionId or map seed to render with).
   * If the ship is sunk DURING the grace window, the pending reconnection is
   * left untouched — a resuming client lands in the normal post-death flow
   * (spectator frames), and Match.recordSink's dedupe keeps the real combat
   * placement when teardown eventually runs.
   */
  onDrop(client: Client, code?: number): void {
    // THE 60-SECOND OVER-COUNT ENDS HERE (Story 6.6). Core deletes the client
    // from `this.clients` at the top of `_onLeave`, before this runs, but it
    // does NOT decrement the driver's own listing count until the
    // allowReconnection() promise below settles — a full
    // CONFIG.net.reconnectGraceSeconds later. Publishing now is what makes
    // `PLAYERS ONLINE` drop when the tab closes rather than a minute after.
    this.publishListing();
    // WHILE LOADING there is no hull to keep sailing: no grace. Core calls
    // onLeave next, which takes the captain off the pending list.
    if (this.loading !== null) return;
    const ship = this.world.ships.get(client.sessionId);
    const policy = dropPolicy(
      this.match?.phase === 'active',
      ship !== undefined,
      ship !== undefined && isAfloat(ship.lifecycle),
      RECONNECTABLE_CLOSE_CODES.has(code ?? -1),
    );
    if (policy === 'hold') {
      // `code ?? null` so the close code ALWAYS survives JSON.stringify —
      // undefined would silently drop the field and lose the forensics.
      this.log.info('client.drop', { sessionId: client.sessionId, code: code ?? null });
      // A level (secondaries / machine gun) held at the drop would stream on the ghost for the
      // whole grace (streamControl reads the stored LEVEL): release it. The
      // helm keeps its last input (ghost sailing, as before).
      this.world.releaseHeld(client.sessionId);
      // Story 11.6 review: no frame (so no perception pass) is built for this
      // captain during the grace, and a client that comes back on a fresh
      // page holds no smoke cloud — forget the clouds it holds now and again
      // at the resume, so none is charged on its eye lines until re-sent.
      this.world.forgetHeldClouds(client.sessionId);
      this.allowReconnection(client, CONFIG.net.reconnectGraceSeconds)
        .then((newClient) => {
          this.log.info('client.resume', { sessionId: client.sessionId });
          this.world.forgetHeldClouds(client.sessionId); // see onDrop's hold branch
          // The resume branch pushes the new client into `this.clients` without
          // re-running onJoin, so this is the only place that can put the
          // recovered captain back into the published count.
          this.publishListing();
          // Finding F2: results fire as a one-shot broadcast the dropped client
          // missed (not in this.clients). Re-send only if the match finished
          // while they were away; a normal mid-match resume sends nothing. The
          // send enqueues on the not-yet-acked client and flushes on ack.
          if (this.lastResults) newClient.send(MSG.results, this.lastResults);
          // The resume path never re-runs onJoin (core's reconnection branch
          // pushes THIS new client object into this.clients still JOINING and
          // only flips it JOINED on its ack) — so it needs its own
          // JOINING-deadline, or a resumed client that never acks squats
          // forever: roster slot held, ship counted in the win check,
          // enqueued-message buffer growing. Same fire-time-checked kick.
          this.armJoiningDeadline(newClient);
        })
        // Finding F3: defensive — the deferred REJECTS on grace expiry / room
        // dispose. Core routes that into onLeave → teardown (Room.mjs
        // _onLeave :1442), and @colyseus/core 0.18.13 already attaches its own
        // internal rejection handler, so the installed version never leaks an
        // unhandledRejection. This catch is belt-and-suspenders against a
        // future core patch dropping that guarantee, and also swallows the
        // rejection on the promise reference we retain via .then() above.
        .catch(() => undefined);
    }
  }

  onLeave(client: Client, code?: number): void {
    // Covers every departure onDrop does not: a CONSENTED leave (code 4000
    // routes straight here), a reconnection that expired, and room dispose.
    // Idempotent by publish-on-change, so the drop→leave pair costs one write.
    this.publishListing();
    // A captain held in the loading stage is simply taken off the list: never
    // spawned, no roster row. (A room that ended without a map keeps its
    // stage, so its closing captains come through here too.)
    if (this.loading !== null) {
      if (this.loading.remove(client.sessionId)) {
        this.log.info('client.leave', { sessionId: client.sessionId, code: code ?? null, held: true });
      }
      return;
    }
    // Log only when the teardown actually removed something: with onDrop
    // defined, core can route one departure into onLeave through several
    // paths, and a repeat must stay silent (one info line per real leave).
    // The close code (core passes it — Room._onLeave) distinguishes punitive
    // kicks (4002) from organic leaves on stdout; null when core omits it.
    if (this.teardown(client.sessionId)) {
      this.log.info('client.leave', { sessionId: client.sessionId, code: code ?? null });
    }
  }

  /**
   * The one leave teardown path (story 0.2): match-recorded removal (or bare
   * removeShip in sandbox rooms) + roster delete. IDEMPOTENT by presence
   * guard — with onDrop defined, core can reach onLeave through several
   * routes (immediate after onDrop, deferred after a failed reconnection,
   * room dispose), and Match.onPlayerLeave/removeShip on an already-removed
   * id must stay a no-op. recordSink's dedupe additionally keeps the real
   * combat placement for a ship sunk during its grace window.
   *
   * This OR-shaped guard silently rests on TWO contracts (finding F5):
   *   1. Match.onPlayerLeave / World.removeShip tolerate a repeat call on an
   *      id already removed (both are no-ops on a missing id) — so even if a
   *      race let two teardowns past the guard, no double-record occurs.
   *   2. Colyseus never reuses a sessionId within one room's lifetime — so a
   *      stale teardown can never collide with a genuinely new occupant of the
   *      same id (a resuming client keeps its ORIGINAL sessionId, and core
   *      generates fresh ids per seat reservation).
   */
  private teardown(sessionId: string): boolean {
    // A seat already torn down and now holding its scuttled hull's window is
    // DONE — this guard is what keeps teardown strictly idempotent while the
    // roster row is deliberately still present.
    if (this.departing.has(sessionId)) return false;
    if (!this.state.players.has(sessionId) && !this.world.ships.has(sessionId)) return false;
    // Match owns ship removal so a mid-match departure is recorded for
    // placement (sunk-at-leave-time) before the win check runs.
    if (this.match) this.match.onPlayerLeave(sessionId);
    else this.world.removeShip(sessionId);
    this.pings.delete(sessionId); // D1 ping/RTT state dies with the seat
    this.frameWire.forget(sessionId); // ...and what it had been sent
    // THE SCUTTLE LEAVES THE HULL ON THE WATER (Story 6.7): when onPlayerLeave
    // sank it rather than removing it, the roster row must outlive the seat
    // until the wreck is reaped, or the `sunk` event framed next tick has no
    // name to resolve. Every other departure still releases the row here.
    if (this.world.ships.has(sessionId)) {
      this.departing.add(sessionId);
      return true;
    }
    this.state.players.delete(sessionId);
    return true;
  }

  /**
   * Release seats whose scuttled hull has been reaped (Story 6.7). Runs every
   * step, right after Match.reapDeparted() has had its chance at the founder
   * edge — so the row survives exactly as long as the hull does, and no longer.
   * `force` releases regardless (dispose): the seat is never held past the room.
   */
  private releaseDeparted(force = false): void {
    for (const id of this.departing) {
      if (!force && this.world.ships.has(id)) continue;
      this.departing.delete(id);
      this.state.players.delete(id);
    }
  }

  /** Fixed-step accumulator: drain whole SIM_DTs, frame out after each step. */
  private update(dtMs: number): void {
    // Once a tick-error abort fired, stop attempting steps entirely — the
    // simulation interval keeps firing until this.disconnect() finishes
    // disposing the room, and re-stepping a broken world would just re-throw.
    if (this.aborting || this.loading !== null) return; // (no timestep runs while loading)
    this.accumulator = Math.min(this.accumulator + dtMs, MAX_ACCUMULATED_MS);
    while (this.accumulator >= SIM_DT_MS) {
      this.accumulator -= SIM_DT_MS;
      if (!this.runStep()) return;
    }
  }

  /**
   * One guarded sim step (story 0.3 tick-error containment): the whole step
   * body — world.step + match.update + afterStep — is the failure unit. A
   * clean step resets the consecutive-failure counter and feeds the metrics
   * registry; a throw is contained at this boundary so sibling rooms in the
   * process keep ticking. Returns false when the step failed — the caller
   * stops draining either way (below tolerance the backlog was dropped, at
   * tolerance the room is aborting).
   */
  private runStep(): boolean {
    const start = performance.now();
    try {
      this.world.step(SIM_DT_MS);
      this.match?.update();
      this.observeMatchActivation();
      this.afterStep();
    } catch (err) {
      this.onTickError(err);
      // Stop draining this update() call on ANY failure (below tolerance the
      // accumulator was dropped; at tolerance the room is aborting).
      return false;
    }
    this.consecutiveTickErrors = 0;
    this.recordStepTiming(performance.now() - start);
    return true;
  }

  /**
   * One-shot, truthful match.activate line: observed AFTER match.update()
   * returned with the transition complete. If activation throws mid-way, the
   * step's catch runs instead and nothing is claimed on stdout.
   */
  private observeMatchActivation(): void {
    if (this.matchActivateLogged || this.match?.phase !== 'active') return;
    this.matchActivateLogged = true;
    this.log.info('match.activate', {});
  }

  /**
   * Contained tick-failure handling. NOTHING may escape this method into
   * core's bare setInterval — a secondary throw (broken logger, poisoned
   * error value) still aborts the room, silently.
   */
  private onTickError(err: unknown): void {
    try {
      this.consecutiveTickErrors += 1;
      // Drop the backlog: a failed tick's accumulated debt is meaningless,
      // and re-draining it would let one stalled update() call burn through
      // the whole tolerance with zero real time between "retries". Each
      // interval fire contributes at most ONE consecutive failure.
      this.accumulator = 0;
      this.log.error('tick.error', {
        ...describeError(err),
        consecutive: this.consecutiveTickErrors,
        tolerance: this.tickErrorTolerance,
      });
      if (shouldAbortOnTickError(this.consecutiveTickErrors, this.tickErrorTolerance)) {
        this.abortOnTickErrors();
      }
    } catch {
      // Belt-and-braces: set the abort state and dispose WITHOUT logging.
      this.aborting = true;
      try {
        void this.disconnect();
      } catch {
        // Swallow — core's own dispose paths remain the last resort.
      }
    }
  }

  private abortOnTickErrors(): void {
    if (this.aborting) return;
    this.aborting = true; // set BEFORE disconnect: guards re-entry from later interval fires
    // Spec: match.abort marks a match that REACHED 'active' terminating
    // without finish() — waiting/countdown tick-error disposes emit only
    // tick.error + room.dispose. (A finished match is already suppressed by
    // emitMatchAbort's matchEndEmitted guard.)
    if (this.match?.phase === 'active') this.emitMatchAbort('tick-error');
    void this.disconnect();
  }

  /** Per-step metrics feed + the HC_DEBUG once-per-second tick summary. */
  private recordStepTiming(durationMs: number): void {
    this.metrics?.recordTick(durationMs);
    this.debugSteps += 1;
    this.debugTotalMs += durationMs;
    if (durationMs > this.debugMaxMs) this.debugMaxMs = durationMs;
    const now = Date.now();
    if (now < this.debugWindowStart + 1000) return;
    // Field assembly here is three scalars once per second — cheap enough to
    // build unconditionally; logDebug drops the line when HC_DEBUG !== '1'.
    this.log.debug('tick.summary', {
      steps: this.debugSteps,
      avgMs: Math.round((this.debugTotalMs / this.debugSteps) * 100) / 100,
      maxMs: Math.round(this.debugMaxMs * 100) / 100,
    });
    this.debugSteps = 0;
    this.debugTotalMs = 0;
    this.debugMaxMs = 0;
    this.debugWindowStart = now;
  }

  /**
   * `match.end` telemetry — exactly once, from the finish hook. Mutual
   * exclusion with match.abort (story 0.3): a tick-error abort disposes a
   * match that never finished, but the dispose-driven leave cascade CAN still
   * reach Match.finish() (teardown → onPlayerLeave → checkWin), so the
   * abort guard here is load-bearing, not decorative. No session ids or
   * player names ride on this line (telemetry PII rule).
   */
  private emitMatchEnd(): boolean {
    if (this.matchEndEmitted || this.matchAbortEmitted || !this.match) return false;
    this.matchEndEmitted = true;
    this.log.info('match.end', { matchId: this.matchId, mode: MODE, ...this.match.endSummary() });
    return true;
  }

  /**
   * THE MATCH RECORD HAND-OVER (Story 8.21) — called only when emitMatchEnd
   * just emitted, so exactly once per finished match and never on an abort.
   * FIRE-AND-FORGET: the writer's promise is never awaited on the tick, and a
   * writer that rejects OR throws synchronously is logged, never propagated
   * (the tick that finishes a match must not be the tick a store breaks).
   * The log is COUNTS ONLY — no names, ids or line ids (NFR24).
   */
  private handOverRecord(match: Match): void {
    const matchId = this.matchId;
    const failed = (err: unknown): void => {
      try {
        this.log.warn('account.write.failed', { matchId, err: describeError(err).error });
      } catch {
        /* diagnostics are best-effort; the tick behind us is not */
      }
    };
    try {
      const record = buildMatchRecord(match, {
        matchId,
        mode: this.mode,
        gameVersion: getGameVersion(),
        endedAtEpochMs: Date.now(),
      });
      void getAccountWriter().recordMatch(record).catch(failed);
      // Logged AFTER the call returns, so the count line never asserts a
      // hand-over a synchronously throwing writer refused (review gate).
      this.log.info('match.record', { matchId, participants: record.participants.length, hands: handCount(record) });
    } catch (err) {
      failed(err);
    }
  }

  /**
   * `match.abort` telemetry — at most once per room, and never after a
   * normal finish. The shared guard means a tick-error abort (which disposes
   * the room with the match still 'active') does not ALSO emit 'abandoned'
   * from onDispose.
   */
  private emitMatchAbort(reason: 'tick-error' | 'abandoned'): void {
    if (this.matchAbortEmitted || this.matchEndEmitted) return;
    this.matchAbortEmitted = true;
    this.log.info('match.abort', { matchId: this.matchId, reason, tick: this.world.tick });
  }

  /**
   * Story 0.3: telemetry + metrics teardown. A match still 'active' when the
   * room disposes terminated without finish() — that is an abort ('abandoned'),
   * unless the tick-error path already claimed the shared abort guard.
   */
  onDispose(): void {
    // DISPOSED WHILE LOADING (it emptied, or gave up on its map): stop waiting.
    // A map that arrives after this is ignored.
    const stage = this.loading;
    if (stage !== null) {
      stage.over = true;
      stage.cancel();
    }
    this.releaseDeparted(true); // no seat outlives the room, reaped or not
    if (this.match?.phase === 'active') this.emitMatchAbort('abandoned');
    this.metrics?.unregister();
    this.metrics = null;
    this.log.info('room.dispose', {});
  }

  private afterStep(): void {
    this.releaseDeparted(); // scuttled hulls reaped this tick free their seats
    this.syncRoster();
    this.syncZone();
    this.syncSupplyDrops();
    this.syncMatch();
    this.syncBounty();
    const phase = this.match?.phase ?? 'waiting';
    for (const client of this.clients) {
      // Skip clients not fully JOINED (initial-join handshake and the
      // reconnect-ack window): sends to those enqueue into an unbounded
      // transport buffer instead of the wire, and a resuming client only
      // needs live frames from its first acked tick onward.
      // ...and a client skipped here has a hole in its frame sequence: its
      // next frame is a keyframe.
      if (client.state !== ClientState.JOINED) {
        this.frameWire.reset(client.sessionId);
        continue;
      }
      this.sendFrame(client, phase);
    }
  }

  private sendFrame(client: Client, phase: MatchPhase): void {
    const id = client.sessionId;
    try {
      client.sendBytes(MSG.frame, this.frameWire.encode(id, buildFrame(this.world, id, phase, this.frameWire.memoFor(id))));
    } catch (err) {
      // Whatever broke, this frame did not go out: the next one is a keyframe.
      this.frameWire.reset(id);
      throw err;
    }
  }

  /**
   * Mirror the phased zone onto the public schema (Story 3.1): phase string,
   * anchor time, and the REVEALED ring prefix only — the current ring (ring g
   * at the last boundary) plus the next ring from its reveal beat onward,
   * zeroed otherwise (amendment 10: unrevealed geometry never rides the wire).
   * Everything is STATE-DERIVED from the world each step — never event-driven —
   * so late joiners and reconnects get the correct prefix from plain schema
   * sync. Clients interpolate current→next locally (shared zoneLiveState) for
   * the smooth 60fps ring; every field here changes only at beat boundaries.
   */
  private syncZone(): void {
    const phase = this.world.zonePhase;
    if (this.state.zoneState !== phase) this.state.zoneState = phase;
    const startT = this.world.zoneStartMs;
    if (this.state.zoneStartT !== startT) this.state.zoneStartT = startT;
    this.syncZoneGeometry();
  }

  /** The ring-geometry half of syncZone (guarded assigns: schema patches only
   *  on real boundary changes). */
  private syncZoneGeometry(): void {
    const s = this.state;
    const cur = this.world.zoneCurrentRing;
    if (s.zoneCurCx !== cur.cx) s.zoneCurCx = cur.cx;
    if (s.zoneCurCy !== cur.cy) s.zoneCurCy = cur.cy;
    if (s.zoneCurR !== cur.r) s.zoneCurR = cur.r;
    const next = this.world.zoneRevealedNextRing ?? ZERO_RING;
    if (s.zoneNextCx !== next.cx) s.zoneNextCx = next.cx;
    if (s.zoneNextCy !== next.cy) s.zoneNextCy = next.cy;
    if (s.zoneNextR !== next.r) s.zoneNextR = next.r;
  }

  /**
   * Mirror THE SUPPLY-DROP CHART onto the public schema (Story 12.4; the
   * radio beacons' Story 10.8 mirror, renamed): the cycle, the count, and
   * each live slot's position. STATE-DERIVED from `World.supplyChart` every
   * step with guarded assigns, exactly like the zone — so a patch goes out
   * only when a set is charted or cleared, and a late joiner or a reconnect
   * reads the current set from plain schema sync. Slots at or past
   * `supplyCount` are left as they were (the count gates them).
   */
  private syncSupplyDrops(): void {
    const s = this.state;
    const chart = this.world.supplyChart;
    const count = Math.min(chart.length, SUPPLY_WIRE_SLOTS);
    const cycle = count > 0 ? chart[0].cycle : -1;
    if (s.supplyCycle !== cycle) s.supplyCycle = cycle;
    if (s.supplyCount !== count) s.supplyCount = count;
    const slots = s as unknown as Record<string, number>;
    for (let i = 0; i < count; i += 1) {
      const row = chart[i];
      if (slots[`sup${i}X`] !== row.x) slots[`sup${i}X`] = row.x;
      if (slots[`sup${i}Y`] !== row.y) slots[`sup${i}Y`] = row.y;
    }
  }

  /** Mirror the match lifecycle onto the public schema. Match.countdownEndT
   *  is the CURRENT-PHASE deadline (gathering window end during 'gathering',
   *  countdown end during 'countdown', 0 otherwise) — mirrored verbatim; the
   *  phase string tells the client which deadline it is reading. */
  private syncMatch(): void {
    if (!this.match) return;
    if (this.state.matchPhase !== this.match.phase) this.state.matchPhase = this.match.phase;
    if (this.state.countdownEndT !== this.match.countdownEndT) {
      this.state.countdownEndT = this.match.countdownEndT;
    }
    if (this.state.winnerId !== this.match.winnerId) this.state.winnerId = this.match.winnerId;
    this.syncBoarding();
  }

  /** THE BOARDING COUNT (Story 13.5, amendment 39 (f) Q5): the game's
   *  "Synchronizing game state..." line reads boarded/expected human captains.
   *  The roster cannot carry it — bots hold roster rows and the client never
   *  learns which rows are bots — so two count-only scalars ride the public
   *  plane. Mirrored ONLY while the match is boarding ('waiting'): the
   *  connected-human count is never published once the water goes live. */
  private syncBoarding(): void {
    if (!this.match || this.match.phase !== 'waiting') return;
    const { boarded, expected } = this.match.boardingCount();
    if (this.state.boardedCaptains !== boarded) this.state.boardedCaptains = boarded;
    if (this.state.expectedCaptains !== expected) this.state.expectedCaptains = expected;
  }

  /** Mirror the bounty throne onto the public schema (Story 4.6): one
   *  identity-only scalar, guarded-assign so a patch rides only on a real
   *  transfer/vacate — World owns the strict-overtake rule (game/bounty.ts);
   *  this is a verbatim mirror, never a re-derivation. */
  private syncBounty(): void {
    if (this.state.bountyId !== this.world.bountyId) this.state.bountyId = this.world.bountyId;
  }

  /**
   * Mirror sim liveness + combat tallies onto the public roster. damageDealt
   * is withheld until the match finishes (FINDING P1): mirroring it live
   * turned the public schema into a "combat is happening somewhere" channel
   * that the fog otherwise denies — any client could watch a stranger's
   * damageDealt tick up and infer a fight in progress without sight/radar on
   * either party. kills/deaths/alive stay live (already implied by kill-feed
   * events); placement stays finish-only per the existing placements Map,
   * which is empty until Match.finish() runs.
   */
  private syncRoster(): void {
    const revealDamage = !this.match || this.match.phase === 'finished';
    this.state.players.forEach((meta: PlayerMeta, id: string) => {
      const ship = this.world.ships.get(id);
      // THE WIRE DOES NOT MOVE (Story 5.1, amendment 7): PlayerMeta.alive stays
      // a schema boolean, PROJECTED from the lifecycle here — and a row whose
      // record is GONE reads dead, never its stale value (`rowAfloat`).
      const afloat = rowAfloat(ship);
      if (meta.alive !== afloat) meta.alive = afloat;
      if (!ship) return;
      if (meta.kills !== ship.kills) meta.kills = ship.kills;
      if (meta.deaths !== ship.deaths) meta.deaths = ship.deaths;
      if (revealDamage && meta.damageDealt !== ship.damageDealt) meta.damageDealt = ship.damageDealt;
      const placement = this.match?.placements.get(id) ?? 0;
      if (meta.placement !== placement) meta.placement = placement;
    });
  }
}
