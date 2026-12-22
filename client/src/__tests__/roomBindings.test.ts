// Story 0.2: bindRoom wires the SDK's same-Room auto-reconnect signals. onDrop
// delegates to deps.onDrop (main.ts shows the RECONNECTING banner); onReconnect
// resets the own-ship interp buffer + predictor (so the resumed ship hard-inits
// from authoritative truth instead of replaying stale un-acked inputs) and then
// delegates to deps.onReconnect (banner cleared). It ALSO arms a one-shot camera
// snap consumed on the first resumed frame — completing the handleSpawn mirror —
// and reverts the primed weapon to the gun (the sunk-path symmetry: a resume is
// a hard boundary, so a pre-outage prime never fires on the first click back).
import { describe, expect, it, vi } from 'vitest';
import { CONFIG, DEFAULT_CLASS_ID, DEFAULT_SHIFT, HULL_IDS, MSG, SHIFT_IDS, baseSmokeStats, hullEnvelope, type OwnShip } from '@salvo/shared';
import {
  BURN_AMOUNT_CAP,
  BURN_MAX_MULTIPLIER,
  bindRoom,
  isFlashBurst,
  frameIsDeadOrSpectating,
  inEnemyBurningZone,
  maxBurnDps,
  ownStatsChanged,
  readsAsBurn,
  windowRunning,
  cloudRowValid,
  type RoomBindingDeps,
} from '../net/roomBindings';
import type { Connection } from '../net/connection';
import type { OwnFire } from '../render/projectiles';
import { CLIENT_CONFIG } from '../config';
import { fitDetune, fitGain, fitPitch, fitTone } from '../audio/tones';
import { UNKNOWN_VESSEL, killLine, type KillSegment, type NameRef } from '../ui/killFeed';
import { KILL_LEADER_MARK, bountyKillLine } from '../ui/bounty';
import { boonFitToastLine, dropToastLine } from '../ui/boonCopy';

/** A bare ship's stamped cloud life and disc — they ride every `CloudView` (Story 10.6, I6). */
const CLOUD_SIZE = (({ lifeMs, r0, r1 }) => ({ lifeMs, r0, r1 }))(baseSmokeStats());

// The feed and toast COPY is owned by the pure line builders (killLine,
// bountyKillLine, boonFitToastLine — each unit-tested beside
// its module). This suite pins the ROUTING: which refs, which builder, which
// line reaches the DOM — so it compares against the builders, never a literal.
const lineText = (segs: KillSegment[]): string => segs.map((s) => s.text).join('');
const V: NameRef = { name: 'VICTIM', id: 'victim' };
const K: NameRef = { name: 'KILLER', id: 'killer' };

interface FakeRoom {
  onMessage: (type: string, cb: (msg: unknown) => void) => void;
  onError: (cb: (code: number, message?: string) => void) => void;
  onLeave: (cb: (code: number) => void) => void;
  onDrop: (cb: () => void) => void;
  onReconnect: (cb: () => void) => void;
  fireDrop: () => void;
  fireReconnect: () => void;
}

function fakeRoom(): FakeRoom {
  let drop: (() => void) | undefined;
  let reconnect: (() => void) | undefined;
  return {
    onMessage: () => undefined,
    onError: () => undefined,
    onLeave: () => undefined,
    onDrop: (cb) => void (drop = cb),
    onReconnect: (cb) => void (reconnect = cb),
    fireDrop: () => drop?.(),
    fireReconnect: () => reconnect?.(),
  };
}

/** A minimal own-ship-carrying frame at a given world position. */
function ownFrame(x: number, y: number, you: Record<string, unknown> = {}): unknown {
  return {
    t: 100,
    tick: 1,
    ackSeq: 0,
    you: { x, y, heading: 0, speed: 0, cls: DEFAULT_CLASS_ID, shift: DEFAULT_SHIFT, upg: [], cards: [], alive: true, sweep: 0, ...you },
    contacts: [],
    mines: [],
    events: [],
  };
}

function setup(extra: Record<string, unknown> = {}) {
  const room = fakeRoom();
  const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
  const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
  const ownBufferClear = vi.fn();
  const forceSnap = vi.fn();
  const onDrop = vi.fn();
  const onReconnect = vi.fn();
  const onOwnSpawn = vi.fn();
  const onDenied = vi.fn();
  const resetPrime = vi.fn();
  const onOwnStats = vi.fn();
  const deps = {
    // handleFrame surface (enough for an own-ship frame to flow through).
    state: { net: { you: null, tick: 0, ackSeq: 0 }, spectating: false, phase: '', respawnEta: null, mode: 'interp' },
    clock: { addSample: vi.fn() },
    ownBuffer: { clear: ownBufferClear, push: vi.fn() },
    predictor: { forceSnap, onServerState: vi.fn() },
    radar: { onSweepSample: vi.fn() },
    contacts: { pushFrame: vi.fn() },
    mines: { sync: vi.fn() },
    // The own-private preview seams (aim-preview cycle): the burst ring's
    // effective radius and the own-mine rings. Both fail to `undefined` here,
    // which is exactly the pre-stats behavior (CONFIG default / no rings).
    ownBurstRadius: () => undefined,
    ownMineRings: () => undefined,
    litZones: { sync: vi.fn() },
    burnZones: { sync: vi.fn() },
    foulZones: { sync: vi.fn() },
    drops: { sync: vi.fn() },
    countermeasure: { sync: vi.fn() },
    onOwnStats,
    onOwnSpawn,
    onDrop,
    onReconnect,
    onDenied,
    resetPrime,
    colors: vi.fn(() => null),
    ...extra,
  } as unknown as RoomBindingDeps;
  bindRoom(conn, deps);
  return { room, sink, ownBufferClear, forceSnap, onDrop, onReconnect, onOwnSpawn, onDenied, resetPrime, onOwnStats };
}

// --- STORY 10.4: THE OWN BATTERY + THE SEAT SHIFT ---------------------------

describe('bindRoom own frame — the own battery is corrected from every own frame', () => {
  it("calls deps.ownBattery.correct(you, ackSeq) with the frame's own ship and its ack, every frame", () => {
    const correct = vi.fn();
    const { sink } = setup({ ownBattery: { correct } });
    const f1 = ownFrame(1, 2) as { you: unknown; ackSeq: number };
    sink.handler(f1);
    expect(correct).toHaveBeenCalledTimes(1);
    expect(correct).toHaveBeenCalledWith(f1.you, f1.ackSeq);
    const f2 = { ...(ownFrame(3, 4) as object), ackSeq: 7 } as { you: unknown; ackSeq: number };
    sink.handler(f2);
    expect(correct).toHaveBeenCalledTimes(2);
    expect(correct).toHaveBeenLastCalledWith(f2.you, 7);
  });

  it('is optional — an own frame flows through with no ownBattery dep', () => {
    const { sink } = setup();
    expect(() => sink.handler(ownFrame(1, 2))).not.toThrow();
  });
});

describe('ownStatsChanged — the seat Shift is one of its inputs', () => {
  const [shiftA, shiftB] = SHIFT_IDS;
  const own = (shift: OwnShip['shift']): OwnShip =>
    ({ cls: DEFAULT_CLASS_ID, shift, cards: [] }) as unknown as OwnShip;

  it('fires on a shift change and not on an identical frame', () => {
    expect(shiftA).not.toBe(shiftB);
    expect(ownStatsChanged(own(shiftA), own(shiftA))).toBe(false);
    expect(ownStatsChanged(own(shiftB), own(shiftA))).toBe(true);
  });

  it('re-runs onOwnStats with the new shift when a frame changes it', () => {
    const { sink, onOwnStats } = setup();
    sink.handler(ownFrame(0, 0, { shift: shiftA }));
    sink.handler(ownFrame(0, 0, { shift: shiftA }));
    expect(onOwnStats).toHaveBeenCalledTimes(1);
    expect(onOwnStats.mock.calls[0][2]).toBe(shiftA);
    sink.handler(ownFrame(0, 0, { shift: shiftB }));
    expect(onOwnStats).toHaveBeenCalledTimes(2);
    expect(onOwnStats.mock.calls[1][2]).toBe(shiftB);
  });
});

describe('ownStatsChanged — the exhausted hull\'s bonus points are a stat input (Story 10.7, R5)', () => {
  const own = (ib: OwnShip['ib'] | undefined): OwnShip =>
    ({ cls: DEFAULT_CLASS_ID, shift: DEFAULT_SHIFT, cards: [], ib }) as unknown as OwnShip;

  it('fires when a point lands, and not on an equal record in a fresh object', () => {
    expect(ownStatsChanged(own({}), own({}))).toBe(false);
    expect(ownStatsChanged(own({ armor: 1 }), own({ armor: 1 }))).toBe(false);
    expect(ownStatsChanged(own({ armor: 1 }), own({}))).toBe(true);
    expect(ownStatsChanged(own({ armor: 2 }), own({ armor: 1 }))).toBe(true);
    expect(ownStatsChanged(own({ armor: 1, intel: 1 }), own({ armor: 1 }))).toBe(true);
  });

  it('a missing `ib` reads as no points', () => {
    expect(ownStatsChanged(own(undefined), own({}))).toBe(false);
    expect(ownStatsChanged(own({ engines: 1 }), own(undefined))).toBe(true);
  });

  it('compares the counts the fold reads: the same malformed entry twice is UNCHANGED, never a re-fold every frame (review gate P3)', () => {
    expect(ownStatsChanged(own({ intel: Number.NaN }), own({ intel: Number.NaN }))).toBe(false);
    expect(ownStatsChanged(own({ intel: Number.NaN }), own({}))).toBe(false);
    expect(ownStatsChanged(own({ armor: 1e308 }), own({}))).toBe(false);
    expect(ownStatsChanged(own(null as unknown as OwnShip['ib']), own({}))).toBe(false);
  });

  it('hands the frame\'s `ib` to onOwnStats beside the cards, and re-runs it when a point lands', () => {
    const { sink, onOwnStats } = setup();
    sink.handler(ownFrame(0, 0, { ib: {} }));
    sink.handler(ownFrame(0, 0, { ib: {} }));
    expect(onOwnStats).toHaveBeenCalledTimes(1);
    expect(onOwnStats.mock.calls[0][3]).toEqual({});
    sink.handler(ownFrame(0, 0, { ib: { engines: 1 } }));
    expect(onOwnStats).toHaveBeenCalledTimes(2);
    expect(onOwnStats.mock.calls[1][3]).toEqual({ engines: 1 });
  });
});

describe('bindRoom reconnect signals', () => {
  it('delegates a drop to deps.onDrop (RECONNECTING banner) without touching prediction', () => {
    const { room, ownBufferClear, forceSnap, onDrop, onReconnect } = setup();
    room.fireDrop();
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onReconnect).not.toHaveBeenCalled();
    // ACCEPTED LIMITATION (0.2): a drop does not touch the still-predicting own
    // ship — prediction keeps sampling/applying local input through the outage
    // (see the onDrop binding comment). Not a feature; the freeze/flag UX is 6.7.
    expect(ownBufferClear).not.toHaveBeenCalled();
    expect(forceSnap).not.toHaveBeenCalled();
  });

  it('resets interp buffer + predictor and clears the banner on reconnect', () => {
    const { room, ownBufferClear, forceSnap, onReconnect } = setup();
    room.fireReconnect();
    expect(ownBufferClear).toHaveBeenCalledTimes(1);
    expect(forceSnap).toHaveBeenCalledTimes(1);
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it('reverts the primed weapon to the gun on reconnect (the sunk-path symmetry)', () => {
    const { room, resetPrime } = setup();
    // A drop alone must NOT disturb the prime — the player is still sailing the
    // same hull and the SDK is only retrying the socket.
    room.fireDrop();
    expect(resetPrime).not.toHaveBeenCalled();
    // The resume IS a hard boundary: a torpedo/mine primed before the outage
    // must not fire on the first click back.
    room.fireReconnect();
    expect(resetPrime).toHaveBeenCalledTimes(1);
  });

  it('snaps the camera to the resumed hull on the FIRST own frame after a reconnect only', () => {
    const { room, sink, onOwnSpawn } = setup();
    // Ordinary pre-reconnect frame: no camera snap (snap rides spawn/resume only).
    sink.handler(ownFrame(10, 20));
    expect(onOwnSpawn).not.toHaveBeenCalled();
    // Resume arms the one-shot snap; it fires on the next authoritative pose.
    room.fireReconnect();
    sink.handler(ownFrame(500, 600));
    expect(onOwnSpawn).toHaveBeenCalledTimes(1);
    expect(onOwnSpawn).toHaveBeenCalledWith(500, 600);
    // Subsequent ordinary frames must NOT re-snap (the flag is consumed once).
    sink.handler(ownFrame(700, 800));
    expect(onOwnSpawn).toHaveBeenCalledTimes(1);
  });
});

// --- decoy channel (Story 1.8) ----------------------------------------------

/** A minimal deps whose contact-like channel spies are exposed for assertions. */
function setupChannels(over: Partial<RoomBindingDeps> = {}) {
  const room = fakeRoom();
  const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
  const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
  const deps = {
    // spectating:true so a spec frame's onSpectate branch is skipped (the
    // existing spectator-frame tests use the same shortcut).
    state: { net: { you: null, sessionId: 'me', tick: 0, ackSeq: 0 }, spectating: true, phase: '', respawnEta: null, mode: 'interp' },
    clock: { addSample: vi.fn() },
    contacts: { pushFrame: vi.fn() },
    mines: { sync: vi.fn() },
    // The own-private preview seams (aim-preview cycle): the burst ring's
    // effective radius and the own-mine rings. Both fail to `undefined` here,
    // which is exactly the pre-stats behavior (CONFIG default / no rings).
    ownBurstRadius: () => undefined,
    ownMineRings: () => undefined,
    litZones: { sync: vi.fn() },
    burnZones: { sync: vi.fn() },
    foulZones: { sync: vi.fn() },
    drops: { sync: vi.fn() },
    countermeasure: { sync: vi.fn() },
    colors: vi.fn(() => null),
    audio: { play: vi.fn(), playCue: vi.fn(), playHorn: vi.fn() },
    cameraCenter: () => ({ x: 0, y: 0 }),
    ...over,
  } as unknown as RoomBindingDeps;
  bindRoom(conn, deps);
  return { sink, deps };
}

describe('bindRoom crate channel — sent on change (PV 113)', () => {
  const base = { t: 100, tick: 1, ackSeq: 0, spec: true, contacts: [], mines: [], events: [] };
  const crate = { id: 'd1', x: 10, y: 20, c: 'xp' };

  it('a present list is handed to the renderer; an absent key leaves the held crates alone; [] clears them', () => {
    const sync = vi.fn();
    const { sink } = setupChannels({ drops: { sync } as never });
    sink.handler({ ...base, drops: [crate] });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenLastCalledWith([crate]);
    sink.handler({ ...base, tick: 2 }); // unchanged: no reconcile, the crates stay
    sink.handler({ ...base, tick: 3 });
    expect(sync).toHaveBeenCalledTimes(1);
    sink.handler({ ...base, tick: 4, drops: [] }); // the last crate left
    expect(sync).toHaveBeenCalledTimes(2);
    expect(sync).toHaveBeenLastCalledWith([]);
  });

  it('a present list replaces the held one wholesale, through the fail-closed gate', () => {
    const sync = vi.fn();
    const { sink } = setupChannels({ drops: { sync } as never });
    sink.handler({ ...base, drops: [crate] });
    const other = { id: 'd2', x: -5, y: 7, c: 'wreck' };
    sink.handler({ ...base, tick: 2, drops: [other, { id: 'bad', x: Number.NaN, y: 0, c: 'xp' }] });
    expect(sync).toHaveBeenLastCalledWith([other]);
  });
});

describe('bindRoom COUNTERMEASURE cloud channel (Story 9.3)', () => {
  // FrameMsg.clouds (CloudView {id,x,y,t0}) is contact-like state, but NOT
  // reconciled by absence (epic-9 amendment 51): delivery is per-sweep, so a
  // cloud once seen is HELD until it dies (frame time − t0 ≥ lifeMs), and the
  // held list is what the renderer and state.net.clouds (the wake mirror's
  // occluder list, render/wake.ts) see. No hue: a cloud says nothing about
  // whose it is.
  it('hands a present cloud list to the renderer and mirrors it into state', () => {
    const cloudSync = vi.fn();
    const { sink, deps } = setupChannels({ countermeasure: { sync: cloudSync } as never });
    const clouds = [{ id: 'cl1', x: 10, y: 20, t0: 90, ...CLOUD_SIZE }];
    sink.handler({ t: 100, tick: 1, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds });
    // Held with its delivery stamp (the frame's server time — Story 9.8 F1).
    const held = [{ ...clouds[0], deliveredAt: 100 }];
    expect(cloudSync).toHaveBeenCalledWith(held);
    expect(deps.state.net.clouds).toEqual(held);
  });

  it('treats an omitted clouds key as an empty list (frames omit it when none)', () => {
    const cloudSync = vi.fn();
    const { sink, deps } = setupChannels({ countermeasure: { sync: cloudSync } as never });
    sink.handler({ t: 100, tick: 1, ackSeq: 0, spec: true, contacts: [], mines: [], events: [] });
    expect(cloudSync).toHaveBeenCalledWith([]);
    expect(deps.state.net.clouds).toEqual([]);
  });

  it('HOLDS a cloud present in frame N and absent in frame N+1 — the renderer and the wake mirror still see it — until its life ends', () => {
    const cloudSync = vi.fn();
    const { sink, deps } = setupChannels({ countermeasure: { sync: cloudSync } as never });
    const c = { id: 'cl1', x: 10, y: 20, t0: 90, ...CLOUD_SIZE };
    sink.handler({ t: 100, tick: 1, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds: [c] });
    sink.handler({ t: 150, tick: 2, ackSeq: 0, spec: true, contacts: [], mines: [], events: [] });
    const held = { ...c, deliveredAt: 100 };
    expect(cloudSync).toHaveBeenLastCalledWith([held]);
    expect(deps.state.net.clouds).toEqual([held]); // the wake mirror reads the held cloud
    const LIFE = c.lifeMs; // the cloud's OWN stamped life (Story 10.6, I6)
    sink.handler({ t: 90 + LIFE - 1, tick: 3, ackSeq: 0, spec: true, contacts: [], mines: [], events: [] });
    expect(deps.state.net.clouds).toEqual([held]);
    sink.handler({ t: 90 + LIFE, tick: 4, ackSeq: 0, spec: true, contacts: [], mines: [], events: [] });
    expect(cloudSync).toHaveBeenLastCalledWith([]);
    expect(deps.state.net.clouds).toEqual([]);
  });

  // STORY 10.6 (R9 / I6): the life is the cloud's own stamp — a SMOKE SCREEN
  // card makes a longer-lived cloud, and the held set keeps each to ITS end.
  it('drops each held cloud at ITS OWN stamped life, never a CONFIG one', () => {
    const cloudSync = vi.fn();
    const { sink, deps } = setupChannels({ countermeasure: { sync: cloudSync } as never });
    const short = { id: 's', x: 0, y: 0, t0: 0, lifeMs: 10_000, r0: 100, r1: 200 };
    const long = { id: 'l', x: 0, y: 0, t0: 0, lifeMs: 20_000, r0: 160, r1: 320 };
    sink.handler({ t: 100, tick: 1, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds: [short, long] });
    sink.handler({ t: 10_000, tick: 2, ackSeq: 0, spec: true, contacts: [], mines: [], events: [] });
    expect(deps.state.net.clouds.map((c) => c.id)).toEqual(['l']);
    expect(deps.state.net.clouds[0]).toMatchObject({ lifeMs: 20_000, r0: 160, r1: 320 }); // the stamp rides through
    sink.handler({ t: 20_000, tick: 3, ackSeq: 0, spec: true, contacts: [], mines: [], events: [] });
    expect(deps.state.net.clouds).toEqual([]);
  });

  it('a re-delivered held cloud is held once, and a second cloud joins it in first-seen order', () => {
    const cloudSync = vi.fn();
    const { sink, deps } = setupChannels({ countermeasure: { sync: cloudSync } as never });
    const a = { id: 'a', x: 0, y: 0, t0: 90, ...CLOUD_SIZE };
    const b = { id: 'b', x: 5, y: 5, t0: 120, ...CLOUD_SIZE };
    sink.handler({ t: 100, tick: 1, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds: [a] });
    sink.handler({ t: 150, tick: 2, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds: [b, a] });
    expect(deps.state.net.clouds).toEqual([{ ...a, deliveredAt: 150 }, { ...b, deliveredAt: 150 }]);
  });

  // Story 10.13: a smoke cloud DEPLOYED sounds once, placed at the cloud — but
  // the first frame of a binding only seeds (a resume into clouds already on
  // the water is silent), and a cloud first painted long after it was laid is
  // not a deploy.
  it('SMOKE: a fresh cloud entering the held set sounds once at its place; seeds, re-deliveries and old clouds are silent', () => {
    const { sink, deps } = setupChannels();
    const playCue = deps.audio.playCue as ReturnType<typeof vi.fn>;
    const smokes = (): unknown[][] => playCue.mock.calls.filter(([id]) => id === 'smoke');
    const fresh = CLIENT_CONFIG.audio.smokeCueFreshMs;
    const old = { id: 'old', x: 0, y: 0, t0: 0, ...CLOUD_SIZE };
    sink.handler({ t: 100, tick: 1, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds: [old] });
    expect(smokes()).toHaveLength(0); // the binding's first frame only seeds
    const laid = { id: 'laid', x: 400, y: 0, t0: 150, ...CLOUD_SIZE };
    sink.handler({ t: 150, tick: 2, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds: [old, laid] });
    expect(smokes()).toHaveLength(1);
    expect((smokes()[0][1] as { pan: number }).pan).toBeGreaterThan(0); // placed toward the cloud
    sink.handler({ t: 200, tick: 3, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds: [old, laid] });
    expect(smokes()).toHaveLength(1); // a re-delivery is not a deploy
    const stale = { id: 'stale', x: 0, y: 0, t0: 250 - fresh - 1, ...CLOUD_SIZE };
    sink.handler({ t: 250, tick: 4, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds: [old, laid, stale] });
    expect(smokes()).toHaveLength(1); // first painted long after it was laid: old news
  });

  // F1 (Story 9.8 review gate): the radar return gates on WHEN a held cloud's
  // row last arrived, so every frame carrying the row re-stamps it with the
  // frame's server time, and a frame without it leaves the stamp alone.
  it('stamps a held cloud deliveredAt = the frame time of its LAST row; an absent row keeps the old stamp', () => {
    const cloudSync = vi.fn();
    const { sink, deps } = setupChannels({ countermeasure: { sync: cloudSync } as never });
    const c = { id: 'cl1', x: 10, y: 20, t0: 90, ...CLOUD_SIZE };
    const at = (): number | undefined => deps.state.net.heldClouds.get('cl1')?.deliveredAt;
    sink.handler({ t: 100, tick: 1, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds: [c] });
    expect(at()).toBe(100);
    sink.handler({ t: 150, tick: 2, ackSeq: 0, spec: true, contacts: [], mines: [], events: [] });
    expect(at()).toBe(100);
    sink.handler({ t: 4100, tick: 3, ackSeq: 0, spec: true, contacts: [], mines: [], events: [], clouds: [c] });
    expect(at()).toBe(4100);
    expect(cloudSync).toHaveBeenLastCalledWith([{ ...c, deliveredAt: 4100 }]);
  });
});

// --- burst event handling (Story 1.4) ---------------------------------------

/** A spectator-style frame (no `you`) carrying a single event. */
function eventFrame(event: unknown): unknown {
  return { t: 200, tick: 2, ackSeq: 0, spec: true, contacts: [], mines: [], events: [event] };
}

function setupEvents(over: Record<string, unknown> = {}) {
  const room = fakeRoom();
  const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
  const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
  const onBurst = vi.fn();
  const spawnEffect = vi.fn();
  const onBoom = vi.fn();
  const onBallisticUpdate = vi.fn();
  const play = vi.fn();
  const deps = {
    state: { net: { you: null, sessionId: 'me', tick: 0, ackSeq: 0 }, spectating: true, phase: '', respawnEta: null, mode: 'interp' },
    clock: { addSample: vi.fn() },
    contacts: { pushFrame: vi.fn() },
    mines: { sync: vi.fn() },
    // The own-private preview seams (aim-preview cycle): the burst ring's
    // effective radius and the own-mine rings. Both fail to `undefined` here,
    // which is exactly the pre-stats behavior (CONFIG default / no rings).
    ownBurstRadius: () => undefined,
    ownMineRings: () => undefined,
    litZones: { sync: vi.fn() },
    burnZones: { sync: vi.fn() },
    foulZones: { sync: vi.fn() },
    drops: { sync: vi.fn() },
    countermeasure: { sync: vi.fn() },
    projectiles: {
      onBurst: over.onBurst ?? onBurst,
      onBoom: over.onBoom ?? onBoom,
      onBallisticUpdate,
      ownFireOf: over.ownFireOf ?? (() => null),
    },
    effects: { spawnEffect },
    // THE SOUND MAP (Story 4.7): a burst is a placed world cue now, so this
    // harness needs both the tone player and a listener position. These frames
    // are SPECTATOR frames (no `you`), which is exactly the camera-centre leg.
    audio: { play, playCue: play }, // one recorder for both paths (Story 10.13: tones + layered cues)
    cameraCenter: () => ({ x: 0, y: 0 }),
    onSunkObserved: vi.fn(),
    onSpectate: vi.fn(),
    colors: vi.fn(() => null),
    ...(over.ownBurstRadius ? { ownBurstRadius: over.ownBurstRadius } : {}),
    ...(over.flashBursts ? { flashBursts: over.flashBursts } : {}),
    ...(over.pegs ? { pegs: over.pegs } : {}),
  } as unknown as RoomBindingDeps;
  bindRoom(conn, deps);
  return { sink, onBurst, onBoom, spawnEffect, onBallisticUpdate, play };
}

// Each special shell's burst sound plays when OUR shell bursts, not at a fixed
// offset after the launch (epic-12 amendment 17). The four shells arc over ships
// and land (shared/src/sim/shell.ts `overShips`/`overLand`), so each one acts
// only at its burst; a boom for one is a miss, and gets no burst sound.
describe('own special shell burst sound at its burst', () => {
  const BURSTS = [
    ['starShells', 'starShellBurst'],
    ['phosphorShells', 'phosphorShellBurst'],
    ['foulingShell', 'foulingShellBurst'],
    ['dazzleShells', 'flashShellBurst'],
  ] as const;
  const burstCues: readonly string[] = BURSTS.map(([, cue]) => cue);
  const burstCalls = (play: ReturnType<typeof vi.fn>) => play.mock.calls.filter(([id]) => burstCues.includes(id));

  for (const [weapon, cue] of BURSTS) {
    it(`an OWN ${weapon} burst plays ${cue} once, reading the claim BEFORE the track is retired`, () => {
      const calls: string[] = [];
      const ownFireOf = (id: string) => {
        calls.push(`read:${id}`);
        return id === 's-1' ? weapon : null;
      };
      const { sink, play } = setupEvents({ ownFireOf, onBurst: () => calls.push('retire') });
      sink.handler(eventFrame({ k: 'burst', id: 's-1', x: 300, y: -120 }));
      expect(burstCalls(play)).toEqual([[cue]]);
      expect(calls).toEqual(['read:s-1', 'retire']);
    });

    it(`an own ${weapon} BOOM (a miss) plays no burst sound`, () => {
      const { sink, play } = setupEvents({ ownFireOf: () => weapon });
      sink.handler(eventFrame({ k: 'boom', id: 's-1', x: 300, y: -120 }));
      expect(burstCalls(play)).toEqual([]);
    });
  }

  it('an own gun burst, or an unclaimed (enemy) burst, plays no burst sound', () => {
    const gun = setupEvents({ ownFireOf: () => 'gun' });
    gun.sink.handler(eventFrame({ k: 'burst', id: 'g-1', x: 0, y: 0 }));
    expect(burstCalls(gun.play)).toEqual([]);
    const enemy = setupEvents({ ownFireOf: () => null });
    enemy.sink.handler(eventFrame({ k: 'burst', id: 'e-1', x: 10, y: 10 }));
    expect(burstCalls(enemy.play)).toEqual([]);
  });
});

describe('bindRoom burst events', () => {
  it('spawns the burst effect and terminates the shell render on a burst event', () => {
    const { sink, onBurst, spawnEffect } = setupEvents();
    sink.handler(eventFrame({ k: 'burst', id: 'shell-7', x: 300, y: -120 }));
    expect(onBurst).toHaveBeenCalledTimes(1);
    expect(onBurst).toHaveBeenCalledWith({ k: 'burst', id: 'shell-7', x: 300, y: -120 });
    // An UNCORRELATED burst (not ours) keeps the CONFIG-default ring radius:
    // the wire carries no radius, and an onlooker must not read one off it.
    expect(spawnEffect).toHaveBeenCalledWith('burst', 300, -120, 1, undefined);
  });

  // P1(c): the ring is sized off a CLAIM, never off the near-hull look. The
  // wiring must read the claim BEFORE onBurst consumes it, and must pass what
  // the claim says — not what the shell was dressed as.
  it('sizes the ring off the track’s claim, and reads it BEFORE the track is retired', () => {
    const calls: string[] = [];
    const { sink, spawnEffect } = setupEvents({
      ownFireOf: (id: string) => {
        calls.push(`read:${id}`);
        return 'cannon';
      },
      onBurst: () => calls.push('retire'),
      ownBurstRadius: (own: unknown) => (own === 'cannon' ? 77 : undefined),
    });
    sink.handler(eventFrame({ k: 'burst', id: 'shell-7', x: 300, y: -120 }));
    expect(calls).toEqual(['read:shell-7', 'retire']); // order is load-bearing
    expect(spawnEffect).toHaveBeenCalledWith('burst', 300, -120, 1, 77);
  });

  it('leaves an UNCLAIMED near-hull shell (an enemy’s, or our own 2nd barrel) on the default', () => {
    // ownFireOf answers null for anything that never claimed the latch — even
    // though roomBindings dressed it with the ratified 'gun' look.
    const { sink, spawnEffect } = setupEvents({ ownFireOf: () => null });
    sink.handler(eventFrame({ k: 'burst', id: 'shell-9', x: 0, y: 0 }));
    expect(spawnEffect).toHaveBeenCalledWith('burst', 0, 0, 1, undefined);
  });

  // THE FLASH SHELLS BURST (epic-10 amendment 5(d)): a burst whose shell the
  // client knows as a FLASH SHELLS round (its own claim, or the wire's `f` tag)
  // draws the disc INSTEAD of the ring; an untagged burst it never saw (or could
  // not attribute) stays the ordinary burst.
  it('a known FLASH SHELLS round bursts as the disc, not the ring', () => {
    const spawn = vi.fn();
    const { sink, spawnEffect } = setupEvents({ ownFireOf: () => 'dazzleShells', flashBursts: { spawn } });
    sink.handler(eventFrame({ k: 'burst', id: 'shell-5', x: 40, y: -60 }));
    expect(spawn).toHaveBeenCalledWith(40, -60, undefined); // no stamped `r`: the disc falls back to the base radius
    expect(spawnEffect).not.toHaveBeenCalledWith('burst', expect.anything(), expect.anything(), expect.anything(), expect.anything());
  });

  it('an unknown shell (never seen / unattributed) bursts as the ordinary ring', () => {
    const spawn = vi.fn();
    const { sink, spawnEffect } = setupEvents({ ownFireOf: () => null, flashBursts: { spawn } });
    sink.handler(eventFrame({ k: 'burst', id: 'shell-6', x: 10, y: 20 }));
    expect(spawn).not.toHaveBeenCalled();
    expect(spawnEffect).toHaveBeenCalledWith('burst', 10, 20, 1, undefined);
  });

  it('an ENEMY burst tagged `f` (no own claim) draws the flash disc, never the ring (epic-10 amendment 5)', () => {
    const spawn = vi.fn();
    const { sink, spawnEffect } = setupEvents({ ownFireOf: () => null, flashBursts: { spawn } });
    sink.handler(eventFrame({ k: 'burst', id: 'shell-7', x: -30, y: 90, f: true }));
    expect(spawn).toHaveBeenCalledWith(-30, 90, undefined);
    expect(spawnEffect).not.toHaveBeenCalledWith('burst', expect.anything(), expect.anything(), expect.anything(), expect.anything());
  });

  it('the disc is handed the burst\'s STAMPED radius `r` (Story 10.5, R7 tiers)', () => {
    const spawn = vi.fn();
    const { sink } = setupEvents({ ownFireOf: () => null, flashBursts: { spawn } });
    const r = CONFIG.flashShells.radius + CONFIG.flashShells.radiusStepPerTier;
    sink.handler(eventFrame({ k: 'burst', id: 'shell-10', x: 1, y: 2, f: true, r }));
    expect(spawn).toHaveBeenCalledWith(1, 2, r);
  });

  it('an ENEMY burst without `f` draws the ordinary ring, never the disc', () => {
    const spawn = vi.fn();
    const { sink, spawnEffect } = setupEvents({ ownFireOf: () => null, flashBursts: { spawn } });
    sink.handler(eventFrame({ k: 'burst', id: 'shell-8', x: 5, y: 6 }));
    expect(spawn).not.toHaveBeenCalled();
    expect(spawnEffect).toHaveBeenCalledWith('burst', 5, 6, 1, undefined);
  });

  it('isFlashBurst: the wire tag OR the own FLASH SHELLS claim — either alone suffices', () => {
    expect(isFlashBurst({ f: true }, null)).toBe(true);
    expect(isFlashBurst({}, 'dazzleShells')).toBe(true);
    expect(isFlashBurst({ f: true }, 'gun')).toBe(true);
    for (const own of [null, 'gun', 'starShells', 'foulingShell', 'phosphorShells'] as const) expect(isFlashBurst({}, own)).toBe(false);
  });
});

// --- own shell endings: a hit never draws or sounds as a miss ---------------

describe('bindRoom own boom + Hit Call', () => {
  const framed = (events: unknown[]): unknown => ({ t: 200, tick: 2, ackSeq: 0, spec: true, contacts: [], mines: [], events });
  const cueIds = (play: ReturnType<typeof vi.fn>): unknown[] => play.mock.calls.map(([id]) => id);

  // The firer's own shell hit a hull he cannot name: the boom comes without
  // `hit`, ahead of his `hc` for the same point. That point is a HIT.
  it('a hit-less boom with a same-point hc draws one spark, no splash, sounds no splash, and retires the track', () => {
    const { sink, onBoom, spawnEffect, play } = setupEvents();
    const boom = { k: 'boom', id: 'shell-3', x: 410, y: -95 };
    sink.handler(framed([boom, { k: 'hc', id: 'me', x: 410, y: -95 }]));
    expect(onBoom).toHaveBeenCalledWith(boom);
    expect(spawnEffect.mock.calls.filter(([fx]) => fx === 'spark')).toEqual([['spark', 410, -95]]);
    expect(spawnEffect).not.toHaveBeenCalledWith('splash', expect.anything(), expect.anything());
    expect(cueIds(play)).not.toContain('splash');
    expect(cueIds(play)).toContain('hitCall');
  });

  it('a hit-less boom with no hc at its point is still the miss splash', () => {
    const { sink, onBoom, spawnEffect, play } = setupEvents();
    sink.handler(framed([{ k: 'boom', id: 'shell-4', x: 410, y: -95 }, { k: 'hc', id: 'me', x: 900, y: 900 }]));
    expect(onBoom).toHaveBeenCalledTimes(1);
    expect(spawnEffect).toHaveBeenCalledWith('splash', 410, -95);
    expect(cueIds(play)).toContain('splash');
  });
});

// --- Story 2.8: the homing torpedo's track update -------------------------------

describe('bindRoom splash pegs (Story 11.8) — own shell ends only', () => {
  it('an own sp lays a MISS peg and an own hc a HIT peg at the point, stamped with the frame time', () => {
    const add = vi.fn();
    const { sink } = setupEvents({ pegs: { add } });
    sink.handler(eventFrame({ k: 'sp', id: 'me', x: 12, y: -4 }));
    sink.handler(eventFrame({ k: 'hc', id: 'me', x: 30, y: 9 }));
    expect(add.mock.calls).toEqual([['miss', 12, -4, 200], ['hit', 30, 9, 200]]);
  });

  it('another captain\'s sp or hc (spectator-public rows) lays nothing', () => {
    const add = vi.fn();
    const { sink } = setupEvents({ pegs: { add } });
    sink.handler(eventFrame({ k: 'sp', id: 'them', x: 1, y: 1 }));
    sink.handler(eventFrame({ k: 'hc', id: 'them', x: 1, y: 1 }));
    expect(add).not.toHaveBeenCalled();
  });
});

describe('bindRoom torpU events', () => {
  it('routes a torpU to the projectile track update — and nothing else', () => {
    const { sink, onBallisticUpdate, spawnEffect } = setupEvents();
    const ev = { k: 'torpU', id: 't-3', x: 120, y: -40, vx: 0, vy: 60, t: 200 };
    sink.handler(eventFrame(ev));
    expect(onBallisticUpdate).toHaveBeenCalledTimes(1);
    expect(onBallisticUpdate).toHaveBeenCalledWith(ev);
    // A steer is NOT a launch: no muzzle flash, no splash, no tone — the fish
    // was already revealed and this only keeps the dead reckoning honest.
    expect(spawnEffect).not.toHaveBeenCalled();
  });
});

// --- own sunk resets transient captain state (Story 1.4) --------------------

describe('bindRoom own sunk', () => {
  it('reverts BOTH the engine order and the primed skillshot to the gun for the next life', () => {
    const room = fakeRoom();
    const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
    const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
    const resetThrottle = vi.fn();
    const resetPrime = vi.fn();
    const onSunkObserved = vi.fn();
    const deps = {
      state: {
        net: { you: null, sessionId: 'me', tick: 0, ackSeq: 0 },
        spectating: false, phase: '', respawnEta: null, killerId: null, mode: 'interp',
      },
      clock: { addSample: vi.fn() },
      contacts: { pushFrame: vi.fn() },
      mines: { sync: vi.fn() },
      // The own-private preview seams (aim-preview cycle): the burst ring's
      // effective radius and the own-mine rings. Both fail to `undefined` here,
      // which is exactly the pre-stats behavior (CONFIG default / no rings).
      ownBurstRadius: () => undefined,
      ownMineRings: () => undefined,
    litZones: { sync: vi.fn() },
    burnZones: { sync: vi.fn() },
    foulZones: { sync: vi.fn() },
    drops: { sync: vi.fn() },
    countermeasure: { sync: vi.fn() },
      effects: { spawnEffect: vi.fn() },
      audio: { play: vi.fn(), playCue: vi.fn() },
      names: (id: string) => id,
      colors: () => null,
      resetThrottle,
      respawnArmed: () => true, // the ready-room shape: the server DID arm a respawn
      resetPrime,
      onSunkObserved,
    } as unknown as RoomBindingDeps;
    bindRoom(conn, deps);
    // Own-ship sunk event (id === sessionId) drives the own-death branch.
    sink.handler({ t: 200, tick: 2, ackSeq: 0, contacts: [], mines: [], events: [{ k: 'sunk', id: 'me', by: null }] });
    expect(resetThrottle).toHaveBeenCalledTimes(1);
    expect(resetPrime).toHaveBeenCalledTimes(1); // the primed skillshot never survives death
    // Story 2.3: the SAME observed sinking feeds the personal-score accumulator
    // and (for our own hull, in a live match) opens the elimination modal.
    expect(onSunkObserved).toHaveBeenCalledWith('me', null);
  });

  // Story 5.2 (amendments 10/16): the `sunk` event still fires at SINK-ENTRY,
  // unmoved — but the hull is not gone yet. Clearing the engine order here
  // would stop the ship the five-second window exists to keep sailing (rudder
  // authority scales with speed, so it takes the helm with it), and reverting
  // the prime would steal the torpedo a captain went down intending to fire.
  // Both move to FOUNDER (main.ts's tickSinkingWindow). Everything else on the
  // path — the score credit, the feed line, the killer, the respawn ETA — is
  // deliberately unchanged: the kill is real the moment it lands.
  it('HOLDS both resets while the hull is inside its sinking window', () => {
    const room = fakeRoom();
    const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
    const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
    const resetThrottle = vi.fn();
    const resetPrime = vi.fn();
    const onSunkObserved = vi.fn();
    const state = {
      net: { you: null, sessionId: 'me', tick: 0, ackSeq: 0 },
      spectating: false, phase: '', respawnEta: null, killerId: null, mode: 'interp',
    };
    const deps = {
      state,
      clock: { addSample: vi.fn() },
      contacts: { pushFrame: vi.fn() },
      mines: { sync: vi.fn() },
      ownBurstRadius: () => undefined,
      ownMineRings: () => undefined,
      litZones: { sync: vi.fn() },
      burnZones: { sync: vi.fn() },
      foulZones: { sync: vi.fn() },
      drops: { sync: vi.fn() },
      countermeasure: { sync: vi.fn() },
      effects: { spawnEffect: vi.fn() },
      audio: { play: vi.fn(), playCue: vi.fn() },
      names: (id: string) => id,
      colors: () => null,
      onOwnStats: vi.fn(),
      ownBuffer: { push: vi.fn() },
      radar: { onSweepSample: vi.fn() },
      resetThrottle,
      respawnArmed: () => true, // the ready-room shape: the server DID arm a respawn
      resetPrime,
      onSunkObserved,
    } as unknown as RoomBindingDeps;
    bindRoom(conn, deps);
    // The frame that carries the `sunk` also carries the own ship with the
    // self-private founder deadline — handleFrame adopts `you` before it routes
    // events, so the window is read off the very frame that opened it.
    const you = {
      id: 'me', x: 0, y: 0, heading: 0, speed: 0, hp: 0, alive: false, ammo: [], sweep: 0,
      cls: DEFAULT_CLASS_ID, pts: 0, offer: [], boostUntil: 0, cards: [], lvl: 0, xp: 0,
      repairHp: 0, sinkingUntil: 5200,
    };
    sink.handler({ t: 200, tick: 2, ackSeq: 0, you, contacts: [], mines: [], events: [{ k: 'sunk', id: 'me', by: 'rival' }] });
    expect(resetThrottle).not.toHaveBeenCalled();
    expect(resetPrime).not.toHaveBeenCalled();
    // ...while the bookkeeping the amendment pins to sink-entry all still lands.
    expect(onSunkObserved).toHaveBeenCalledWith('me', 'rival');
    expect(state.killerId).toBe('rival');
    expect(state.respawnEta).not.toBeNull();
  });
});

// --- THE RESPAWN DEADLINE IS THE SERVER'S TO ARM (Story 5.2 review fix) ------
//
// `respawnEta` used to be set on EVERY own sinking, on the reasoning that "in
// active this ETA is never used — the same frame carries spec:true". The
// sinking window broke that: `spec` now arrives five seconds later, and for the
// ~½ RTT between founder and its arrival `renderAlive` is still the render path
// with `conning(status)` freshly false, so hud.ts drew `SUNK — RESPAWNING IN 0s`
// (0s because respawnDelay 3000 < the 5000 window) over the middle of a LIVE
// match, where no respawn was ever armed.

describe('bindRoom own sunk — the respawn ETA', () => {
  function setupEta(armed: boolean) {
    const room = fakeRoom();
    const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
    const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
    const state = {
      net: { you: null, sessionId: 'me', tick: 0, ackSeq: 0 },
      spectating: false, phase: '', respawnEta: null, killerId: null, mode: 'interp',
    };
    const spawnEffect = vi.fn();
    const deps = {
      state,
      clock: { addSample: vi.fn() },
      contacts: { pushFrame: vi.fn(), get: () => null },
      contactViews: { markSunk: vi.fn(), sinkFlash: vi.fn(), setSink: vi.fn() },
      mines: { sync: vi.fn() },
      ownBurstRadius: () => undefined,
      ownMineRings: () => undefined,
      litZones: { sync: vi.fn() },
      burnZones: { sync: vi.fn() },
      foulZones: { sync: vi.fn() },
      drops: { sync: vi.fn() },
      countermeasure: { sync: vi.fn() },
      effects: { spawnEffect },
      audio: { play: vi.fn(), playCue: vi.fn() },
      names: (id: string) => id,
      colors: () => null,
      onOwnStats: vi.fn(),
      ownBuffer: { push: vi.fn() },
      radar: { onSweepSample: vi.fn() },
      predictor: { onServerState: vi.fn() },
      resetThrottle: vi.fn(),
      resetPrime: vi.fn(),
      respawnArmed: () => armed,
      onSpectate: vi.fn(),
      onSunkObserved: vi.fn(),
    } as unknown as RoomBindingDeps;
    bindRoom(conn, deps);
    document.getElementById('kill-feed')?.remove();
    return { sink, state, spawnEffect };
  }

  /** An own-ship frame carrying the third state (dead on the wire, still sailing). */
  const sinkingFrame = (t: number, x: number, y: number, events: unknown[] = []): unknown => ({
    t, tick: 1, ackSeq: 0, contacts: [], mines: [], events,
    you: {
      id: 'me', x, y, heading: 0, speed: 10, hp: 0, alive: false, ammo: [], sweep: 0,
      cls: DEFAULT_CLASS_ID, pts: 0, offer: [], cards: [], boostUntil: 0, lvl: 0, xp: 0,
      repairHp: 0, sinkingUntil: 1000 + CONFIG.ship.sinkingWindowMs,
    },
  });

  it('a server-armed respawn sets the ETA to the sink time + respawnDelay', () => {
    const { sink, state } = setupEta(true);
    sink.handler(sinkingFrame(1000, 0, 0, [{ k: 'sunk', id: 'me', by: 'rival' }]));
    expect(state.respawnEta).toBe(1000 + CONFIG.ship.respawnDelay);
  });

  it('an ACTIVE match arms NONE — no client-side promise the server never made', () => {
    const { sink, state } = setupEta(false);
    sink.handler(sinkingFrame(1000, 0, 0, [{ k: 'sunk', id: 'me', by: 'rival' }]));
    expect(state.respawnEta).toBeNull(); // ...so the placard has nothing to count down
  });

  // --- OWN AND ENEMY WRECKS LAND ON THE SAME BEAT ---------------------------

  it('OUR OWN sink plume lands at the KILLING BLOW, where we were holed', () => {
    const { sink, state, spawnEffect } = setupEta(false);
    sink.handler(sinkingFrame(1000, 12, -8, [{ k: 'sunk', id: 'me', by: 'rival', seen: true }]));
    // Amendment 32: our own hull blows up where it took the fatal hit, on the
    // tick it took it — the same beat our death groan already sounded on.
    expect(spawnEffect).toHaveBeenCalledWith('sink', 12, -8);
    expect(spawnEffect).toHaveBeenCalledTimes(1);
    // Five seconds of sinking, sailed: the hull ends up well away from where it
    // was holed, and NOTHING further detonates out there. The founder frame is
    // the spec frame the server sends when the window closes.
    sink.handler(sinkingFrame(1000 + CONFIG.ship.sinkingWindowMs - 50, 220, -40));
    sink.handler({
      t: 1000 + CONFIG.ship.sinkingWindowMs, tick: 2, ackSeq: 0, spec: true,
      contacts: [], mines: [], events: [],
    });
    expect(spawnEffect).toHaveBeenCalledTimes(1); // no second explosion at founder
    expect(state.spectating).toBe(true);
  });
});

// --- own spawn resets the LOCAL foghorn cooldown gate (review fix) ----------
//
// The server clears `nextHonkAt` on respawn AND redeploy (world.ts:2620,
// :879-886), but the client's mirror (`Game.nextHonkAt`) only ever advances —
// nothing reset it. Concrete failure this closes: honk, die immediately,
// respawn inside the 1.5s cooldown window. The server would accept the press
// (its own gate reset at spawn too), but the client's stale gate silently ate
// it — and since a denied honk is now silent by design (Eric ruling
// 2026-08-05, main.ts handleFoghornPress), the player got NOTHING with no
// explanation at all.
//
// Deliberately NOT wired through reconnect (unlike resetPrime): a reconnect
// resumes an IN-PROGRESS life, and a mid-life cooldown the server still
// enforces must keep holding.

describe('bindRoom own spawn resets the honk cooldown', () => {
  function setupSpawn() {
    const room = fakeRoom();
    const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
    const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
    const resetThrottle = vi.fn();
    const resetHonkCooldown = vi.fn();
    const onOwnSpawn = vi.fn();
    const forceSnap = vi.fn();
    const ownBufferClear = vi.fn();
    const deps = {
      state: { net: { you: null, sessionId: 'me', tick: 0, ackSeq: 0 }, spectating: false, phase: '', respawnEta: null, mode: 'interp' },
      clock: { addSample: vi.fn() },
      contacts: { pushFrame: vi.fn(), clear: vi.fn() },
      contactViews: { markSpawn: vi.fn(), sinkFlash: vi.fn(), setSink: vi.fn() },
      ownBuffer: { clear: ownBufferClear },
      predictor: { forceSnap },
      mines: { sync: vi.fn() },
      ownBurstRadius: () => undefined,
      ownMineRings: () => undefined,
      litZones: { sync: vi.fn() },
      burnZones: { sync: vi.fn() },
      foulZones: { sync: vi.fn() },
      drops: { sync: vi.fn() },
      countermeasure: { sync: vi.fn() },
      resetThrottle,
      respawnArmed: () => true, // the ready-room shape: the server DID arm a respawn
      resetHonkCooldown,
      onOwnSpawn,
      colors: () => null,
    } as unknown as RoomBindingDeps;
    bindRoom(conn, deps);
    return { sink, resetThrottle, resetHonkCooldown, onOwnSpawn, forceSnap, ownBufferClear };
  }

  const spawnFrame = (e: unknown): unknown => ({ t: 300, tick: 3, ackSeq: 0, contacts: [], mines: [], events: [e] });

  it('resets nextHonkAt on the OWN spawn, alongside the existing resetThrottle/forceSnap trio', () => {
    const { sink, resetThrottle, resetHonkCooldown, onOwnSpawn, forceSnap, ownBufferClear } = setupSpawn();
    sink.handler(spawnFrame({ k: 'spawn', id: 'me', x: 10, y: 20 }));
    expect(resetHonkCooldown).toHaveBeenCalledTimes(1);
    // Mirrors the existing own-spawn side effects it hangs alongside — proves
    // this is the same branch, not a new one.
    expect(resetThrottle).toHaveBeenCalledTimes(1);
    expect(forceSnap).toHaveBeenCalledTimes(1);
    expect(ownBufferClear).toHaveBeenCalledTimes(1);
    expect(onOwnSpawn).toHaveBeenCalledWith(10, 20);
  });

  it('does NOT reset on a CONTACT spawn (someone else respawning)', () => {
    const { sink, resetHonkCooldown, onOwnSpawn } = setupSpawn();
    sink.handler(spawnFrame({ k: 'spawn', id: 'someone-else', x: 10, y: 20 }));
    expect(resetHonkCooldown).not.toHaveBeenCalled();
    expect(onOwnSpawn).not.toHaveBeenCalled();
  });
});

// --- the public register (PV 23): `seen` gates the spatial half --------------

describe('bindRoom sunk — seen gates the sink plume and the contact teardown', () => {
  function setupSunk(
    names: (id: string) => string | null = (id) => id.toUpperCase(),
    // The last-known contact snapshot. Null models a wreck whose contact has
    // already aged out of the store — the Story 4.7 "witnessed but unplaceable"
    // case, which still SOUNDS (unpanned, at the floor).
    contactPos: { x: number; y: number } | null = { x: 40, y: 50 },
  ) {
    // MUTABLE, so the suite can sail the hull on between sink-entry and founder
    // and prove the plume does NOT follow it — since amendment 32 the mark is
    // struck where the hull was holed and stays there.
    let pos = contactPos;
    const room = fakeRoom();
    const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
    const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
    const spawnEffect = vi.fn();
    const markSunk = vi.fn();
    // THE SINKING BEAT'S two new spatial seams (Story 5.2 fix): the
    // sink-entry kill flash and the per-frame settle push. Both ride the SAME
    // `seen`-gated queue entry the plume does, which is what the suite proves.
    const sinkFlash = vi.fn();
    const setSink = vi.fn();
    const play = vi.fn();
    const onSunkObserved = vi.fn();
    const deps = {
      state: {
        net: { you: null, sessionId: 'me', tick: 0, ackSeq: 0 },
        spectating: true, phase: '', respawnEta: null, killerId: null, mode: 'interp',
      },
      clock: { addSample: vi.fn() },
      contacts: {
        pushFrame: vi.fn(),
        // The stale last-known snapshot resolves a position by default — the
        // point of the suite is that `seen` (not availability) gates its use.
        get: () => (pos ? { newest: pos } : null),
      },
      contactViews: { markSunk, sinkFlash, setSink, flash: vi.fn(), markSpawn: vi.fn() },
      mines: { sync: vi.fn() },
      ownBurstRadius: () => undefined,
      ownMineRings: () => undefined,
      litZones: { sync: vi.fn() },
      burnZones: { sync: vi.fn() },
      foulZones: { sync: vi.fn() },
      drops: { sync: vi.fn() },
      countermeasure: { sync: vi.fn() },
      effects: { spawnEffect },
      audio: { play, playCue: play }, // one recorder for both paths (Story 10.13: tones + layered cues)
      // Story 4.7: this harness spectates (`you` is null), so the witnessed
      // sinking's cue is placed relative to the camera centre.
      cameraCenter: () => ({ x: 0, y: 0 }),
      names,
      colors: () => null,
      resetThrottle: vi.fn(),
      respawnArmed: () => true,
      resetPrime: vi.fn(),
      onSunkObserved,
    } as unknown as RoomBindingDeps;
    bindRoom(conn, deps);
    document.getElementById('kill-feed')?.remove();
    return {
      sink,
      spawnEffect,
      markSunk,
      sinkFlash,
      setSink,
      play,
      onSunkObserved,
      deps,
      /** Sail the still-fighting hull on (or age its contact out with null). */
      moveContact: (p: { x: number; y: number } | null) => void (pos = p),
    };
  }

  const SUNK_T = 500;
  const sunkFrame = (event: unknown): unknown =>
    ({ t: SUNK_T, tick: 5, ackSeq: 0, spec: true, contacts: [], mines: [], events: [event] });

  /** An empty frame at server time `t` — the client's only exact reading of the
   *  server clock, and therefore what drives the deferred founder flush. */
  const tickFrame = (t: number): unknown =>
    ({ t, tick: 6, ackSeq: 0, spec: true, contacts: [], mines: [], events: [] });

  const feedLines = (): string[] => {
    const feed = document.getElementById('kill-feed');
    return [...(feed?.children ?? [])].map((el) => el.textContent ?? '');
  };

  it('an UNSEEN sunk prints the feed line but spawns NO sink effect and calls NO markSunk', () => {
    const { sink, spawnEffect, markSunk, onSunkObserved } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer' }));
    expect(feedLines()).toEqual([lineText(killLine(V, K))]); // identity is public...
    expect(spawnEffect).not.toHaveBeenCalled(); // ...but a stale position never draws a plume
    expect(markSunk).not.toHaveBeenCalled();
    expect(onSunkObserved).toHaveBeenCalledWith('victim', 'killer'); // score rides regardless
  });

  // --- THE PLUME MARKS THE KILLING BLOW (amendment 32, 2026-08-14) ----------
  //
  // The `sunk` event fires at SINK-ENTRY (amendment 11) on a hull that keeps
  // steering and shooting for five more seconds (amendment 10). Amendment 18
  // moved the WHOLE spatial presentation to founder for that reason, and Eric
  // took the plume back out of it: *"There is a red explosion when the ship
  // sinks all the way. Makes no sense?... Slowly fading to black is indication
  // enough that it has sunk."* So the split is now WITHIN the spatial half —
  // the crimson mark strikes where the hit landed, the persistent wreck LOOK
  // still waits for the hull to actually go down.

  it('a SEEN sunk prints the line AND blows up NOW — but wears no wreck yet', () => {
    const { sink, spawnEffect, markSunk } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    expect(feedLines()).toEqual([lineText(killLine(V, K))]); // identity, immediately
    expect(spawnEffect).toHaveBeenCalledWith('sink', 40, 50); // ...and the mark, immediately
    expect(markSunk).not.toHaveBeenCalled(); // the hull is still fighting — no wreck look
  });

  it('...and the wreck look holds off for the WHOLE window, to the last tick', () => {
    const { sink, markSunk } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs - 1));
    expect(markSunk).not.toHaveBeenCalled();
  });

  it('...then latches the tint at founder, with NO second explosion out there', () => {
    const { sink, spawnEffect, markSunk, moveContact } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    // The doomed hull sails on through its window — up to ~110u from where it
    // was holed. The mark does not travel with it, and founder adds nothing to
    // the water: the settle arriving at the wreck look is the whole beat.
    moveContact({ x: 140, y: -60 });
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs));
    expect(spawnEffect).toHaveBeenCalledTimes(1);
    expect(spawnEffect).toHaveBeenCalledWith('sink', 40, 50); // NOT (140,-60)
    expect(markSunk).toHaveBeenCalledWith('victim');
  });

  it('...exactly ONCE each, however many frames follow', () => {
    const { sink, spawnEffect, markSunk } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs));
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs + 50));
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs + 5000));
    expect(spawnEffect).toHaveBeenCalledTimes(1);
    expect(markSunk).toHaveBeenCalledTimes(1);
  });

  it('a replayed `sunk` for the same hull still yields ONE wreck', () => {
    // The dedup guard runs BEFORE the spawn, which is the whole reason the
    // plume lives in openWreckWindow rather than beside the cue: a replayed
    // event must not detonate twice over a hull already going down.
    const { sink, spawnEffect } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs));
    expect(spawnEffect).toHaveBeenCalledTimes(1);
  });

  it('an UNSEEN sunk never queues a wreck — founder comes and goes in silence', () => {
    // The `seen` gate is unchanged, only moved: a fog kill must still never draw
    // a plume at a stale position, at sink-entry OR five seconds later.
    const { sink, spawnEffect, markSunk } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer' }));
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs));
    expect(spawnEffect).not.toHaveBeenCalled();
    expect(markSunk).not.toHaveBeenCalled();
  });

  // --- THE SINKING BEAT IS NO LONGER SILENT (Story 5.2 fix, 2026-08-13) -----
  //
  // Amendment 18 was right to move the WRECK LOOK to founder and wrong to leave
  // the five seconds in between empty: sinking a hull looked like nothing
  // happening followed by a delayed-death bug. The kill flash opens the beat at
  // sink-entry — alongside the plume, since amendment 32 — and the settle walks
  // the hull to the wreck across the window. All three ride the SAME
  // `seen`-gated queue entry, so the fog kill's silence is untouched.

  it('a SEEN sunk flashes the killed hull ONCE, on the sink-entry tick', () => {
    const { sink, sinkFlash } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    expect(sinkFlash).toHaveBeenCalledWith('victim');
    expect(sinkFlash).toHaveBeenCalledTimes(1);
  });

  it('a replayed `sunk` never fires a SECOND confirmation bloom', () => {
    const { sink, sinkFlash } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    expect(sinkFlash).toHaveBeenCalledTimes(1);
  });

  it('...then settles the hull continuously, arriving at 1 exactly at founder', () => {
    const { sink, setSink, markSunk } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    const at = (t: number): number => {
      setSink.mockClear();
      sink.handler(tickFrame(SUNK_T + t));
      expect(setSink).toHaveBeenCalledWith('victim', expect.any(Number));
      return setSink.mock.calls[0][1] as number;
    };
    const quarter = at(CONFIG.ship.sinkingWindowMs / 4);
    const half = at(CONFIG.ship.sinkingWindowMs / 2);
    const last = at(CONFIG.ship.sinkingWindowMs - 50);
    expect(quarter).toBeCloseTo(0.25, 9);
    expect(half).toBeCloseTo(0.5, 9);
    expect(last).toBeGreaterThan(half); // monotone, and never the wreck early
    expect(last).toBeLessThan(1);
    // The founder tick hands over to the wreck look and the hull leaves the
    // queue, so the settle stops pushing — the two can never fight.
    setSink.mockClear();
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs));
    expect(markSunk).toHaveBeenCalledWith('victim');
    expect(setSink).not.toHaveBeenCalled();
  });

  it('an UNSEEN sinking draws NOTHING anywhere — no flash, no settle, no plume', () => {
    // The Public Register's line, whole: identity is public, LOCATION is not.
    // One `seen` gate covers all three spatial channels (openWreckWindow).
    const { sink, sinkFlash, setSink, spawnEffect, markSunk } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer' }));
    for (const t of [1_000, 2_500, CONFIG.ship.sinkingWindowMs, CONFIG.ship.sinkingWindowMs + 50]) {
      sink.handler(tickFrame(SUNK_T + t));
    }
    expect(sinkFlash).not.toHaveBeenCalled();
    expect(setSink).not.toHaveBeenCalled();
    expect(spawnEffect).not.toHaveBeenCalled();
    expect(markSunk).not.toHaveBeenCalled();
  });

  it('a hull unplaceable at the killing blow draws no plume — but still tears down', () => {
    // Today's staleness rule, followed rather than replaced: an unresolvable
    // position simply draws nothing (sunkPosition returns null). No position is
    // invented, the settle still runs, and the teardown does not depend on
    // having one. Rarer since amendment 32 — a hull is nearly always placeable
    // on the tick it is holed — but the guard is the same guard.
    const { sink, spawnEffect, markSunk, setSink, moveContact } = setupSunk();
    moveContact(null);
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    expect(spawnEffect).not.toHaveBeenCalled();
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs / 2));
    expect(setSink).toHaveBeenCalled(); // still enrolled in the beat
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs));
    expect(markSunk).toHaveBeenCalledWith('victim');
  });

  it('OUR OWN sinking never calls markSunk on ourselves', () => {
    // The own plume comes off `net.you` (asserted in the own-ship suite above),
    // which this spectating harness never receives — so the plume is simply
    // skipped here, exactly as an unplaceable contact is. What this pins is the
    // teardown: we are not one of our own contacts, at any beat.
    const { sink, spawnEffect, markSunk } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'me', by: 'killer', seen: true }));
    expect(spawnEffect).not.toHaveBeenCalled();
    sink.handler(tickFrame(SUNK_T + CONFIG.ship.sinkingWindowMs));
    expect(markSunk).not.toHaveBeenCalled();
  });

  it('an OWN fog kill still plays the kill tone and reaches onSunkObserved', () => {
    const { sink, spawnEffect, markSunk, play, onSunkObserved } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'me' })); // no seen — fog kill
    // Story 10.13: the far boom, UNPLACED at a far distance — an unseen kill
    // must not say where it happened (the `seen` rule).
    expect(play).toHaveBeenCalledWith('killSound', { pan: 0, distance01: CLIENT_CONFIG.audio.killUnplacedDistance01 });
    expect(onSunkObserved).toHaveBeenCalledWith('victim', 'me'); // "SHIPS YOU SANK" credit
    expect(spawnEffect).not.toHaveBeenCalled(); // still no spatial render
    expect(markSunk).not.toHaveBeenCalled();
  });

  // --- THE KILL LEADER'S MARK (Story 4.6, 2026-08-10 rework) -----------------
  // `bty` is the server's PRE-SINK truth — WHICH participant held the throne
  // when the hull went down ('v' victim, 'k' killer). handleSunk takes it
  // verbatim: comparing against the client's own `bountyId` would race the
  // schema patch riding the same frame. The skull rides the leader's NAME
  // (the retired CLAIMED/LIFTED trailing connectives are gone).

  it("a victim-leads sinking ('v') marks the victim's name in the shipped line", () => {
    const { sink } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', bty: 'v' }));
    expect(feedLines()).toEqual([lineText(bountyKillLine(V, K, 'v'))]);
  });

  it("a killer-leads sinking ('k') marks the killer's name instead", () => {
    const { sink } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', bty: 'k' }));
    expect(feedLines()).toEqual([lineText(bountyKillLine(V, K, 'k'))]);
  });

  it("a storm sink of the leader ('v', no killer) marks the LOST line", () => {
    const { sink } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: null, bty: 'v' }));
    expect(feedLines()).toEqual([lineText(bountyKillLine(V, null, 'v'))]);
  });

  it("a SELF-sink of the holder (by === id) is the VICTIM case — one mark, on the victim", () => {
    // The server resolves by === id as 'v' (one throne, one mark); the line
    // simply wears the skull on the victim's name in both positions' text.
    const { sink } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'victim', bty: 'v' }));
    expect(feedLines()).toEqual([lineText(bountyKillLine(V, V, 'v'))]);
  });

  it('an ORDINARY sinking is byte-identical to before — no mark without the channel', () => {
    const { sink } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer' }));
    expect(feedLines()).toEqual([lineText(killLine(V, K))]);
    expect(feedLines().join('')).not.toContain(KILL_LEADER_MARK);
  });

  it('the mark changes ONLY the copy — it drives no effect, no teardown, no extra tone', () => {
    const { sink, spawnEffect, markSunk, play } = setupSunk();
    // Unwitnessed, as a fog kill of the leader by a third party would be.
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', bty: 'v' }));
    expect(spawnEffect).not.toHaveBeenCalled(); // the throne discloses no position
    expect(markSunk).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled(); // not our kill, not our hull
  });

  it('a roster miss renders the neutral UNKNOWN VESSEL label — NEVER the raw session id', () => {
    // Both vessels have already LEFT the room: the roster resolves no callsign
    // for either. Under the GLOBAL feed (PV 23) this line reaches EVERY client,
    // so a raw-session-id fallback here would print transport plumbing into
    // every feed in the match.
    const { sink } = setupSunk(() => null);
    sink.handler(sunkFrame({ k: 'sunk', id: 'sess_victim1', by: 'sess_killer2' }));
    expect(feedLines()).toEqual([
      lineText(killLine({ name: UNKNOWN_VESSEL, id: 'sess_victim1' }, { name: UNKNOWN_VESSEL, id: 'sess_killer2' })),
    ]);
    expect(feedLines().join('')).not.toContain('sess_'); // the raw id appears nowhere
    // The roster-miss name segments stay UNCOLORED (colors() misses the same
    // entry and returns null): no span carries an inline personal-hue color.
    const spans = [...(document.getElementById('kill-feed')?.querySelectorAll('span') ?? [])];
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) expect((span as HTMLElement).style.color).toBe('');
  });

  it('a row whose ids resolve nowhere names both UNKNOWN VESSEL (never a raw id)', () => {
    const { sink, onSunkObserved } = setupSunk(() => null);
    sink.handler(sunkFrame({ k: 'sunk', id: 'sess_v', by: 'sess_k' }));
    expect(feedLines()).toEqual([
      lineText(killLine({ name: UNKNOWN_VESSEL, id: 'sess_v' }, { name: UNKNOWN_VESSEL, id: 'sess_k' })),
    ]);
    expect(onSunkObserved).toHaveBeenCalledWith('sess_v', 'sess_k');
  });

  // --- THE SOUND MAP's sinking cue (Story 4.7) -------------------------------
  //
  // ONE CUE PER SINKING, chosen by a strict, mutually exclusive priority: your
  // own death (`sink`), your credited kill (`kill`), else a WITNESSED sinking
  // (`sunkWitness`). The last clause is gated on exactly the stamp the sink
  // plume is gated on, and for the same reason: `sunk` carries no position, so
  // the only position available is a stale contact — a fog kill that made a
  // noise would confirm "that death happened near where I last saw them", which
  // is the one thing `seen` exists to protect (amendments 29-34).

  const toneIds = (play: ReturnType<typeof vi.fn>): string[] => play.mock.calls.map(([id]) => id as string);

  it('a WITNESSED third-party sinking groans once, placed at the wreck', () => {
    const { sink, play } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    expect(toneIds(play)).toEqual(['sinkWitness']);
    // Placed: this harness spectates from the camera centre (0,0) and the
    // wreck's last-known contact is at (40,50), so the cue leans right and is
    // near (a sinking almost on top of us). Story 10.13: a layered cue carries
    // its distance as a fraction of the reach (the recipe shapes the level).
    const opts = play.mock.calls[0][1] as { pan: number; distance01: number };
    expect(opts.pan).toBeGreaterThan(0);
    expect(opts.distance01).toBeCloseTo(Math.hypot(40, 50) / CONFIG.vision.radar, 10);
  });

  it('THE DISCLOSURE RULE: an UNSEEN third-party sinking is COMPLETELY SILENT', () => {
    const { sink, play } = setupSunk();
    // The Public Register's fog kill: the feed line is the ratified public fact,
    // and it prints (asserted in the plume suite above). Nothing sounds — the
    // cue would carry the PLACE, which is not ours to have.
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer' }));
    expect(toneIds(play)).toEqual([]);
  });

  it('P10: YOUR OWN DEATH starts the klaxon from the event itself (silent tab / spec-with-the-kill safe)', () => {
    const { sink, deps } = setupSunk();
    const ownSinkAlarm = vi.fn();
    (deps as unknown as { ownSinkAlarm: () => void }).ownSinkAlarm = ownSinkAlarm;
    sink.handler(sunkFrame({ k: 'sunk', id: 'me', by: 'killer', seen: true }));
    expect(ownSinkAlarm).toHaveBeenCalledTimes(1);
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    expect(ownSinkAlarm).toHaveBeenCalledTimes(1); // only our own hull
  });

  it('YOUR OWN DEATH makes no one-shot here — the klaxon repeats through the sinking window instead (Story 10.13)', () => {
    // The sinking alarm is driven per frame off `you.sinkingUntil`
    // (audio/engineMix.ts → audio/klaxon.ts); never the witness groan either.
    const { sink, play } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'me', by: 'killer', seen: true }));
    expect(toneIds(play)).toEqual([]);
  });

  it('YOUR CREDITED KILL, watched going down: the far boom PLACED at the wreck, and the groan too (Story 10.13, Eric: keep both)', () => {
    const { sink, play } = setupSunk();
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'me', seen: true }));
    expect(toneIds(play)).toEqual(['killSound', 'sinkWitness']);
    const kill = play.mock.calls[0][1] as { pan: number; distance01: number };
    expect(kill.pan).toBeGreaterThan(0); // the wreck's last-known contact is to starboard
    expect(kill.distance01).toBeLessThan(CLIENT_CONFIG.audio.killUnplacedDistance01);
  });

  // --- A SINKING IS TERMINAL, NOT A SALVO (review gate) ---------------------
  //
  // The 300ms floor answers "how often may ONE SOURCE make a noise". Two hulls
  // going down are two sources — and a hull sinks exactly once. In a ring-closure
  // scrum the feed prints both lines; both must be heard.
  const sunkAt = (t: number, event: unknown): unknown =>
    ({ t, tick: 5, ackSeq: 0, spec: true, contacts: [], mines: [], events: [event] });

  it('TWO hulls sinking 200ms apart both groan — a sinking is not rate-limited', () => {
    const { sink, play } = setupSunk();
    sink.handler(sunkAt(1000, { k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    sink.handler(sunkAt(1200, { k: 'sunk', id: 'other', by: 'killer', seen: true }));
    expect(toneIds(play)).toEqual(['sinkWitness', 'sinkWitness']);
  });

  it('a witnessed wreck we can no longer PLACE still sounds — unpanned, at the floor', () => {
    // We saw it go down, so the FACT is legitimately ours; only the bearing is
    // unavailable (the contact aged out of the store). Dropping the cue would
    // withhold something already disclosed.
    const { sink, play } = setupSunk(undefined, null);
    sink.handler(sunkFrame({ k: 'sunk', id: 'victim', by: 'killer', seen: true }));
    expect(play).toHaveBeenCalledWith('sinkWitness', { pan: 0, gain: CLIENT_CONFIG.audio.worldFloorGain });
  });
});

describe('bindRoom denial channel (Story 1.10)', () => {
  it('routes each self-private denied entry to deps.onDenied, in wire order', () => {
    const { sink, onDenied } = setup();
    const f = ownFrame(0, 0) as Record<string, unknown>;
    f.denied = [
      { slot: 1, reason: 'out-of-arc', seq: 4 },
      { slot: 2, reason: 'no-ammo', seq: 7 },
    ];
    sink.handler(f);
    expect(onDenied).toHaveBeenCalledTimes(2);
    expect(onDenied).toHaveBeenNthCalledWith(1, { slot: 1, reason: 'out-of-arc', seq: 4 });
    expect(onDenied).toHaveBeenNthCalledWith(2, { slot: 2, reason: 'no-ammo', seq: 7 });
  });

  it('a frame WITHOUT the denied key routes nothing (omitted = none)', () => {
    const { sink, onDenied } = setup();
    sink.handler(ownFrame(0, 0));
    expect(onDenied).not.toHaveBeenCalled();
  });
});

// --- self-private reward toasts (Story 2.7, amendment 37) --------------------
//
// The `pt` level-up toast is SUPPRESSED entirely while the local captain is
// dead/spectating: a posthumous kill still banks the level server-side (ratified
// 2.6), but "LEVEL UP — TAB TO REFIT" is a lie to a corpse — there is no refit
// surface while spectating. The `bn` boon-fit toast is deliberately NOT gated:
// spending while dead is legal, and the confirmation is exactly what is wanted.

/** A reward-event frame. `you` present+alive = a live captain; omitting `you`
 *  (with spec:true) is EXACTLY the shape a spectator frame arrives in.
 *  `boons` is the list the frame ALREADY carries when its `bn` event fans out
 *  (handleFrame applies `you` before the events), which is what lets the fitted
 *  toast name the ladder rung the card showed. */
function rewardFrame(event: unknown, own: { alive: boolean; cards?: string[] } | null): unknown {
  const base = { t: 300, tick: 3, ackSeq: 0, contacts: [], mines: [], events: [event] };
  if (!own) return { ...base, spec: true };
  return {
    ...base,
    you: { x: 0, y: 0, heading: 0, speed: 0, cls: DEFAULT_CLASS_ID, cards: own.cards ?? [], alive: own.alive, sweep: 0 },
  };
}

function setupToasts(spectating = false, held = false) {
  const room = fakeRoom();
  const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
  const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
  const play = vi.fn();
  const onSpendAck = vi.fn();
  const onBoonFitted = vi.fn();
  const deps = {
    state: {
      net: { you: null, sessionId: 'me', tick: 0, ackSeq: 0 },
      spectating, phase: '', respawnEta: null, mode: 'interp',
    },
    clock: { addSample: vi.fn() },
    contacts: { pushFrame: vi.fn() },
    mines: { sync: vi.fn() },
    // The own-private preview seams (aim-preview cycle): the burst ring's
    // effective radius and the own-mine rings. Both fail to `undefined` here,
    // which is exactly the pre-stats behavior (CONFIG default / no rings).
    ownBurstRadius: () => undefined,
    ownMineRings: () => undefined,
    litZones: { sync: vi.fn() },
    burnZones: { sync: vi.fn() },
    foulZones: { sync: vi.fn() },
    drops: { sync: vi.fn() },
    countermeasure: { sync: vi.fn() },
    ownBuffer: { push: vi.fn(), clear: vi.fn() },
    predictor: { onServerState: vi.fn(), forceSnap: vi.fn() },
    radar: { onSweepSample: vi.fn(), onBlip: vi.fn() },
    effects: { spawnEffect: vi.fn() },
    audio: { play, playCue: play }, // one recorder for both paths (Story 10.13: tones + layered cues)
    names: (id: string) => id,
    colors: () => null,
    onOwnStats: vi.fn(),
    onOwnSpawn: vi.fn(),
    onSpectate: vi.fn(),
    onSunkObserved: vi.fn(),
    onSpendAck,
    onBoonFitted,
    // Story 8.10 (amendment 61): the start-line read the `pt` handler consults.
    // Default false = live water, which is the pre-8.10 behaviour every other
    // pin in this file is taken against.
    heldAtStartLine: () => held,
  } as unknown as RoomBindingDeps;
  bindRoom(conn, deps);
  return { sink, play, onSpendAck, onBoonFitted };
}

function toastLines(): string[] {
  const stack = document.getElementById('upgrade-toast');
  return [...(stack?.children ?? [])].map((el) => el.textContent ?? '');
}

describe('frameIsDeadOrSpectating — the amendment 37 gate', () => {
  it('is true for a spectator frame (no `you`) and for a dead-but-present `you`', () => {
    expect(frameIsDeadOrSpectating(rewardFrame(null, null) as never)).toBe(true);
    expect(frameIsDeadOrSpectating(rewardFrame(null, { alive: false }) as never)).toBe(true);
  });

  it('is false for a live captain', () => {
    expect(frameIsDeadOrSpectating(rewardFrame(null, { alive: true }) as never)).toBe(false);
  });
});

describe('bindRoom reward toasts', () => {
  // STORY 10.10 (R10): THE LEVEL-UP TOAST IS KILLED — the offer group's
  // arrival is the cue. The point ping stays (its visual twin is the group).
  it('a LIVE captain gets the point tone and NO level-up toast (R10)', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    sink.handler(rewardFrame({ k: 'pt', id: 'me' }, { alive: true }));
    expect(toastLines()).toEqual([]);
    expect(play).toHaveBeenCalledWith('levelUp');
  });

  // THE OPENING'S GRANT IS SILENT (Story 8.10, epic-8 amendment 61). The
  // countdown banks a level for everyone through an ordinary self-private `pt`,
  // and the refit window opens ITSELF on it — so the toast telling the captain
  // to press TAB, and the ping under it, would both narrate a surface already
  // on screen. The XP strip's own `TAB TO REFIT` cue is untouched: it is true
  // copy, and this suppression is the event's, not the strip's.
  it('a `pt` at the START LINE is SILENT — no toast, no tone (amendment 61)', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts(false, true);
    sink.handler(rewardFrame({ k: 'pt', id: 'me' }, { alive: true }));
    expect(toastLines()).toEqual([]);
    expect(play).not.toHaveBeenCalled();
  });

  it('...and a `pt` on LIVE water still pings', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts(false, false);
    sink.handler(rewardFrame({ k: 'pt', id: 'me' }, { alive: true }));
    expect(play).toHaveBeenCalledWith('levelUp');
  });

  it('the start line silences the LEVEL only — a fitted card still confirms', () => {
    // The countdown is a legal place to SPEND (that is the whole point of the
    // opening), and the fit's own confirmation is the player's own action
    // answering back — never suppressed.
    document.body.replaceChildren();
    const { sink, play } = setupToasts(false, true);
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'reload' }, { alive: true, cards: ['reload'] }));
    expect(toastLines()).toEqual([boonFitToastLine('reload')]);
    expect(play).toHaveBeenCalled();
  });

  it('a SPECTATING captain gets NO level-up toast and NO tone (amendment 37)', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts(true);
    sink.handler(rewardFrame({ k: 'pt', id: 'me' }, null));
    expect(toastLines()).toEqual([]);
    expect(play).not.toHaveBeenCalled();
  });

  it('a DEAD-but-present captain gets no level-up toast either', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    sink.handler(rewardFrame({ k: 'pt', id: 'me' }, { alive: false }));
    expect(toastLines()).toEqual([]);
    expect(play).not.toHaveBeenCalled();
  });

  it('a fitted card toasts with the line name + its KIND cue, even while dead', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'reload' }, { alive: false, cards: ['reload'] }));
    expect(toastLines()).toEqual([boonFitToastLine('reload')]);
    // The cue carries BOTH axes as of Story 2.9, re-keyed in 8.1: the KIND picks
    // the tone AND transposes it (see the fitDetune suite below).
    // Story 10.13: one layered recipe, pitched by kind; the legacy pair is its fallback.
    expect(play).toHaveBeenCalledWith(
      'cardFitted',
      expect.objectContaining({ pitch: fitPitch('ladder'), fallback: 'fitCommon', fallbackDetune: fitDetune('ladder') }),
    );
  });

  it('WEIGHTS the fit cue by the fitted line\'s KIND (Story 2.9, re-keyed in 8.1)', () => {
    // An EQUIPMENT card fits a whole new weapon and gets the fuller cue; a
    // ladder rung, an add-on verb and a consumable all land light.
    for (const [boon, tone] of [
      ['reload', 'fitCommon'], ['deckGun', 'fitCommon'],
      ['captiveMines', 'fitRare'], ['acousticHoming', 'fitCommon'],
    ]) {
      document.body.replaceChildren();
      const { sink, play } = setupToasts();
      sink.handler(rewardFrame({ k: 'bn', id: 'me', boon }, { alive: true, cards: [boon] }));
      expect(play).toHaveBeenCalledWith('cardFitted', expect.objectContaining({ fallback: tone }));
    }
  });

  it('routes the fit FLASH by the fitted LINE ID (amendment 51, re-keyed in 8.1)', () => {
    document.body.replaceChildren();
    const { sink, onBoonFitted } = setupToasts();
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'navalMines' }, { alive: true, cards: ['navalMines'] }));
    expect(onBoonFitted).toHaveBeenCalledWith('navalMines');
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'intel' }, { alive: true, cards: ['intel'] }));
    expect(onBoonFitted).toHaveBeenCalledWith('intel'); // shipwide -> rank-wide flash
  });

  it('never goes SILENT on an unknown id (FR22): the common cue + a rank-wide flash', () => {
    document.body.replaceChildren();
    const { sink, play, onBoonFitted, onSpendAck } = setupToasts();
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'notARealBoon' }, { alive: true, cards: ['notARealBoon'] }));
    expect(play).toHaveBeenCalledWith('cardFitted', expect.objectContaining({ pitch: 1, fallback: 'fitCommon', fallbackDetune: 0 }));
    expect(onBoonFitted).toHaveBeenCalledWith('notARealBoon');
    expect(onSpendAck).toHaveBeenCalledTimes(1);
  });

  it('the fitted toast names the LINE, whatever rung it landed on (catalog v3)', () => {
    // Catalog v3 names the LINE, not the rung (Eric's sheet §1), so the third
    // RELOAD card toasts with the same words as the first — exactly the name the
    // card the player clicked was showing.
    document.body.replaceChildren();
    const { sink } = setupToasts();
    sink.handler(rewardFrame(
      { k: 'bn', id: 'me', boon: 'reload' },
      { alive: true, cards: ['reload', 'reload', 'reload'] },
    ));
    // The third copy's toast is the FIRST copy's toast — the line, not the rung.
    expect(toastLines()).toEqual([boonFitToastLine('reload', 1)]);
  });

  // THE HEAL (cycle 46; a HULL REPAIR copy since Story 8.8): the `heal` row is
  // a pure self-private
  // CONFIRMATION — one tone, no toast, no numbers. Every authoritative value
  // (the new hp, the pool still draining) self-syncs on `you` every frame, and
  // the visual twin is the HP rail's jump plus its incoming band.
  it('a heal plays the heal cue and toasts NOTHING', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    sink.handler(rewardFrame({ k: 'heal', id: 'me' }, { alive: true }));
    expect(play).toHaveBeenCalledWith('repair');
    expect(toastLines()).toEqual([]);
  });

  it('a heal is NOT dead-gated — spending while dead is legal and still confirms', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    sink.handler(rewardFrame({ k: 'heal', id: 'me' }, { alive: false }));
    expect(play).toHaveBeenCalledWith('repair');
  });

  it("another ship's heal is ignored (defensive — the row is self-private)", () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    sink.handler(rewardFrame({ k: 'heal', id: 'someone-else' }, { alive: true }));
    expect(play).not.toHaveBeenCalled();
  });

  it("another ship's reward events are ignored (defensive — perception already gates them)", () => {
    document.body.replaceChildren();
    const { sink, play, onSpendAck } = setupToasts();
    sink.handler(rewardFrame({ k: 'pt', id: 'someone-else' }, { alive: true }));
    sink.handler(rewardFrame({ k: 'bn', id: 'someone-else', boon: 'engines' }, { alive: true }));
    expect(toastLines()).toEqual([]);
    expect(play).not.toHaveBeenCalled();
    expect(onSpendAck).not.toHaveBeenCalled(); // and no foreign spend can ack ours
  });

  // STORY 2.7 REVIEW — the `bn` event is ALSO the spend latch's ack: the one
  // unambiguous "your spend landed" signal on the wire (main.ts marks the latch,
  // which then releases as a success even when a same-frame passive bank and an
  // identical re-roll hide every other landing signal). Net calls the callback;
  // it never reaches into main.
  it('routes a SELF boon-fit to deps.onSpendAck (the spend latch receipt)', () => {
    document.body.replaceChildren();
    const { sink, onSpendAck } = setupToasts();
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'reload' }, { alive: true, cards: ['reload'] }));
    expect(onSpendAck).toHaveBeenCalledTimes(1);
  });

  it('acks a boon fitted while DEAD too (spending while dead is legal)', () => {
    document.body.replaceChildren();
    const { sink, onSpendAck } = setupToasts();
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'engines' }, { alive: false, cards: ['engines'] }));
    expect(onSpendAck).toHaveBeenCalledTimes(1);
  });

  it('a level-up bank is NOT a spend ack (only `bn` and `heal` are)', () => {
    document.body.replaceChildren();
    const { sink, onSpendAck } = setupToasts();
    sink.handler(rewardFrame({ k: 'pt', id: 'me' }, { alive: true }));
    expect(onSpendAck).not.toHaveBeenCalled();
  });

  // CYCLE 44 REVIEW-GATE REGRESSION (flagged by BOTH review models): a heal is
  // the OTHER way a spend can land, so it must ack the latch exactly as `bn`
  // does. Without the ack, `spendOutcome` falls back to inference off `you` —
  // and a heal spent with a second level queued behind an IDENTICAL-signature
  // offer leaves both `pts` and the front-offer signature unchanged, so the
  // latch times out at 1.5s and pulses a DENIAL over a heal the server granted.
  it('routes a SELF heal to deps.onSpendAck (the spend latch receipt)', () => {
    document.body.replaceChildren();
    const { sink, onSpendAck } = setupToasts();
    sink.handler(rewardFrame({ k: 'heal', id: 'me' }, { alive: true }));
    expect(onSpendAck).toHaveBeenCalledTimes(1);
  });

  it("another ship's heal never acks OUR spend latch", () => {
    document.body.replaceChildren();
    const { sink, onSpendAck } = setupToasts();
    sink.handler(rewardFrame({ k: 'heal', id: 'someone-else' }, { alive: true }));
    expect(onSpendAck).not.toHaveBeenCalled();
  });
});

// --- STORY 2.9: the net side of "the build must be felt" ------------------------
//
// Three separate contracts live down here, and they share one theme: the client
// may present a doctrine ONLY from something it legitimately has —
//   • OWN fire, correlated with our own click (never inferable by an onlooker);
//   • an enemy's OBSERVABLE behavior (a derived pierce id, a burning zone we are
//     standing in) — never a new field describing their build.

/** A frame carrying events plus an own ship at the origin (the victim cases). */
function victimFrame(
  events: unknown[],
  you: Record<string, unknown> | null,
  extra: Record<string, unknown> = {},
): unknown {
  const base = { t: 1000, tick: 3, ackSeq: 0, contacts: [], mines: [], events, ...extra };
  if (!you) return { ...base, spec: true };
  return {
    ...base,
    you: { x: 0, y: 0, heading: 0, speed: 0, cls: DEFAULT_CLASS_ID, cards: [], alive: true, sweep: 0, ...you },
  };
}

function setupWater(
  ownFire: OwnFire = null,
  camera: { x: number; y: number } = { x: 0, y: 0 },
  // The own-correlated blast radius (render/aimPreview.ownBurstRadius): a number
  // for a burst the click latch claims as OURS, undefined for every burst we
  // cannot honestly claim. It sizes the ring AND — since the review gate — the
  // own-hull cue suppression, so the suite can drive both from one seam.
  burstRadius: number | undefined = undefined,
) {
  const room = fakeRoom();
  const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
  const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
  // A ONE-SHOT stand-in for main.ts's latch (sim/ownFire.ts, pinned in its own
  // suite): claiming CONSUMES, so a second reveal in the same window gets null.
  let held: OwnFire = ownFire;
  const ownFireWeapon = vi.fn((): OwnFire => {
    const claimed = held;
    held = null;
    return claimed;
  });
  const play = vi.fn();
  const spawnEffect = vi.fn();
  const onShell = vi.fn();
  const trigger = vi.fn();
  const flash = vi.fn();
  // The projectile store's "have I heard of this id?" seam (cycle-148 review
  // gate, P2). Empty = every reveal in this harness is a FIRST reveal, which is
  // what every pre-existing pin below assumes; a test adds an id to stand a
  // known track (live / culled-but-claimed) up.
  const knownIds = new Set<string>();
  const deps = {
    state: {
      net: { you: null, sessionId: 'me', tick: 0, ackSeq: 0, litZones: [], burnZones: [], foulZones: [], clouds: [], heldClouds: new Map() },
      spectating: false, phase: '', respawnEta: null, mode: 'interp',
    },
    clock: { addSample: vi.fn() },
    ownBuffer: { push: vi.fn(), clear: vi.fn() },
    predictor: { onServerState: vi.fn(), forceSnap: vi.fn() },
    radar: { onSweepSample: vi.fn(), onBlip: vi.fn() },
    contacts: { pushFrame: vi.fn(), ids: () => [], get: () => null },
    contactViews: { flash, sinkFlash: vi.fn(), setSink: vi.fn() },
    mines: { sync: vi.fn() },
    // The own-private preview seams (aim-preview cycle): the burst ring's
    // effective radius and the own-mine rings. Both fail to `undefined` by
    // default, which is exactly the pre-stats behavior (CONFIG default / no rings).
    ownBurstRadius: () => burstRadius,
    ownMineRings: () => undefined,
    litZones: { sync: vi.fn() },
    burnZones: { sync: vi.fn() },
    foulZones: { sync: vi.fn() },
    drops: { sync: vi.fn() },
    countermeasure: { sync: vi.fn() },
    projectiles: {
      onShell, onBoom: vi.fn(), onBurst: vi.fn(), onBallisticUpdate: vi.fn(),
      ownFireOf: () => null, isKnown: (id: string) => knownIds.has(id),
    },
    effects: { spawnEffect },
    shake: { trigger },
    audio: { play, playCue: play }, // one recorder for both paths (Story 10.13: tones + layered cues)
    // Story 4.7: the listener falls back to the camera on the spec-frame cases
    // this harness also drives (victimFrame with a null `you`).
    cameraCenter: () => camera,
    onOwnStats: vi.fn(),
    onOwnSpawn: vi.fn(),
    onSpectate: vi.fn(),
    colors: () => null,
    ownFireWeapon,
    // The sunk-path seams, stubbed so a death frame can be driven through this
    // same harness (the frame-aggregate suite pins thud-before-sink ordering).
    names: (id: string) => id,
    onSunkObserved: vi.fn(),
    resetThrottle: vi.fn(),
    respawnArmed: () => true,
    resetPrime: vi.fn(),
  } as unknown as RoomBindingDeps;
  bindRoom(conn, deps);
  return { sink, play, spawnEffect, onShell, trigger, flash, deps, ownFireWeapon, knownIds, room };
}

describe('own-fire correlation (Story 2.9) — telling our broadside from our gun', () => {
  it('an OWN broadside shot lands with its weight: heavy muzzle, heavy report, broadside look', () => {
    const { sink, play, spawnEffect, onShell } = setupWater('broadside');
    sink.handler(victimFrame([{ k: 'shell', id: 's1', x: 0, y: 0, vx: 130, vy: 0, t: 900 }], {}));
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), 'broadside', 'broadside');
    expect(spawnEffect).toHaveBeenCalledWith('muzzleHeavy', 0, 0);
    expect(play).toHaveBeenCalledWith('mainBattery'); // Story 10.13: every own gun-family shell is the main battery's report
  });

  // STORY 8.17 / 9.4: PHOSPHOR SHELLS and the FOULING SHELL consumable each
  // fire one shell on the `shell` kind — a genuine claim (it sizes the own burst
  // ring) that reports with the star shell's launch cue, and no heavy muzzle.
  it('an OWN phosphor or fouling shell is claimed, and reports with the flare cue', () => {
    for (const id of ['phosphorShells', 'foulingShell'] as const) {
      const { sink, play, spawnEffect, onShell } = setupWater(id);
      sink.handler(victimFrame([{ k: 'shell', id: 's1', x: 0, y: 0, vx: 130, vy: 0, t: 900 }], {}));
      expect(onShell, id).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), id, id);
      expect(spawnEffect, id).not.toHaveBeenCalled();
      expect(play, id).toHaveBeenCalledWith(id === 'phosphorShells' ? 'phosphorShell' : 'foulingShell'); // Story 10.13: each line its own launch
    }
  });

  it('an OWN gun shot keeps its crack — and no longer flashes from here (Story 4.3)', () => {
    const { sink, play, spawnEffect, onShell } = setupWater('gun');
    sink.handler(victimFrame([{ k: 'shell', id: 's1', x: 0, y: 0, vx: 130, vy: 0, t: 900 }], {}));
    // A REAL claim: look 'gun' AND claim 'gun' (this one may size a burst ring).
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), 'gun', 'gun');
    // The universal flash is the server's `mz` row now; handleShell only ever
    // adds the own cannon's extra weight on top of it.
    expect(spawnEffect).not.toHaveBeenCalled();
    expect(play).toHaveBeenCalledWith('mainBattery');
  });

  it('with NO latch (nothing fired recently) an own reveal LOOKS like the gun but makes NO own-fire sound (P12)', () => {
    const { sink, play, spawnEffect, onShell } = setupWater(null);
    sink.handler(victimFrame([{ k: 'shell', id: 's1', x: 0, y: 0, vx: 130, vy: 0, t: 900 }], {}));
    // The ratified LOOK fallback: it looks like our gun but CLAIMED nothing —
    // the third argument is the burst-ring authority, and a guess is not
    // evidence. Story 10.13 review gate P12: the SOUND is evidence-only too — an
    // enemy shell revealed on our bow must not play our full main battery (and
    // spend the own-gun floor).
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), 'gun', null);
    expect(spawnEffect).not.toHaveBeenCalled(); // no plain muzzle from here (4.3)
    expect(play).not.toHaveBeenCalled();
  });

  it('NEVER attributes a distant (enemy) shell to our own weapon, latch or no latch', () => {
    const { sink, play, spawnEffect, onShell } = setupWater('broadside');
    // Far from our hull: this is somebody else's shell, revealed at our fog edge.
    sink.handler(victimFrame([{ k: 'shell', id: 'e1', x: 900, y: 0, vx: 130, vy: 0, t: 900 }], {}));
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1' }), null, null);
    expect(spawnEffect).not.toHaveBeenCalled(); // no visible hull there → no flash
    expect(play).not.toHaveBeenCalled(); // ...and certainly no own-fire cue
  });

  it('marks an own TORPEDO as ours (styled from its own line at launch)', () => {
    const { sink, play, onShell } = setupWater('heavyTorpedo');
    sink.handler(victimFrame([{ k: 'torp', id: 't1', x: 0, y: 0, vx: 60, vy: 0, t: 900 }], {}));
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), 'heavyTorpedo', 'heavyTorpedo');
    expect(play).toHaveBeenCalledWith('torpedoLaunch');
  });

  // STORY 8.13 — THREE IDS RIDE THE `torp` WIRE KIND (epic-8 amendments 74/80):
  // the LIGHT and HEAVY lines and the belt's SUPERCAV TORPEDO. The claim used to
  // be an id equality on `heavyTorpedo`, so a light or supercav fish launched
  // off our own bow was attributed to NOBODY — it took the enemy look and, worse,
  // the enemy cull ring, on a fish the server keeps correcting for us.
  it('claims an own LIGHT or SUPERCAV fish too — all three ride the `torp` kind', () => {
    for (const fired of ['lightTorpedo', 'supercavTorpedo'] as const) {
      const { sink, play, onShell } = setupWater(fired);
      sink.handler(victimFrame([{ k: 'torp', id: 't1', x: 0, y: 0, vx: 60, vy: 0, t: 900 }], {}));
      expect(onShell, fired).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), fired, fired);
      expect(play, fired).toHaveBeenCalledWith('torpedoLaunch');
    }
  });

  it('...and a standing GUN or BROADSIDE claim still cannot dress a fish', () => {
    // A mine claim cannot even reach here — `OwnFireLatch.claim` rejects every
    // non-ballistic id — so the cases worth pinning are the two SHELL weapons
    // whose claims are live and must not cross the wire-kind line.
    for (const fired of ['gun', 'broadside'] as const) {
      const { sink, onShell } = setupWater(fired);
      sink.handler(victimFrame([{ k: 'torp', id: 't1', x: 0, y: 0, vx: 60, vy: 0, t: 900 }], {}));
      expect(onShell, fired).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), null, null);
    }
  });

  // --- 2.9 REVIEW: the latch must not dress what it did not fire --------------
  //
  // The correlation is a HEURISTIC over one self-private click, and its whole
  // licence is that it only ever describes the round that click actually made.
  // Every case below is one where it used to claim more than that.

  it('a fish on our bow we did NOT fire renders generic — the homing look is not free', () => {
    // A broadside latch is standing (we just shelled someone) and an ENEMY torpedo
    // surfaces inside our hull length. Dressing it as our own steering fish
    // would tell the player their doctrine is in the water when the enemy's is.
    const { sink, onShell } = setupWater('broadside');
    sink.handler(victimFrame([{ k: 'torp', id: 't1', x: 0, y: 0, vx: 60, vy: 0, t: 900 }], {}));
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), null, null);
  });

  it('keeps the pre-2.9 own-fire WHOOSH on the near-hull heuristic alone', () => {
    // Deliberately unchanged: the torpedo whoosh on `nearOwnShip` predates 2.9
    // (it is the muzzle-flash heuristic), and retuning an old cue is not this
    // patch's business. Only the LOOK — new information, and new misinformation
    // — is gated on the claim.
    const { sink, play } = setupWater(null);
    sink.handler(victimFrame([{ k: 'torp', id: 't1', x: 0, y: 0, vx: 60, vy: 0, t: 900 }], {}));
    expect(play).toHaveBeenCalledWith('torpedoLaunch');
  });

  it('ONE claim dresses ONE shell: the second reveal in the window reads generic', () => {
    // The latch is one-shot (sim/ownFire.ts). Two shells materialize on our hull
    // in the same frame — ours, and an enemy's revealed at point-blank range.
    // The first wears the broadside weight; the second must not.
    const { sink, play, spawnEffect, onShell } = setupWater('broadside');
    sink.handler(victimFrame([
      { k: 'shell', id: 's1', x: 0, y: 0, vx: 130, vy: 0, t: 900 },
      { k: 'shell', id: 's2', x: 0, y: 0, vx: -130, vy: 0, t: 900 },
    ], {}));
    expect(onShell).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: 's1' }), 'broadside', 'broadside');
    expect(onShell).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: 's2' }), 'gun', null);
    // Only the CLAIMED broadside shot spawns anything here; the second reveal's
    // flash (if it earns one) comes from the server's own `mz` row.
    expect(spawnEffect).toHaveBeenCalledTimes(1);
    expect(spawnEffect).toHaveBeenCalledWith('muzzleHeavy', 0, 0);
    // Story 10.13: both shells left together, so they are ONE main-battery
    // report (CLIENT_CONFIG.audio.ownGunFloorMs), never two stacked.
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('mainBattery');
  });

  it('never CLAIMS the latch for a reveal that is not on our own hull', () => {
    // Consuming on a distant shell would burn the claim our own reveal is about
    // to need — so the far shell must not consult it at all.
    const { sink, onShell, ownFireWeapon } = setupWater('broadside');
    sink.handler(victimFrame([{ k: 'shell', id: 'e1', x: 900, y: 0, vx: 130, vy: 0, t: 900 }], {}));
    sink.handler(victimFrame([{ k: 'torp', id: 'e2', x: 900, y: 0, vx: 60, vy: 0, t: 900 }], {}));
    expect(ownFireWeapon).not.toHaveBeenCalled();
    expect(onShell).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: 'e1' }), null, null);
    expect(onShell).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: 'e2' }), null, null);
  });

  // The server back-dates a fired shell by up to `fireBackdateCeilingMs` and
  // pre-steps it, so a bow shot's FIRST reveal sits downrange of the muzzle by
  // that long at the shell's own speed — past one bare hull length at gun speed.
  describe('a back-dated own shell is still claimed', () => {
    const speed = CONFIG.gun.shellSpeed;
    const reach = (speed * CONFIG.net.fireBackdateCeilingMs) / 1000;
    const hullLen = Math.max(...HULL_IDS.map((id) => hullEnvelope(id).hull.length));
    const reveal = (dist: number) => ({ k: 'shell' as const, id: 'b1', x: dist, y: 0, vx: speed, vy: 0, t: 900 });

    it('claims a reveal one half-hull of muzzle plus the back-date pre-step out', () => {
      const dist = hullLen / 2 + reach;
      expect(dist).toBeGreaterThan(hullLen); // the bare gate would have rejected it
      const { sink, play, onShell } = setupWater('broadside');
      sink.handler(victimFrame([reveal(dist)], {}));
      expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }), 'broadside', 'broadside');
      expect(play).toHaveBeenCalledWith('mainBattery');
    });

    it('does not claim a reveal beyond a hull length plus the back-date pre-step', () => {
      const { sink, onShell, ownFireWeapon } = setupWater('broadside');
      sink.handler(victimFrame([reveal(hullLen + reach + 1)], {}));
      expect(ownFireWeapon).not.toHaveBeenCalled();
      expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }), null, null);
    });
  });

  // --- CYCLE-148 REVIEW GATE, P2: a RE-REVEAL is not a click ----------------
  //
  // Amendment 78 made the server's ballistic memory non-permanent: a projectile
  // that leaves an observer's reveal gate and comes back is revealed AGAIN. So
  // the same id can reach this path twice — and the second time is not a shot
  // leaving our tube. An enemy fish circling back across our bow used to eat the
  // standing latch (dressing itself as OUR torpedo) and sound our own fire tone.
  it('a RE-REVEALED fish on our bow never claims the latch and never sounds our tone', () => {
    const { sink, play, onShell, ownFireWeapon, knownIds } = setupWater('heavyTorpedo');
    knownIds.add('t1'); // we are already tracking this fish
    sink.handler(victimFrame([{ k: 'torp', id: 't1', x: 0, y: 0, vx: 60, vy: 0, t: 900 }], {}));
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), null, null);
    expect(ownFireWeapon).not.toHaveBeenCalled(); // the latch is still standing
    expect(play).not.toHaveBeenCalled();
  });

  it('...and the same gate holds for a re-revealed SHELL', () => {
    const { sink, play, spawnEffect, onShell, ownFireWeapon, knownIds } = setupWater('broadside');
    knownIds.add('s1');
    sink.handler(victimFrame([{ k: 'shell', id: 's1', x: 0, y: 0, vx: 130, vy: 0, t: 900 }], {}));
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), null, null);
    expect(ownFireWeapon).not.toHaveBeenCalled();
    expect(spawnEffect).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();
  });

  it('a FIRST reveal on our bow still claims exactly as it did (unchanged pin)', () => {
    const { sink, play, onShell, knownIds } = setupWater('heavyTorpedo');
    expect(knownIds.size).toBe(0); // nothing tracked: this is a genuine launch
    sink.handler(victimFrame([{ k: 'torp', id: 't1', x: 0, y: 0, vx: 60, vy: 0, t: 900 }], {}));
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), 'heavyTorpedo', 'heavyTorpedo');
    expect(play).toHaveBeenCalledWith('torpedoLaunch');
  });

  it('gives an own STAR SHELL its own report — and the ordinary shell look', () => {
    // The flare rides the `shell` wire kind, so it reached the client wearing
    // the gun's crack. It is a fitted line like any other and must be FELT
    // (FR22); the LOOK stays generic, because a flare in flight is a shell.
    const { sink, play, spawnEffect, onShell } = setupWater('starShells');
    sink.handler(victimFrame([{ k: 'shell', id: 's1', x: 0, y: 0, vx: 130, vy: 0, t: 900 }], {}));
    expect(play).toHaveBeenCalledWith('starShell');
    expect(play).not.toHaveBeenCalledWith('mainBattery');
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), 'starShells', 'starShells');
    expect(spawnEffect).not.toHaveBeenCalled(); // never the cannon's heavy flash
  });
});

// The latch's own rules (one-shot claim, staleness, the hard-boundary clear)
// live in __tests__/ownFire.test.ts — this suite pins how roomBindings SPENDS it.

// THE PIERCE-IDENTITY PINS ARE RETIRED (Story 7-5 wave 2, R2.6): ARMOR-PIERCING
// was the only source of the derived `<shellId>#p<order>` boom id, and its weapon
// is deleted — `pierceOrder`, the `pierce` EffectKind and its spec went with it.
// What survives is the claim that never depended on AP: an ordinary boom on a
// struck hull sparks, flashes the contact, and a miss splashes.
describe('boom identity — spark on a hit, splash on a miss', () => {
  it('sparks a terminal boom on a struck hull', () => {
    const { sink, spawnEffect } = setupWater();
    sink.handler(victimFrame([{ k: 'boom', id: 's7', hit: 'foe', x: 90, y: 0 }], {}));
    expect(spawnEffect).toHaveBeenCalledWith('spark', 90, 0);
  });

  it('still flashes the struck contact, and still splashes a MISS', () => {
    const { sink, spawnEffect, flash } = setupWater();
    sink.handler(victimFrame([{ k: 'boom', id: 's7', hit: 'foe', x: 40, y: 0 }], {}));
    expect(flash).toHaveBeenCalledWith('foe');
    spawnEffect.mockClear();
    sink.handler(victimFrame([{ k: 'boom', id: 's8', x: 40, y: 0 }], {})); // no hit
    expect(spawnEffect).toHaveBeenCalledWith('splash', 40, 0);
  });

  it('a boom with no id at all is a plain spark (fail-open, never a throw)', () => {
    const { sink, spawnEffect } = setupWater();
    sink.handler(victimFrame([{ k: 'boom', hit: 'foe', x: 5, y: 5 }], {}));
    expect(spawnEffect).toHaveBeenCalledWith('spark', 5, 5);
  });
});

// --- STORY 4.3: THE GUNNERY CONVERSATION ---------------------------------------
//
// Three server rows replace three client-side guesses. `mz` says a gun-family
// weapon fired HERE (for anyone in the muzzle-flash halo, and deliberately anonymous),
// `sp` is our own fall of shot through any fog, `hc` is "something you fired
// connected" with no severity of any kind. The two impact rows CLAIM their
// point, so a shooter who can see their own impact draws one mark, not two.

describe('the gunnery rows (Story 4.3) — mz / sp / hc', () => {
  it('spawns the neutral muzzle flash wherever the server says a gun went off', () => {
    const { sink, spawnEffect, play } = setupWater();
    // Far outside our sight bubble and carrying NO id — we cannot see the
    // shooter and are not told who they are. It still draws.
    sink.handler(victimFrame([{ k: 'mz', x: 420, y: -80 }], {}));
    expect(spawnEffect).toHaveBeenCalledWith('muzzle', 420, -80);
    // STORY 4.7 SUPERSEDES the original "the flash is silent" assertion: the
    // flash now has its report. The tone carries exactly what the flash carries
    // — a place — and no identity, because the row has none.
    expect(play).toHaveBeenCalledWith('mainBatteryWorld', expect.anything());
  });

  it('spawns our own fall of shot at the true impact point', () => {
    const { sink, spawnEffect, play } = setupWater();
    sink.handler(victimFrame([{ k: 'sp', id: 'me', x: 500, y: 260 }], {}));
    expect(spawnEffect).toHaveBeenCalledWith('splash', 500, 260);
    // STORY 4.7 SUPERSEDES "a miss has no cue": a miss is INFORMATION (FR16's
    // bracket-and-walk), and it now sounds — softly, at the far end of the
    // catalog from the hit.
    expect(play).toHaveBeenCalledWith('splash', expect.anything());
  });

  it('blooms AND calls the hit when something we fired connects', () => {
    const { sink, spawnEffect, play } = setupWater();
    sink.handler(victimFrame([{ k: 'hc', id: 'me', x: -300, y: 44 }], {}));
    expect(spawnEffect).toHaveBeenCalledWith('spark', -300, 44);
    expect(play).toHaveBeenCalledWith('hitCall');
  });

  it('SPECTATOR: another captain\'s hit call blooms but never sounds in our ears', () => {
    // `hc` is spectator-public on the wire (the `dmg` precedent), so a dead
    // captain receives EVERY shooter's Hit Call. The bloom is watching the
    // gunnery conversation and is welcome; the TONE means "something YOU fired
    // connected" and must not fire for someone else's shot — ungated, a
    // spectator would hear it for all 19 remaining hulls until results.
    const { sink, spawnEffect, play } = setupWater();
    sink.handler(victimFrame([{ k: 'hc', id: 'someone-else', x: -300, y: 44 }], {}));
    expect(spawnEffect).toHaveBeenCalledWith('spark', -300, 44);
    expect(play.mock.calls.filter(([id]) => id === 'hitCall')).toHaveLength(0);
  });

  it('THE DOUBLE-RENDER SEAM: a boom and an hc at one point draw ONE spark', () => {
    const { sink, spawnEffect, play } = setupWater();
    sink.handler(victimFrame([
      { k: 'boom', id: 's7', hit: 'foe', x: 40, y: -12 },
      { k: 'hc', id: 'me', x: 40, y: -12 },
    ], {}));
    expect(spawnEffect).toHaveBeenCalledTimes(1);
    expect(spawnEffect).toHaveBeenCalledWith('spark', 40, -12);
    expect(play).toHaveBeenCalledWith('hitCall'); // the cue is never deduped away
  });

  it('...and ORDER-INDEPENDENTLY so — hc first draws exactly one too', () => {
    const { sink, spawnEffect } = setupWater();
    sink.handler(victimFrame([
      { k: 'hc', id: 'me', x: 40, y: -12 },
      { k: 'boom', id: 's7', hit: 'foe', x: 40, y: -12 },
    ], {}));
    expect(spawnEffect).toHaveBeenCalledTimes(1);
    expect(spawnEffect).toHaveBeenCalledWith('spark', 40, -12);
  });

  it('dedupes a MISS the same way: the boom splash and our own sp are one mark', () => {
    const { sink, spawnEffect } = setupWater();
    sink.handler(victimFrame([
      { k: 'boom', id: 's7', x: 88, y: 3 },
      { k: 'sp', id: 'me', x: 88, y: 3 },
    ], {}));
    expect(spawnEffect).toHaveBeenCalledTimes(1);
    expect(spawnEffect).toHaveBeenCalledWith('splash', 88, 3);
  });

  it('draws every bloom of a rapid salvo but plays at most one tone per floor', () => {
    const floor = CLIENT_CONFIG.gunnery.hitCallToneFloorMs;
    const { sink, spawnEffect, play } = setupWater();
    // Three connections across two frames, inside one floor of server time.
    sink.handler(victimFrame([
      { k: 'hc', id: 'me', x: 0, y: 0 },
      { k: 'hc', id: 'me', x: 30, y: 0 },
    ], {}, { t: 1000 }));
    sink.handler(victimFrame([{ k: 'hc', id: 'me', x: 60, y: 0 }], {}, { t: 1000 + floor - 1 }));
    expect(spawnEffect).toHaveBeenCalledTimes(3); // three points, three facts
    expect(play.mock.calls.filter(([id]) => id === 'hitCall')).toHaveLength(1);
    // ...and once the floor has elapsed the cue is heard again.
    sink.handler(victimFrame([{ k: 'hc', id: 'me', x: 90, y: 0 }], {}, { t: 1000 + floor }));
    expect(play.mock.calls.filter(([id]) => id === 'hitCall')).toHaveLength(2);
  });

  it('the claim does not carry ACROSS frames — the same water can be shelled again', () => {
    const { sink, spawnEffect } = setupWater();
    sink.handler(victimFrame([{ k: 'sp', id: 'me', x: 12, y: 12 }], {}, { t: 1000 }));
    sink.handler(victimFrame([{ k: 'sp', id: 'me', x: 12, y: 12 }], {}, { t: 1100 }));
    expect(spawnEffect).toHaveBeenCalledTimes(2);
  });
});

describe('burn identity (Story 2.9) — a damage tick taken inside enemy fire', () => {
  // A PHOSPHOR SHELLS burning zone on its own channel (Story 8.17 — the
  // star-shell `phos` lit-zone flag is deleted, amendment 134).
  const burning = (by: string) => [{ id: 'z1', x: 0, y: 0, r: 100, until: 9e9, by }];
  // An ordinary small hit / DoT-sized amount (below BURN_AMOUNT_CAP).
  const dmg = [{ k: 'dmg', id: 'me', amount: 5 }];

  it('reads an ordinary hit as damage: full shake, the impact thud', () => {
    const { sink, play, trigger } = setupWater();
    sink.handler(victimFrame(dmg, {}));
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
    expect(trigger).toHaveBeenCalledWith(5);
  });

  it('a hit the SHIELD BLOCK fully absorbed (amount 0) still plays the ordinary hit cue (Story 8.16, amendment 117)', () => {
    const { sink, play, trigger } = setupWater();
    sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount: 0, hp: 250 }], {}));
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
    expect(trigger).toHaveBeenCalledWith(0);
  });

  it('a frame with no own dmg event plays no hit cue at all', () => {
    const { sink, play, trigger } = setupWater();
    sink.handler(victimFrame([{ k: 'dmg', id: 'someone-else', amount: 0, hp: 250 }], {}));
    expect(play).not.toHaveBeenCalledWith('ownHit', expect.anything());
    expect(trigger).not.toHaveBeenCalled();
  });

  it('reads a tick inside an ENEMY burning zone as BURN: the burn cue, a softened shake', () => {
    const { sink, play, trigger } = setupWater();
    sink.handler(victimFrame(dmg, {}, { burnZones: burning('foe') }));
    expect(play).toHaveBeenCalledWith('burning');
    expect(play).not.toHaveBeenCalledWith('ownHit', expect.anything());
    const shaken = trigger.mock.calls[0][0] as number;
    expect(shaken).toBeGreaterThan(0); // it is still damage — never silent
  });

  it('our OWN flare never burns us (you cannot set fire to yourself)', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame(dmg, {}, { burnZones: burning('me') }));
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
  });

  it('an enemy LIT zone is not fire, and neither is standing outside a burning one', () => {
    const { sink, play } = setupWater();
    // Story 8.17: a lit zone only ever LIGHTS — standing in an enemy flare's
    // circle is not standing in fire, whatever the zone looks like.
    const litOnly = { id: 'z1', x: 0, y: 0, r: 100, until: 9e9, by: 'foe' };
    sink.handler(victimFrame(dmg, {}, { litZones: [litOnly] }));
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
    play.mockClear();
    sink.handler(victimFrame(dmg, {}, { burnZones: [{ ...burning('foe')[0], x: 900 }] }));
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
  });

  // (The Story 7-5 "BOTH verbs still reads as BURN" pin is DELETED with the
  // star-shell verbs — Story 8.17, amendment 134: every zone on the burning
  // channel burns, so there is no second flag that could mask the first.)

  // --- 2.9 REVIEW: burn is a CLASSIFICATION, not a location -------------------
  //
  // "Is there fire under the hull right now" was wrong in both directions. A
  // torpedo that slams a hull parked in a burning patch is not a crackle, and
  // the last DoT flush of a fire we have already sailed clear of is not a shell.

  it('a flush of exactly BURN_AMOUNT_CAP inside an enemy burn zone reads as BURN; just above it does not', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount: BURN_AMOUNT_CAP }], {}, { burnZones: burning('foe') }));
    expect(play).toHaveBeenCalledWith('burning');
    expect(play).not.toHaveBeenCalledWith('ownHit', expect.anything());
    play.mockClear();
    sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount: BURN_AMOUNT_CAP + 0.1 }], {}, { burnZones: burning('foe') }));
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
    expect(play).not.toHaveBeenCalledWith('burning');
  });

  it('reads a BIG hit taken inside the fire as the slam it was', () => {
    const { sink, play, trigger } = setupWater();
    sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount: 40 }], {}, { burnZones: burning('foe') }));
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
    expect(play).not.toHaveBeenCalledWith('burning');
    expect(trigger).toHaveBeenCalledWith(40); // full amplitude — a torpedo, not a tick
  });

  it('still reads a DoT flush that lands just after the fire left the frame', () => {
    const { sink, play, trigger } = setupWater();
    // Frame 1 (t=1000): standing in the fire, no damage yet.
    sink.handler(victimFrame([], {}, { burnZones: burning('foe') }));
    // Frame 2: the zone is gone from the list (expired, or we sailed clear) and
    // the server's aggregated flush for the window we DID burn in arrives.
    sink.handler({
      t: 1400, tick: 4, ackSeq: 0, contacts: [], mines: [],
      events: [{ k: 'dmg', id: 'me', amount: 5 }],
      you: { x: 0, y: 0, heading: 0, speed: 0, cls: DEFAULT_CLASS_ID, cards: [], alive: true, sweep: 0 },
    });
    expect(play).toHaveBeenLastCalledWith('burning');
    expect(trigger).toHaveBeenLastCalledWith(5 * CLIENT_CONFIG.burnZone.burnShakeScale);
  });

  it('lets the grace EXPIRE — a hit long after the fire is an ordinary hit', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([], {}, { burnZones: burning('foe') })); // t=1000
    sink.handler({
      t: 6000, tick: 9, ackSeq: 0, contacts: [], mines: [],
      events: [{ k: 'dmg', id: 'me', amount: 5 }],
      you: { x: 0, y: 0, heading: 0, speed: 0, cls: DEFAULT_CLASS_ID, cards: [], alive: true, sweep: 0 },
    });
    expect(play).toHaveBeenLastCalledWith('ownHit', expect.anything());
  });

  it('a small hit with NO fire in our history is still an ordinary hit', () => {
    const { sink, play, trigger } = setupWater();
    sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount: 2 }], {}));
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
    expect(trigger).toHaveBeenCalledWith(2);
  });

  it('readsAsBurn pins both halves: recent enough AND small enough', () => {
    // Story 8.17: the cap is ONE owner's largest burn flush — the top-tier
    // phosphor rate × the server's INCLUSIVE window: bankDot flushes
    // once `now - since >= 500 ms` AFTER adding the bite, so at 20 Hz a window
    // holds 11 bites (t = 0..500 ms) = 0.55 s of burn.
    const cap = BURN_AMOUNT_CAP;
    expect(cap).toBeCloseTo(maxBurnDps() * BURN_MAX_MULTIPLIER * (0.5 + CONFIG.tick.simDtMs / 1000), 9);
    expect(readsAsBurn(cap, 0)).toBe(true);
    expect(readsAsBurn(cap + 0.1, 0)).toBe(false); // too big to be a DoT flush
    expect(readsAsBurn(1, Infinity)).toBe(false); // never burned at all
  });

  // --- THE FRAME AGGREGATE (Eric ruling 2026-08-05) --------------------------
  //
  // A multi-barrel click now lands one `dmg` per connecting shell, so several
  // arrive in ONE frame. shake.ts resolves colliding triggers with Math.max, so
  // per-event feedback would report the biggest single hit and swallow the rest
  // — the MOUNT cards would land invisibly. One frame is one felt hit, summed.

  it('Story 10.13: the own-hit level follows the frame’s SUMMED blow (a secondary round quiet, a salvo full)', () => {
    const levelFor = (amount: number): number => {
      const { sink, play } = setupWater();
      sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount }], {}));
      return (play.mock.calls.find(([id]) => id === 'ownHit')?.[1] as { gain: number }).gain;
    };
    const small = levelFor(3);
    const big = levelFor(CLIENT_CONFIG.audio.ownHitFullHp);
    expect(small).toBeLessThan(big);
    expect(small).toBeGreaterThanOrEqual(CLIENT_CONFIG.audio.ownHitMinGain);
    expect(big).toBe(1);
  });

  it('sums a THREE-hit frame into ONE shake at the total and ONE thud', () => {
    const { sink, play, trigger } = setupWater();
    sink.handler(
      victimFrame(
        [
          { k: 'dmg', id: 'me', amount: 15 },
          { k: 'dmg', id: 'me', amount: 15 },
          { k: 'dmg', id: 'me', amount: 15 },
        ],
        {},
      ),
    );
    expect(trigger).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveBeenCalledWith(45); // a 3× hit FEELS like a 3× hit
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything()); // three identical thuds are a smear
  });

  it('leaves a SINGLE-event frame byte-for-byte as it was', () => {
    const { sink, play, trigger } = setupWater();
    sink.handler(victimFrame(dmg, {}));
    expect(trigger).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveBeenCalledWith(5);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
  });

  it('never aggregates ACROSS frames — each frame is its own hit', () => {
    const { sink, trigger } = setupWater();
    sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount: 15 }], {}));
    sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount: 15 }], {}));
    expect(trigger.mock.calls.map((c) => c[0])).toEqual([15, 15]);
  });

  it('on the DEATH frame the killing thud lands BEFORE the sink cue', () => {
    // The server pushes `dmg` and then the `sunk` it caused, so the felt order
    // must match: hit, then hull lost. This is why the aggregate is resolved in
    // a PRE-PASS rather than after the fan-out — flushing at the end would put
    // the sink cue ahead of the blow that earned it.
    const { sink, play } = setupWater();
    sink.handler(
      victimFrame(
        [
          { k: 'dmg', id: 'me', amount: 15 },
          { k: 'sunk', id: 'me', by: 'foe', seen: true },
        ],
        {},
      ),
    );
    // Story 10.13: the sink alarm is the KLAXON, started by the NEXT render
    // frame off `you.sinkingUntil` (audio/engineMix.ts) — so the thud is
    // still felt first, and is the only cue this net frame plays.
    expect(play.mock.calls.map((c) => c[0])).toEqual(['ownHit']);
  });

  it('a frame with NO own damage is silent (the common case costs nothing)', () => {
    const { sink, play, trigger } = setupWater();
    sink.handler(victimFrame([{ k: 'dmg', id: 'someone-else', amount: 15 }], {}));
    expect(trigger).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();
  });

  it('a shell landing in the same frame as a flush is a SLAM, not a burn', () => {
    const { sink, play, trigger } = setupWater();
    // Alone, the 6hp flush would read as burn (it does, in the tests above).
    // The 30hp shell beside it does not, and the frame reads as fire only when
    // EVERY application in it does — so this is correctly reported as the
    // impact it mostly was, and the shake still carries the full 36.
    sink.handler(
      victimFrame(
        [
          { k: 'dmg', id: 'me', amount: 5 },
          { k: 'dmg', id: 'me', amount: 30 },
        ],
        {},
        { burnZones: burning('foe') },
      ),
    );
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
    expect(play).not.toHaveBeenCalledWith('burning');
    expect(trigger).toHaveBeenCalledWith(35);
  });

  // Story 9.5 (amendments 79 + 83): while the own hull bleeds against a hull
  // or the coast, the server's small windowed grind `dmg` is carried by the
  // grind tone — no thud, no shake. A big `dmg` (a ram hit, a shell) still
  // slams; with the flag clear a small `dmg` thuds as ever.
  it('CONTACT BLEED: a small dmg while bleeding plays nothing; a big one still slams', () => {
    const { sink, play, trigger, deps } = setupWater();
    deps.state.contactBleeding = true;
    sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount: 3 }], {}));
    expect(play).not.toHaveBeenCalled();
    expect(trigger).not.toHaveBeenCalled();
    sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount: 60 }], {}));
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
    expect(trigger).toHaveBeenCalledWith(60);
  });

  it('CONTACT BLEED: a big dmg beside a bleed sums only the events that count', () => {
    const { sink, trigger, deps } = setupWater();
    deps.state.contactBleeding = true;
    sink.handler(
      victimFrame(
        [
          { k: 'dmg', id: 'me', amount: 3 },
          { k: 'dmg', id: 'me', amount: 60 },
        ],
        {},
      ),
    );
    expect(trigger).toHaveBeenCalledWith(60);
  });

  it('CONTACT BLEED: with the flag clear a 3-hp dmg thuds as today', () => {
    const { sink, play, trigger, deps } = setupWater();
    deps.state.contactBleeding = false;
    sink.handler(victimFrame([{ k: 'dmg', id: 'me', amount: 3 }], {}));
    expect(play).toHaveBeenCalledWith('ownHit', expect.anything());
    expect(trigger).toHaveBeenCalledWith(3);
  });

  it('a lone DoT flush still reads as BURN', () => {
    const { sink, play, trigger } = setupWater();
    sink.handler(victimFrame(dmg, {}, { burnZones: burning('foe') }));
    expect(play).toHaveBeenCalledWith('burning');
    expect(trigger).toHaveBeenCalledWith(5 * CLIENT_CONFIG.burnZone.burnShakeScale);
  });

  it('MANY simultaneous burners still read as BURN even though the SUM passes the cap', () => {
    // The reason burn is classified PER EVENT and folded, rather than by testing
    // the total: applyZoneEffects emits one bite per (owner, victim) per tick, so
    // four distinct enemy burners produce four separate small flushes. Their sum
    // can sail past BURN_AMOUNT_CAP, which is ONE owner's largest flush
    // (Story 8.17). Testing the sum would report standing
    // in four fires as being shelled — a full-amplitude shake and a thud for
    // damage that was entirely DoT.
    const { sink, play, trigger } = setupWater();
    sink.handler(
      victimFrame(
        [
          { k: 'dmg', id: 'me', amount: 5 },
          { k: 'dmg', id: 'me', amount: 5 },
          { k: 'dmg', id: 'me', amount: 5 },
          { k: 'dmg', id: 'me', amount: 5 },
        ],
        {},
        { burnZones: burning('foe') },
      ),
    );
    expect(play).toHaveBeenCalledWith('burning');
    expect(play).not.toHaveBeenCalledWith('ownHit', expect.anything());
    expect(trigger).toHaveBeenCalledWith(20 * CLIENT_CONFIG.burnZone.burnShakeScale);
  });

  it('inEnemyBurningZone pins the predicate itself', () => {
    // Story 8.17: the PHOSPHOR burning-zone channel — every zone on it burns.
    const zones = [
      { id: 'a', x: 0, y: 0, r: 100, until: 9e9, by: 'foe' },
      { id: 'b', x: 0, y: 0, r: 100, until: 9e9, by: 'me' },
    ];
    expect(inEnemyBurningZone(zones, { x: 50, y: 0 }, 'me')).toBe(true);
    expect(inEnemyBurningZone(zones, { x: 100, y: 0 }, 'me')).toBe(true); // on the edge
    expect(inEnemyBurningZone(zones, { x: 101, y: 0 }, 'me')).toBe(false);
    expect(inEnemyBurningZone([zones[1]], { x: 0, y: 0 }, 'me')).toBe(false); // our own fire
    expect(inEnemyBurningZone([], { x: 0, y: 0 }, 'me')).toBe(false);
  });
});

describe('the FOULING SHELL foul-zone channel (Story 9.4) — the burnZones twin', () => {
  const zone = { id: 'fz1', x: 10, y: 20, r: 150, until: 16_000, by: 'foe' };

  it('adopts FrameMsg.foulZones into the renderer and mirrors it on state.net', () => {
    const { sink, deps } = setupWater();
    sink.handler(victimFrame([], {}, { foulZones: [zone] }));
    expect(deps.foulZones.sync).toHaveBeenLastCalledWith([zone], 'me'); // own = by === sessionId
    expect(deps.state.net.foulZones).toEqual([zone]);
  });

  it('reads an OMITTED key as an empty list (frames omit it when none is visible)', () => {
    const { sink, deps } = setupWater();
    sink.handler(victimFrame([], {}, { foulZones: [zone] }));
    sink.handler(victimFrame([], {}));
    expect(deps.foulZones.sync).toHaveBeenLastCalledWith([], 'me');
    expect(deps.state.net.foulZones).toEqual([]);
  });
});

describe('victim tells (Story 2.9) — SLOWED cue edges, both slow sources (Story 9.4)', () => {
  it('fires each cue ONCE on the rising edge, and never on a refresh', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([], { slowedUntil: 4000 }));
    expect(play).toHaveBeenCalledWith('propFouled');
    play.mockClear();
    sink.handler(victimFrame([], { slowedUntil: 4000 })); // still running
    sink.handler(victimFrame([], { slowedUntil: 9000 })); // REFRESHED, not re-applied
    expect(play).not.toHaveBeenCalled();
  });

  it('says nothing on the falling edge (the line simply disappears)', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([], { fouledUntil: 4000 }));
    play.mockClear();
    sink.handler(victimFrame([], {})); // expired (the key is omitted)
    expect(play).not.toHaveBeenCalled();
  });

  it('re-fires when the affliction lands AGAIN after ending', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([], { slowedUntil: 1500 }));
    sink.handler(victimFrame([], {})); // clear
    play.mockClear();
    sink.handler(victimFrame([], { slowedUntil: 3000 })); // fouled a second time
    expect(play).toHaveBeenCalledWith('propFouled');
  });

  it('a FOULING SHELL zone (fouledUntil) rises the same SLOWED cue, and stays quiet with neither running', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([], {}));
    expect(play).not.toHaveBeenCalled();
    sink.handler(victimFrame([], { fouledUntil: 4000 }));
    expect(play).toHaveBeenCalledWith('propFouled');
  });

  it('moving from one slow source into the other is ONE window — no second cue', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([], { slowedUntil: 4000 }));
    play.mockClear();
    sink.handler(victimFrame([], { slowedUntil: 4000, fouledUntil: 6000 })); // both
    sink.handler(victimFrame([], { fouledUntil: 6000 })); // the mine lapsed, the zone holds
    expect(play).not.toHaveBeenCalled();
  });

  it('a spectator frame (no `you`) clears both without a sound', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([], { slowedUntil: 4000 }));
    play.mockClear();
    sink.handler(victimFrame([], null)); // died mid-window
    expect(play).not.toHaveBeenCalled();
  });

  it('DAZZLED (FLASH SHELLS, Story 10.9) fires its own cue ONCE on the rising edge, never on a refresh', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([], { dazzledUntil: 4000 }));
    expect(play).toHaveBeenCalledWith('dazzled');
    expect(play).not.toHaveBeenCalledWith('propFouled');
    play.mockClear();
    sink.handler(victimFrame([], { dazzledUntil: 4000 })); // still running
    sink.handler(victimFrame([], { dazzledUntil: 9000 })); // a second flash keeps the later expiry
    sink.handler(victimFrame([], {})); // the falling edge is silent
    expect(play).not.toHaveBeenCalled();
    sink.handler(victimFrame([], { dazzledUntil: 12_000 })); // flashed again after it ended
    expect(play).toHaveBeenCalledWith('dazzled');
  });

  it('cloudRowValid accepts only a row whose lifeMs, r0 and r1 are all finite and positive', () => {
    const ok = { id: 'c', x: 0, y: 0, t0: 0, lifeMs: 5000, r0: 10, r1: 90 };
    expect(cloudRowValid(ok)).toBe(true);
    expect(cloudRowValid({ ...ok, lifeMs: 0 })).toBe(false);
    expect(cloudRowValid({ ...ok, r0: -1 })).toBe(false);
    expect(cloudRowValid({ ...ok, r1: Number.NaN })).toBe(false);
    expect(cloudRowValid({ ...ok, r1: Infinity })).toBe(false);
    expect(cloudRowValid({ ...ok, lifeMs: undefined as unknown as number })).toBe(false);
  });

  it('windowRunning measures against the FRAME\'s own server time', () => {
    expect(windowRunning(1001, 1000)).toBe(true);
    expect(windowRunning(1000, 1000)).toBe(false); // expires AT the instant
    expect(windowRunning(undefined, 1000)).toBe(false); // never started
  });
});

describe('the fit cue is transposed by KIND (Story 2.9 carry-over, re-keyed in 8.1)', () => {
  it('plays the kind tone at its kind\'s detune', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'navalMines' }, { alive: true, cards: ['navalMines'] }));
    expect(play).toHaveBeenCalledWith(
      'cardFitted',
      expect.objectContaining({ pitch: fitPitch('equipment'), gain: fitGain('equipment'), fallback: 'fitRare', fallbackDetune: fitDetune('equipment') }),
    );
  });

  it('gives two fits of DIFFERENT kinds different voices', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'reload' }, { alive: true, cards: ['reload'] }));
    // A ladder rung and an add-on (the DEPTH CHARGE stub): two light kinds.
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'depthCharge' }, { alive: true, cards: ['depthCharge'] }));
    const [first, second] = play.mock.calls;
    expect(first[0]).toBe(second[0]); // both light → same tone id
    expect(first[1]).not.toEqual(second[1]); // ...heard as a different event
  });

  it('an unknown boon still sounds — common weight, untransposed root', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    sink.handler(rewardFrame({ k: 'bn', id: 'me', boon: 'notARealBoon' }, { alive: true, cards: ['x'] }));
    expect(play).toHaveBeenCalledWith('cardFitted', expect.objectContaining({ pitch: 1, fallback: 'fitCommon', fallbackDetune: 0 }));
  });
});

// --- the accumulated-pulse switch now carries THREE rows (Story 4.5) --------
//
// `fh` joins `blip` and `sm` in handlePulseEvent — the rows where the server
// keeps no history and the client synthesizes the persistence. The row's own
// behavior is covered exhaustively in foghorn.test.ts; what belongs HERE is
// that adding it did not cost the other two their fan-out, and that a honk
// never falls through into the gunnery or reward switches below it.

describe('bindRoom pulse fan-out with the foghorn row present', () => {
  function setupPulses() {
    const room = fakeRoom();
    const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
    const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
    const onBlip = vi.fn();
    const onSmoke = vi.fn();
    const onFire = vi.fn();
    const onHonk = vi.fn();
    const playHorn = vi.fn();
    const play = vi.fn();
    const spawnEffect = vi.fn();
    const deps = {
      state: { net: { you: null, sessionId: 'me', tick: 0, ackSeq: 0 }, spectating: true, phase: '', respawnEta: null, mode: 'interp' },
      clock: { addSample: vi.fn() },
      contacts: { pushFrame: vi.fn() },
      mines: { sync: vi.fn() },
      litZones: { sync: vi.fn() },
      burnZones: { sync: vi.fn() },
      foulZones: { sync: vi.fn() },
      drops: { sync: vi.fn() },
      countermeasure: { sync: vi.fn() },
      ownBurstRadius: () => undefined,
      ownMineRings: () => undefined,
      radar: { onSweepSample: vi.fn(), onBlip },
      // An own-ship frame's surface (the radar-buoy hand-off rides `you`).
      ownBuffer: { push: vi.fn() },
      onOwnStats: vi.fn(),
      smoke: { onSmoke },
      fire: { onSmoke: onFire },
      foghorn: { onHonk },
      cameraCenter: () => ({ x: 0, y: 0 }),
      effects: { spawnEffect },
      audio: { play, playCue: play, playHorn },
      onSunkObserved: vi.fn(),
      onSpectate: vi.fn(),
      colors: vi.fn(() => null),
    } as unknown as RoomBindingDeps;
    bindRoom(conn, deps);
    return { sink, onBlip, onSmoke, onFire, onHonk, playHorn, play };
  }

  it('fans blip, sm and fh out of ONE frame, each to its own subsystem', () => {
    const { sink, onBlip, onSmoke, onHonk, playHorn } = setupPulses();
    sink.handler({
      t: 400, tick: 4, ackSeq: 0, spec: true, contacts: [], mines: [],
      events: [
        { k: 'blip', id: 'c1', x: 10, y: 20, heading: 0, speed: 0, cls: DEFAULT_CLASS_ID },
        { k: 'sm', x: 30, y: 40, tier: 1 },
        { k: 'fh', h: 'standard', b: 1.25, v: 2 },
      ],
    });
    expect(onBlip).toHaveBeenCalledTimes(1);
    expect(onSmoke).toHaveBeenCalledTimes(1);
    expect(onHonk).toHaveBeenCalledWith(1.25, 2, 400); // the FRAME's timestamp
    expect(playHorn).toHaveBeenCalledTimes(1);
  });

  it('fans every `sm` out to BOTH the smoke plume and the fire (cycle 162), at the frame\'s time', () => {
    // The fire decides tier itself (render/fire.ts spawns only for tier 2), so
    // the binding hands it every pulse, exactly as it hands smoke every pulse.
    const { sink, onSmoke, onFire } = setupPulses();
    const light = { k: 'sm', x: 30, y: 40, tier: 1 };
    const heavy = { k: 'sm', x: 50, y: 60, tier: 2 };
    sink.handler({ t: 400, tick: 4, ackSeq: 0, spec: true, contacts: [], mines: [], events: [light, heavy] });
    expect(onSmoke.mock.calls).toEqual([[light, 400], [heavy, 400]]);
    expect(onFire.mock.calls).toEqual([[light, 400], [heavy, 400]]);
  });

  it('a honk plays on its OWN path — never through the short-tone table', () => {
    // A horn is ~1.8s and multi-layered; `play()` is the 150ms-capped ToneSpec
    // path (amendment 57). Routing a honk through it would silently truncate it.
    const { sink, play, playHorn } = setupPulses();
    sink.handler({ t: 400, tick: 4, ackSeq: 0, spec: true, contacts: [], mines: [], events: [{ k: 'fh', h: 'standard', b: 0, v: 1 }] });
    expect(playHorn).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
  });
});

// --- THE SOUND MAP (Story 4.7) — the ocean's world cues ---------------------
//
// Five call sites, one contract: a cue rides an event this client ALREADY
// received through the perception boundary, at a position it has ALREADY drawn,
// and it is placed relative to where the player is listening from. Nothing here
// is new information — a modified client that deleted the whole family would
// learn nothing it did not have — which is exactly why panning it is free.
//
// The disclosure half of the story (a fog kill stays silent) is pinned in the
// `sunk` suite above, beside the plume rule it shares.

describe('the sound map (Story 4.7) — placement, suppression, and the tone floor', () => {
  /** Every tone id played, in order (the family/exclusivity assertions). */
  const ids = (play: ReturnType<typeof vi.fn>): string[] => play.mock.calls.map(([id]) => id as string);
  /** The opts of the FIRST call carrying tone id `want`. */
  const optsOf = (play: ReturnType<typeof vi.fn>, want: string): { pan: number; gain: number } =>
    play.mock.calls.find(([id]) => id === want)?.[1] as { pan: number; gain: number };
  /** ...and of the LAST one (the two-cues-in-a-row placement assertions). */
  const lastOptsOf = (play: ReturnType<typeof vi.fn>, want: string): { pan: number; gain: number } =>
    [...play.mock.calls].reverse().find(([id]) => id === want)?.[1] as { pan: number; gain: number };

  it('an ENEMY muzzle flash reports — attenuated, and panned toward the flash', () => {
    const { sink, play } = setupWater();
    // Own hull at the origin; the flash is well off to starboard, on the 6/12
    // rung — half the audio reach, which is the full radar range (epic-9
    // amendment 103).
    sink.handler(victimFrame([{ k: 'mz', x: (CONFIG.vision.radar * 6) / 12, y: 0 }], {}));
    expect(ids(play)).toEqual(['mainBatteryWorld']);
    const opts = optsOf(play, 'mainBatteryWorld');
    expect(opts.pan).toBeCloseTo(0.5 * CLIENT_CONFIG.audio.panMax, 5); // half a reach to starboard
    // Story 10.13: half the reach away — the recipe's distance shaping does the rest.
    expect((opts as unknown as { distance01: number }).distance01).toBeCloseTo(0.5, 5);
  });

  it('...and to PORT the pan flips sign, so the ear is pointed at the mark the eye can find', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'mz', x: -(CONFIG.vision.radar * 6) / 12, y: 0 }], {}));
    expect(optsOf(play, 'mainBatteryWorld').pan).toBeLessThan(0);
  });

  it('OUR OWN gun is not double-sounded: a flash on our own hull is silent', () => {
    // `fireGun`/`fireCannon` already sounded this shot at the instant we fired
    // it. `mz` carries no shooter id (amendment 19), so hull proximity is the
    // only discriminator available — and the correct one.
    const { sink, play, spawnEffect } = setupWater();
    sink.handler(victimFrame([{ k: 'mz', x: 0, y: 0 }], {}));
    expect(spawnEffect).toHaveBeenCalledWith('muzzle', 0, 0); // the flash still draws
    expect(ids(play)).toEqual([]); // ...but says nothing
  });

  it('a cue FARTHER AWAY is placed farther than a near one, and never past the reach', () => {
    const { sink, play } = setupWater();
    // Two frames a full floor apart, so the rate limit is not what is being
    // measured — and both well clear of the own hull, so neither is suppressed.
    sink.handler(victimFrame([{ k: 'mz', x: 200, y: 0 }], {}, { t: 1000 }));
    sink.handler(victimFrame([{ k: 'mz', x: 640, y: 0 }], {}, { t: 1000 + CLIENT_CONFIG.gunnery.hitCallToneFloorMs }));
    const [near, far] = play.mock.calls.map(([, o]) => (o as { distance01: number }).distance01);
    expect(far).toBeGreaterThan(near);
    expect(far).toBeLessThanOrEqual(1);
  });

  it('HIT AND MISS ARE OPPOSITE CUES: a connecting boom impacts, a falling one splashes', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'boom', id: 's1', hit: 'foe', x: 200, y: 0 }], {}, { t: 1000 }));
    expect(ids(play)).toEqual(['steelHit']);
    sink.handler(victimFrame([{ k: 'boom', id: 's2', x: 210, y: 0 }], {}, { t: 2000 }));
    expect(ids(play)).toEqual(['steelHit', 'splash']);
  });

  it('our own FALL OF SHOT splashes too — bracket-and-walk is audible through fog', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'sp', id: 'me', x: 400, y: 100 }], {}));
    expect(ids(play)).toEqual(['splash']);
  });

  it('a BURST thuds on the impact family — the second half of report-then-boom', () => {
    const { sink, play } = setupEvents();
    sink.handler(eventFrame({ k: 'burst', id: 'shell-7', x: 300, y: -120 }));
    expect(ids(play)).toEqual(['steelHit']);
  });

  it('the boom and the burst SHARE the impact floor — one detonation, one thud', () => {
    // A gun shell bursting on a hull emits both in the same frame; they are one
    // fact about one point, and two overlapping sawtooth punches are a smear.
    const { sink, play } = setupWater();
    sink.handler(victimFrame([
      { k: 'boom', id: 's1', hit: 'foe', x: 120, y: 0 },
      { k: 'burst', id: 's1', x: 120, y: 0 },
    ], {}));
    expect(ids(play)).toEqual(['steelHit']);
  });

  it('...but the families are INDEPENDENT: a burst never silences a report', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([
      { k: 'mz', x: 300, y: 0 },
      { k: 'burst', id: 's1', x: 320, y: 0 },
      { k: 'boom', id: 's2', x: 340, y: 0 },
    ], {}));
    expect([...ids(play)].sort()).toEqual(['mainBatteryWorld', 'splash', 'steelHit']);
  });

  it('a rapid salvo collapses to ONE cue per family per floor — read from CONFIG, not a literal', () => {
    const floor = CLIENT_CONFIG.gunnery.hitCallToneFloorMs; // the ratified same-source grammar
    const { sink, play } = setupWater();
    sink.handler(victimFrame([
      { k: 'mz', x: 300, y: 0 },
      { k: 'mz', x: 320, y: 40 },
      { k: 'mz', x: 340, y: -40 },
    ], {}, { t: 10_000 }));
    expect(ids(play)).toEqual(['mainBatteryWorld']);
    // Still inside the floor: silent.
    sink.handler(victimFrame([{ k: 'mz', x: 360, y: 0 }], {}, { t: 10_000 + floor - 1 }));
    expect(ids(play)).toEqual(['mainBatteryWorld']);
    // The floor has elapsed against the FRAME's server clock: heard again.
    sink.handler(victimFrame([{ k: 'mz', x: 380, y: 0 }], {}, { t: 10_000 + floor }));
    expect(ids(play)).toEqual(['mainBatteryWorld', 'mainBatteryWorld']);
  });

  it('the listener is the OWN HULL while we have one', () => {
    const { sink, play } = setupWater();
    // Hull and mark at the SAME point, 300u from the world origin: a cue placed
    // against anything but the hull (the origin, the camera) would pan off
    // centre. A boom, not a flash — a flash there would be our own fire.
    sink.handler(victimFrame([{ k: 'boom', id: 's1', x: 300, y: 0 }], { x: 300, y: 0 }));
    expect(optsOf(play, 'splash').pan).toBe(0);
  });

  it('...and the CAMERA CENTRE once we do not — the shipped foghorn precedent', () => {
    // World cues keep sounding while spectating: you are watching the water, and
    // every mark they point at is still being drawn (honkBearing's own rule).
    const { sink, play } = setupWater(null, { x: 400, y: 0 });
    sink.handler(victimFrame([{ k: 'boom', id: 's1', x: 400, y: 0 }], null));
    expect(optsOf(play, 'splash').pan).toBe(0); // on top of the camera, not of the origin
  });

  // --- THE VICTIM'S OWN HULL (review gate, amendment 37) --------------------
  //
  // Ordnance that resolved on OUR hull is already felt exactly once, in
  // flushDamage's per-frame aggregate: one shake at the summed magnitude and
  // one cue. Stacking a full-gain, dead-centre world cue on top of it is the
  // smear amendment 37 exists to prevent — on the most common combat event in
  // the game.

  it('a boom that hit US is NOT double-sounded — the damage aggregate is the cue', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'boom', id: 's1', hit: 'me', x: 0, y: 0 }], {}));
    expect(ids(play)).toEqual([]);
  });

  it('...while a boom on an ENEMY hull still thuds', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'boom', id: 's1', hit: 'foe', x: 120, y: 0 }], {}));
    expect(ids(play)).toEqual(['steelHit']);
  });

  it('the own-hull BURST is the same occurrence, and is silent too', () => {
    // A gun shell bursting on our own hull emits `burst` at the clicked point,
    // which is our hull. The damage we are about to feel IS that event.
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'burst', id: 's1', x: 0, y: 0 }], {}));
    expect(ids(play)).toEqual([]);
  });

  it('...but a burst out on the water still thuds', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'burst', id: 's1', x: 300, y: -120 }], {}));
    expect(ids(play)).toEqual(['steelHit']);
  });

  // --- THE STALE OWN POSE (review gate) -------------------------------------
  //
  // `net.you` is never cleared on death, so the wreck's last pose survives the
  // whole spectate period. Both audio consumers of "where am I" must ask
  // whether we have a LIVE hull, not merely whether a pose is on hand.

  it('SPECTATING: a cue is placed from the CAMERA, never from the stale wreck pose', () => {
    const { sink, play } = setupWater(null, { x: 0, y: 0 });
    // Alive, far to starboard of the camera...
    sink.handler(victimFrame([], { x: 500, y: 0 }, { t: 1000 }));
    // ...then dead: a spec frame carries no `you`, so the 500u pose persists.
    sink.handler(victimFrame([{ k: 'boom', id: 's1', x: 400, y: 0 }], null, { t: 2000 }));
    // From the camera the mark is to STARBOARD; from the wreck it would be to port.
    expect(optsOf(play, 'splash').pan).toBeGreaterThan(0);
  });

  it('SPECTATING: a flash near where we sank is NOT mistaken for our own gun', () => {
    // Own-fire suppression exists because `fireGun` already sounded the shot.
    // A spectator fires nothing, so suppressing here silences an enemy gun for
    // the whole spectate period — flash drawn, no report.
    const { sink, play, spawnEffect } = setupWater(null, { x: 0, y: 0 });
    sink.handler(victimFrame([], { x: 500, y: 0 }, { t: 1000 }));
    sink.handler(victimFrame([{ k: 'mz', x: 500, y: 0 }], null, { t: 2000 }));
    expect(spawnEffect).toHaveBeenCalledWith('muzzle', 500, 0);
    expect(ids(play)).toEqual(['mainBatteryWorld']);
  });

  // --- THE SUPPRESSION BALL IS THE BLAST, NOT THE HULL (review gate) ---------
  //
  // The own-hull burst suppression exists for ONE reason: a burst centred on us
  // is the same occurrence as the damage we are already feeling this frame, and
  // `damage`/`burn` is that occurrence's one cue. So the question it must ask is
  // "could this burst be the one I am feeling", which is a BLAST-RADIUS test.
  // Keyed on a hull-length ball instead (124u, four times the widest base blast
  // in the game) it silenced detonations that never touched us at all.

  it('a burst 100u off our beam THUDS — it never touched us, so there is nothing to double', () => {
    const { sink, play } = setupWater();
    // 100u from the hull: no `dmg`, no `boom` on us, a ring filling the screen.
    sink.handler(victimFrame([{ k: 'burst', id: 's1', x: 100, y: 0 }], {}));
    expect(ids(play)).toEqual(['steelHit']);
  });

  it('...and just OUTSIDE the base blast radius it still thuds', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'burst', id: 's1', x: CONFIG.gun.burstRadius + 1, y: 0 }], {}));
    expect(ids(play)).toEqual(['steelHit']);
  });

  it('...while INSIDE it stays silent — that one really is the damage we are feeling', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'burst', id: 's1', x: CONFIG.gun.burstRadius - 1, y: 0 }], {}));
    expect(ids(play)).toEqual([]);
  });

  it('an OWN-correlated burst suppresses at ITS OWN effective radius, not the CONFIG base', () => {
    // The same seam that sizes the ring (deps.ownBurstRadius) sizes the silence,
    // so a FRAGMENTATION-widened blast we are standing in never double-sounds.
    const { sink, play } = setupWater(null, { x: 0, y: 0 }, 60);
    sink.handler(victimFrame([{ k: 'burst', id: 's1', x: 40, y: 0 }], {}));
    expect(ids(play)).toEqual([]);
  });

  // --- THE SHOOTER'S OWN FALL OF SHOT OUTRANKS PUBLIC WORLD NOISE -----------
  //
  // `sp` exists precisely so a shooter's own misses render through fog and
  // bracket-and-walk works (FR16, amendment 16). It is the one splash carrying
  // information the client cannot otherwise obtain, so it must never be eaten by
  // an enemy's splash that the player can already see.

  it('an enemy splash does NOT starve our own fall of shot inside the floor', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'boom', id: 's1', x: 200, y: 0 }], {}, { t: 1000 }));
    expect(ids(play)).toEqual(['splash']);
    // Inside the floor, our own miss lands elsewhere.
    sink.handler(victimFrame([{ k: 'sp', id: 'me', x: -400, y: 0 }], {}, { t: 1000 + CLIENT_CONFIG.gunnery.hitCallToneFloorMs - 1 }));
    expect(ids(play)).toEqual(['splash', 'splash']);
    expect(lastOptsOf(play, 'splash').pan).toBeLessThan(0); // ...and it is placed at OUR miss
  });

  it('...but our own misses still floor against EACH OTHER — one shooter, one source', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'sp', id: 'me', x: 300, y: 0 }], {}, { t: 1000 }));
    sink.handler(victimFrame([{ k: 'sp', id: 'me', x: 320, y: 0 }], {}, { t: 1000 + CLIENT_CONFIG.gunnery.hitCallToneFloorMs - 1 }));
    expect(ids(play)).toEqual(['splash']);
  });

  it('the SAME miss arriving on both rows still sounds ONCE — same point, same frame', () => {
    // A shooter who can SEE their own miss receives the public `boom` and the
    // self-private `sp` in one frame at byte-identical coordinates. Two floors
    // no longer collapse that pair, so the point-identity claim does — the same
    // rule that keeps the two rows from stacking two splash MARKS.
    const { sink, play } = setupWater();
    sink.handler(victimFrame([
      { k: 'boom', id: 's1', x: 400, y: 100 },
      { k: 'sp', id: 'me', x: 400, y: 100 },
    ], {}));
    expect(ids(play)).toEqual(['splash']);
  });

  it('...and a SILENCED public row never eats the point on its way out', () => {
    // The order inside splashTone is load-bearing: floor, then claim, then cue.
    // Here an enemy splash spends the public floor, so the `boom` half of our own
    // visible miss is refused a moment later — if that refusal still claimed the
    // point, the self-private `sp` behind it would find nothing to claim and the
    // shooter's own miss would go silent. That is the starvation the separate
    // floors exist to close, re-entering through the back door.
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'boom', id: 's0', x: 100, y: 0 }], {}, { t: 1000 }));
    expect(ids(play)).toEqual(['splash']);
    sink.handler(victimFrame([
      { k: 'boom', id: 's1', x: 400, y: 100 },
      { k: 'sp', id: 'me', x: 400, y: 100 },
    ], {}, { t: 1000 + CLIENT_CONFIG.gunnery.hitCallToneFloorMs - 1 }));
    expect(ids(play)).toEqual(['splash', 'splash']); // ours is heard
  });

  // --- THE SINKING HULL IS STILL OURS (Story 5.2 review fix) ----------------
  //
  // `hasLiveOwnHull` asks "do we have a hull on the water", and until this fix
  // it answered with the raw `you.alive` — which amendment 11 flips FALSE at
  // sink-entry, five seconds before the hull actually goes down. The audible
  // result was on every single shot of the beat this story exists to create:
  // `handleShell`'s own-fire crack still fired (its `nearOwnShip` test is
  // position-only) while `handleMuzzle`'s suppression let go, so the SAME round
  // also played the distant `gunReport` world tone from ~0 m away.

  /** Our own ship, mid-window: dead by the wire's reckoning, still on the water. */
  const sinkingYou = (t: number) => ({ alive: false, sinkingUntil: t + CONFIG.ship.sinkingWindowMs });

  it('ONE SHOT, ONE REPORT while we are going down — the shot must not double-sound', () => {
    // A CLAIMED own shot (review P12: an unclaimed near-hull shell makes no own sound).
    const { sink, play } = setupWater('gun');
    // Our own gun-family shell reveals on our own hull and the server's public
    // `mz` lands on the same point in the same frame — exactly what a shot from
    // a sinking hull produces.
    sink.handler(victimFrame([
      { k: 'shell', id: 's1', x: 0, y: 0, vx: 40, vy: 0 },
      { k: 'mz', x: 0, y: 0 },
    ], sinkingYou(1000)));
    expect(ids(play)).toEqual(['mainBattery']); // the close report, and NOTHING else
  });

  it('...while an enemy gun firing elsewhere is still reported, sinking or not', () => {
    // The suppression must not widen into a blanket silence: it is keyed on our
    // own hull, and this flash is 330u away from it.
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'mz', x: 330, y: 0 }], sinkingYou(1000)));
    expect(ids(play)).toEqual(['mainBatteryWorld']);
  });

  it('the EAR stays on the sinking hull, and does not jump to the camera', () => {
    // listenerPos shares the predicate. Hull and mark at the same point, 300u
    // off the camera at the origin: placed against the camera this would pan
    // hard to starboard, and against the hull it is dead centre.
    const { sink, play } = setupWater(null, { x: 0, y: 0 });
    sink.handler(victimFrame(
      [{ k: 'boom', id: 's1', x: 300, y: 0 }],
      { ...sinkingYou(1000), x: 300, y: 0 },
    ));
    expect(optsOf(play, 'splash').pan).toBe(0);
  });

  it('but a burst on our SINKING hull still thuds — amendment 12 leaves nothing to double', () => {
    // `inOwnBlast` deliberately does NOT take the widened predicate. Its whole
    // job is "could this be the damage I am already feeling this frame", and a
    // sinking hull feels none: damage on it is a total no-op (amendment 12), so
    // there is no `dmg`, no shake and no `damage` cue to smear against. Silence
    // here would be a ring filling the screen with nothing to hear — the lie the
    // function's own docstring rejects.
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'burst', id: 's1', x: 0, y: 0 }], sinkingYou(1000)));
    expect(ids(play)).toEqual(['steelHit']);
  });

  it('...and on a LIVE hull it is still silent — the damage aggregate is the cue', () => {
    const { sink, play } = setupWater();
    sink.handler(victimFrame([{ k: 'burst', id: 's1', x: 0, y: 0 }], {}));
    expect(ids(play)).toEqual([]);
  });

  it('SPECTATING is still the hard stop: a stale sinking `you` conns nothing', () => {
    // `net.you` is never cleared, so a spec frame arriving mid-window (the
    // amendment 17 truncation) leaves a `sinkingUntil` in the future on a hull
    // we no longer have. The ear must be back on the camera and the enemy's gun
    // must be audible again.
    const { sink, play } = setupWater(null, { x: 0, y: 0 });
    sink.handler(victimFrame([], { ...sinkingYou(1000), x: 500, y: 0 }, { t: 1000 }));
    sink.handler(victimFrame([{ k: 'mz', x: 500, y: 0 }], null, { t: 2000 }));
    expect(ids(play)).toEqual(['mainBatteryWorld']);
  });
});

// --- Story 6.3: the cohort-collapse signal -----------------------------------
//
// `rq` is the ONE channel that tells a client its lobby is gone. The whole
// reason it exists is that a socket close cannot say it: the normal end-of-match
// disconnect closes the socket too, and that one must keep landing home and
// WAITING for input. So these pin both directions — the signal routes, and
// nothing else does.

/**
 * A Colyseus 0.18 room SIGNAL, faithfully: callable to register, with its own
 * `remove` for unregistration. VERIFIED against the installed
 * @colyseus/sdk 0.18.2 (`build/core/signal.mjs:27-44` — `createSignal` hangs
 * `remove`/`once`/`clear` off the register function), not assumed.
 */
interface SignalFake<C> {
  (cb: C): void;
  remove: (cb: C) => void;
  handlers: C[];
}

function signalFake<C>(): SignalFake<C> {
  const handlers: C[] = [];
  const reg = ((cb: C) => void handlers.push(cb)) as SignalFake<C>;
  reg.handlers = handlers;
  reg.remove = (cb: C) => {
    const i = handlers.indexOf(cb);
    if (i >= 0) handlers.splice(i, 1);
  };
  return reg;
}

interface MsgRoom {
  onMessage: (type: string, cb: (msg: unknown) => void) => () => void;
  onError: SignalFake<(code: number, message?: string) => void>;
  onLeave: SignalFake<(code: number) => void>;
  onDrop: SignalFake<() => void>;
  onReconnect: SignalFake<() => void>;
  fire: (type: string, msg: unknown) => void;
  fireLeave: (code: number) => void;
  fireDrop: () => void;
  /** How many callbacks the room is still holding, across every channel. */
  liveHandlers: () => number;
}

/**
 * A fake room that actually delivers messages (the shared one drops them) —
 * and, since the Story 6.3 review gate, one that models the SDK's REMOVAL
 * surface too: `onMessage` hands back the unbind function 0.18.2 really
 * returns (`Room.onMessage` → `onMessageHandlers.on()`, @colyseus/sdk 0.18.2
 * build/Room.mjs:170-171 over build/core/nanoevents.mjs:37-40), and the four
 * signals expose `remove`. Without that the disposal tests below would only
 * ever exercise the latch.
 */
function msgRoom(): MsgRoom {
  const handlers = new Map<string, Set<(msg: unknown) => void>>();
  const onError = signalFake<(code: number, message?: string) => void>();
  const onLeave = signalFake<(code: number) => void>();
  const onDrop = signalFake<() => void>();
  const onReconnect = signalFake<() => void>();
  const signals = [onError, onLeave, onDrop, onReconnect];
  return {
    onMessage: (type, cb) => {
      const set = handlers.get(type) ?? new Set<(msg: unknown) => void>();
      set.add(cb);
      handlers.set(type, set);
      return () => void set.delete(cb);
    },
    onError,
    onLeave,
    onDrop,
    onReconnect,
    fire: (type, msg) => {
      for (const cb of [...(handlers.get(type) ?? [])]) cb(msg);
    },
    fireLeave: (code) => {
      for (const cb of [...onLeave.handlers]) cb(code);
    },
    fireDrop: () => {
      for (const cb of [...onDrop.handlers]) cb();
    },
    liveHandlers: () =>
      [...handlers.values()].reduce((n, set) => n + set.size, 0) +
      signals.reduce((n, sig) => n + sig.handlers.length, 0),
  };
}

/** `early` models the pre-bind capture: what the server sent before the game was
 *  built lands in the holder rather than on a binding that does not exist yet. */
function setupSignals(early: { messages: unknown[]; bound: boolean } = { messages: [], bound: false }, spies: { sawFrame?: (t: number) => void; sawResults?: (m: unknown) => void } = {}) {
  const room = msgRoom();
  const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
  const conn = { room, welcome: {}, sink, early } as unknown as Connection;
  const onRequeue = vi.fn();
  const onRoomLeave = vi.fn();
  const onResults = vi.fn(spies.sawResults);
  const onDrop = vi.fn();
  const addSample = vi.fn(spies.sawFrame);
  const deps = {
    // The frame surface, so the SINK can be exercised alongside the messages
    // (it is a binding too — a mutable field rather than a registration).
    state: { net: { you: null, tick: 0, ackSeq: 0 }, spectating: false, phase: '', respawnEta: null, mode: 'interp', matchOver: false },
    clock: { addSample },
    ownBuffer: { clear: vi.fn(), push: vi.fn() },
    predictor: { forceSnap: vi.fn(), onServerState: vi.fn() },
    radar: { onSweepSample: vi.fn() },
    contacts: { pushFrame: vi.fn() },
    mines: { sync: vi.fn() },
    ownBurstRadius: () => undefined,
    ownMineRings: () => undefined,
    litZones: { sync: vi.fn() },
    burnZones: { sync: vi.fn() },
    foulZones: { sync: vi.fn() },
    drops: { sync: vi.fn() },
    countermeasure: { sync: vi.fn() },
    onOwnStats: vi.fn(),
    onOwnSpawn: vi.fn(),
    audio: { play: vi.fn(), playCue: vi.fn(), playHorn: vi.fn() },
    colors: vi.fn(() => null),
    onRequeue,
    onRoomLeave,
    onResults,
    onDrop,
  } as unknown as RoomBindingDeps;
  const unbind = bindRoom(conn, deps);
  return { room, sink, unbind, onRequeue, onRoomLeave, onResults, onDrop, addSample, deps, early };
}

describe('bindRoom — the requeue signal', () => {
  it('routes `rq` to deps.onRequeue, once, carrying the reason verbatim', () => {
    const { room, onRequeue } = setupSignals();
    room.fire(MSG.requeue, { reason: 'cohortLost' });
    expect(onRequeue).toHaveBeenCalledTimes(1);
    expect(onRequeue).toHaveBeenCalledWith({ reason: 'cohortLost' });
  });

  // THE PIN THE WHOLE CHANNEL EXISTS FOR: the ordinary match end is
  // results-then-disconnect, and NEITHER may auto-requeue anybody. Without a
  // separate signal the client would have to guess from the socket close, and
  // every finished match would fling the player into a new queue.
  it('a normal match end — results, then the room disconnects — never requeues', () => {
    const { room, onRequeue, onRoomLeave, onResults } = setupSignals();
    room.fire(MSG.results, { winnerId: 'a', rows: [] });
    room.fireLeave(1000);
    expect(onResults).toHaveBeenCalledTimes(1);
    expect(onRoomLeave).toHaveBeenCalledTimes(1);
    expect(onRequeue).not.toHaveBeenCalled();
  });

  it('a bare disconnect with no signal in front of it never requeues either', () => {
    const { room, onRequeue, onRoomLeave } = setupSignals();
    room.fireLeave(4000);
    expect(onRoomLeave).toHaveBeenCalledTimes(1);
    expect(onRequeue).not.toHaveBeenCalled();
  });

  // --- Story 6.7: the results that arrived before the binding did ------------

  it('REPLAYS a `results` that landed before bindRoom attached (the resume ordering)', () => {
    // Core awaits the reconnection deferred's resolve before calling
    // `onReconnect`, so on a fresh-page resume ArenaRoom's `lastResults` re-send
    // goes out FIRST and the welcome second — and the client cannot bind until
    // the welcome has built the Game. `results` is a ONE-SHOT with no next tick
    // to say it again, so without the replay a captain resuming into the results
    // window would never see the final table at all.
    const msg = { winnerId: 'a', rows: [] };
    const { onResults, deps, early } = setupSignals({ messages: [{ results: msg }], bound: false });
    expect(onResults).toHaveBeenCalledTimes(1);
    expect(onResults).toHaveBeenCalledWith(msg);
    // Through the SAME two statements the live handler uses, so a replayed
    // message and a live one cannot come to mean different things.
    expect((deps as unknown as { state: { matchOver: boolean } }).state.matchOver).toBe(true);
    // Consumed once: the holder is emptied and stands down, so a later bind can
    // never re-open a stale table.
    expect(early.messages).toEqual([]);
    expect(early.bound).toBe(true);
  });

  it('replays NOTHING when the holder is empty — the ordinary join is untouched', () => {
    const { onResults, early } = setupSignals();
    expect(onResults).not.toHaveBeenCalled();
    expect(early.bound).toBe(true);
  });

  it('replays the frames of the wait in the order they came, results in their place, ahead of any live frame', () => {
    const seen: unknown[] = [];
    const f = [ownFrame(1, 1), ownFrame(2, 2), ownFrame(3, 3), ownFrame(4, 4)].map((frame, i) => ({ ...(frame as object), t: 1000 + i * 50 }));
    const results = { winnerId: 'a', rows: [] };
    const early = { messages: [{ frame: f[0] }, { frame: f[1] }, { results }, { frame: f[2] }] as unknown[], bound: false };
    const { sink } = setupSignals(early, { sawFrame: (t) => seen.push(t), sawResults: (m) => seen.push(m) });
    sink.handler(f[3]);
    expect(seen).toEqual([f[0].t, f[1].t, results, f[2].t, f[3].t]);
  });

  it('a replayed message that throws costs that message alone', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const seen: number[] = [];
    const f = [ownFrame(1, 1), ownFrame(2, 2)].map((frame, i) => ({ ...(frame as object), t: 1000 + i * 50 }));
    setupSignals({ messages: f.map((frame) => ({ frame })), bound: false }, {
      sawFrame: (t) => {
        seen.push(t);
        if (t === f[0].t) throw new Error('bad frame');
      },
    });
    expect(seen).toEqual([f[0].t, f[1].t]);
    vi.restoreAllMocks();
  });

  // The collapse's real shape on the wire: signal first, socket close a beat
  // behind it. Both land, and both are delivered — the LATCH that turns them
  // into exactly one join lives in app/requeue.ts, not here.
  it('the collapse delivers both: the signal, then the disconnect behind it', () => {
    const { room, onRequeue, onRoomLeave } = setupSignals();
    room.fire(MSG.requeue, { reason: 'cohortLost' });
    room.fireLeave(1000);
    expect(onRequeue).toHaveBeenCalledTimes(1);
    expect(onRoomLeave).toHaveBeenCalledTimes(1);
  });
});

// --- Story 6.3 review gate: the bindings are a DISPOSER -----------------------
//
// THE RACE IS DELIBERATE, so the abandoned room is not hypothetical. The
// requeue chain races `room.leave()` against a 1000ms timeout, so a hung leave
// has the client tear down the Pixi app and rebuild the home screen WHILE THE
// OLD ROOM IS STILL LIVE AND CONNECTED. Every callback bindRoom registers is
// closed over that destroyed game and stage: a late results/sunk/frame/leave
// would paint match chrome (results modal, banners, kill feed) over the fresh
// port, and it compounds across repeated collapses.
//
// So bindRoom hands back a disposer, main.ts pushes it onto `Game.disposers`,
// and `endSession()` — which already drains them synchronously — tears the
// bindings down with everything else.

describe('bindRoom — the disposer', () => {
  it('after disposal, nothing the old room delivers reaches the handlers', () => {
    const { room, sink, unbind, onRequeue, onRoomLeave, onResults, onDrop, addSample } = setupSignals();

    // Control: every channel is live BEFORE the disposer runs.
    room.fire(MSG.results, { winnerId: 'a', rows: [] });
    room.fire(MSG.requeue, { reason: 'cohortLost' });
    room.fireDrop();
    sink.handler(ownFrame(0, 0));
    expect(onResults).toHaveBeenCalledTimes(1);
    expect(onRequeue).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(addSample).toHaveBeenCalledTimes(1);

    unbind();

    // ...and dead after it. This is the whole defect: the abandoned room keeps
    // delivering, and its callbacks must have become nobody's business.
    room.fire(MSG.results, { winnerId: 'b', rows: [] });
    room.fire(MSG.requeue, { reason: 'cohortLost' });
    room.fireLeave(1000);
    room.fireDrop();
    sink.handler(ownFrame(10, 10));
    expect(onResults).toHaveBeenCalledTimes(1);
    expect(onRequeue).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(addSample).toHaveBeenCalledTimes(1);
    expect(onRoomLeave).not.toHaveBeenCalled();
  });

  it('really UNREGISTERS through the SDK rather than only latching', () => {
    // The latch alone would leave every callback attached to a room that keeps
    // firing them forever. 0.18.2 can undo all of it (onMessage returns an
    // unbind fn; the signals expose remove), so the room must end up empty.
    const { room, unbind } = setupSignals();
    expect(room.liveHandlers()).toBeGreaterThan(0);
    unbind();
    expect(room.liveHandlers()).toBe(0);
  });

  it('is idempotent — a second call removes nothing else and never throws', () => {
    // Not tidiness: the SDK's own EventEmitter.remove() CORRUPTS its list when
    // handed a callback it no longer holds (indexOf -1 -> it pops the LAST
    // handler, i.e. somebody else's). A disposer that ran twice could tear
    // down a NEW binding's listener on the same emitter.
    const { room, unbind } = setupSignals();
    unbind();
    const other = () => undefined;
    room.onLeave(other);
    expect(() => unbind()).not.toThrow();
    expect(room.onLeave.handlers).toEqual([other]);
  });

  it('the LATCH covers a registration that hands back no way to undo it', () => {
    // Defence in depth for a lenient/future SDK shape: a room whose onMessage
    // returns nothing and whose signals carry no `remove`. The handler is
    // still attached — and must still be inert.
    const handlers = new Map<string, (msg: unknown) => void>();
    const room = {
      onMessage: (type: string, cb: (msg: unknown) => void) => void handlers.set(type, cb),
      onError: () => undefined,
      onLeave: () => undefined,
      onDrop: () => undefined,
      onReconnect: () => undefined,
    };
    const sink: { handler: (f: unknown) => void } = { handler: () => undefined };
    const conn = { room, welcome: {}, sink, early: { messages: [], bound: false } } as unknown as Connection;
    const onRequeue = vi.fn();
    const deps = { state: { net: {}, matchOver: false }, onRequeue } as unknown as RoomBindingDeps;

    const unbind = bindRoom(conn, deps);
    handlers.get(MSG.requeue)?.({ reason: 'cohortLost' });
    expect(onRequeue).toHaveBeenCalledTimes(1);

    unbind();
    handlers.get(MSG.requeue)?.({ reason: 'cohortLost' });
    expect(onRequeue).toHaveBeenCalledTimes(1); // still attached, now inert
  });
});


// STORY 8.15: the machine gun's stream shells are claimed per shell off the
// held level (`ownStreamWeapon`, sim/ownFire.ts `claimStream`) — NEVER off the
// one-shot click latch, which stays whole for the weapon that will use it.
describe('own-fire correlation (Story 8.15) — the machine gun stream and the flak gun', () => {
  const MG = (id: string) => ({ k: 'shell' as const, id, x: 0, y: 0, vx: 500, vy: 0, t: 900, w: 'mg' as const });

  it('EVERY own `w: mg` reveal on our hull claims the stream, and the click latch is untouched', () => {
    const { sink, onShell, deps, ownFireWeapon } = setupWater('gun');
    const stream = vi.fn((): OwnFire => 'machineGun');
    (deps as { ownStreamWeapon?: () => OwnFire }).ownStreamWeapon = stream;
    sink.handler(victimFrame([MG('m1')], {}));
    sink.handler(victimFrame([MG('m2')], {}));
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }), 'machineGun', 'machineGun');
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 'm2' }), 'machineGun', 'machineGun');
    expect(stream).toHaveBeenCalledTimes(2);
    expect(ownFireWeapon).not.toHaveBeenCalled();
  });

  it('with no stream held, a `w: mg` reveal on our hull is NOT ours: no near-hull fallback, no own crack (an ENEMY tracer on our bow)', () => {
    const { sink, onShell, play, deps, ownFireWeapon } = setupWater('gun');
    (deps as { ownStreamWeapon?: () => OwnFire }).ownStreamWeapon = () => null;
    sink.handler(victimFrame([MG('m1')], {}));
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }), null, null);
    expect(play).not.toHaveBeenCalled();
    expect(ownFireWeapon).not.toHaveBeenCalled(); // the click latch stays whole
  });

  it('Story 10.13: every own secondary round barks the SECONDARIES cue (no salvo floor on a stream)', () => {
    const { sink, play, deps } = setupWater('gun');
    (deps as { ownStreamWeapon?: () => OwnFire }).ownStreamWeapon = () => 'machineGun';
    sink.handler(victimFrame([MG('m1')], {}));
    sink.handler(victimFrame([MG('m2')], {}));
    expect(play.mock.calls.map(([id]) => id)).toEqual(['secondaries', 'secondaries']);
  });

  it('Story 10.13: an `mz` beside a SEEN secondary round in the same frame reports as secondaries; alone, as the main battery', () => {
    const far = 600; // well clear of our own hull at the origin
    const enemyMg = { ...MG('e1'), x: far + 10, y: 0 };
    const paired = setupWater();
    paired.sink.handler(victimFrame([{ k: 'mz', x: far, y: 0 }, enemyMg], {}));
    expect(paired.play.mock.calls.map(([id]) => id)).toEqual(['secondariesWorld']);
    const alone = setupWater();
    alone.sink.handler(victimFrame([{ k: 'mz', x: far, y: 0 }], {}));
    expect(alone.play.mock.calls.map(([id]) => id)).toEqual(['mainBatteryWorld']);
  });

  it('a flak click latch dresses the flak shell as ours (it may size its own ring)', () => {
    const { sink, onShell } = setupWater('flak');
    sink.handler(victimFrame([{ k: 'shell', id: 'f1', x: 0, y: 0, vx: 500, vy: 0, t: 900, w: 'flak' }], {}));
    expect(onShell).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1' }), 'flak', 'flak');
  });
});

describe('the AIRDROP channel (Story 10.9) — FrameMsg.drops + the `dp` pickup', () => {
  const crate = { id: 'd1', x: 10, y: 20, c: 'xp' };

  it('adopts FrameMsg.drops into the renderer; an OMITTED key is "unchanged" (PV 113 — the crates stay), and `[]` is no crates', () => {
    const { sink, deps } = setupWater();
    sink.handler(victimFrame([], {}, { drops: [crate] }));
    expect(deps.drops.sync).toHaveBeenLastCalledWith([crate]);
    sink.handler(victimFrame([], {}));
    expect(deps.drops.sync).toHaveBeenLastCalledWith([crate]);
    sink.handler(victimFrame([], {}, { drops: [] }));
    expect(deps.drops.sync).toHaveBeenLastCalledWith([]);
  });

  it('a malformed crate is dropped whole before the renderer sees it', () => {
    const { sink, deps } = setupWater();
    const bad = { id: 'd2', x: 0, y: 0, c: 'speed' };
    const oldStat = { id: 'd3', x: 0, y: 0, c: 'armor' }; // a stat crate kind (retired, Story 12.4)
    sink.handler(victimFrame([], {}, { drops: [bad, oldStat, crate] }));
    expect(deps.drops.sync).toHaveBeenLastCalledWith([crate]);
  });

  it('a WRECK `dp` for the own id toasts its grants (one roll and a bundle) with the pickup chime (Story 10.13)', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    const g = [['armor', 3]] as const;
    const bundle = [['armor', 3], ['intel', 1], ['engines', 5]] as const;
    sink.handler(rewardFrame({ k: 'dp', id: 'me', t: 300, g }, { alive: true }));
    sink.handler(rewardFrame({ k: 'dp', id: 'me', t: 300, g: bundle }, { alive: true }));
    expect(toastLines()).toEqual([dropToastLine(g), dropToastLine(bundle)]);
    expect(play.mock.calls.map(([id]) => id)).toEqual(['airdropChime', 'airdropChime']);
  });

  it('an XP crate `dp` (no grants) chimes and shows NO toast (Story 12.4, AC 4); a junk `g` reads as none', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    sink.handler(rewardFrame({ k: 'dp', id: 'me', t: 300, g: [] }, { alive: true }));
    sink.handler(rewardFrame({ k: 'dp', id: 'me', t: 300, g: [['speed', 2], ['armor', 0]] }, { alive: true }));
    sink.handler(rewardFrame({ k: 'dp', id: 'me', t: 300 }, { alive: true }));
    expect(toastLines()).toEqual([]);
    expect(play.mock.calls.map(([id]) => id)).toEqual(['airdropChime', 'airdropChime', 'airdropChime']);
  });

  it('is suppressed while dead or spectating, and for someone else — toast and chime alike', () => {
    document.body.replaceChildren();
    const { sink, play } = setupToasts();
    const g = [['armor', 3]];
    sink.handler(rewardFrame({ k: 'dp', id: 'me', t: 300, g }, { alive: false }));
    sink.handler(rewardFrame({ k: 'dp', id: 'me', t: 300, g }, null));
    sink.handler(rewardFrame({ k: 'dp', id: 'other', t: 300, g }, { alive: true }));
    expect(toastLines()).toEqual([]);
    expect(play).not.toHaveBeenCalled();
  });
});

// --- review gate P5: a dropped connection re-seeds the binding's audio edges ---

describe('P5 — after a drop, the first resumed frame only seeds the audio edges', () => {
  it('an affliction already running and a cloud already on the water are silent after a reconnect', () => {
    const { sink, play, deps, room } = setupWater();
    (deps as unknown as { onDrop: () => void }).onDrop = vi.fn();
    (deps as unknown as { onReconnect: () => void }).onReconnect = vi.fn();
    sink.handler(victimFrame([], {})); // seeded, nothing running
    (room as unknown as { fireDrop: () => void }).fireDrop();
    const cloud = { id: 'c1', x: 50, y: 0, t0: 990, lifeMs: 60_000, r0: 10, r1: 20 };
    sink.handler(victimFrame([], { slowedUntil: 9000 }, { t: 1000, clouds: [cloud] }));
    expect(play.mock.calls.map(([id]) => id)).toEqual([]);
    sink.handler(victimFrame([], { slowedUntil: 9000, dazzledUntil: 9000 }, { t: 1050 }));
    expect(play.mock.calls.map(([id]) => id)).toEqual(['dazzled']); // a genuinely NEW edge still sounds
  });
});
