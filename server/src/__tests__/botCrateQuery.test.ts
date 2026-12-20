// A BOT'S CRATES, ASKED ON DEMAND (spec-tick-time-halved; perception.ts
// `CrateQuery`, `observeBot`).
//
// A bot's observe pass no longer puts every crate in its reach to the sight
// gate: it carries a query, answered crate by crate when the brain asks. That
// is only a saving if it can never be a difference, so this suite holds the
// query to the EAGER list — `observe()`'s `drops` for the same observer at the
// same moment, which is what every human frame still carries — as properties
// over random scenes on real maps (islands) under the real storm (rain):
//
//   1. THE QUERY IS THE EAGER LIST, FILTERED: `near` is exactly the eager
//      list cut to the asked disc, in the same order; `all` and the view's
//      `drops` are the eager list; `byId` is the eager row or null; one crate
//      is one row object, whichever question yields it.
//   2. THE REST OF A BOT'S VIEW IS THE EAGER VIEW: every channel a bot view
//      yields equals `observe()`'s for the same observer.
//   3. A HUMAN VIEW IS UNTOUCHED: `observe()` carries no query, only lists.
//   4. A STALE QUESTION FAILS LOUDLY: once the pass is closed — the bot wrote
//      through its port, anyone observed again, or the tick moved on — every
//      lazy read THROWS, and the answer it would have leaked is never given.

import { describe, it, expect } from 'vitest';
import { CONFIG, mulberry32, pointInIsland, type DropView, type Vec2 } from '@salvo/shared';
import { World } from '../game/world.js';
import { observe, observeBot, observeSpectator, type PerceptionView } from '../game/perception.js';
import { makeBotPort } from '../game/botPort.js';
import { stormFrame } from './rainFixture.js';

const SEEDS = [3, 7, 11, 19];
const CRATES = 240;
/** The reach a crate is held to by eye (a crate is seen like a hull). */
const REACH = CONFIG.vision.hullSight;

function onWater(w: World, p: Vec2): boolean {
  return w.map.islands.every((isle) => !pointInIsland(p, isle));
}

interface Scene {
  w: World;
  bot: string;
  human: string;
  eye: Vec2;
}

/** A real map under the real storm, one bot and one captain on the water, and
 *  crates scattered from under the bot's keel to past its reach — so some are
 *  plainly held, some hidden by land or rain, some out of reach. */
function freshScene(seed: number): Scene {
  const w = new World(seed, CONFIG.map.playerCap);
  w.setFogFrameForTest(stormFrame(w));
  const rng = mulberry32(seed ^ 0xc4a7e5);
  const botRec = w.addShip('bot', 'BOT', 'bot', undefined, undefined, undefined);
  const humanRec = w.addShip('cap', 'CAP', 'captain', undefined, undefined, undefined);
  const eye = { x: botRec.state.x, y: botRec.state.y };
  // The captain shares the bot's water, so the two views can be compared.
  Object.assign(humanRec.state, { x: eye.x, y: eye.y });
  let n = 0;
  for (let tries = 0; n < CRATES && tries < CRATES * 20; tries += 1) {
    const a = rng.next() * Math.PI * 2;
    const d = rng.next() * REACH * 1.25;
    const p = { x: eye.x + Math.cos(a) * d, y: eye.y + Math.sin(a) * d };
    if (!onWater(w, p)) continue;
    const id = `crate-${n}`;
    w.drops.set(id, { id, x: p.x, y: p.y, kind: n % 5 === 0 ? 'wreck' : 'xp' });
    n += 1;
  }
  // A lit zone of the bot's own and a burn zone: the other on-demand lists.
  w.litZones.set('z1', { id: 'z1', ownerId: 'bot', x: eye.x + REACH * 1.1, y: eye.y, r: 160, until: w.now + 60_000 });
  w.burnZones.set('bz1', { id: 'bz1', ownerId: 'cap', x: eye.x + 200, y: eye.y, r: 100, until: w.now + 60_000, dps: CONFIG.phosphorShells.dps });
  return { w, bot: 'bot', human: 'cap', eye };
}

/** One scene per seed, shared by the tests that only OBSERVE it (a pass moves
 *  nothing a crate's sight reads); a test that writes or steps builds its own. */
const SCENES = new Map<number, Scene>();
function scene(seed: number): Scene {
  let s = SCENES.get(seed);
  if (s === undefined) {
    s = freshScene(seed);
    SCENES.set(seed, s);
  }
  return s;
}

const inDisc = (c: Vec2, x: number, y: number, r: number): boolean => (c.x - x) * (c.x - x) + (c.y - y) * (c.y - y) <= r * r;

/** The bot view's query (every `observeBot` view of a live bot carries one). */
function queryOf(view: PerceptionView): NonNullable<PerceptionView['crates']> {
  expect(view.crates).toBeDefined();
  return view.crates!;
}

describe('a bot asks for its crates on demand', () => {
  it('near() is the eager list cut to the disc, in the same order, on every scene', () => {
    let held = 0;
    let hiddenInReach = 0;
    for (const seed of SEEDS) {
      const { w, bot, eye } = scene(seed);
      const eager = observe(w, bot).drops;
      const query = queryOf(observeBot(w, bot));
      const rng = mulberry32(seed ^ 0x9e37);
      for (let k = 0; k < 40; k += 1) {
        const x = eye.x + (rng.next() * 2 - 1) * REACH;
        const y = eye.y + (rng.next() * 2 - 1) * REACH;
        const r = rng.next() * rng.next() * REACH * 1.5;
        expect(query.near(x, y, r)).toEqual(eager.filter((c) => inDisc(c, x, y, r)));
      }
      held += eager.length;
      const eagerIds = new Set(eager.map((c) => c.id));
      for (const c of w.drops.values()) {
        if (!eagerIds.has(c.id) && Math.hypot(c.x - eye.x, c.y - eye.y) <= REACH * 0.9) hiddenInReach += 1;
      }
    }
    // The scenes discriminate: crates are held, and land or rain hides others well inside the reach.
    expect(held).toBeGreaterThan(0);
    expect(hiddenInReach).toBeGreaterThan(0);
  });

  it('all(), the view\'s drops and byId() are the eager list', () => {
    for (const seed of SEEDS) {
      const { w, bot } = scene(seed);
      const eager = observe(w, bot).drops;
      const view = observeBot(w, bot);
      const query = queryOf(view);
      // By id first, in reverse placement order: the answers never depend on the asking order.
      const byEagerId = new Map(eager.map((c) => [c.id, c]));
      for (const id of [...w.drops.keys()].reverse()) expect(query.byId(id)).toEqual(byEagerId.get(id) ?? null);
      expect(query.byId('no-such-crate')).toBeNull();
      expect(query.all()).toEqual(eager);
      expect(view.drops).toEqual(eager);
    }
  });

  it('one crate is one row, whichever question yields it', () => {
    const { w, bot, eye } = scene(SEEDS[0]);
    const view = observeBot(w, bot);
    const query = queryOf(view);
    const near = query.near(eye.x, eye.y, REACH);
    expect(near.length).toBeGreaterThan(0);
    const all = query.all();
    for (const c of near) {
      expect(query.byId(c.id)).toBe(c);
      expect(all).toContain(c);
    }
    expect(view.drops).toBe(view.drops);
  });

  it('a partial question leaves the rest of the list exactly as the eager scan has it', () => {
    for (const seed of SEEDS) {
      const { w, bot, eye } = scene(seed);
      const eager = observe(w, bot).drops;
      const view = observeBot(w, bot);
      queryOf(view).near(eye.x + 100, eye.y - 50, REACH / 4);
      expect(view.drops).toEqual(eager);
    }
  });

  it('every other channel of a bot view equals the eager view', () => {
    for (const seed of SEEDS) {
      const { w, bot } = scene(seed);
      const eager = observe(w, bot);
      const lazy = observeBot(w, bot);
      for (const key of ['contacts', 'events', 'mines', 'litZones', 'burnZones', 'foulZones', 'clouds'] as const) {
        expect(lazy[key]).toEqual(eager[key]);
      }
    }
  });

  it('a bot with no ship sees nothing', () => {
    const { w } = scene(SEEDS[0]);
    const view = observeBot(w, 'nobody');
    expect(view.drops).toEqual([]);
    expect(view.contacts).toEqual([]);
  });
});

describe('a human view is untouched', () => {
  it('observe() and observeSpectator() carry plain lists and no query', () => {
    for (const seed of SEEDS) {
      const { w, bot, human } = scene(seed);
      for (const view of [observe(w, human), observe(w, bot), observeSpectator(w, human)]) {
        expect(view.crates).toBeUndefined();
        for (const key of ['drops', 'burnZones', 'foulZones', 'clouds'] as const) {
          // An own DATA property holding the list — built in the pass, never on demand.
          expect(Array.isArray(Object.getOwnPropertyDescriptor(view, key)?.value)).toBe(true);
        }
      }
    }
  });

  it('a captain on the bot\'s water holds the crates the bot\'s query yields', () => {
    // Same eye, same class, same stats, no smoke: the eager human list and the bot's lazy one agree.
    for (const seed of SEEDS) {
      const { w, bot, human } = scene(seed);
      const humanDrops: DropView[] = observe(w, human).drops;
      expect(queryOf(observeBot(w, bot)).all()).toEqual(humanDrops);
    }
  });
});

describe('a stale question fails loudly', () => {
  /** Every lazy read of a bot view that has not been read yet. */
  function lazyReads(view: PerceptionView, eye: Vec2): Array<() => unknown> {
    const query = queryOf(view);
    return [
      () => query.near(eye.x, eye.y, REACH),
      () => query.byId('crate-0'),
      () => query.all(),
      () => view.drops,
      () => view.burnZones,
      () => view.foulZones,
    ];
  }

  function expectClosed(view: PerceptionView, eye: Vec2): void {
    for (const read of lazyReads(view, eye)) expect(read).toThrow(/observe pass closed/);
  }

  it('inside its pass every read answers', () => {
    const { w, bot, eye } = scene(SEEDS[1]);
    for (const read of lazyReads(observeBot(w, bot), eye)) expect(read).not.toThrow();
  });

  it('after the bot writes an input through its port', () => {
    const { w, bot, eye } = freshScene(SEEDS[1]);
    const port = makeBotPort(w, CONFIG.zone);
    const view = observeBot(w, bot);
    port.submitInput(bot, {});
    expectClosed(view, eye);
  });

  it('after the bot spends through its port', () => {
    const { w, bot, eye } = freshScene(SEEDS[1]);
    const port = makeBotPort(w, CONFIG.zone);
    const view = observeBot(w, bot);
    port.spendPoint(bot, 0);
    expectClosed(view, eye);
  });

  it('after any later observe pass on the same world', () => {
    const later: Array<(w: World, s: Scene) => unknown> = [
      (w, s) => observeBot(w, s.bot),
      (w, s) => observe(w, s.human),
      (w, s) => observe(w, 'nobody'),
      (w, s) => observeSpectator(w, s.human),
    ];
    for (const next of later) {
      const s = scene(SEEDS[2]);
      const view = observeBot(s.w, s.bot);
      next(s.w, s);
      expectClosed(view, s.eye);
    }
  });

  it('after the world steps', () => {
    const { w, bot, eye } = freshScene(SEEDS[2]);
    const view = observeBot(w, bot);
    w.step();
    expectClosed(view, eye);
  });

  it('a pass on another world is not closed by this one', () => {
    const a = scene(SEEDS[0]);
    const b = scene(SEEDS[1]);
    const viewA = observeBot(a.w, a.bot);
    observe(b.w, b.human);
    observeBot(b.w, b.bot);
    expect(() => queryOf(viewA).all()).not.toThrow();
  });

  it('a list read inside the pass stays the list it was', () => {
    const { w, bot } = freshScene(SEEDS[3]);
    const view = observeBot(w, bot);
    const drops = view.drops;
    const copy = drops.map((c) => ({ ...c }));
    w.step();
    expect(view.drops).toBe(drops);
    expect(drops).toEqual(copy);
  });
});
