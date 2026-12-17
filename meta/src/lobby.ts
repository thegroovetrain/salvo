// The private lobby's ready/countdown/host POLICY (cycle 167, Eric rulings
// 2026-10-02) — plain TS over plain data, no Redis, no HTTP, no clock, exactly
// like queue.ts. Time is always INJECTED (`now` in epoch ms), so the whole I/O
// matrix is unit-testable with no clock.
//
// MOVED UNCHANGED from the game server's rooms/lobby.ts (Story 13.3, AC 9): the
// lobbies belong to the Meta API now. lobbyService.ts is the thin adapter: it
// keeps each lobby in Redis, and for every action it rebuilds this policy from
// the stored lobby (`restore`), asks it, and writes back what it says
// (`snapshot`). One thing did not move: the in-process reserved-code set — a
// code is reserved in Redis now, so it is unique across every copy.
//
// The rules, all from the spec's I/O matrix:
//   - ELIGIBLE to start = 2+ captains aboard, OR 1 captain and at least one
//     of the host's bots (ruling 2; Eric 2026-12-14).
//   - The automatic countdown ARMS only at an all-ready moment that is also
//     eligible (ruling 2: "it only arms when a start would be legal"), and
//     runs CONFIG.lobby.countdownMs (ruling 1).
//   - Any un-ready cancels it; a late join cancels it (ruling 10 — the
//     newcomer is not ready); a bot change that makes the lobby ineligible
//     cancels it.
//   - A LEAVE is a fresh all-ready moment: the count restarts from the full
//     duration if the rest are all ready and still eligible, else it stops.
//   - Host = the longest-present captain (lowest join sequence) when the host
//     leaves (ruling 6).
//   - SEATING (Eric 2026-10-02): a joiner takes the LOWEST free slot (0..cap-1,
//     the grid read left to right, top to bottom); a leave leaves its slot
//     empty; a seated captain's slot never changes. Slot is display order
//     only — host succession and arena seat order still follow joinSeq.
//   - BOTS (Eric 2026-12-14): the host's bots hold berths like captains do —
//     a slot held by a bot is not free. Each has a public id, a slot and a
//     tier; bots are always ready (`allReady` looks at captains only). The
//     host fills every empty berth with one tier, adds one bot to a chosen
//     empty berth, changes a bot's tier, or removes one — only the host, and
//     each change re-decides the count as below.
//   - The host's START NOW ARMS the same countdown, FORCED (Eric 2026-10-02:
//     START NOW "triggers the countdown, not an instant teleport into game").
//     A forced count runs regardless of ready status: un-ready, a late join
//     (who rides along) and a leave that keeps the lobby eligible all leave it
//     alone. Only lost eligibility cancels it. START NOW on a running
//     all-ready count converts it to forced (same end time); on a running
//     forced count it is a no-op.

import { CONFIG, LOBBY_RULES, type BotDifficulty, type LobbyBot } from '@salvo/shared';

export interface LobbyCaptain {
  id: string;
  name: string;
  ready: boolean;
  /** Monotonic per lobby: the order captains arrived in (host succession). */
  joinSeq: number;
  /** Grid slot (Eric 2026-10-02): the lowest free one at join, held until
   *  the captain leaves — names never move once seated. */
  slot: number;
}

/** The whole policy as plain data — what is kept in Redis between actions. */
export interface LobbyPolicySnapshot {
  hostId: string;
  countdownEndT: number;
  forced: boolean;
  /** The next join sequence. */
  seq: number;
  captains: LobbyCaptain[];
  /** The host's bots, in slot order. Absent on a lobby stored before the
   *  bots existed (PV 126): read as none (`botsOf`). */
  bots?: LobbyBot[];
  /** The next bot id's number. Absent as `bots` is. */
  botSeq?: number;
  /** LEGACY (before PV 126): the old Bot-fill switch. Never written now and
   *  never carried by `restore`/`snapshot`, so an open lobby loses it on its
   *  next write; read only by `legacyBotFill`, for a lobby that had already
   *  started when the bots shipped. */
  botFill?: boolean;
}

/** A stored policy's bots, an old record's none. Pure. */
export function botsOf(snapshot: LobbyPolicySnapshot): LobbyBot[] {
  return snapshot.bots ?? [];
}

/** A lobby stored before PV 126 that had the old Bot-fill switch on and has
 *  no bots of the new kind: its match must still be bot-filled (it may have
 *  started on the switch alone). Pure. */
export function legacyBotFill(snapshot: LobbyPolicySnapshot): boolean {
  return snapshot.botFill === true && botsOf(snapshot).length === 0;
}

/** A bot's public id. Captain ids are base64url (lobbyService.ts, `newId`),
 *  which never holds a '.', so the two can never be equal. */
function botIdOf(seq: number): string {
  return `bot.${seq}`;
}

/** What one evaluation step asks the adapter to do. */
export type LobbyVerdict = 'idle' | 'counting' | 'form';

export class LobbyPolicy {
  /** Captains aboard, keyed by their public member id. */
  readonly captains = new Map<string, LobbyCaptain>();
  /** Member id of the host; '' only while the lobby is empty. */
  hostId = '';
  /** The host's bots, keyed by their public id. */
  readonly bots = new Map<string, LobbyBot>();
  /** Epoch ms the countdown ends at; 0 = no countdown running. */
  countdownEndT = 0;
  /** The running count was armed (or converted) by the host's START NOW:
   *  immune to un-ready / late join / an eligible leave. False when idle. */
  forced = false;
  private seq = 0;
  private botSeq = 0;

  constructor(private readonly countdownMs: number = CONFIG.lobby.countdownMs) {}

  /** The policy as plain data (see `restore`). */
  snapshot(): LobbyPolicySnapshot {
    return {
      hostId: this.hostId,
      countdownEndT: this.countdownEndT,
      forced: this.forced,
      seq: this.seq,
      captains: this.inJoinOrder().map((c) => ({ ...c })),
      bots: this.botsInSlotOrder(),
      botSeq: this.botSeq,
    };
  }

  /** A policy exactly as `snapshot` left it. An old snapshot with no bots
   *  has none (its `botFill` switch is dropped). */
  static restore(from: LobbyPolicySnapshot, countdownMs: number = CONFIG.lobby.countdownMs): LobbyPolicy {
    const policy = new LobbyPolicy(countdownMs);
    policy.hostId = from.hostId;
    policy.countdownEndT = from.countdownEndT;
    policy.forced = from.forced;
    policy.seq = from.seq;
    policy.botSeq = from.botSeq ?? 0;
    for (const c of from.captains) policy.captains.set(c.id, { ...c });
    for (const b of botsOf(from)) policy.bots.set(b.id, { ...b });
    return policy;
  }

  /** A start would be legal right now (ruling 2): 2+ captains, or 1 captain
   *  and at least one bot. */
  startEligible(): boolean {
    const n = this.captains.size;
    return n >= 2 || (n >= 1 && this.bots.size >= 1);
  }

  /** Every captain aboard is ready (false for an empty lobby). */
  allReady(): boolean {
    if (this.captains.size === 0) return false;
    for (const c of this.captains.values()) if (!c.ready) return false;
    return true;
  }

  /** A captain boards. The first one is host. Cancels a running all-ready
   *  count; a forced count carries the newcomer along. Throws when no berth
   *  is free — the adapter's full check (`joinRefusal`) is the real guard. */
  onJoin(id: string, name: string): LobbyCaptain {
    if (this.freeSlots().length === 0) throw new Error('lobby full: no free berth');
    const captain: LobbyCaptain = { id, name, ready: false, joinSeq: this.seq++, slot: this.lowestFreeSlot() };
    this.captains.set(id, captain);
    if (this.hostId === '') this.hostId = id;
    if (!this.forced) this.clearCount();
    return captain;
  }

  /**
   * A captain leaves. Host passes to the longest-present captain. A forced
   * count that is still eligible keeps its end time; otherwise the count is
   * re-decided from scratch (restart if the rest are all ready + eligible).
   * Returns true when the host changed.
   */
  onLeave(id: string, now: number): boolean {
    if (!this.captains.delete(id)) return false;
    let hostChanged = false;
    if (this.hostId === id) {
      this.hostId = this.nextHost();
      hostChanged = true;
    }
    if (this.forced && this.startEligible()) return hostChanged;
    this.clearCount();
    this.armIfReady(now);
    return hostChanged;
  }

  /** A ready toggle. Un-ready cancels an all-ready count (never a forced
   *  one); ready may arm. Unknown ids ignored. */
  onReady(id: string, ready: boolean, now: number): void {
    const captain = this.captains.get(id);
    if (!captain) return;
    captain.ready = ready;
    if (ready) this.armIfReady(now);
    else if (!this.forced) this.clearCount();
  }

  /** Host only: a bot of `tier` in EVERY empty berth. False (nothing
   *  changed) for anyone else, or when no berth is empty. */
  fillBots(id: string, tier: BotDifficulty, now: number): boolean {
    if (id !== this.hostId) return false;
    const free = this.freeSlots();
    if (free.length === 0) return false;
    for (const slot of free) this.placeBot(slot, tier);
    this.afterBotChange(now);
    return true;
  }

  /** Host only: one bot of `tier` in the empty berth `slot`. False for
   *  anyone else, or a slot that is not a whole berth number or is held. */
  addBot(id: string, slot: number, tier: BotDifficulty, now: number): boolean {
    if (id !== this.hostId || !this.freeSlots().includes(slot)) return false;
    this.placeBot(slot, tier);
    this.afterBotChange(now);
    return true;
  }

  /** Host only: a bot's tier, in place. False for anyone else or an unknown
   *  bot. */
  setBotTier(id: string, botId: string, tier: BotDifficulty, now: number): boolean {
    const bot = this.bots.get(botId);
    if (id !== this.hostId || bot === undefined) return false;
    bot.tier = tier;
    this.afterBotChange(now);
    return true;
  }

  /** Host only: a bot out of its berth. False for anyone else or an unknown
   *  bot. */
  removeBot(id: string, botId: string, now: number): boolean {
    if (id !== this.hostId || !this.bots.delete(botId)) return false;
    this.afterBotChange(now);
    return true;
  }

  /** The host's bots in slot order. */
  botsInSlotOrder(): LobbyBot[] {
    return [...this.bots.values()].sort((a, b) => a.slot - b.slot).map((b) => ({ ...b }));
  }

  /**
   * The host's START NOW (`lg`): ARMS a forced countdown, or converts a
   * running all-ready count to forced (same end time). Returns true when it
   * changed anything; non-host, ineligible, or an already-forced count = no-op.
   */
  forceStart(id: string, now: number): boolean {
    if (id !== this.hostId || !this.startEligible() || this.forced) return false;
    if (this.countdownEndT === 0) this.countdownEndT = now + this.countdownMs;
    this.forced = true;
    return true;
  }

  /** One tick: has the count elapsed? Re-checks the count's own rule at fire
   *  time (forced: eligibility only; all-ready: all ready AND eligible). */
  evaluate(now: number): LobbyVerdict {
    if (this.countdownEndT === 0) return 'idle';
    const holds = this.startEligible() && (this.forced || this.allReady());
    if (!holds) {
      this.clearCount();
      return 'idle';
    }
    return now >= this.countdownEndT ? 'form' : 'counting';
  }

  /** The remaining captain with the lowest join sequence, or ''. */
  nextHost(): string {
    let best: LobbyCaptain | null = null;
    for (const c of this.captains.values()) if (best === null || c.joinSeq < best.joinSeq) best = c;
    return best === null ? '' : best.id;
  }

  /** Captains in join order — the order seats are reserved in. */
  inJoinOrder(): LobbyCaptain[] {
    return [...this.captains.values()].sort((a, b) => a.joinSeq - b.joinSeq);
  }

  /** Captains in grid-slot order (left to right, top to bottom). */
  inSlotOrder(): LobbyCaptain[] {
    return [...this.captains.values()].sort((a, b) => a.slot - b.slot);
  }

  /** The lowest berth neither a captain aboard nor a bot holds (a leave's
   *  slot is reused). Only called with a berth free (`onJoin`). */
  private lowestFreeSlot(): number {
    return this.freeSlots()[0] ?? LOBBY_RULES.berths;
  }

  private takenSlots(): Set<number> {
    const taken = new Set<number>();
    for (const c of this.captains.values()) taken.add(c.slot);
    for (const b of this.bots.values()) taken.add(b.slot);
    return taken;
  }

  /** Every berth (0..berths-1) nobody holds, lowest first. */
  private freeSlots(): number[] {
    const taken = this.takenSlots();
    const free: number[] = [];
    for (let slot = 0; slot < LOBBY_RULES.berths; slot += 1) if (!taken.has(slot)) free.push(slot);
    return free;
  }

  private placeBot(slot: number, tier: BotDifficulty): void {
    this.botSeq += 1;
    const id = botIdOf(this.botSeq);
    this.bots.set(id, { id, slot, tier });
  }

  /** A bot change (as the old bot-fill switch): a count that becomes
   *  ineligible stops; an all-ready lobby that is eligible arms. */
  private afterBotChange(now: number): void {
    if (!this.startEligible()) this.clearCount();
    else this.armIfReady(now);
  }

  /** Stop any running count, forced or not. */
  private clearCount(): void {
    this.countdownEndT = 0;
    this.forced = false;
  }

  /** Arm a fresh count at an all-ready, eligible moment (never extends one). */
  private armIfReady(now: number): void {
    if (this.countdownEndT !== 0) return;
    if (this.allReady() && this.startEligible()) this.countdownEndT = now + this.countdownMs;
  }
}

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** Bounded so a pathological rng or a saturated code space can never spin. */
const MINT_ATTEMPTS = 1000;

/**
 * Mint a join code (ruling 5): CONFIG.lobby.codeLength letters A–Z, never one
 * already in `taken`. `rng` is injected (a [0, 1) source) so tests can drive
 * it; the adapter passes a crypto-backed one, and `taken` holds the codes Redis
 * has already refused this create. Throws after MINT_ATTEMPTS
 * collisions rather than looping forever.
 */
export function mintCode(
  rng: () => number,
  taken: ReadonlySet<string>,
  length: number = CONFIG.lobby.codeLength,
): string {
  for (let attempt = 0; attempt < MINT_ATTEMPTS; attempt += 1) {
    let code = '';
    for (let i = 0; i < length; i += 1) {
      const k = Math.min(CODE_ALPHABET.length - 1, Math.floor(rng() * CODE_ALPHABET.length));
      code += CODE_ALPHABET[k];
    }
    if (!taken.has(code)) return code;
  }
  throw new Error(`mintCode: no free code within ${MINT_ATTEMPTS} attempts`);
}

/** A join code as typed: trimmed + uppercased; null unless exactly
 *  CONFIG.lobby.codeLength letters A–Z (malformed answers NO SUCH LOBBY). */
export function normalizeCode(raw: unknown, length: number = CONFIG.lobby.codeLength): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return code.length === length && /^[A-Z]+$/.test(code) ? code : null;
}

// Host seed text is cleaned by `cleanSeedText`, which lives in @salvo/shared:
// the game server runs the same cleaner on the text when it arrives over the
// link.
export { cleanSeedText } from '@salvo/shared';
