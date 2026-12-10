// SCREEN-SPACE HUD CHROME (render/hud.ts) — what is left in the module after
// Story 8.6 moved the bottom-right own-vitals cluster into the HUD bar's two
// globes: the BR chrome bar, the match-phase lines, the `IN STORM` warning and
// the victim tells, the SUNK overlay and the spectate banner.
//
// The cluster's own pins did NOT disappear with it — they moved:
//   hpGlobe.test.ts    the bands, the header value, the pulse + its shared cap,
//                      the phase integrator, railSig, repairFraction, the amber
//                      corollary's HP input and the eased hold
//   helmGlobe.test.ts  the detents, the arc angles, the speed-ladder fraction,
//                      the needle's astern sign and boost clamp, the rudder
//                      tick, and the whole helm-glyph fade
// What is NEW here is the SATELLITE COLUMN's re-anchor: `IN STORM` and the tells
// are centred above the bar's top edge instead of stacked over a dead corner.

import { describe, it, expect, afterEach } from 'vitest';
import { Container } from 'pixi.js';
import { CONFIG, DEFAULT_CLASS_ID, effectiveStats } from '@salvo/shared';
import type { MatchUx } from '../ui/phase.js';
import {
  Hud,
  type OwnStatus,
  TELL_FIT_MAX_MS,
  TELL_STYLE,
  conning,
  reloadFraction,
  stormWarnAnchor,
  tellAnchor,
  tellLine,
  tellSeconds,
  victimWindows,
} from '../render/hud.js';
import { consoleLayout } from '../render/console/layout.js';
import { monoTextWidth } from '../util/monoMeasure.js';
import { CHROME_BAR_SEGMENTS, RING_LIT_ALPHA, RING_PULSE_HZ, chromeBarSegments, ringReadout, type ChromeBarView } from '../ui/chromeBar.js';
import { abilityPressDenied } from '../sim/inputSampler.js';
import { DeniedPulse, PULSE_DURATION_MS } from '../render/deniedFire.js';
import { settings } from '../settings/store.js';
import { CLIENT_CONFIG } from '../config.js';

const V = CLIENT_CONFIG.chromeBar;
/** The floor viewport, and the clear water between the two battle consoles
 *  there — the centre column the satellite tells share with IN STORM. */
const FLOOR = { w: 1366, h: 768 };
const CENTER_CLEAR = consoleLayout(FLOOR.w, FLOOR.h).centerClear;

const stats = effectiveStats(CONFIG.shipClasses[DEFAULT_CLASS_ID]);

function ownStatus(over: Partial<OwnStatus> = {}): OwnStatus {
  return {
    hp: 80,
    repairHp: 0,
    ammo: [null, null, null, null],
    primedSlot: 0,
    alive: true,
    sinking: false,
    respawnInMs: 0,
    cls: DEFAULT_CLASS_ID,
    stats,
    loadout: ['mainBattery', 'heavyTorpedo', null, null],
    boostActive: false,
    slowedMsLeft: 0,
    dazzledMsLeft: 0,
    ...over,
  };
}

const MATCH: MatchUx = { topLine: '', tag: '', countdown: '' } as MatchUx;
/** A HIDDEN chrome bar (the pre-live gate) for frames that are about something
 *  else — the bar has its own suite below and in chromeBar.test.ts. */
const QUIET: ChromeBarView = {
  visible: false,
  afloat: 0,
  kills: 0,
  matchMs: 0,
  ring: { text: '', urgent: false },
  bounty: null,
  tier1: false,
};

describe('reloadFraction — reload progress from reloadMsLeft', () => {
  it('is 0 when idle (no reload running) and just after firing', () => {
    expect(reloadFraction(0, CONFIG.gun.reloadMs)).toBe(0); // idle / fully loaded
    expect(reloadFraction(CONFIG.gun.reloadMs, CONFIG.gun.reloadMs)).toBe(0); // just fired
  });

  it('progresses toward 1 as the reload completes', () => {
    expect(reloadFraction(CONFIG.gun.reloadMs / 2, CONFIG.gun.reloadMs)).toBeCloseTo(0.5, 9);
    expect(reloadFraction(300, 3000)).toBeCloseTo(0.9, 9); // nearly ready
  });

  it('clamps out-of-range inputs and guards a zero reload', () => {
    expect(reloadFraction(9000, 3000)).toBe(0); // over-full remaining
    expect(reloadFraction(-10, 3000)).toBe(0); // idle
    expect(reloadFraction(100, 0)).toBe(0); // zero reload -> no progress bar
  });
});

describe('conning — the third state gate (Story 5.2)', () => {
  it('is alive OR sinking, and nothing else', () => {
    expect(conning({ alive: true, sinking: false })).toBe(true);
    expect(conning({ alive: false, sinking: true })).toBe(true);
    expect(conning({ alive: false, sinking: false })).toBe(false);
  });
});

describe('ability denied feedback — a cooling press drives the EXISTING pulse grammar', () => {
  it('a press while the boost is cooling (or while dead) predicts denied and pulses; never silence', () => {
    expect(abilityPressDenied(true, false)).toBe(true); // cooling: charge consumed
    expect(abilityPressDenied(false, true)).toBe(true); // dead
    const pulse = new DeniedPulse();
    expect(pulse.update(true, 1000)).toBe(true); // flash on
    expect(pulse.update(false, 1000 + PULSE_DURATION_MS - 1)).toBe(true); // still inside the window
    expect(pulse.update(false, 1000 + PULSE_DURATION_MS)).toBe(false); // pulse over
  });

  it('a ready press is not denied (it opens the optimistic window instead)', () => {
    expect(abilityPressDenied(true, true)).toBe(false);
  });
});

// --- STORY 8.6 / EPIC-8 AMENDMENT 38: THE SATELLITE COLUMN --------------------
//
// `IN STORM` and the victim tells used to hang off the bottom-right cluster's
// top edge, and then (8.6's first cut) off the HUD BAR's. Both were reachable by
// something else: a slot tooltip covers the space over the bar on every hover,
// and the open refit band hid it behind the DAMAGE CONTROL strip of the day
// (Story 8.8 has since deleted that strip). Amendment 38
// moved the column UNDER the top-centre chrome bar, where nothing else renders.
// `stormAbove` survives verbatim; only what it is measured FROM changed, and the
// tells flipped to stacking DOWNWARD from the storm line at `tellGap`.

describe('the satellite column hangs under the CHROME BAR, centred', () => {
  /** The chrome bar row's bottom edge: its segments are top-anchored at
   *  `chromeBar.y` (hud.ts layoutChromeBar), so one row of type below that. */
  const CHROME_BOTTOM = CLIENT_CONFIG.chromeBar.y + CLIENT_CONFIG.chromeBar.fontSize;

  it('puts IN STORM `stormAbove` UNDER the chrome bar, on the screen centre line', () => {
    const at = stormWarnAnchor(FLOOR.w);
    expect(at.x).toBe(FLOOR.w / 2);
    expect(at.y - CHROME_BOTTOM).toBe(V.stormAbove);
    expect(at.y).toBeGreaterThan(CHROME_BOTTOM); // below the bar, never over it
  });

  it('stacks the tells BELOW it, in the same column, growing downward', () => {
    const storm = stormWarnAnchor(FLOOR.w);
    const tells = tellAnchor(FLOOR.w);
    expect(tells.x).toBe(storm.x);
    expect(tells.y).toBeGreaterThan(storm.y); // below the storm line now
    // A second tell goes one `tellGap` FURTHER DOWN, never back up over IN STORM.
    expect(tells.y + V.tellGap).toBeGreaterThan(tells.y);
  });

  it('is viewport-width only — the column takes no console edge', () => {
    // The anchors take NO bar edge (amendment 38): the satellite column stays
    // put under the chrome at every viewport height.
    expect(stormWarnAnchor(1280)).toEqual({ x: 640, y: stormWarnAnchor(FLOOR.w).y });
    expect(tellAnchor(1280)).toEqual({ x: 640, y: tellAnchor(FLOOR.w).y });
  });
});

describe('the tells fit their box (amendment 47 — the container-fit law)', () => {
  // The tells are centred between the two battle consoles (Story 10.10), so the
  // clear water between them at the floor viewport is the column they share
  // with IN STORM. A tell that outran it would paint over a console — so the
  // pin measures a deliberately absurd window, not just
  // today's few-second one.
  it('every reachable tell line fits the clear water between the consoles', () => {
    for (const label of ['SLOWED', 'DAZZLED']) {
      for (const ms of [1, 999, 1000, 9000, 60_000, TELL_FIT_MAX_MS]) {
        const line = tellLine(label, ms);
        const w = monoTextWidth(line, TELL_STYLE.fontSize, TELL_STYLE.letterSpacing);
        expect(w, `${line} @ ${w}px`).toBeLessThanOrEqual(CENTER_CLEAR);
      }
    }
  });
});

// --- STORY 3.3: THE BR CHROME BAR ----------------------------------------------
//
// The composer has its own suite (chromeBar.test.ts). These are the RENDER-half
// properties that only the real instrument can prove: that the row is drawn from
// BOTH update paths (the ratified reveal-HUD survivor set — it outlives the hull
// where the vitals do not), and that the amber urgency breath starts LIT, dips
// to the floor, and holds while Tier 1 owns the eye.

describe('Hud — the BR chrome bar survives the hull (Story 3.3)', () => {
  const status = ownStatus();

  function bar(over: Partial<ChromeBarView> = {}): ChromeBarView {
    return {
      visible: true,
      afloat: 12,
      kills: 2,
      matchMs: 252_000,
      ring: ringReadout('clear', 154_000),
      bounty: null,
      tier1: false,
      ...over,
    };
  }

  // The pooled Text index of the ring readout, taken FROM THE COMPOSER rather
  // than assumed to be the last slot: the bounty register (Story 4.6) appends
  // an OPTIONAL tail after the ring.
  const RING = chromeBarSegments(bar()).findIndex((s) => s.pulsed);

  /** What the composer says the row reads — the render half must draw exactly
   *  that, whatever the words are (the words are chromeBar.ts's business). */
  const composed = (v: ChromeBarView): string => chromeBarSegments(v).map((s) => s.text).join('');
  const LIVE_ROW = composed(bar());

  const drive = (hud: Hud, v: ChromeBarView, nowSec: number): void =>
    hud.update(status, false, v, MATCH, FLOOR.w, FLOOR.h, nowSec);

  afterEach(() => settings.reset());

  it('renders the row alive, and KEEPS rendering it from the spectate path', () => {
    const hud = new Hud(new Container());
    drive(hud, bar(), 1);
    expect(hud.chromeBarText().join('')).toBe(LIVE_ROW);
    hud.updateSpectate(bar(), MATCH, FLOOR.w, FLOOR.h, 'SUNK — SPECTATING', 2);
    expect(hud.chromeBarText().join('')).toBe(LIVE_ROW); // the match readout outlives the hull
  });

  it('renders the KILL LEADER tail through the pooled Texts, and drops it cleanly when the throne vacates (Story 4.6)', () => {
    const hud = new Hud(new Container());
    const held = bar({ bounty: { name: 'ALPHA', hue: 0x35d07f } });
    drive(hud, held, 1);
    expect(hud.chromeBarText().join('')).toBe(composed(held));
    expect(hud.chromeBarText().join('').startsWith(LIVE_ROW)).toBe(true); // a TAIL after the row
    expect(hud.chromeBarText().join('')).toContain('ALPHA'); // the holder's name (data, not copy)
    // THE POOL MUST HOLD THE WHOLE ROW: layoutChromeBar bounds both its loops
    // by CHROME_BAR_SEGMENTS, so an under-sized pool truncates the tail
    // SILENTLY rather than failing.
    expect(chromeBarSegments(held)).toHaveLength(CHROME_BAR_SEGMENTS);
    drive(hud, bar(), 2); // throne vacates: the register goes, separator and all
    expect(hud.chromeBarText().join('')).toBe(LIVE_ROW);
  });

  it('keeps rendering with no HUD bar on screen at all (it is not parented to one)', () => {
    const layer = new Container();
    const hud = new Hud(layer);
    hud.updateSpectate(bar(), MATCH, FLOOR.w, FLOOR.h, 'SUNK — SPECTATING', 1);
    expect(hud.chromeBarText().join('')).toBe(LIVE_ROW);
  });

  it('is HIDDEN while the zone timeline is idle (the pre-live ready room)', () => {
    const hud = new Hud(new Container());
    drive(hud, bar({ visible: false }), 1);
    expect(hud.chromeBarText().join('')).toBe('');
    drive(hud, bar(), 2); // ...and comes back the moment the match goes live
    expect(hud.chromeBarText().join('')).toBe(LIVE_ROW);
  });

  it('sits on a dark-glass BED that hugs the whole text row and goes with it (R24)', () => {
    const hud = new Hud(new Container());
    expect(hud.chromeBarBed()).toBeNull(); // nothing drawn yet
    drive(hud, bar(), 1);
    const bed = hud.chromeBarBed()!;
    const pad = CLIENT_CONFIG.hudBed.chromePad;
    // It encloses the row's line box (top at chromeBar.y, one line of type)
    // with the bed padding on every side, and is centered on the row.
    expect(bed.y).toBe(V.y - pad);
    expect(bed.y + bed.h).toBe(V.y + V.fontSize + pad);
    expect(bed.x + bed.w / 2).toBeCloseTo(FLOOR.w / 2, 6);
    expect(bed.w).toBeGreaterThan(2 * pad);
    hud.updateSpectate(bar(), MATCH, FLOOR.w, FLOOR.h, 'SUNK — SPECTATING', 2);
    expect(hud.chromeBarBed()).not.toBeNull(); // it outlives the hull with the row
    drive(hud, bar({ visible: false }), 3);
    expect(hud.chromeBarBed()).toBeNull(); // hidden with the row
  });

  it('redraws the row when the match clock ticks', () => {
    const hud = new Hud(new Container());
    drive(hud, bar(), 1);
    drive(hud, bar({ matchMs: 253_000 }), 2);
    expect(hud.chromeBarText().join('')).toBe(composed(bar({ matchMs: 253_000 })));
    expect(hud.chromeBarText().join('')).not.toBe(LIVE_ROW);
  });

  it('breathes the ring ONLY in the urgency window — starting at the LIT keyframe', () => {
    const hud = new Hud(new Container());
    const urgent = bar({ ring: ringReadout('reveal', V.urgentMs - 600) });
    drive(hud, bar(), 0); // steady violet segment first
    expect(hud.chromeBarAlpha(RING)).toBe(1);
    drive(hud, urgent, 0); // onset: phase 0 = lit, never a mid-breath snap
    expect(hud.chromeBarAlpha(RING)).toBeCloseTo(RING_LIT_ALPHA, 9);
    drive(hud, urgent, 0.5 / RING_PULSE_HZ); // half a cycle later: the trough
    expect(hud.chromeBarAlpha(RING)).toBeCloseTo(CLIENT_CONFIG.chromeBar.pulseFloorAlpha, 6);
    drive(hud, bar(), 1); // window shut: steady again, and the phase DISARMS
    expect(hud.chromeBarAlpha(RING)).toBe(1);
    drive(hud, urgent, 1.016);
    expect(hud.chromeBarAlpha(RING)).toBeCloseTo(RING_LIT_ALPHA, 2);
  });

  it('HOLDS the amber segment lit while a Tier-1 threat channel owns the eye', () => {
    const hud = new Hud(new Container());
    const urgent = bar({ ring: ringReadout('reveal', V.urgentMs - 600) });
    drive(hud, urgent, 0);
    drive(hud, urgent, 0.5 / RING_PULSE_HZ); // at the trough
    const breathing = hud.chromeBarAlpha(RING);
    expect(breathing).toBeLessThan(RING_LIT_ALPHA);
    let t = 0.5 / RING_PULSE_HZ;
    const held = { ...urgent, tier1: true };
    drive(hud, held, (t += 0.016));
    expect(hud.chromeBarAlpha(RING)).toBeGreaterThan(breathing);
    expect(hud.chromeBarAlpha(RING)).toBeLessThan(RING_LIT_ALPHA); // not a snap
    for (let i = 0; i < 120; i++) drive(hud, held, (t += 0.016)); // ~2s of hold
    expect(hud.chromeBarAlpha(RING)).toBeCloseTo(RING_LIT_ALPHA, 2);
  });

  it('at motion=off the amber segment is STATIC AND LIT — the information survives', () => {
    settings.set({ motion: 'off' });
    const hud = new Hud(new Container());
    const urgent = bar({ ring: ringReadout('reveal', V.urgentMs / 2) });
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      drive(hud, urgent, t);
      expect(hud.chromeBarAlpha(RING)).toBe(RING_LIT_ALPHA);
    }
    expect(hud.chromeBarText().join('')).toBe(composed(urgent)); // the readout intact
  });

  it('carries the breath ACROSS the alive→spectate seam — no reset, no dt spike', () => {
    // Dying mid-urgency-window swaps which update path draws the bar. The pulse
    // integrator is the SAME one either side, so the breath must simply continue.
    const urgent = bar({ ring: ringReadout('reveal', V.urgentMs - 600) });
    const seam = new Hud(new Container());
    const control = new Hud(new Container()); // the same breath, never interrupted
    let t = 0;
    drive(seam, urgent, t);
    drive(control, urgent, t);
    for (let i = 0; i < 16; i++) {
      t += 0.016;
      drive(seam, urgent, t);
      drive(control, urgent, t);
    }
    const atDeath = seam.chromeBarAlpha(RING);
    expect(atDeath).toBeLessThan(RING_LIT_ALPHA); // caught mid-descent
    let prev = atDeath;
    for (let i = 0; i < 14; i++) {
      t += 0.016;
      seam.updateSpectate(urgent, MATCH, FLOOR.w, FLOOR.h, 'SUNK — SPECTATING', t);
      drive(control, urgent, t);
      const a = seam.chromeBarAlpha(RING);
      expect(a).toBeCloseTo(control.chromeBarAlpha(RING), 9); // identical wave
      expect(a).toBeLessThan(prev); // still descending — no snap back to lit
      expect(prev - a).toBeLessThan(0.05); // one frame's worth, not a jump
      prev = a;
    }
    seam.updateSpectate(urgent, MATCH, FLOOR.w, FLOOR.h, 'SUNK — SPECTATING', 0.5 / RING_PULSE_HZ);
    expect(seam.chromeBarAlpha(RING)).toBeCloseTo(CLIENT_CONFIG.chromeBar.pulseFloorAlpha, 6);
  });

  // THE AMBER COROLLARY's ring half still lives in this module: a wounded hull
  // in an urgency window must not stop the ring breathing, and a spectator (no
  // hull at all) must reach the same verdict.
  it('an amber hull never outranks the ring, alive or spectating', () => {
    const hud = new Hud(new Container());
    const urgent = bar({ ring: ringReadout('reveal', V.urgentMs - 600) });
    const wounded = ownStatus({ hp: stats.maxHp * 0.4 });
    const seen = new Set<string>();
    let t = 0;
    for (let i = 0; i < 70; i++) {
      hud.update(wounded, false, urgent, MATCH, FLOOR.w, FLOOR.h, (t += 0.016));
      seen.add(hud.chromeBarAlpha(RING).toFixed(3));
    }
    expect(seen.size).toBeGreaterThan(5); // the ring is still breathing
    const spec = new Set<string>();
    for (let i = 0; i < 70; i++) {
      hud.updateSpectate(urgent, MATCH, FLOOR.w, FLOOR.h, 'SUNK — SPECTATING', (t += 0.016));
      spec.add(hud.chromeBarAlpha(RING).toFixed(3));
    }
    expect(spec.size).toBeGreaterThan(5);
  });
});

// --- STORY 2.9: THE VICTIM TELLS -----------------------------------------------
//
// DUAL-CODED by construction (a word plus a live countdown), so neither a color
// nor the mere presence of a mark is ever carrying the state alone.

describe('tellLine / tellSeconds — the dual-coded victim status line', () => {
  it('names the state AND counts it down', () => {
    expect(tellLine('SLOWED', 2400)).toBe('SLOWED 3s');
    expect(tellLine('SLOWED', 1000)).toBe('SLOWED 1s');
  });

  it('renders NOTHING when the window is not running (no ghost, no placeholder)', () => {
    expect(tellLine('SLOWED', 0)).toBe('');
    expect(tellLine('SLOWED', -500)).toBe(''); // already expired
  });

  it('never reads "0s" while the window is still live', () => {
    expect(tellSeconds(1)).toBe(1);
    expect(tellSeconds(999)).toBe(1);
    expect(tellSeconds(1001)).toBe(2);
  });
});

describe('victimWindows — SLOWED covers both slow sources (Story 9.4)', () => {
  it('reads the LATER of the mine window and the shell-zone window', () => {
    expect(victimWindows({ slowedUntil: 3000, fouledUntil: 5000 }, 1000).slowedMsLeft).toBe(4000);
    expect(victimWindows({ slowedUntil: 6000, fouledUntil: 2000 }, 1000).slowedMsLeft).toBe(5000);
  });

  it('either source alone drives it, and an absent / expired window reads 0', () => {
    expect(victimWindows({ fouledUntil: 2500 }, 1000).slowedMsLeft).toBe(1500);
    expect(victimWindows({ slowedUntil: 2500 }, 1000).slowedMsLeft).toBe(1500);
    expect(victimWindows({}, 1000).slowedMsLeft).toBe(0);
    expect(victimWindows({ slowedUntil: 500, fouledUntil: 900 }, 1000).slowedMsLeft).toBe(0);
    expect(victimWindows(null, 1000).slowedMsLeft).toBe(0);
  });
});

describe('victimWindows — DAZZLED reads you.dazzledUntil (FLASH SHELLS, Story 10.9)', () => {
  it('is the remaining dazzle window, independent of the slow sources', () => {
    expect(victimWindows({ dazzledUntil: 4000 }, 1000).dazzledMsLeft).toBe(3000);
    expect(victimWindows({ dazzledUntil: 4000, slowedUntil: 9000 }, 1000).dazzledMsLeft).toBe(3000);
    expect(victimWindows({ slowedUntil: 9000 }, 1000).dazzledMsLeft).toBe(0);
  });

  it('an absent / expired window, or no hull, reads 0', () => {
    expect(victimWindows({ dazzledUntil: 900 }, 1000).dazzledMsLeft).toBe(0);
    expect(victimWindows(null, 1000).dazzledMsLeft).toBe(0);
  });
});

describe('Hud — the tells and the storm warning on a live frame', () => {
  const draw = (hud: Hud, status: OwnStatus, inStorm = false): void =>
    hud.update(status, inStorm, QUIET, MATCH, FLOOR.w, FLOOR.h, 10);

  it('shows nothing at all while unafflicted', () => {
    const hud = new Hud(new Container());
    draw(hud, ownStatus());
    expect(hud.tellText(0)).toBe('');
  });

  it('shows the SLOWED window while it runs, and only it', () => {
    const hud = new Hud(new Container());
    draw(hud, ownStatus({ slowedMsLeft: 2000 }));
    expect(hud.tellText(0)).not.toBe('');
    expect(hud.tellText(0).endsWith(` ${tellSeconds(2000)}s`)).toBe(true); // the live countdown
    expect(hud.tellText(1)).toBe('');
    draw(hud, ownStatus({ slowedMsLeft: 1500 }));
    expect(hud.tellText(0).endsWith(` ${tellSeconds(1500)}s`)).toBe(true);
  });

  it('shows the DAZZLED window beside SLOWED in the same grammar (Story 10.9)', () => {
    const hud = new Hud(new Container());
    draw(hud, ownStatus({ dazzledMsLeft: 3000 }));
    expect(hud.tellText(0)).toBe('');
    expect(hud.tellText(1).endsWith(` ${tellSeconds(3000)}s`)).toBe(true);
    // ...a lone dazzle takes the TOP slot; both running stack SLOWED over DAZZLED.
    expect(hud.tellPosition(1)).toEqual(tellAnchor(FLOOR.w));
    draw(hud, ownStatus({ slowedMsLeft: 2000, dazzledMsLeft: 3000 }));
    expect(hud.tellPosition(0)).toEqual(tellAnchor(FLOOR.w));
    expect(hud.tellPosition(1)!.y).toBeGreaterThan(hud.tellPosition(0)!.y);
  });

  it('the running tell takes the TOP slot, at the column anchor', () => {
    const hud = new Hud(new Container());
    draw(hud, ownStatus({ slowedMsLeft: 2000 }));
    expect(hud.tellPosition(0)).toEqual(tellAnchor(FLOOR.w));
  });

  it('keeps the tells through the SINKING window and clears them on a dead hull', () => {
    const hud = new Hud(new Container());
    draw(hud, ownStatus({ alive: false, sinking: true, slowedMsLeft: 2000 }));
    expect(hud.tellText(0)).not.toBe(''); // still conning, still fouled
    draw(hud, ownStatus({ slowedMsLeft: 2000 }));
    draw(hud, ownStatus()); // expired
    expect(hud.tellText(0)).toBe('');
    draw(hud, ownStatus({ alive: false, slowedMsLeft: 5000 })); // a sunk hull is not fouled
    expect(hud.tellText(0)).toBe('');
  });

  it('drops the tells on a spectate frame (they die with the hull)', () => {
    const hud = new Hud(new Container());
    draw(hud, ownStatus({ slowedMsLeft: 5000 }));
    hud.updateSpectate(QUIET, MATCH, FLOOR.w, FLOOR.h, 'SPECTATING', 0);
    expect(hud.tellText(0)).toBe('');
  });

  it('shows IN STORM at its anchor, and drops it when the hull is clear or spectating', () => {
    const hud = new Hud(new Container());
    draw(hud, ownStatus());
    expect(hud.stormPosition()).toBeNull();
    draw(hud, ownStatus(), true);
    expect(hud.stormPosition()).toEqual(stormWarnAnchor(FLOOR.w));
    hud.updateSpectate(QUIET, MATCH, FLOOR.w, FLOOR.h, 'SPECTATING', 0);
    expect(hud.stormPosition()).toBeNull();
  });

  it('renders a sunk frame (the SUNK overlay, no tells) without throwing', () => {
    const hud = new Hud(new Container());
    expect(() =>
      draw(hud, ownStatus({ hp: 0, alive: false, respawnInMs: 3000 })),
    ).not.toThrow();
    expect(hud.tellText(0)).toBe('');
  });
});
