// BOT DIFFICULTY TIERS — THE ATTENTION MODEL (epic-13 amendment 59,
// ai/attention.ts). Behavior only: every dial is read from CONFIG, never
// restated. Hard (and a tierless bot) is the bot as it was; Normal and Easy
// act on one FOCUS that costs `focusSwitchMs` to acquire or switch, their
// main-battery aim settles over `settleMs`, and Easy notices mines and
// torpedoes only after `threatNoticeMs`.

import { describe, it, expect } from 'vitest';
import { CONFIG, mulberry32, type BotDifficulty, type GameEvent, type ShipClassId } from '@salvo/shared';
import { World, type ShipRecord } from '../game/world.js';
import {
  aimFactor,
  attendTo,
  batteryScatterScale,
  gateFocus,
  gunKeyOf,
  attentionCoversAll,
  hitCfgOf,
  mineNoticed,
  noteMines,
  reactionMsOf,
  scatterMultOf,
  threatNoticed,
  tierOf,
  type FocusSeats,
} from '../game/ai/attention.js';
import { heldScatter } from '../game/ai/battery.js';
import { avoidMines } from '../game/ai/navigate.js';
import { noteTorpedoes, torpedoInbound, HUNKER_TORPEDO_U } from '../game/ai/torpedoThreat.js';
import { isActionable } from '../game/ai/utility.js';
import { classHitChance, liveHitChanceCfg, SIDE_ON } from '../game/ai/hitChance.js';
import type { BotMind, RememberedContact } from '../game/ai/types.js';
import type { PerceptionView } from '../game/perception.js';
import { flatRaster } from './islandFixture.js';

const DT = CONFIG.tick.simDtMs;
const NORMAL = CONFIG.bots.tiers.normal;
const EASY = CONFIG.bots.tiers.easy;

function mkMind(difficulty?: BotDifficulty, seed = 7): BotMind {
  return {
    rng: mulberry32(seed), spendRng: mulberry32(seed + 1), seq: 0, fireSeq: 0, actSeq: 0, profile: 'bulwark', phase: 0,
    view: null, viewAt: -1, contacts: new Map(), wakeCells: [], lastSweep: -1, targetKey: null,
    posture: 'reposition', stuckMs: 0, unbeachUntil: 0, difficulty,
  };
}

function seats(): FocusSeats {
  return { focusKey: null, focusSince: 0, pendingKey: null, pendingSince: 0 };
}

function emptyView(over: Partial<PerceptionView> = {}): PerceptionView {
  return { contacts: [], events: [], mines: [], litZones: [], burnZones: [], foulZones: [], clouds: [], drops: [], ...over };
}

function contact(over: Partial<RememberedContact> = {}): RememberedContact {
  return { x: 0, y: 0, heading: null, speed: null, cls: null, live: true, seenAt: 0, firstSeenAt: 0, sunk: false, ...over } as RememberedContact;
}

const alive = (): boolean => true;

describe("Normal's limited attention is its guns only", () => {
  it('Normal aims every shot at its focus while its helm keeps the raw pick; Easy and Hard aim where they steer', () => {
    const normal = mkMind('normal');
    normal.targetKey = 'B';
    normal.focusKey = 'A';
    expect(gunKeyOf(normal)).toBe('A');
    expect(attentionCoversAll(normal)).toBe(false);
    const easy = mkMind('easy');
    easy.targetKey = 'B';
    easy.focusKey = 'A';
    expect(gunKeyOf(easy)).toBe('B');
    expect(attentionCoversAll(easy)).toBe(true);
    const hard = mkMind('hard');
    hard.targetKey = 'B';
    expect(gunKeyOf(hard)).toBe('B');
  });
});

describe('the focus gate — one focus, switching costs focusSwitchMs', () => {
  const SW = NORMAL.focusSwitchMs;

  it('from no focus: the first pick becomes the focus only after it has held focusSwitchMs (no salvo on the whistle)', () => {
    const s = seats();
    expect(gateFocus(s, 'A', 0, SW, alive)).toBeNull();
    expect(gateFocus(s, 'A', SW - 1, SW, alive)).toBeNull();
    expect(gateFocus(s, 'A', SW, SW, alive)).toBe('A');
    expect(s.focusSince).toBe(SW);
  });

  it('a new pick is held off until it has stayed the pick for focusSwitchMs, then the focus switches', () => {
    const s = seats();
    gateFocus(s, 'A', 0, SW, alive);
    gateFocus(s, 'A', SW, SW, alive);
    const t1 = SW + 1000;
    expect(gateFocus(s, 'B', t1, SW, alive)).toBe('A');
    expect(gateFocus(s, 'B', t1 + SW - 1, SW, alive)).toBe('A');
    expect(gateFocus(s, 'B', t1 + SW, SW, alive)).toBe('B');
  });

  it('a pick that wavers back restarts the clock: the switch needs focusSwitchMs of one unbroken pick', () => {
    const s = seats();
    gateFocus(s, 'A', 0, SW, alive);
    gateFocus(s, 'A', SW, SW, alive);
    const t1 = 2 * SW;
    gateFocus(s, 'B', t1, SW, alive);
    expect(gateFocus(s, 'A', t1 + SW / 2, SW, alive)).toBe('A');
    expect(gateFocus(s, 'B', t1 + SW, SW, alive)).toBe('A');
    expect(gateFocus(s, 'B', t1 + 2 * SW, SW, alive)).toBe('B');
  });

  it('a focus whose track is gone drops to no focus, and re-acquiring costs the switch again', () => {
    const s = seats();
    gateFocus(s, 'A', 0, SW, alive);
    gateFocus(s, 'A', SW, SW, alive);
    expect(gateFocus(s, 'B', SW + 50, SW, (k) => k !== 'A')).toBeNull();
    expect(s.focusKey).toBeNull();
  });

  it('a deliberation with no pick returns no target but keeps a live focus (and its settled aim)', () => {
    const t = seats();
    gateFocus(t, 'A', 0, SW, alive);
    gateFocus(t, 'A', SW, SW, alive);
    expect(gateFocus(t, null, SW + 50, SW, alive)).toBeNull();
    expect(gateFocus(t, 'A', SW + 100, SW, alive)).toBe('A');
    expect(t.focusSince).toBe(SW);
  });

  it('two near-equal picks trading places every deliberation still mature into a focus', () => {
    const s = seats();
    const step = 250;
    let out: string | null = null;
    for (let now = 0; now <= SW + step; now += step) out = gateFocus(s, now % (2 * step) === 0 ? 'B' : 'C', now, SW, alive);
    expect(out === 'B' || out === 'C').toBe(true);
  });

  it('attendTo on a tiered mind gates the pick; a pruned or sunk focus is dropped', () => {
    const m = mkMind('normal');
    m.contacts.set('A', contact());
    expect(attendTo(m, 'A', 0)).toBeNull();
    expect(attendTo(m, 'A', SW)).toBe('A');
    m.contacts.set('A', contact({ sunk: true }));
    m.contacts.set('B', contact());
    expect(attendTo(m, 'B', SW + 50)).toBeNull();
  });
});

describe('Hard and tierless bots — every attention helper is the identity', () => {
  for (const d of [undefined, 'hard'] as const) {
    it(`difficulty ${String(d)}: the pick passes straight through and every scale is 1`, () => {
      const m = mkMind(d);
      expect(tierOf(m)).toBeNull();
      expect(attendTo(m, 'A', 0)).toBe('A');
      expect(attendTo(m, 'B', 1)).toBe('B');
      expect(attendTo(m, null, 2)).toBeNull();
      expect(batteryScatterScale(m, 12345)).toBe(1);
      expect(scatterMultOf(m)).toBe(1);
      expect(reactionMsOf(m)).toBeUndefined();
      expect(hitCfgOf(m)).toBeUndefined();
      expect(threatNoticed(1000, 1000, tierOf(m))).toBe(true);
      expect(mineNoticed(m, 'never-seen', 0)).toBe(true);
    });
  }

  it('a World of explicit-Hard bots plays out exactly like a World of tierless bots', () => {
    const run = (d: BotDifficulty | undefined): string => {
      const w = new World(4242);
      w.map.islands.length = 0;
      for (let i = 0; i < 4; i += 1) w.addBot(undefined, undefined, undefined, d);
      for (let i = 0; i < 300; i += 1) w.step();
      return JSON.stringify([...w.ships.values()].map((s) => [s.id, s.state, s.hp]));
    };
    expect(run('hard')).toBe(run(undefined));
  });
});

describe('the settling aim — wide on a new focus, the tier base after settleMs', () => {
  for (const [name, tier] of [['normal', NORMAL], ['easy', EASY]] as const) {
    it(`${name}: aimFactor is non-increasing over the focus age and reaches 1 at settleMs`, () => {
      let prev = Infinity;
      for (let age = 0; age <= tier.settleMs * 1.5; age += tier.settleMs / 50) {
        const f = aimFactor(age, tier);
        expect(f).toBeLessThanOrEqual(prev);
        expect(f).toBeGreaterThanOrEqual(1);
        prev = f;
      }
      expect(aimFactor(0, tier)).toBe(tier.settleScatterMult);
      expect(aimFactor(tier.settleMs, tier)).toBe(1);
      expect(aimFactor(tier.settleMs * 2, tier)).toBe(1);
    });
  }

  it('the HELD battery offset tightens with focus age and is never redrawn (no new rng draw)', () => {
    const range = 1000;
    const m = mkMind('normal');
    m.targetKey = 'A';
    m.focusKey = 'A';
    m.focusSince = 10_000;
    const fresh = heldScatter(m, range, batteryScatterScale(m, 10_000));
    const held = m.batteryScatter;
    const settled = heldScatter(m, range, batteryScatterScale(m, 10_000 + NORMAL.settleMs));
    expect(m.batteryScatter).toBe(held); // the same held draw
    expect(Math.hypot(fresh.x, fresh.y)).toBeGreaterThan(Math.hypot(settled.x, settled.y));
    // settled = the Hard offset off the same seed, × the tier's standing multiple
    const h = mkMind(undefined);
    h.targetKey = 'A';
    const hard = heldScatter(h, range);
    expect(settled.x).toBeCloseTo(hard.x * NORMAL.scatterMult, 9);
    expect(settled.y).toBeCloseTo(hard.y * NORMAL.scatterMult, 9);
    // and the two minds' rngs sit at the same position: one draw each
    expect(m.rng.next()).toBe(h.rng.next());
  });

  it('the hit bar is priced at the tier BASE scatter: never more permissive than Hard\'s, never moving with focus age', () => {
    const live = liveHitChanceCfg();
    for (const d of ['normal', 'easy'] as const) {
      const cfg = hitCfgOf(mkMind(d))!;
      expect(cfg.gunAimScatterU).toBe(live.gunAimScatterU * CONFIG.bots.tiers[d].scatterMult);
      for (const r of [500, 2000, 5000]) {
        expect(classHitChance('yamato', r, SIDE_ON, cfg)).toBeLessThanOrEqual(classHitChance('yamato', r, SIDE_ON, live));
      }
    }
  });
});

describe('Easy — "just worse"', () => {
  it('its other weapons\' scatter and its reaction gate are the tier\'s', () => {
    expect(scatterMultOf(mkMind('easy'))).toBe(EASY.scatterMult);
    const r = reactionMsOf(mkMind('easy'))!;
    const t = contact({ firstSeenAt: 1000 });
    expect(isActionable(t, 1000 + r - 1, r)).toBe(false);
    expect(isActionable(t, 1000 + r, r)).toBe(true);
  });
});

function shipAt(w: World, id: string, hull: ShipClassId, x: number, y: number, heading: number): ShipRecord {
  const rec = w.addShip(id, id.toUpperCase(), 'captain', hull, undefined, { x, y });
  rec.state.x = x;
  rec.state.y = y;
  rec.state.heading = heading;
  rec.state.speed = 0;
  return rec;
}

describe('Easy — threats noticed late', () => {
  const mineAhead = { id: 'm1', x: CONFIG.mine.triggerRadius * 2, y: 5, own: false, by: 'enemy' };

  it('a fresh mine close ahead is ignored by the helm until it has been seen threatNoticeMs; Hard steers off at once', () => {
    const w = new World(5);
    const self = shipAt(w, 'me', 'yamato', 0, 0, 0);
    const easy = mkMind('easy');
    const hard = mkMind(undefined);
    const t0 = 20_000;
    for (const m of [easy, hard]) {
      m.view = emptyView({ mines: [mineAhead] });
      noteMines(m, t0);
    }
    const bias = avoidMines(self, hard, t0);
    expect(bias).not.toBe(0);
    expect(avoidMines(self, easy, t0)).toBe(0);
    noteMines(easy, t0 + EASY.threatNoticeMs - DT);
    expect(avoidMines(self, easy, t0 + EASY.threatNoticeMs - DT)).toBe(0);
    noteMines(easy, t0 + EASY.threatNoticeMs);
    expect(avoidMines(self, easy, t0 + EASY.threatNoticeMs)).toBe(bias);
  });

  it('a mine flickering out of view keeps its clock; one gone past contact memory is new again', () => {
    const m = mkMind('easy');
    m.view = emptyView({ mines: [mineAhead] });
    noteMines(m, 0);
    m.view = emptyView();
    noteMines(m, DT);
    m.view = emptyView({ mines: [mineAhead] });
    noteMines(m, EASY.threatNoticeMs);
    expect(mineNoticed(m, mineAhead.id, EASY.threatNoticeMs)).toBe(true);
    const gone = EASY.threatNoticeMs + CONFIG.bots.contactMemoryMs + DT;
    m.view = emptyView();
    noteMines(m, gone);
    m.view = emptyView({ mines: [mineAhead] });
    noteMines(m, gone + DT);
    expect(mineNoticed(m, mineAhead.id, gone + DT)).toBe(false);
  });

  it("an Easy bot's secondaries never sweep a mine its helm has not noticed yet", () => {
    const m = mkMind('easy');
    m.view = emptyView({ mines: [mineAhead] });
    noteMines(m, 0);
    expect(mineNoticed(m, mineAhead.id, 0)).toBe(false);
    expect(mineNoticed(mkMind('hard'), mineAhead.id, 0)).toBe(true);
  });

  it('an inbound torpedo counts only once it has been seen threatNoticeMs; Hard counts it at once', () => {
    const w = new World(6);
    const self = shipAt(w, 'me', 'yamato', 0, 0, 0);
    const speed = 30;
    // far enough out that it is still inside the hunker line after the notice delay
    const x0 = HUNKER_TORPEDO_U - 10;
    const torp: GameEvent = { k: 'torp', id: 't1', x: x0, y: 0, vx: -speed, vy: 0, t: 0 };
    const easy = mkMind('easy');
    const hard = mkMind(undefined);
    for (const m of [easy, hard]) {
      m.view = emptyView({ events: [torp] });
      noteTorpedoes(m, self, 0);
    }
    expect(torpedoInbound(self, hard, 0)).toBe(true);
    expect(torpedoInbound(self, easy, 0)).toBe(false);
    const slow = mkMind('easy');
    const crawl: GameEvent = { k: 'torp', id: 't2', x: x0, y: 0, vx: -0.001, vy: 0, t: 0 };
    slow.view = emptyView({ events: [crawl] });
    noteTorpedoes(slow, self, 0);
    expect(torpedoInbound(self, slow, EASY.threatNoticeMs - DT)).toBe(false);
    expect(torpedoInbound(self, slow, EASY.threatNoticeMs)).toBe(true);
  });
});

describe('Normal on the world — no main-battery salvo before focusSwitchMs at the whistle', () => {
  function firstSalvoMs(d: BotDifficulty | undefined): number | null {
    const w = new World(11, CONFIG.match.fillTo, CONFIG.zone);
    w.map.islands.length = 0;
    w.map.heightRaster = flatRaster();
    const bot = w.addBot('yamato', undefined, undefined, d);
    bot.state.x = 0;
    bot.state.y = 0;
    bot.state.heading = Math.PI / 2; // broadside to the target
    bot.state.speed = 0;
    shipAt(w, 'tgt', 'yamato', bot.stats.secondaryRangeU / 2, 0, Math.PI / 2);
    const t0 = w.now;
    const budget = NORMAL.focusSwitchMs + CONFIG.bots.reactionMs + 3 * CONFIG.mainBattery.reloadMs;
    for (let i = 0; i < Math.ceil(budget / DT); i += 1) {
      w.step();
      for (const s of w.shells.values()) if (s.family === 'cannon' && s.ownerId === bot.id) return w.now - t0;
    }
    return null;
  }

  it('the Normal bot holds its first salvo until its focus has matured, and does fire after', () => {
    const normal = firstSalvoMs('normal');
    expect(normal).not.toBeNull();
    expect(normal!).toBeGreaterThanOrEqual(NORMAL.focusSwitchMs);
  });

  it('the same scene with a Hard bot fires sooner than the Normal one', () => {
    const hard = firstSalvoMs(undefined);
    const normal = firstSalvoMs('normal');
    expect(hard).not.toBeNull();
    expect(hard!).toBeLessThan(normal!);
  });
});
