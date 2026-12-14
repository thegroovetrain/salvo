// A NAME IS NEVER OBSCURED BY TERRAIN (this cycle). Eric: *"in game, names need
// to appear above all players and in front of islands, not behind. they should
// never be obscured by terrain."* — and, on the first draft of the stack, *"i
// think i should be able to see aiming reticles over it. Just not terrain."*
// Four surfaces changed, and this file pins all four:
//
//   A. THE NAMEPLATE CONTAINER BECAME A CHART LAYER, SEATED BETWEEN `ship` AND
//      `aim`. It was `plateRoot`, the SECOND root mounted, which put it under
//      EVERY chart layer — including `map`, whose island bodies and contour
//      bands are filled at `alpha: 1`, and `ship`. A callsign was painted over
//      by any island it crossed and by every hull silhouette. One array index
//      now carries both halves of the ruling: above `map` and `ship`, below
//      `aim`/`burstFx`/`sweep`.
//
//   B. ...WHICH COST THE FOG'S FEATHER, SO THE PLATE CARRIES IT ITSELF. Being
//      under the fog composite softened a plate as its hull approached the edge
//      of the bubble — which is what DESIGN.md's Nameplate row means by "they
//      fade in/out with truesight resolution". `chartRoot` is above `fogSprite`,
//      so the plate's alpha is now `fader × softness`, the SAME per-frame
//      `HullSoftness` product the hull (contacts.ts) already
//      wears. Identical bill, identical payment, to epic-5 amendment 22's hull
//      lift — with ONE deliberate difference, pinned below: the feather is
//      sampled at the HULL's world pose, not at the plate's own offset
//      position, so a label fades with the thing it labels rather than
//      reproducing the screen-space composite exactly.
//
//   C. A SCREEN-SPACE LAYER INSIDE A CAMERA-TRANSFORMED ROOT. Plates are placed
//      in raw screen pixels by `camera.worldToScreen` and hold a constant pixel
//      size at any zoom, so they cannot inherit the chart transform. `applyCamera`
//      writes its exact INVERSE onto the `plate` container, and the pin below is
//      the round trip: a child point must land back on itself.
//
//   D. THE ROOT ORDER IS NOW DECLARED DATA. It was an inline `addChild`
//      argument list inside a function that needs a live WebGL context, so it
//      was the one part of the scene's stacking no test could see —
//      `deferred-work.md` carried that as an open entry, and retiring the
//      `plateRoot` root is exactly the kind of change it left unguarded.
//      `createStage` now ITERATES the exported `STAGE_ROOT_ORDER`, and
//      `EVERY_ROOT_PLACED` turns "someone added a root and forgot the array"
//      into a compile error exactly as `EVERY_LAYER_PLACED` already does one
//      level down.
//
// A plate consumes the same `hullSightSoftness` value as its hull — which
// epic-9 amendment 212 (cycle 203) retired to 1 everywhere: a delivered
// contact's plate draws at its fader alone.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { Container } from 'pixi.js';
import { CONFIG, DEFAULT_CLASS_ID, DEFAULT_SHIFT, initialTurrets, type OwnShip } from '@salvo/shared';
import type { Relation } from '../hullArt/relationColor.js';
import { CLIENT_CONFIG } from '../config.js';
import type { Camera } from '../render/camera.js';
import { hullSightSoftness } from '../render/fog.js';
import { NameplateLayer, nameFitAt, plateStack } from '../render/nameplates.js';

/** A zoom (px per u) at which every name draws in the mono Text (the stub
 *  these tests read), not the 5×7 pixel font. */
const MONO_ZOOM = 4;
const MONO_LOOK = { halfPx: 0, zoom: MONO_ZOOM, blocks: null };
import { offerView, type OfferView } from '../ui/offerCore.js';
import { OfferGroup } from '../ui/offerGroup.js';
import { consoleLayout } from '../render/console/layout.js';
import { ContactViews } from '../render/contacts.js';
import { ContactStore } from '../net/snapshots.js';
import type { Contact } from '@salvo/shared';
import {
  applyCamera,
  CHART_LAYER_ORDER,
  EVERY_ROOT_PLACED,
  HUD_LAYER_ORDER,
  STAGE_ROOT_ORDER,
  WORLD_LAYER_ORDER,
} from '../render/stage.js';
import { HOLE_FEATHER_START } from '../render/textures.js';

const SIGHT = CONFIG.vision.sight;
// A SYNTHETIC narrower observer bubble — the feather takes any radius (nothing
// shrinks sight at runtime since Story 9.4 retired the FLASH SHELLS dazzle).
const NARROW = SIGHT * 0.375;

// jsdom has no canvas text metrics, so Pixi's Text cannot rasterize here (every
// other client render test constructs only Graphics). Partial-mock pixi.js the
// same way nameplates.test.ts does — keep the real scene graph (Container is
// used verbatim by the transform suite below), swap ONLY Text for a metric-free
// stub that records the alpha/visible writes `place` makes, which is the whole
// of what this file asks of the layer.
const textLog = vi.hoisted(() => [] as StubTextRecord[]);
interface StubTextRecord {
  alpha: number;
  visible: boolean;
  position: { x: number; y: number };
}
vi.mock('pixi.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pixi.js')>();
  class StubText {
    text: string;
    style: Record<string, unknown>;
    alpha = 1;
    visible = true;
    position = { x: 0, y: 0, set(x: number, y: number): void { this.x = x; this.y = y; } };
    anchor = { x: 0, y: 0, set(x: number, y: number): void { this.x = x; this.y = y; } };
    constructor(opts: { text: string; style: Record<string, unknown> }) {
      this.text = opts.text;
      this.style = { ...opts.style };
      textLog.push(this as unknown as StubTextRecord);
    }
    destroy(): void {}
  }
  return { ...actual, Text: StubText };
});

/** A stub scene-graph parent — addChild is the only method the layer calls. */
const stubLayer = (): Container => ({ addChild() {}, removeChild() {} }) as unknown as Container;

/** `client/play/index.html` (the game document), wherever the suite was invoked from. */
function readIndexHtml(): string {
  for (const p of ['play/index.html', 'client/play/index.html']) {
    try {
      return readFileSync(resolve(process.cwd(), p), 'utf8');
    } catch {
      // try the next candidate
    }
  }
  throw new Error('client/play/index.html not found from ' + process.cwd());
}

/** A minimal spendable offer view, so the offer group actually mounts and we
 *  can read the rung it declares. Mirrors offerGroup.test.ts's own fixture. */
function refitViewFixture(): OfferView {
  const you: OwnShip = {
    id: 'me', x: 0, y: 0, heading: 0, speed: 0, hp: 80, alive: true,
    ammo: [], sweep: 0, cls: DEFAULT_CLASS_ID, shift: DEFAULT_SHIFT, turrets: initialTurrets(DEFAULT_CLASS_ID),
    sec: { heat: 0 }, pts: 1,
    offer: ['intel', 'armor', 'deckGun', 'navalMines'],
    boostUntil: 0, cards: [], lvl: 0, xp: 0, repairHp: 0, rd: false, ib: {},
  };
  const v = offerView(you, false, false, false);
  if (!v) throw new Error('fixture produced no spendable offer');
  return v;
}

describe('the declared CHART order: a name reads over terrain, under the reticle', () => {
  const at = (name: string): number => CHART_LAYER_ORDER.indexOf(name as never);

  it('seats `plate` ABOVE `ship` — the whole point, since `map` (opaque island '
    + 'fills) and `ship` were both painting over the callsign', () => {
    expect(at('plate'), 'the plate is a chart layer now').toBeGreaterThanOrEqual(0);
    expect(at('plate')).toBeGreaterThan(at('ship'));
    expect(at('plate')).toBeGreaterThan(at('map'));
    expect(STAGE_ROOT_ORDER as readonly string[], 'and is no longer a stage root')
      .not.toContain('plateRoot');
  });

  it("keeps `plate` BELOW the reticle, the burst rings and the sweep — Eric's "
    + 'second clause, and the hull lift\'s own rule extended to labels', () => {
    expect(at('plate')).toBeLessThan(at('aim'));
    expect(at('plate')).toBeLessThan(at('burstFx'));
    expect(at('plate')).toBeLessThan(at('sweep'));
  });

  // RE-BASED 2026-10-12 (Story 9.3, "smoke is paint"): `aim` used to be
  // `plate + 1`. Eric: the countermeasure cloud renders "above everything
  // except radar paints", and the own hull is "on top so I can see where I am"
  // — so `cloud`, `blip` and `ownShip` now sit between the plate and the
  // reticle. The plate still sits directly above contact hulls.
  //
  // RE-CUT 2026-11-23 (Eric: "If a ship is visible, all of its visible parts
  // are visible OVER radar, not UNDER."): the returns dropped below the hulls,
  // so only the cloud and the own hull remain between plate and aim.
  it('leaves it directly above contact hulls, with only cloud and the own hull between it and the reticle', () => {
    expect(at('plate')).toBe(at('ship') + 1);
    const between = CHART_LAYER_ORDER.slice(at('plate') + 1, at('aim'));
    expect([...between].sort()).toEqual(['cloud', 'ownShip']);
  });

  it('hulls are still charted, never fogged', () => {
    expect(WORLD_LAYER_ORDER as readonly string[], 'and hulls are still charted')
      .not.toContain('ship');
  });

  it('never reaches the HUD: the chrome bar, hotbar, vitals, vignette and '
    + 'foghorn chevrons still win over a floating callsign', () => {
    for (const l of HUD_LAYER_ORDER) expect(CHART_LAYER_ORDER as readonly string[]).not.toContain(l);
    expect(STAGE_ROOT_ORDER.indexOf('hudRoot'), 'and hudRoot is still the topmost root')
      .toBe(STAGE_ROOT_ORDER.length - 1);
  });
});

describe('the declared ROOT order (the gap deferred-work named)', () => {
  it('mounts world → fog → chart → hud, with the plate root retired', () => {
    expect(STAGE_ROOT_ORDER as readonly string[]).toEqual([
      'worldRoot', 'fogSprite', 'chartRoot', 'hudRoot',
    ]);
  });

  it('puts the chart (and therefore the plate) ABOVE the fog — the bill part B '
    + 'pays', () => {
    expect(STAGE_ROOT_ORDER.indexOf('chartRoot')).toBeGreaterThan(STAGE_ROOT_ORDER.indexOf('fogSprite'));
  });

  it('names every root exactly once, and the compile-time half agrees', () => {
    expect(new Set(STAGE_ROOT_ORDER).size, 'no root is mounted twice').toBe(STAGE_ROOT_ORDER.length);
    // ...and a `Stage` root missing from the array would make this `false` and
    // stop the build (the root-level sibling of EVERY_LAYER_PLACED).
    expect(EVERY_ROOT_PLACED).toBe(true);
  });

  it('the world layers stack ocean → wake → projectile → mines, and the HUD vignette → hud → foghorn', () => {
    expect(WORLD_LAYER_ORDER as readonly string[]).toEqual([
      'ocean', 'wake', 'projectile', 'mineWorld', // the buoy layer went with the buoys (Story 10.5); the beacon bodies with the beacons (Story 12.4); the crates moved above the fog (2026-11-20)
    ]);
    expect(HUD_LAYER_ORDER as readonly string[]).toEqual(['vignette', 'hud', 'foghorn']);
  });

  // Eric 2026-11-20 (epic-12 amendment 10): "the xp crates and wrecks are not
  // mines and they should be able to be visually seen by the same rules other
  // ships are" — drawn above the fog like ships. Since 2026-11-23 the radar
  // returns sit between the crates and the contact hulls (a crate stays under
  // the paint, as before; a seen hull is over it).
  it('crates are charted like hulls: `dropChart` is a chart layer above the fog and the own mines, directly under the returns, under the contact hulls — and no world layer holds them', () => {
    const chart = CHART_LAYER_ORDER as readonly string[];
    expect(chart).toContain('dropChart');
    expect(chart.indexOf('dropChart')).toBeGreaterThan(chart.indexOf('fog'));
    expect(chart.indexOf('dropChart')).toBeGreaterThan(chart.indexOf('mineChart'));
    expect(chart.indexOf('dropChart')).toBe(chart.indexOf('blip') - 1);
    expect(chart.indexOf('blip')).toBeLessThan(chart.indexOf('ship'));
    expect((WORLD_LAYER_ORDER as readonly string[]).some((l) => l.startsWith('drop'))).toBe(false);
  });
});

// A NAME MUST NOT COVER A MENU EITHER (Eric, 2026-08-21: *"make extra sure that
// things like the upgrade and settings menu are not obscured by the name"*).
// Two independent mechanisms hold that, one per side of the canvas boundary, and
// neither was asserted anywhere before this cycle — the whole point of the ask is
// that a plate is now ALLOWED to draw over things it never could, so the list of
// things it still may not draw over wants a pin rather than an argument.
describe('a plate can never obscure the chrome — both mechanisms, pinned', () => {
  it('PIXI SIDE: `chartRoot` sits below `hudRoot`, so EVERY Pixi HUD surface '
    + 'outranks a plate — the chrome bar, hotbar, vitals, XP rail, the hotbar '
    + "slot tooltip, the storm vignette and the foghorn chevrons", () => {
    expect(STAGE_ROOT_ORDER.indexOf('chartRoot')).toBeLessThan(STAGE_ROOT_ORDER.indexOf('hudRoot'));
    // ...and the plate really is inside chartRoot rather than a root of its own,
    // which is what makes the line above cover it.
    expect(CHART_LAYER_ORDER as readonly string[]).toContain('plate');
    expect(STAGE_ROOT_ORDER as readonly string[]).not.toContain('plateRoot');
  });

  it('DOM SIDE: the offer group really does declare a positive z-index, so it '
    + 'stacks above the canvas the plate is drawn into', () => {
    const group = new OfferGroup({ onPick: () => {}, onHover: () => {}, onRedraw: () => {} });
    group.update(refitViewFixture(), consoleLayout(1366, 768).offer, 1);
    const panel = document.getElementById('offer-group');
    expect(panel, 'the group mounted').not.toBeNull();
    expect(Number(panel!.style.zIndex), 'the ratified offer rung').toBeGreaterThan(0);
    expect(panel!.parentElement, 'a sibling of #app, not a child of the canvas')
      .toBe(document.body);
  });

  it("DOM SIDE: settings' rung is positive too, and it is the ONE rung that is a "
    + 'config value (the rest are literals pointing back at it)', () => {
    expect(CLIENT_CONFIG.settings.zIndex).toBeGreaterThan(0);
  });

  it('DOM SIDE: ...and the canvas host declares NO z-index, which is the whole '
    + 'reason every one of those rungs wins', () => {
    // `#app { position: fixed; inset: 0 }` with NO z-index paints as a
    // z-index:auto positioned element — below every positive-z sibling, per the
    // CSS painting order. Giving it a rung (or lifting the canvas itself) would
    // put nameplates over the refit window and the settings panel in one edit,
    // with nothing else in the codebase objecting. THIS is that objection.
    // Resolved from cwd rather than `import.meta.url`: Vite rewrites module
    // URLs, so `new URL(..., import.meta.url)` is not a file: URL here. The
    // suite is run both from the repo root and from `client/`, so try both.
    const html = readIndexHtml();
    const appRules = html.match(/#app[^{]*\{[^}]*\}/g) ?? [];
    expect(appRules.length, 'the #app rules are still in index.html').toBeGreaterThan(0);
    for (const rule of appRules) {
      expect(rule, `no z-index in: ${rule}`).not.toMatch(/z-index/i);
    }
  });
});

describe("applyCamera puts the plate layer BACK into screen space", () => {
  // Only the four fields applyCamera reads (the focus, Story 12.3 Part B). A stub rather than a real Camera on
  // purpose: the subject here is the inverse arithmetic, not Camera's clamps.
  const cam = (zoom: number, shake = { x: 0, y: 0 }): Camera => ({
    focus: { x: 800, y: 450 },
    center: { x: 1234.5, y: -678.25 },
    zoom,
    shake,
  }) as unknown as Camera;

  /** PIXI'S OWN COMPOSITION, never a hand-rolled `position + scale · p`.
   *  Re-implementing the parent∘child math here would bake in the very
   *  assumption most likely to break later — that nothing ever writes a
   *  rotation, skew or pivot onto these containers — and the pin could not then
   *  see it. `getGlobalPosition()` walks the real transform chain and needs no
   *  renderer, so the assertion is against the engine rather than against our
   *  model of it. */
  const composed = (plate: Container, p: { x: number; y: number }): { x: number; y: number } => {
    const probe = new Container();
    probe.position.set(p.x, p.y);
    plate.addChild(probe);
    const g = probe.getGlobalPosition();
    plate.removeChild(probe);
    return { x: g.x, y: g.y };
  };

  const run = (zoom: number, shake?: { x: number; y: number }) => {
    const world = new Container();
    const chart = new Container();
    const plate = new Container();
    chart.addChild(plate);
    applyCamera(cam(zoom, shake), world, chart, plate);
    return { world, chart, plate };
  };

  it('ROUND-TRIPS a child point back onto itself at every zoom in the live '
    + 'range — a plate placed at screen (x, y) renders at screen (x, y)', () => {
    // From a whole-map reveal framing up through the manual cap.
    for (const zoom of [0.26, 0.5, 1, 1.25, 1.5]) {
      const { plate } = run(zoom);
      for (const p of [{ x: 0, y: 0 }, { x: 640, y: 360 }, { x: 1599, y: 899 }]) {
        const out = composed(plate, p);
        expect(out.x, `x at zoom ${zoom}`).toBeCloseTo(p.x, 9);
        expect(out.y, `y at zoom ${zoom}`).toBeCloseTo(p.y, 9);
      }
    }
  });

  it('holds through CAMERA SHAKE, so a hit never walks the callsigns off their '
    + 'hulls', () => {
    const { plate } = run(1, { x: 17.5, y: -9.25 });
    const p = { x: 400, y: 300 };
    const out = composed(plate, p);
    expect(out.x).toBeCloseTo(p.x, 9);
    expect(out.y).toBeCloseTo(p.y, 9);
  });

  it('writes the plate scale as exactly 1/zoom, so the plate text never scales', () => {
    const { plate } = run(0.5);
    expect(plate.scale.x).toBe(2);
    expect(plate.scale.y).toBe(2);
  });

  it('still writes the FORWARD transform onto world and chart, unchanged', () => {
    const { world, chart } = run(1.25);
    expect(world.scale.x).toBe(1.25);
    expect(chart.scale.x).toBe(1.25);
    expect(world.position.x).toBe(chart.position.x);
    expect(world.position.y).toBe(chart.position.y);
  });

  it('REJECTS a degenerate zoom BEFORE writing anything, leaving the whole '
    + 'camera at its last good state', () => {
    // 5e-324 is the trap the guard exists for: finite, positive, and its
    // reciprocal is Infinity. Infinity is the mirror trap: its reciprocal is a
    // perfectly finite 0, so a `Number.isFinite(inv)` test alone lets it past.
    //
    // THE ASSERTION IS ON THE COMPOSED RESULT, not on `plate.scale` alone, and
    // that is the whole point (review-gate finding). This cycle's first attempt
    // wrote the forward transform and THEN reset the plate — which asserts
    // green on `plate.scale === 1` while a NaN sitting in `chart.scale`
    // composes straight through the identity child and puts every callsign at
    // NaN. Only checking the round trip can tell the two apart.
    for (const bad of [0, -1, Number.NaN, Infinity, -Infinity, 5e-324]) {
      const world = new Container();
      const chart = new Container();
      const plate = new Container();
      chart.addChild(plate);
      // A GOOD FRAME FIRST — a virgin Container is already at identity, so
      // asserting on one proves nothing about the guard.
      applyCamera(cam(0.75), world, chart, plate);
      const p = { x: 640, y: 360 };
      expect(composed(plate, p).x, 'the good frame really did round-trip').toBeCloseTo(p.x, 6);

      applyCamera(cam(bad), world, chart, plate);
      const out = composed(plate, p);
      expect(out.x, `zoom ${bad}: still round-trips at the last good camera`).toBeCloseTo(p.x, 6);
      expect(out.y, `zoom ${bad}: still round-trips at the last good camera`).toBeCloseTo(p.y, 6);
      expect(chart.scale.x, `zoom ${bad}: the bad zoom never reached the chart`).toBeCloseTo(0.75, 12);
      expect(world.scale.x, `zoom ${bad}: nor the world`).toBeCloseTo(0.75, 12);
    }
  });
});

// RETIRED FEATHER (Eric 2026-10-21, cycle 203, epic-9 amendment 212): a
// delivered contact — and so its callsign — is never softened by the sight
// boundary; the fade alone removes a plate.
describe('a plate is never softened by the sight boundary (amendment 212)', () => {
  const distancesFor = (sight: number): number[] => {
    const start = sight * HOLE_FEATHER_START;
    return [0, 10, start, (start + sight) / 2, sight, sight * 2];
  };

  it('is FULL ALPHA inside, at and beyond the rim, for the base, a narrower and '
    + 'a widened bubble', () => {
    for (const sight of [SIGHT, NARROW, SIGHT * 1.5]) {
      for (const d of distancesFor(sight)) {
        expect(hullSightSoftness(d, sight), `sight ${sight}u, at ${d}u`).toBe(1);
      }
    }
  });

  it('FAILS TOWARD THE NAME BEING READABLE on garbage input', () => {
    expect(hullSightSoftness(Number.NaN, SIGHT)).toBe(1);
    expect(hullSightSoftness(100, Number.NaN)).toBe(1);
    expect(hullSightSoftness(100, 0)).toBe(1);
    expect(hullSightSoftness(100, -1)).toBe(1);
  });

  it('leaves a plate alpha equal to its fader alone (`fader × 1`), even at '
    + 'the rim', () => {
    const fader = 0.4;
    for (const d of distancesFor(SIGHT)) {
      expect(fader * hullSightSoftness(d, SIGHT), `at ${d}u`).toBe(fader);
    }
  });
});

describe('NameplateLayer.place writes the composed alpha', () => {
  const layerWithPlate = (): NameplateLayer => {
    textLog.length = 0;
    const plates = new NameplateLayer(stubLayer());
    plates.set('ahab', 'AHAB', 0x00ff88);
    return plates;
  };

  it('stores the alpha it is handed VERBATIM — the composition happens in the '
    + 'driver, so the layer stays a dumb sink', () => {
    const plates = layerWithPlate();
    const alpha = 0.4 * hullSightSoftness(SIGHT, SIGHT);
    plates.place('ahab', 100, 50, alpha);
    expect(textLog[0].alpha).toBe(alpha);
    expect(textLog[0].position.x).toBe(100);
    expect(textLog[0].position.y).toBe(plateStack(50).nameBottom); // stacked above the bracket top it is handed
  });

  it('sets `visible = alpha > 0`: a fully faded plate goes off, a rim contact '
    + 'plate stays on', () => {
    const plates = layerWithPlate();
    expect(nameFitAt(MONO_ZOOM).pixel, 'premise: the mono shows at this zoom').toBe(false);
    plates.place('ahab', 0, 0, hullSightSoftness(SIGHT, SIGHT), MONO_LOOK);
    expect(textLog[0].visible, 'the rim is not gone').toBe(true);
    plates.place('ahab', 0, 0, 0, MONO_LOOK);
    expect(textLog[0].visible, 'the fader ran out').toBe(false);
  });

  it('is a no-op for an id with no latched plate — an unresolved human never '
    + 'gets one, whatever alpha the driver computes', () => {
    const plates = layerWithPlate();
    expect(() => plates.place('nobody', 1, 2, 0.5)).not.toThrow();
    expect(textLog).toHaveLength(1);
  });
});


// THE FEATHER MUST BE SAMPLED AT THE HULL'S WORLD POSE, and nothing else in this
// file can see that: every other assertion here exercises `hullSightSoftness` in
// isolation, so a `drivePlate` that fed it SCREEN pixels — or the plate's own
// offset Y — would ship with the whole suite green. That is the exact defect
// class this block exists for, so the camera below is deliberately a mapping
// where screen != world (x3 and translated), which makes a wrong-coordinate
// feather fail loudly instead of coincidentally agreeing.
describe('drivePlate samples the feather at the hull pose, and multiplies it in', () => {
  const WORLD = { x: 40, y: -20 };
  const rivalContact = (): Contact[] => [
    { id: 'f1', x: WORLD.x, y: WORLD.y, heading: 0, speed: 10, cls: 'bismarck' },
  ];
  // screen != world, by construction.
  const camera = {
    worldToScreen: (p: { x: number; y: number }) => ({ x: p.x * 3 + 1000, y: p.y * 3 - 500 }),
    zoom: 1,
  };
  const plateFrame = { nameOf: (): string | null => 'RIVAL', camera };
  const relationOf = (): Relation => 'enemy';

  const drive = (softnessValue: number) => {
    textLog.length = 0;
    const shipLayer = new Container();
    const views = new ContactViews(shipLayer, new NameplateLayer(stubLayer()));
    const store = new ContactStore();
    const seen: { x: number; y: number }[] = [];
    const softness = (x: number, y: number): number => {
      seen.push({ x, y });
      return softnessValue;
    };
    store.pushFrame(0, rivalContact());
    views.render(store, 0, 0, 16, relationOf, plateFrame, softness);
    return { seen, shipLayer };
  };

  it('passes the hull view\'s WORLD pose — never the projected screen point, '
    + 'never the plate\'s offset Y', () => {
    const { seen, shipLayer } = drive(1);
    expect(seen.length, 'the feather was consulted at all').toBeGreaterThan(0);
    const hull = shipLayer.children[0];
    for (const p of seen) {
      expect(p.x, 'sampled at the hull x').toBeCloseTo(hull.position.x, 9);
      expect(p.y, 'sampled at the hull y').toBeCloseTo(hull.position.y, 9);
    }
    // ...and that really is the WORLD pose, not the screen projection.
    expect(hull.position.x).toBeCloseTo(WORLD.x, 9);
    expect(camera.worldToScreen(WORLD).x, 'the two are genuinely different')
      .not.toBeCloseTo(WORLD.x, 3);
  });

  it('MULTIPLIES it into the plate alpha: halving the feather halves the '
    + 'callsign, whatever the fade-in is doing that frame', () => {
    // Asserted as a RATIO rather than an absolute, deliberately. A fresh view is
    // mid-fade-IN on its first frame (`Fader`), so the fader term is neither 1
    // nor a number this file should hard-code — pinning it would make this test
    // a hostage of fade timing it has no opinion about. The ratio isolates the
    // one thing that IS the subject: that `softness` enters as a plain factor.
    drive(1);
    const full = textLog[0].alpha;
    drive(0.5);
    const half = textLog[0].alpha;
    expect(full, 'the plate was placed at all').toBeGreaterThan(0);
    expect(half / full, 'softness enters as a plain multiplicative factor').toBeCloseTo(0.5, 9);
  });

  it('...and is a NO-OP at full softness, so the shipped look is unchanged '
    + 'anywhere inside the clear part of the bubble', () => {
    // NO_SOFTENING is `() => 1`, which is what spectate and the pre-feather
    // behaviour both use — the plate must then be exactly its fader.
    drive(1);
    const withFeather = textLog[0].alpha;
    textLog.length = 0;
    const shipLayer = new Container();
    const views = new ContactViews(shipLayer, new NameplateLayer(stubLayer()));
    const store = new ContactStore();
    store.pushFrame(0, rivalContact());
    views.render(store, 0, 0, 16, relationOf, plateFrame); // softness omitted => NO_SOFTENING
    expect(textLog[0].alpha, 'a full feather changes nothing').toBeCloseTo(withFeather, 12);
  });
});

// Story 9.3 (Eric 2026-10-12): "I don't want someone's nameplate sticking out
// from behind the smoke, that gives it away right?" — a plate whose HULL sits
// under countermeasure paint at least `plateHideAlpha` thick is hidden
// outright; the hull itself is never hidden by cover (the overlay shows
// partials: "if the bow is sticking out of the smoke I want to see it").
describe('a nameplate under thick countermeasure paint is hidden; the hull never is', () => {
  const WORLD = { x: 40, y: -20 };
  const camera = { worldToScreen: (p: { x: number; y: number }) => ({ x: p.x, y: p.y }), zoom: MONO_ZOOM };
  const plateFrame = { nameOf: (): string | null => 'RIVAL', camera };
  const HIDE = CLIENT_CONFIG.countermeasure.plateHideAlpha;

  const drive = (cover: number) => {
    textLog.length = 0;
    const shipLayer = new Container();
    const sampled: { x: number; y: number }[] = [];
    const coverAt = (x: number, y: number): number => {
      sampled.push({ x, y });
      return cover;
    };
    const views = new ContactViews(shipLayer, new NameplateLayer(stubLayer()), coverAt);
    const store = new ContactStore();
    store.pushFrame(0, [{ id: 'f1', x: WORLD.x, y: WORLD.y, heading: 0, speed: 10, cls: 'bismarck' }]);
    views.render(store, 0, 0, 16, () => 'enemy', plateFrame);
    const hull = shipLayer.children[0];
    return { plate: textLog[0], hull: { alpha: hull.alpha, visible: hull.visible }, sampled };
  };

  it('thick cover (≥ plateHideAlpha) places the plate at alpha 0, i.e. not visible, sampled at the hull pose', () => {
    const r = drive(HIDE);
    expect(r.plate.alpha).toBe(0);
    expect(r.plate.visible).toBe(false);
    expect(r.sampled.length).toBeGreaterThan(0);
    for (const p of r.sampled) expect([p.x, p.y]).toEqual([WORLD.x, WORLD.y]);
  });

  it('light cover keeps the plate exactly as it is with no cover', () => {
    const none = drive(0).plate.alpha;
    const light = drive(HIDE * 0.5).plate;
    expect(none).toBeGreaterThan(0);
    expect(light.alpha).toBe(none);
    expect(light.visible).toBe(true);
  });

  it('the hull graphic is identical under thick cover and under none', () => {
    expect(drive(1).hull).toEqual(drive(0).hull);
  });
});

// Story 11.6 (Eric 2026-11-15): the NAME TAG is drawn only while the hull's
// center is within the observer's effective class-and-name sight (the eye's
// `sightU`); beyond it the hull still draws, fading in the distance haze.
describe('a nameplate beyond the class-and-name sight is hidden', () => {
  const camera = { worldToScreen: (p: { x: number; y: number }) => ({ x: p.x, y: p.y }), zoom: MONO_ZOOM };
  const plateFrame = { nameOf: (): string | null => 'RIVAL', camera };
  const SIGHT = CONFIG.vision.sight;
  const eye = { frame: null, smoke: [], sightU: SIGHT, hullSightU: CONFIG.vision.hullSight, x: 0, y: 0 };

  const drive = (x: number) => {
    textLog.length = 0;
    const shipLayer = new Container();
    const views = new ContactViews(shipLayer, new NameplateLayer(stubLayer()));
    const store = new ContactStore();
    store.pushFrame(0, [{ id: 'f1', x, y: 0, heading: 0, speed: 0, cls: 'bismarck' }]);
    views.render(store, 0, 0, 16, () => 'enemy', plateFrame, undefined, eye);
    return { plate: textLog[0] };
  };

  it('inside sight the plate shows; past it the plate is at alpha 0', () => {
    expect(drive(SIGHT * 0.9).plate.alpha).toBeGreaterThan(0);
    const far = drive(SIGHT * 1.2);
    expect(far.plate.alpha).toBe(0);
    expect(far.plate.visible).toBe(false);
  });
});

// Eric 2026-12-13: an enemy whose plate (name or hull bar) is drawn wears its
// corner brackets at FULL alpha, no exceptions; a hidden plate leaves them the
// hull's own alpha (render/brackets.ts).
describe('a contact whose plate is drawn brackets at full alpha', () => {
  const camera = { worldToScreen: (p: { x: number; y: number }) => ({ x: p.x, y: p.y }), zoom: MONO_ZOOM };
  const plateFrame = { nameOf: (): string | null => 'RIVAL', camera };
  const SIGHT = CONFIG.vision.sight;
  const eye = { frame: null, smoke: [], sightU: SIGHT, hullSightU: CONFIG.vision.hullSight, x: 0, y: 0 };
  const dim = (): number => 0.4; // a feathered hull: hull and plate both dimmed

  const bracketOf = (x: number, relation: 'own' | 'enemy' = 'enemy') => {
    const views = new ContactViews(new Container(), new NameplateLayer(stubLayer()));
    const store = new ContactStore();
    store.pushFrame(0, [{ id: 'f1', x, y: 0, heading: 0, speed: 0, cls: 'bismarck' }]);
    views.render(store, 0, 0, 16, () => relation, plateFrame, dim, eye);
    const [view] = [...views.shipViews()];
    const out = { x: 0, y: 0, lengthU: 0, color: 0, alpha: 0 };
    expect(view.bracketSource(out)).toBe(true);
    return { alpha: out.alpha, hullAlpha: view.gfx.alpha };
  };

  it('a dimmed hull with its plate drawn brackets at exactly 1', () => {
    const near = bracketOf(SIGHT * 0.5);
    expect(near.hullAlpha, 'premise: the hull itself is dimmed').toBeLessThan(1);
    expect(near.alpha).toBe(1);
  });

  it('a hull beyond the name sight (plate hidden) keeps the hull`s alpha', () => {
    const far = bracketOf(SIGHT * 1.2);
    expect(far.hullAlpha, 'premise: the hull itself is dimmed').toBeLessThan(1);
    expect(far.alpha).toBeCloseTo(far.hullAlpha, 9);
  });

  it('an own-relation contact keeps the hull`s alpha even with its plate drawn', () => {
    const own = bracketOf(SIGHT * 0.5, 'own');
    expect(own.hullAlpha, 'premise: the hull itself is dimmed').toBeLessThan(1);
    expect(own.alpha).toBeCloseTo(own.hullAlpha, 9);
  });
});
