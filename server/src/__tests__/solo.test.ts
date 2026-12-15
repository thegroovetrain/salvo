// SOLO VS AI (Story 6.5) — the server half: the door, the room, the roster.
//
// The story is small in code and large in failure modes, and NONE of the
// failures throw. Every row of the spec's I/O matrix is here, but three of them
// carry the weight:
//
//   THE FLAG      — `solo` is coerced strictly: only the boolean `true`. (The
//                   public solo door is gone since Story 13.3 — the Meta API
//                   asks for a solo arena through the link; see arenaDoor.test.ts.)
//   THE ROSTER    — a bot without a PlayerMeta row is invisible to every
//                   identity surface (`n AFLOAT`, hull colour, nameplates, the
//                   kill feed), while the results table would still be right.
//                   Nothing throws; the player just meets nineteen amber-hollow
//                   UNKNOWN VESSELs. So the rows and names are pinned (the
//                   hue wheel is gone since Story 10.4, R6).
//   THE TIMING    — bots MUST be in world.ships before the Match.update() that
//                   activates: activate() snapshots participants and checkWin()
//                   runs in that same update, so a roster holding only the human
//                   latches an INSTANT VICTORY. The existing suite pins that
//                   insta-finish as CORRECT (drones.test.ts), so nothing else in
//                   the repo would catch it. The control test below reproduces
//                   the late-bot ordering and asserts the wrong outcome it
//                   produces, so the pin above is known to discriminate.
//
// Harness: the bare `new ArenaRoom()` idiom (operability/regatta/zoneSeeds
// tests) with core's own methods stubbed — @colyseus/core's __init never runs,
// so lock/onMessage/setTimestep/clock are injected. The REAL onCreate
// runs, which is the point: the bot fleet's construction ORDER is what is under
// test, and a hand-rolled construction would prove nothing about it.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ClientState } from 'colyseus';
import {
  BOT_DIFFICULTIES,
  CONFIG,
  DEFAULT_HORN_ID,
  HORN_IDS,
  mulberry32,
  SHIFT_IDS,
  SHIP_CLASS_IDS,
  isAfloat,
  type ShipClassId,
} from '@salvo/shared';
import { ArenaRoom } from '../rooms/ArenaRoom.js';
import { sanitizeSolo, type RoomOptions } from '../rooms/roomOptions.js';
import { linkTicket } from '../rooms/linkTicket.js';
import { World } from '../game/world.js';
import { BOARDING_GRACE_MS, Match, type MatchHooks, type MatchTimings } from '../game/match.js';
import type { ArenaState, PlayerMeta } from '../rooms/schema/ArenaState.js';

const DT = CONFIG.tick.simDtMs;
/** Bots in a solo lobby — DERIVED, exactly as the room derives it. */
const BOTS = CONFIG.map.playerCap - 1;

// --- THE DOOR ---------------------------------------------------------------

// (The solo DOOR itself — once `create('arena', {solo:true})` — is closed
// since Story 13.3: solo vs AI comes from the Meta API through "host this
// match". Its door rows live in arenaDoor.test.ts.)

describe('sanitizeSolo — strict, and never dev-gated', () => {
  it('accepts only the boolean true', () => {
    expect(sanitizeSolo(true)).toBe(true);
    for (const bad of ['true', 1, 0, false, null, undefined, {}, []]) {
      expect(sanitizeSolo(bad)).toBeUndefined();
    }
  });
});

// --- THE ROOM ---------------------------------------------------------------

interface FakeClient {
  sessionId: string;
  state: ClientState;
  send: ReturnType<typeof vi.fn>;
  leave: ReturnType<typeof vi.fn>;
}

/** The room's private surface this suite drives (see the header on the idiom). */
interface SoloRoom {
  world: World;
  match: Match | null;
  state: ArenaState;
  clients: FakeClient[];
  lock: ReturnType<typeof vi.fn>;
  onCreate(options?: RoomOptions): void;
  onJoin(client: FakeClient, options?: unknown): void;
  syncRoster(): void;
}

function fakeClient(id: string): FakeClient {
  return { sessionId: id, state: ClientState.JOINED, send: vi.fn(), leave: vi.fn() };
}

/** A real onCreate on a bare room, with core's own methods injected. */
function room(options: RoomOptions): SoloRoom {
  const r = new ArenaRoom() as unknown as SoloRoom & Record<string, unknown>;
  r.lock = vi.fn(() => Promise.resolve());
  r.unlock = vi.fn(() => Promise.resolve());
  r.disconnect = vi.fn(() => Promise.resolve());
  r.broadcast = vi.fn();
  r.onMessage = vi.fn();
  r.setTimestep = vi.fn();
  r.clock = { setInterval: vi.fn(), setTimeout: vi.fn() };
  r.clients = [];
  r.onCreate(options);
  return r;
}


/** The solo room the production client asks for (plus a pinned map seed and a
 *  short countdown where a test needs to reach 'active' — dev options only). */
function soloRoom(extra: RoomOptions = {}): SoloRoom {
  return room({ solo: true, ...extra });
}

function join(r: SoloRoom, id: string, options: Record<string, unknown> = {}): FakeClient {
  const c = fakeClient(id);
  r.clients.push(c);
  r.onJoin(c, options);
  return c;
}

/** One sim step, in the room's own order (world then match) — the body of
 *  runStep minus the frame fan-out no test client is listening for. */
function step(r: SoloRoom, ticks = 1): void {
  for (let i = 0; i < ticks; i += 1) {
    r.world.step(DT);
    r.match?.update();
  }
}

function bots(r: SoloRoom): { id: string; name: string; hullId: string }[] {
  return [...r.world.ships.values()].filter((s) => s.role === 'bot');
}

describe('the solo room — construction', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    delete process.env.HC_DEV_OPTIONS;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fills the lobby to the PLAYER CAP with bots — a derived count, not a constant', () => {
    const r = soloRoom();
    expect(bots(r)).toHaveLength(BOTS);
    expect(r.world.ships.size).toBe(BOTS); // nothing else in the water yet
  });

  it('THE TIMING PIN: every bot is in the water BEFORE the first tick and before any Match.update', () => {
    const r = soloRoom();
    // Zero ticks have run: setTimestep is stubbed, so onCreate is the
    // only thing that has executed. A bot built even one tick later than this
    // would miss activate()'s participant snapshot.
    expect(r.world.tick).toBe(0);
    expect(r.match?.phase).toBe('waiting');
    expect(bots(r)).toHaveLength(BOTS);
    expect(bots(r).every((b) => isAfloat(r.world.ships.get(b.id)!.lifecycle))).toBe(true);
  });

  it('locks the room at birth (a solo room is private, which is the security argument)', () => {
    const r = soloRoom();
    expect(r.lock).toHaveBeenCalledTimes(1);
  });

  it('builds NO bots for an ordinary arena (the control)', () => {
    process.env.HC_DEV_OPTIONS = '1';
    const r = room({});
    expect(r.world.ships.size).toBe(0);
    expect(r.state.players.size).toBe(0);
  });

  it('gives every bot a roster row (and no hue — the wheel is gone, Story 10.4 R6)', () => {
    const r = soloRoom();
    expect(r.state.players.size).toBe(BOTS);
    for (const b of bots(r)) {
      const meta = r.state.players.get(b.id)!;
      expect(meta.name).toBe(b.name);
      expect('color' in meta).toBe(false);
    }
  });

  it('names every bot from the callsign pool, without repeat', () => {
    const r = soloRoom();
    const names = bots(r).map((b) => b.name);
    expect(names.every((n) => n.length > 0)).toBe(true);
    expect(new Set(names).size).toBe(BOTS);
    for (const b of bots(r)) expect(r.state.players.get(b.id)!.name).toBe(b.name);
  });

  it('deals a BALANCED class spread (round-robin over cap − 1 bots), all three hulls present', () => {
    const counts = new Map<string, number>();
    const r = soloRoom();
    for (const b of bots(r)) counts.set(b.hullId, (counts.get(b.hullId) ?? 0) + 1);
    expect([...counts.keys()].sort()).toEqual([...SHIP_CLASS_IDS].sort());
    // Derived from the cap (16 captains since Eric 2026-10-13): every class
    // flies floor(BOTS / 3) or ceil(BOTS / 3) hulls, never a literal split.
    const n = SHIP_CLASS_IDS.length;
    const want = SHIP_CLASS_IDS.map((_, i) => Math.floor(BOTS / n) + (i < BOTS % n ? 1 : 0)).sort();
    expect([...counts.values()].sort()).toEqual(want);
  });

  // Story 10.4: every bot picks A RANDOM SHIFT (the seat pick that replaced
  // the gun) — since Story 10.12 (R5) a roll weighted by its personality,
  // dealt by the seeded bot controller at enrollment — so a pinned map seed
  // seats a pinned fleet and staging fights every Shift. Slot 0 is the MAIN
  // BATTERY on every bot (no bot mounts a deck gun) and slot 1 is the drawn
  // Shift. Never Math.random.
  it('seats every bot with a Shift off the SEEDED stream: a pinned seed yields the same Shifts twice, slot 1 mounts it, slot 0 is the main battery, and every Shift appears across a few seeds', () => {
    process.env.HC_DEV_OPTIONS = '1'; // a pinned map seed is a dev-only option
    const shiftsOf = (r: SoloRoom): string[] => bots(r).map((b) => r.world.ships.get(b.id)!.shift);
    const first = shiftsOf(soloRoom({ mapSeed: 7 }));
    expect(first).toHaveLength(BOTS);
    expect(shiftsOf(soloRoom({ mapSeed: 7 }))).toEqual(first); // the same seed, the same fleet
    for (const s of first) expect(SHIFT_IDS).toContain(s);
    const r = soloRoom({ mapSeed: 7 });
    for (const b of bots(r)) {
      const rec = r.world.ships.get(b.id)!;
      expect(rec.loadout[0].equipmentId).toBe('mainBattery');
      expect(rec.loadout[1].equipmentId).toBe(rec.shift);
    }
    const seen = new Set<string>();
    for (let seed = 1; seed <= 6 && seen.size < SHIFT_IDS.length; seed += 1) {
      for (const s of shiftsOf(soloRoom({ mapSeed: seed }))) seen.add(s);
    }
    expect([...seen].sort()).toEqual([...SHIFT_IDS].sort());
  });

  // The room's bot-fleet stream (born as the hue stream; the hues are gone
  // since Story 10.4) alone decides every class of a pinned seed (the kit
  // stream that sat beside it left with the kit, Story 10.5; the per-bot
  // Shift draw left it for the controller's own stream, Story 10.12). The
  // relation: replaying the fleet stream ALONE (the class shuffle) reproduces
  // the deal.
  it('the bot-fleet stream alone deals the classes: a replay of the class shuffle reproduces every class', () => {
    process.env.HC_DEV_OPTIONS = '1'; // a pinned map seed is a dev-only option
    for (const mapSeed of [7, 12345]) {
      const r = soloRoom({ mapSeed });
      const rng = mulberry32((mapSeed ^ 0xc2b2ae35) >>> 0);
      const order = [...SHIP_CLASS_IDS];
      for (let i = order.length - 1; i > 0; i -= 1) {
        const j = rng.int(0, i);
        [order[i], order[j]] = [order[j], order[i]];
      }
      bots(r).forEach((b, i) => {
        expect(b.hullId, `seed ${mapSeed} ${b.id}`).toBe(order[i % order.length]);
      });
    }
  });

  it('varies the class DEAL ORDER across rooms (the order is rolled, not fixed)', () => {
    // The shuffle rides the room's seeded stream, which is keyed off the map
    // seed — so across many rooms the class dealt FIRST (the one that takes
    // the odd seat whenever cap − 1 is not a multiple of three) must not be
    // constant. Read off the first-dealt bot rather than the odd seat: at the
    // 16-captain cap (Story 9.8) the 15 bots split 5/5/5 and there is no odd
    // seat to observe.
    const first = new Set<string>();
    for (let i = 0; i < 12 && first.size < 2; i += 1) first.add(bots(soloRoom())[0].hullId);
    expect(first.size).toBeGreaterThan(1);
  });
});

describe('the solo room — the human joins', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    process.env.HC_DEV_OPTIONS = '1'; // for the short-countdown override only
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.HC_DEV_OPTIONS;
  });

  // Story 10.13 (Eric 2026-11-11: selectable horns): the join path already
  // carries `horn`; this pins that a NON-DEFAULT catalog id is sanitized
  // through onto the captain's record (the id every `fh` is stamped with),
  // and junk still folds to the default.
  it('a non-default horn id joins and is stamped on the record; junk folds to the default', () => {
    const r = soloRoom();
    const picked = HORN_IDS.find((id) => id !== DEFAULT_HORN_ID) as string;
    join(r, 'alice', { horn: picked });
    expect(r.world.ships.get('alice')?.horn).toBe(picked);
    const r2 = soloRoom();
    join(r2, 'bob', { horn: 'not-a-horn' });
    expect(r2.world.ships.get('bob')?.horn).toBe(DEFAULT_HORN_ID);
  });

  it('arms the countdown with ONE human aboard (expectedCaptains 1, minHumans 1)', () => {
    const r = soloRoom();
    expect(r.match?.phase).toBe('waiting');
    join(r, 'alice');
    // No second captain is coming, and none is waited for: the boarding gate is
    // satisfied by the whole cohort (1) being aboard.
    expect(r.match?.phase).toBe('countdown');
  });

  it('a captain leaving mid-countdown never unlocks the room (no captain re-enters a countdown, Story 10.7)', () => {
    // The room is locked at birth (above) and must STAY locked through the
    // countdown's fall-back to waiting: an unlocked room would let a leaver
    // rejoin as a fresh record with a fresh opening and redraw. The Match half
    // is swept per cohort in match.test.ts; this is the room's own wiring.
    const r = soloRoom();
    const alice = join(r, 'alice');
    expect(r.match?.phase).toBe('countdown');
    (r as unknown as { onLeave(c: FakeClient, code?: number): void }).onLeave(alice);
    expect(r.match?.phase).not.toBe('countdown');
    expect(r.world.ships.has('alice')).toBe(false);
    expect(r.lock).toHaveBeenCalled();
    expect((r as unknown as { unlock: ReturnType<typeof vi.fn> }).unlock).not.toHaveBeenCalled();
  });

  it('reads the full cap AFLOAT: a full roster of participants, never 1', () => {
    const r = soloRoom();
    join(r, 'alice');
    r.syncRoster();
    let afloat = 0;
    r.state.players.forEach((meta: PlayerMeta) => {
      if (meta.alive) afloat += 1;
    });
    expect(r.state.players.size).toBe(CONFIG.map.playerCap);
    expect(afloat).toBe(CONFIG.map.playerCap);
  });

  it('a roster row whose ship record is GONE reads dead, never its stale alive (cycle 189 hardening)', () => {
    // No production path leaves such a row today; the contract is that a ghost
    // row can never hold the AFLOAT count one too high for the rest of a match.
    const r = soloRoom();
    join(r, 'alice');
    r.syncRoster();
    const victim = [...r.state.players.keys()].find((id) => id !== 'alice')!;
    expect(r.state.players.get(victim)!.alive).toBe(true);
    r.world.ships.delete(victim);
    r.syncRoster();
    expect(r.state.players.get(victim)!.alive).toBe(false);
    let afloat = 0;
    r.state.players.forEach((meta: PlayerMeta) => {
      if (meta.alive) afloat += 1;
    });
    expect(afloat).toBe(CONFIG.map.playerCap - 1);
  });

  it('runs a real match rather than latching an instant human victory', () => {
    const r = soloRoom({ matchOverride: { countdownMs: 100 } });
    join(r, 'alice');
    step(r, 10); // well past the countdown
    expect(r.match?.phase).toBe('active');
    expect(r.match?.winnerId).toBe('');
    // The participant snapshot caught the whole field, so every bot can place,
    // be recorded sunk, and win.
    expect(r.world.ships.size).toBe(CONFIG.map.playerCap);
    step(r, 20);
    expect(r.match?.phase).toBe('active'); // still a match, a full lobby in
  });

  it('redraws a BOT whose callsign collides with the player’s (case-insensitively)', () => {
    const r = soloRoom();
    const victim = bots(r)[3];
    const clash = victim.name;
    join(r, 'alice', { name: clash.toLowerCase() });
    const renamed = r.world.ships.get(victim.id)!;
    expect(renamed.name).not.toBe(clash);
    expect(r.state.players.get(victim.id)!.name).toBe(renamed.name); // the row followed
    // No bot flies the player's callsign, and the fleet's names are still unique.
    const names = bots(r).map((b) => b.name);
    expect(names.some((n) => n.toUpperCase() === clash.toUpperCase())).toBe(false);
    expect(new Set(names).size).toBe(BOTS);
    expect(r.state.players.get('alice')!.name).toBe(clash.toLowerCase());
  });

  it('leaves every bot name alone when the player’s callsign is their own', () => {
    const r = soloRoom();
    const before = bots(r).map((b) => b.name);
    join(r, 'alice', { name: 'ERIC' });
    expect(bots(r).map((b) => b.name)).toEqual(before);
  });
});

// --- THE DISCRIMINATOR ------------------------------------------------------
//
// The pin above asserts an ORDERING, and an ordering assertion is only worth
// what the wrong order costs. This reproduces the wrong order directly on
// World+Match — bots added AFTER the activating update — and asserts the exact
// damage: an instant human victory over an empty ocean, with the bots that
// arrived a tick late holding no place at all.

describe('bots one tick late — the failure the timing pin exists to catch', () => {
  function hooks(calls: string[]): MatchHooks {
    return {
      lock: () => calls.push('lock'),
      unlock: () => calls.push('unlock'),
      broadcastResults: () => calls.push('results'),
      requeue: () => calls.push('requeue'),
      disconnect: () => calls.push('disconnect'),
    };
  }
  const TIMINGS: MatchTimings = { countdownMs: 100, resultsMs: 200, joinWindowMs: 0, minHumans: 1, expectedCaptains: 1 };

  it('a LATE fleet latches an instant victory for the lone human (and no bot places)', () => {
    const w = new World(1);
    w.map.islands.length = 0;
    const calls: string[] = [];
    const m = new Match(w, TIMINGS, hooks(calls));
    w.addShip('alice', 'ALICE', undefined, undefined, undefined, undefined);
    m.notifyRosterChanged();
    for (let i = 0; i < 10; i += 1) {
      w.step(DT);
      m.update();
    }
    // THE DAMAGE: the match is already decided before the fleet exists.
    expect(m.winnerId).toBe('alice');
    for (let i = 0; i < 5; i += 1) w.addBot(undefined, undefined);
    expect(m.placements.size).toBeLessThanOrEqual(1); // no bot can ever place here
  });

  it('the SAME timings with the fleet built first run a real match instead', () => {
    const w = new World(1);
    w.map.islands.length = 0;
    const calls: string[] = [];
    const m = new Match(w, TIMINGS, hooks(calls));
    for (let i = 0; i < 5; i += 1) w.addBot(undefined, undefined);
    w.addShip('alice', 'ALICE', undefined, undefined, undefined, undefined);
    m.notifyRosterChanged();
    for (let i = 0; i < 10; i += 1) {
      w.step(DT);
      m.update();
    }
    expect(m.phase).toBe('active');
    expect(m.winnerId).toBe('');
  });
});

// --- world.addBot(hull) / world.renameBot ------------------------------------

describe('World.addBot — the optional class (Story 6.5)', () => {
  it('honours a supplied hull class', () => {
    const w = new World(1);
    w.map.islands.length = 0;
    for (const hull of SHIP_CLASS_IDS) expect(w.addBot(hull, undefined).hullId).toBe(hull);
  });

  it('with NO argument behaves exactly as it shipped — same classes, same order', () => {
    const shipped: ShipClassId[] = [];
    const a = new World(7);
    a.map.islands.length = 0;
    for (let i = 0; i < 8; i += 1) shipped.push(a.addBot(undefined, undefined).hullId as ShipClassId);
    const b = new World(7);
    b.map.islands.length = 0;
    const again = Array.from({ length: 8 }, () => b.addBot(undefined, undefined).hullId as ShipClassId);
    expect(again).toEqual(shipped);
  });

  it('a forced class does not shift the stream for the enrollments after it', () => {
    // The controller still ROLLS a class and discards it, so callsigns (and
    // every later class roll) land in the same order either way.
    const a = new World(9);
    a.map.islands.length = 0;
    const b = new World(9);
    b.map.islands.length = 0;
    a.addBot(undefined, undefined);
    b.addBot('yamato', undefined);
    expect(a.addBot(undefined, undefined).hullId).toBe(b.addBot(undefined, undefined).hullId);
    expect([...a.ships.values()].map((s) => s.name)).toEqual([...b.ships.values()].map((s) => s.name));
  });
});

describe('World.renameBot', () => {
  it('draws a fresh unused callsign and leaves the hull alone', () => {
    const w = new World(3);
    w.map.islands.length = 0;
    const rec = w.addBot('warspite', undefined);
    const was = rec.name;
    const next = w.renameBot(rec.id);
    expect(next).not.toBeNull();
    expect(next).not.toBe(was);
    expect(rec.name).toBe(next);
    expect(rec.hullId).toBe('warspite'); // nothing but the name moved
    expect(rec.role).toBe('bot');
  });

  it('refuses an unknown id and a human captain', () => {
    const w = new World(3);
    w.map.islands.length = 0;
    w.addShip('alice', 'ALICE', undefined, undefined, undefined, undefined);
    expect(w.renameBot('nobody')).toBeNull();
    expect(w.renameBot('alice')).toBeNull();
    expect(w.ships.get('alice')!.name).toBe('ALICE');
  });
});

// --- PRIVATE ARENAS (cycle 167, Eric rulings 2026-10-02) ---------------------
//
// A private lobby's arena is created by "host this match" (Story 13.3) with the
// server-private LINK TICKET carrying `mode: 'private'`, the host's bot list
// (`botTiers`, Eric 2026-12-14) and (optionally) the host's `mapSeed`. The
// list reuses the solo fleet builder at the same point (before activate): one
// bot per entry, at that entry's tier.

describe('private arenas — the lobby-formed room', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    delete process.env.HC_DEV_OPTIONS;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const privateRoom = (extra: RoomOptions = {}): SoloRoom & { setMetadata: ReturnType<typeof vi.fn> } => {
    const opts: RoomOptions = { mode: 'private', linkTicket: linkTicket(), ...extra };
    const r = new ArenaRoom() as unknown as SoloRoom & Record<string, unknown> & { setMetadata: ReturnType<typeof vi.fn> };
    r.lock = vi.fn(() => Promise.resolve());
    r.unlock = vi.fn(() => Promise.resolve());
    r.disconnect = vi.fn(() => Promise.resolve());
    r.broadcast = vi.fn();
    r.onMessage = vi.fn();
    r.setTimestep = vi.fn();
    r.clock = { setInterval: vi.fn(), setTimeout: vi.fn() };
    r.clients = [];
    r.setMetadata = vi.fn(() => Promise.resolve());
    r.onCreate(opts);
    return r;
  };
  const minHumansOf = (r: SoloRoom): number => (r.match as unknown as { minHumans: number }).minHumans;

  /** A lobby's bot list (Eric 2026-12-14): every tier, some twice. */
  const LISTED = [...BOT_DIFFICULTIES, ...BOT_DIFFICULTIES.slice(1)];

  it('private + botTiers builds EXACTLY the listed bots, each at its own tier, before any tick', () => {
    const addBot = vi.spyOn(World.prototype, 'addBot');
    const r = privateRoom({ botTiers: LISTED, expectedCaptains: 3 });
    expect(r.world.tick).toBe(0);
    expect(r.match?.phase).toBe('waiting');
    expect(bots(r)).toHaveLength(LISTED.length);
    expect(r.state.players.size).toBe(LISTED.length);
    expect(addBot.mock.calls.map((c) => c[3])).toEqual(LISTED);
  });

  it('a lone host with one listed bot arms at one human (minHumans 1)', () => {
    const r = privateRoom({ botTiers: [BOT_DIFFICULTIES[0]], expectedCaptains: 1 });
    expect(bots(r)).toHaveLength(1);
    expect(minHumansOf(r)).toBe(1);
    join(r, 'host');
    expect(r.match?.phase).toBe('countdown');
  });

  it('a captain who never boards is NOT replaced by a bot: the match starts after the grace with whoever is aboard', () => {
    const r = privateRoom({ botTiers: LISTED, expectedCaptains: 3 });
    join(r, 'host'); // the other two never board
    expect(r.match?.phase).toBe('waiting'); // the boarding hold
    step(r, Math.ceil(BOARDING_GRACE_MS / DT) + 4);
    expect(r.match?.phase).toBe('countdown');
    expect(bots(r)).toHaveLength(LISTED.length);
    expect((r as unknown as { disconnect: ReturnType<typeof vi.fn> }).disconnect).not.toHaveBeenCalled();
  });

  it('ROLLING-DEPLOY SHAPE: a list beside botFill builds exactly the list, and a no-show is still NOT replaced', () => {
    const r = privateRoom({ botTiers: LISTED, botFill: true, expectedCaptains: 3 });
    expect(bots(r)).toHaveLength(LISTED.length);
    expect(minHumansOf(r)).toBe(1);
    join(r, 'host'); // the other two never board
    step(r, Math.ceil(BOARDING_GRACE_MS / DT) + 4);
    expect(r.match?.phase).toBe('countdown');
    expect(bots(r)).toHaveLength(LISTED.length);
  });

  it('a legacy bot-filled private request (botFill, no list) still fills the berths the cohort leaves', () => {
    const r = privateRoom({ botFill: true, expectedCaptains: 2 });
    expect(bots(r)).toHaveLength(CONFIG.map.playerCap - 2);
    expect(minHumansOf(r)).toBe(1);
  });

  it('a list beyond the berths the captains leave is trimmed', () => {
    const many = Array.from({ length: CONFIG.map.playerCap }, () => BOT_DIFFICULTIES[0]);
    expect(bots(privateRoom({ botTiers: many, expectedCaptains: 4 }))).toHaveLength(CONFIG.map.playerCap - 4);
  });

  it('a bot list on a non-private trusted arena builds nothing', () => {
    const r = room({ botTiers: LISTED, expectedCaptains: 2, linkTicket: linkTicket() });
    expect(bots(r)).toHaveLength(0);
    expect(minHumansOf(r)).toBe(CONFIG.match.minHumans);
  });

  it('private WITHOUT a bot list adds no bots and keeps the CONFIG minHumans', () => {
    const r = privateRoom({ expectedCaptains: 2 });
    expect(bots(r)).toHaveLength(0);
    expect(r.world.ships.size).toBe(0);
    expect(minHumansOf(r)).toBe(CONFIG.match.minHumans);
  });

  it('is locked at birth and listed as mode private', () => {
    const r = privateRoom({ botTiers: LISTED, expectedCaptains: 2 });
    expect(r.lock).toHaveBeenCalledTimes(1);
    const metas = r.setMetadata.mock.calls.map((c) => c[0] as { mode: string; humans: number });
    expect(metas.at(-1)).toEqual({ mode: 'private', humans: 0 });
  });

  it('mirrors the BOARDING COUNT (humans aboard / humans formed for) while waiting — bots never count, and it freezes once boarding ends', () => {
    // Story 13.5, epic-13 amendment 39 (f) Q5: the game's SYNCHRONIZING line.
    const r = privateRoom({ botTiers: LISTED, expectedCaptains: 3 });
    const sync = (): void => (r as unknown as { syncMatch(): void }).syncMatch();
    sync();
    expect([r.state.boardedCaptains, r.state.expectedCaptains]).toEqual([0, 3]);
    join(r, 'a');
    join(r, 'b');
    sync();
    expect(r.state.players.size).toBeGreaterThan(2); // the roster holds the bot fill too
    expect([r.state.boardedCaptains, r.state.expectedCaptains]).toEqual([2, 3]);
    join(r, 'c'); // the last loader: the gate arms at once
    expect(r.match?.phase).toBe('countdown');
    sync();
    expect(r.state.boardedCaptains).toBe(2); // not mirrored outside 'waiting'
  });

  it('a non-boarding (sandbox) room publishes no formed cohort', () => {
    process.env.HC_DEV_OPTIONS = '1';
    const r = room({});
    (r as unknown as { syncMatch(): void }).syncMatch();
    expect(r.state.expectedCaptains).toBe(0);
    delete process.env.HC_DEV_OPTIONS;
  });

  it('honours the host seed under the ticket in PRODUCTION (no HC_DEV_OPTIONS)', () => {
    const r = privateRoom({ expectedCaptains: 2, mapSeed: 123456 });
    expect(r.state.mapSeed).toBe(123456);
  });

  it('a CLIENT bag naming the same keys without the ticket gets nothing (production clients can never pin a map)', () => {
    const r = room({ solo: true, mode: 'private', botFill: true, mapSeed: 123456, expectedCaptains: 5 } as RoomOptions);
    // Still the ordinary solo room: 19 bots, mode soloVsAi, a random map.
    expect(bots(r)).toHaveLength(BOTS);
    expect(r.state.mapSeed).not.toBe(123456);
  });

  it('a GUESSED ticket is a client bag like any other', () => {
    const r = room({ solo: true, mode: 'private', botFill: true, mapSeed: 99, linkTicket: 'guess' } as RoomOptions);
    expect(r.state.mapSeed).not.toBe(99);
    expect(bots(r)).toHaveLength(BOTS);
  });
});

// --- QUEUE-FORMED BOT FILL (Story 10.11, epic-10 amendment 20) ---------------
//
// The standard queue (in the Meta API since Story 13.3), with its bot fill on,
// has its arena created over the link with the ticket and `botFill` but NO mode. The arena must fill to the cap and arm at
// one human exactly as a bot-filled private arena does, while staying a
// STANDARD arena on its listing. An untrusted `botFill` stays inert.

describe('queue-formed arenas — trusted botFill without a mode', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    delete process.env.HC_DEV_OPTIONS;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  type ListedRoom = SoloRoom & { setMetadata: ReturnType<typeof vi.fn> };
  const queueArena = (opts: RoomOptions): ListedRoom => {
    const r = new ArenaRoom() as unknown as ListedRoom & Record<string, unknown>;
    r.lock = vi.fn(() => Promise.resolve());
    r.unlock = vi.fn(() => Promise.resolve());
    r.disconnect = vi.fn(() => Promise.resolve());
    r.broadcast = vi.fn();
    r.onMessage = vi.fn();
    r.setTimestep = vi.fn();
    r.clock = { setInterval: vi.fn(), setTimeout: vi.fn() };
    r.clients = [];
    r.setMetadata = vi.fn(() => Promise.resolve());
    r.onCreate(opts);
    return r;
  };
  const listedMode = (r: ListedRoom): string | undefined =>
    (r.setMetadata.mock.calls.at(-1)?.[0] as { mode?: string } | undefined)?.mode;
  const minHumansOf = (r: SoloRoom): number => (r.match as unknown as { minHumans: number }).minHumans;

  it('fills to playerCap − expectedCaptains bots before the first tick, for any cohort size', () => {
    for (const captains of [1, 3, CONFIG.map.playerCap - 1, CONFIG.map.playerCap]) {
      const r = queueArena({ expectedCaptains: captains, botFill: true, linkTicket: linkTicket() });
      expect(r.world.tick, String(captains)).toBe(0);
      expect(r.match?.phase).toBe('waiting');
      expect(bots(r)).toHaveLength(CONFIG.map.playerCap - captains);
      expect(r.state.players.size).toBe(CONFIG.map.playerCap - captains);
    }
  });

  it('stays a STANDARD arena on its listing (no mode is ever learned)', () => {
    const r = queueArena({ expectedCaptains: 2, botFill: true, linkTicket: linkTicket() });
    expect(listedMode(r)).toBe('standard');
  });

  it('arms the countdown with ONE human aboard', () => {
    const r = queueArena({ expectedCaptains: 1, botFill: true, linkTicket: linkTicket() });
    expect(minHumansOf(r)).toBe(1);
    join(r, 'alice');
    expect(r.match?.phase).toBe('countdown');
  });

  /** Step the room through the boarding grace: `waiting` until just short of
   *  it, then out of `waiting` within a few ticks. */
  const graceRunsOut = (r: SoloRoom): void => {
    step(r, Math.ceil(BOARDING_GRACE_MS / DT) - 2);
    expect(r.match?.phase).toBe('waiting'); // not before the grace
    for (let extra = 0; r.match?.phase === 'waiting' && extra < 4; extra += 1) step(r);
  };
  const humans = (r: SoloRoom): string[] => [...r.world.ships.values()].filter((s) => s.role !== 'bot').map((s) => s.id);

  // Epic-13 amendment 39 i (Eric: "If its just me waiting, I should eventually
  // get to play against bots") and 39 k ("if the queue has backfill on, it
  // should fill the slot. And if not, it should remain empty"): the captains
  // who never board do not hold the match — after the boarding grace it starts
  // with whoever is aboard, a bot in each no-show's berth when bot fill is on.
  it('a LONE captain of a larger cohort reaches the countdown once the boarding grace runs out — a bot in every other seat, the no-shows’ included', () => {
    const cohort = 3;
    const r = queueArena({ expectedCaptains: cohort, botFill: true, linkTicket: linkTicket() });
    join(r, 'alice'); // the other two never board
    expect(r.match?.phase).toBe('waiting'); // the boarding hold
    expect(r.match?.boardingCount()).toEqual({ boarded: 1, expected: cohort });
    expect(bots(r)).toHaveLength(CONFIG.map.playerCap - cohort); // the original fill
    graceRunsOut(r);
    expect(r.match?.phase).toBe('countdown');
    expect(bots(r)).toHaveLength(CONFIG.map.playerCap - 1); // + one for each of the two who never boarded
    expect(r.state.players.size).toBe(CONFIG.map.playerCap); // every bot has its roster row
    expect(humans(r)).toEqual(['alice']);
    // Counted once: the match running on adds nobody.
    step(r, 5);
    expect(bots(r)).toHaveLength(CONFIG.map.playerCap - 1);
  });

  it('the whole cohort aboard: the countdown arms at once and no bot is added', () => {
    const r = queueArena({ expectedCaptains: 2, botFill: true, linkTicket: linkTicket() });
    join(r, 'alice');
    join(r, 'bob');
    expect(r.match?.phase).toBe('countdown');
    expect(bots(r)).toHaveLength(CONFIG.map.playerCap - 2);
  });

  it('bot fill OFF: a no-show’s berth stays empty — the countdown arms after the grace with no bot at all', () => {
    const cohort = CONFIG.match.minHumans + 1;
    const r = queueArena({ expectedCaptains: cohort, linkTicket: linkTicket() });
    for (let i = 0; i < CONFIG.match.minHumans; i += 1) join(r, `captain${i}`);
    expect(r.match?.phase).toBe('waiting');
    graceRunsOut(r);
    expect(r.match?.phase).toBe('countdown');
    expect(bots(r)).toHaveLength(0);
    expect(r.world.ships.size).toBe(CONFIG.match.minHumans);
  });

  it('an UNTRUSTED botFill (no ticket, or a guessed one) seats no bots and keeps the CONFIG minHumans', () => {
    for (const ticket of [undefined, 'guess']) {
      const r = queueArena({ expectedCaptains: 1, botFill: true, linkTicket: ticket } as RoomOptions);
      expect(bots(r), String(ticket)).toHaveLength(0);
      expect(minHumansOf(r)).toBe(CONFIG.match.minHumans);
      expect(listedMode(r)).toBe('standard');
      join(r, 'alice');
      expect(r.match?.phase).toBe('waiting');
    }
  });

  it('the bot-fill-OFF queue bag (expectedCaptains only) is the pre-10.11 arena: no bots', () => {
    const r = queueArena({ expectedCaptains: 2 });
    expect(bots(r)).toHaveLength(0);
    expect(minHumansOf(r)).toBe(CONFIG.match.minHumans);
    expect(listedMode(r)).toBe('standard');
  });
});
