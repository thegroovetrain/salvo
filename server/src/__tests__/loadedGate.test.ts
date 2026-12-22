// THE LOADED GATE (game/match.ts; the map maker plan, Eric 2026-12-22): in a
// formed room the countdown arms when every expected captain is aboard AND has
// said their game is built — or has been aboard `slowCaptainMs` without saying
// so. The boarding grace stays the backstop. Timings here are the test's own.
import { describe, expect, it } from 'vitest';
import { CONFIG } from '@salvo/shared';
import { Match, type MatchHooks, type MatchTimings } from '../game/match.js';
import { World } from '../game/world.js';

const DT = CONFIG.tick.simDtMs;
const SLOW_MS = 1000;
const GRACE_MS = 3000;
const FORMED: MatchTimings = {
  countdownMs: 5000, resultsMs: 200, joinWindowMs: 0, minHumans: 2,
  expectedCaptains: 2, boardingGraceMs: GRACE_MS, slowCaptainMs: SLOW_MS,
};

interface Ctx {
  w: World;
  m: Match;
  calls: string[];
}

function setup(timings: Partial<MatchTimings> = {}): Ctx {
  const w = new World(1);
  w.map.islands.length = 0;
  const calls: string[] = [];
  const hooks: MatchHooks = {
    lock: () => void calls.push('lock'), unlock: () => void calls.push('unlock'), broadcastResults: () => {},
    requeue: () => void calls.push('requeue'), disconnect: () => void calls.push('disconnect'),
    fillNoShows: (n) => void calls.push(`fill ${n}`),
  };
  return { w, m: new Match(w, { ...FORMED, ...timings }, hooks), calls };
}

/** Aboard, with nothing said about loading. */
function board(ctx: Ctx, id: string): void {
  ctx.w.addShip(id, id.toUpperCase(), undefined, undefined, undefined, undefined);
  ctx.m.notifyRosterChanged();
}

function run(ctx: Ctx, ms: number): void {
  for (let t = 0; t < ms; t += DT) {
    ctx.w.step();
    ctx.m.update();
  }
}

describe('the countdown waits for every captain to load', () => {
  it('everyone aboard is not enough: it arms when the last captain says so', () => {
    const ctx = setup();
    board(ctx, 'a');
    board(ctx, 'b');
    run(ctx, SLOW_MS / 2);
    expect(ctx.m.phase).toBe('waiting');
    ctx.m.captainLoaded('a');
    expect(ctx.m.phase).toBe('waiting');
    ctx.m.captainLoaded('b');
    expect(ctx.m.phase).toBe('countdown');
  });

  it('a captain who loaded before the others even boarded is not asked twice', () => {
    const ctx = setup();
    board(ctx, 'a');
    ctx.m.captainLoaded('a');
    expect(ctx.m.phase).toBe('waiting'); // b is not aboard
    ctx.w.addShip('b', 'B', undefined, undefined, undefined, undefined);
    ctx.m.captainLoaded('b');
    ctx.m.notifyRosterChanged();
    expect(ctx.m.phase).toBe('countdown');
  });

  it('nothing of the opening is dealt before the countdown', () => {
    const ctx = setup();
    board(ctx, 'a');
    board(ctx, 'b');
    ctx.m.captainLoaded('a');
    run(ctx, SLOW_MS / 2);
    for (const id of ['a', 'b']) {
      const ship = ctx.w.ships.get(id)!;
      expect([ship.bankedLevels, ship.offer, ship.openingGranted]).toEqual([0, null, false]);
    }
    expect(ctx.w.countdownOpen).toBe(false);
    ctx.m.captainLoaded('b');
    expect(ctx.w.ships.get('a')!.offer).not.toBeNull();
    expect(ctx.w.ships.get('b')!.offer).not.toBeNull();
  });
});

describe('a slow captain', () => {
  it('holds the countdown only for so long after coming aboard, then comes in late — still seated', () => {
    const ctx = setup();
    board(ctx, 'a');
    board(ctx, 'b');
    ctx.m.captainLoaded('a');
    run(ctx, SLOW_MS - 2 * DT);
    expect(ctx.m.phase).toBe('waiting');
    run(ctx, 4 * DT);
    expect(ctx.m.phase).toBe('countdown');
    expect(ctx.w.ships.has('b')).toBe(true);
    expect(ctx.calls).toEqual(['lock']); // nobody was replaced, nobody sent away
  });

  it('is timed from their OWN boarding, not from the first captain’s', () => {
    const ctx = setup();
    board(ctx, 'a');
    ctx.m.captainLoaded('a');
    run(ctx, SLOW_MS * 0.8);
    board(ctx, 'b'); // late aboard, and silent
    run(ctx, SLOW_MS * 0.5);
    expect(ctx.m.phase).toBe('waiting'); // a's clock would have run out by now
    run(ctx, SLOW_MS * 0.6);
    expect(ctx.m.phase).toBe('countdown');
  });

  it('who loads late is counted then, and changes nothing else', () => {
    const ctx = setup();
    board(ctx, 'a');
    board(ctx, 'b');
    ctx.m.captainLoaded('a');
    run(ctx, SLOW_MS + 2 * DT);
    expect(ctx.m.phase).toBe('countdown');
    const endT = ctx.m.countdownEndT;
    ctx.m.captainLoaded('b');
    expect(ctx.m.phase).toBe('countdown');
    expect(ctx.m.countdownEndT).toBe(endT);
  });
});

describe('`loaded` is counted once, from a seated captain only', () => {
  it('a repeat, a stranger and a bot change nothing', () => {
    const ctx = setup();
    board(ctx, 'a');
    board(ctx, 'b');
    const bot = ctx.w.addBot(undefined, undefined);
    ctx.m.captainLoaded('a');
    ctx.m.captainLoaded('a');
    ctx.m.captainLoaded('nobody');
    ctx.m.captainLoaded(bot.id);
    expect(ctx.m.phase).toBe('waiting');
    expect(ctx.m.boardingCount()).toEqual({ boarded: 1, expected: 2 });
  });

  it('said before the captain is seated, it is not counted', () => {
    const ctx = setup();
    ctx.m.captainLoaded('a');
    board(ctx, 'a');
    board(ctx, 'b');
    ctx.m.captainLoaded('b');
    expect(ctx.m.phase).toBe('waiting');
    expect(ctx.m.boardingCount().boarded).toBe(1);
  });

  it('the boarding count is of captains who have loaded', () => {
    const ctx = setup();
    board(ctx, 'a');
    board(ctx, 'b');
    expect(ctx.m.boardingCount()).toEqual({ boarded: 0, expected: 2 });
    ctx.m.captainLoaded('b');
    expect(ctx.m.boardingCount()).toEqual({ boarded: 1, expected: 2 });
    ctx.m.onPlayerLeave('b');
    expect(ctx.m.boardingCount()).toEqual({ boarded: 0, expected: 2 });
  });
});

describe('the rules around the gate are unchanged', () => {
  it('the boarding grace is still the backstop: a captain who never boards is a no-show', () => {
    const ctx = setup({ minHumans: 1 });
    board(ctx, 'a');
    ctx.m.captainLoaded('a');
    run(ctx, GRACE_MS - 2 * DT);
    expect(ctx.m.phase).toBe('waiting');
    run(ctx, 4 * DT);
    expect(ctx.m.phase).toBe('countdown');
    expect(ctx.calls).toEqual(['fill 1', 'lock']);
  });

  it('too few aboard when the grace ends still ends the room, loaded or not', () => {
    const ctx = setup();
    board(ctx, 'a');
    ctx.m.captainLoaded('a');
    run(ctx, GRACE_MS + 2 * DT);
    expect(ctx.m.phase).toBe('waiting');
    expect(ctx.calls).toEqual(['requeue', 'disconnect']);
  });

  it('a room with no formed cohort never waits for anyone to load, and counts who is aboard', () => {
    const ctx = setup({ expectedCaptains: undefined });
    board(ctx, 'a');
    expect(ctx.m.boardingCount()).toEqual({ boarded: 1, expected: 0 });
    board(ctx, 'b');
    expect(ctx.m.phase).toBe('countdown');
  });
});
