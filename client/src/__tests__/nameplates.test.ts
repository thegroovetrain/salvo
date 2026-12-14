// Truesight nameplates (Story 1.13) — the pure helpers + the latch state
// machine that render/contacts.ts and main.ts drive. Covers the spec's I/O &
// Edge-Case Matrix: latch (no plate before resolve → appears on resolve →
// persists after roster leave), textSafe relation color (Story 10.4), code-point-safe 14-char mid-ellipsis (incl. surrogate pairs), the
// uppercase rule + ordering, and the constant-screen-size screenY math.
//
// The NameplateLayer's Pixi Text lifecycle isn't exercised here (jsdom has no
// canvas text metrics, matching every other client render test — only Graphics
// is constructed). The latch decision the layer is driven by is factored into
// pure helpers, which is what these tests pin.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Graphics, type Container } from 'pixi.js';
import { CONFIG, DEFAULT_CLASS_ID, SHIP_CLASS_IDS, type Contact, type HullId } from '@salvo/shared';
import { textSafe } from '../util/color.js';
import { NAME_MAX } from '../util/text.js';
import { relationStroke, type Relation } from '../hullArt/relationColor.js';
import {
  plateText,
  plateColor,
  resolvePlate,
  latchPlate,
  plateStack,
  nameFitAt,
  NameplateLayer,
} from '../render/nameplates.js';
import { bracketHalfPx } from '../render/brackets.js';
import { CLIENT_CONFIG } from '../config.js';
import { ContactViews, CONTACT_STALE_MS } from '../render/contacts.js';
import { ContactStore } from '../net/snapshots.js';

// jsdom has no canvas text metrics, so Pixi's Text can't rasterize here (every
// other client render test constructs only Graphics). Partial-mock pixi.js —
// keep the real Container/Graphics scene graph, swap ONLY Text for a metric-free
// stub that captures text/style/position/alpha/visible/anchor/destroy so the
// NameplateLayer's Pixi lifecycle + the ContactViews plate driver are testable.
const textLog = vi.hoisted(() => [] as StubTextRecord[]);
interface StubTextRecord {
  text: string;
  textWrites: number;
  style: Record<string, unknown>;
  alpha: number;
  visible: boolean;
  destroyed: boolean;
  position: { x: number; y: number };
  anchor: { x: number; y: number };
}
vi.mock('pixi.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pixi.js')>();
  class StubText {
    private _text: string;
    textWrites = 1;
    style: Record<string, unknown>;
    alpha = 1;
    visible = true;
    destroyed = false;
    position = { x: 0, y: 0, set(x: number, y: number): void { this.x = x; this.y = y; } };
    anchor = { x: 0, y: 0, set(x: number, y: number): void { this.x = x; this.y = y; } };
    constructor(opts: { text: string; style: Record<string, unknown> }) {
      this._text = opts.text;
      this.style = { ...opts.style };
      textLog.push(this as unknown as StubTextRecord);
    }
    get text(): string { return this._text; }
    set text(v: string) { this._text = v; this.textWrites++; }
    destroy(): void { this.destroyed = true; }
  }
  return { ...actual, Text: StubText };
});

/** A stub scene-graph parent — addChild is the only method the layers call. */
const stubLayer = (): Container => ({ addChild() {}, removeChild() {} }) as unknown as Container;

beforeEach(() => {
  textLog.length = 0;
});

const ENEMY = relationStroke('enemy');
/** A zoom (px per u) at which every name draws in the mono Text. */
const MONO_ZOOM = 4;
const RELATIONS: readonly Relation[] = ['own', 'enemy'];
const enemyIs = (): Relation => 'enemy';

describe('plateText — uppercase + ellipsize (ellipsis BEFORE uppercase)', () => {
  it('uppercases a short name unchanged', () => {
    expect(plateText('ahab')).toBe('AHAB');
    expect(plateText('Sea Wolf')).toBe('SEA WOLF');
  });

  it('leaves a NAME_MAX-code-point name untouched (then uppercased)', () => {
    const atCap = 'abcdefghijklmnopqrstuvwxyz'.repeat(4).slice(0, NAME_MAX);
    expect(plateText(atCap)).toBe(atCap.toUpperCase());
  });

  it('mid-ellipsizes an over-length name to NAME_MAX code points, THEN uppercases', () => {
    // Ellipsize the RAW name first, so the feed and the plate agree on which
    // characters survive; uppercase is display-only.
    const long = 'abcdefghijklmnopqrstuvwxyz'.repeat(4).slice(0, NAME_MAX + 5);
    expect([...plateText(long)]).toHaveLength(NAME_MAX);
    expect(plateText(long)).toContain('…');
  });

  it('slices on CODE POINTS — a long emoji name never yields a lone surrogate', () => {
    const name = '🚢'.repeat(NAME_MAX + 2); // two UTF-16 units per code point
    const out = plateText(name);
    expect([...out]).toHaveLength(NAME_MAX); // counted in code points
    const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    expect(loneSurrogate.test(out)).toBe(false);
    expect(out).not.toContain('�');
  });

  it('re-ellipsizes when uppercase EXPANDS code points past the cap (ß→SS)', () => {
    // A name at the cap: ellipsize leaves it, but toUpperCase doubles each
    // ß to SS — the result must be re-ellipsized back to ≤ NAME_MAX cps so
    // the plate can never overrun (Pixi would otherwise render an over-length line).
    const out = plateText('ß'.repeat(NAME_MAX));
    expect([...out].length).toBeLessThanOrEqual(NAME_MAX);
    expect(out).toContain('…'); // proof the uppercased overflow was re-ellipsized
  });
});

describe('plateColor — text-safe relation stroke', () => {
  it('is the relation stroke\'s text-safe (≥4.5:1) variant for a captain', () => {
    for (const r of RELATIONS) expect(plateColor(relationStroke(r))).toBe(textSafe(relationStroke(r)));
  });
});

describe('resolvePlate — the latch gate', () => {
  it('a captain with an unsynced name does NOT resolve (no plate, no id leak)', () => {
    for (const r of RELATIONS) expect(resolvePlate(null, relationStroke(r))).toBeNull();
  });

  it('a synced captain resolves to uppercase callsign + text-safe relation color', () => {
    expect(resolvePlate('ace', ENEMY)).toEqual({ text: 'ACE', color: textSafe(ENEMY) });
  });

  it('strips control chars so a newline never reaches Pixi as a multi-line plate', () => {
    const r = resolvePlate('AB\nCD', ENEMY);
    expect(r?.text).toBe('ABCD');
    expect(r?.text).not.toContain('\n');
  });

  it('does NOT latch a blank plate for a zero-width-only name (stays unresolved)', () => {
    // All-format-char (ZWSP U+200B) or empty/whitespace name → null, so the
    // driver keeps retrying rather than latching an invisible plate that never
    // re-resolves. Format chars are Cf (not stripped), but all-Cf still fails the gate.
    expect(resolvePlate('​​', ENEMY)).toBeNull();
    expect(resolvePlate('', ENEMY)).toBeNull();
    expect(resolvePlate('   ', ENEMY)).toBeNull();
  });

  it('keeps an emoji ZWJ sequence intact (format chars survive)', () => {
    // The ZWJ (U+200D) is a format char but must NOT be stripped — the family
    // emoji is one grapheme built from it. Only true control chars are removed.
    const family = '👨‍👩‍👧‍👦';
    const r = resolvePlate(family, ENEMY);
    expect(r?.text).toBe(family); // ≤ 14 code points, uppercase is a no-op on emoji
    expect(r?.text).toContain('‍');
  });
});

describe('latchPlate — resolve once, then persist', () => {
  it('emits no plate before the roster syncs, then the plate on resolve', () => {
    // Frame 1: unresolved human → nothing to set, not yet latched.
    const f1 = latchPlate(false, null, ENEMY);
    expect(f1.plate).toBeNull();
    expect(f1.latched).toBe(false);
    // Frame 2: the name lands → the plate resolves and latches.
    const f2 = latchPlate(false, 'ACE', ENEMY);
    expect(f2.plate).toEqual({ text: 'ACE', color: textSafe(ENEMY) });
    expect(f2.latched).toBe(true);
  });

  it('persists a latched plate even after the player leaves the roster', () => {
    // Already latched; the roster entry vanished (name back to null). The
    // driver sets nothing (keeps the existing Text) and stays latched.
    const f = latchPlate(true, null, ENEMY);
    expect(f.plate).toBeNull();
    expect(f.latched).toBe(true);
  });
});

describe('plateStack — name, then bar, then the bracket top edge (Story 12.3)', () => {
  it('puts the bar padPx above the bracket and the name nameGapPx above the bar', () => {
    const top = 100;
    const { barTop, nameBottom } = plateStack(top);
    expect(top - (barTop + CLIENT_CONFIG.hullBar.heightPx)).toBe(CLIENT_CONFIG.hullBar.padPx);
    expect(barTop - nameBottom).toBe(CLIENT_CONFIG.nameplate.nameGapPx);
  });
});

describe('ContactViews plate offset survives prune (no fallback-hull pop)', () => {
  const contact = (cls: Contact['cls']): Contact[] => [{ id: 'e1', x: 100, y: 50, heading: 0, speed: 0, cls }];
  const camera = { worldToScreen: (p: { x: number; y: number }) => ({ x: p.x, y: p.y }), zoom: 1 };
  const plates = { nameOf: () => 'ADM', camera };
  const len = (id: HullId): number => CONFIG.shipClasses[id].hull.length;
  // The captain hull whose plate offset differs MOST from the default-class
  // fallback, so a pop to the fallback is unmistakable.
  const SEEN: HullId = SHIP_CLASS_IDS.reduce((best, id) =>
    Math.abs(len(id) - len(DEFAULT_CLASS_ID)) > Math.abs(len(best) - len(DEFAULT_CLASS_ID)) ? id : best,
  );
  /** The name's bottom y over a hull of `id` at (_, 50), zoom 1. */
  const nameY = (id: HullId): number => plateStack(50 - bracketHalfPx(len(id))).nameBottom;

  it('holds the sighted hull\'s plate offset through the fade-after-prune', () => {
    const nameplates = new NameplateLayer(stubLayer());
    const views = new ContactViews(stubLayer(), nameplates);
    const store = new ContactStore();

    // Sight a non-default captain and render once (creates the view + latches the plate).
    store.pushFrame(0, contact(SEEN));
    views.render(store, 0, 0, 16, enemyIs, plates);
    const plate = textLog.find((t) => t.text === 'ADM');
    expect(plate).toBeDefined();
    expect(plate!.position.y).toBeCloseTo(nameY(SEEN), 6); // its own offset while sighted

    // Stop pushing; advance past the stale TTL so prune drops the contact — its
    // class entry is DELETED, so a live store.classOf() would fall back to
    // DEFAULT_CLASS_ID. The cached hull id must keep the sighted offset (no pop).
    const afterTtl = CONTACT_STALE_MS + 1;
    views.render(store, afterTtl, afterTtl, 16, enemyIs, plates);
    expect(plate!.position.y).toBeCloseTo(nameY(SEEN), 6); // STILL its own, not popped
    // Sanity: the default-class fallback would have produced a visibly different y.
    expect(nameY(DEFAULT_CLASS_ID)).not.toBeCloseTo(nameY(SEEN), 2);
  });
});

// UX-DR22 / Story 5.3 (the omniscient reveal): at spectate the server delivers
// every afloat hull as an ordinary Contact (no observer bubble applies), so this
// exercises the SAME drivePlate path every contact always uses — the reveal adds
// no new plate logic, it just means every hull on the ocean reaches it in one
// frame. What's pinned here is the property the reveal DEPENDS on: nothing in
// that big a batch gets skipped, every captain reads their callsign.
describe('ContactViews — every revealed hull latches a plate in one frame (UX-DR22)', () => {
  const contact = (id: string, cls: Contact['cls']): Contact => ({ id, x: 0, y: 0, heading: 0, speed: 0, cls });
  const camera = { worldToScreen: (p: { x: number; y: number }) => p, zoom: 1 };

  it('resolves a plate for every synced captain in a big reveal-shaped frame', () => {
    const nameplates = new NameplateLayer(stubLayer());
    const views = new ContactViews(stubLayer(), nameplates);
    const store = new ContactStore();

    const humans: Record<string, { name: string }> = {
      h1: { name: 'ace' },
      h2: { name: 'boss' },
      h3: { name: 'zed' },
    };

    store.pushFrame(0, Object.keys(humans).map((id) => contact(id, DEFAULT_CLASS_ID)));

    const plates = { nameOf: (id: string) => humans[id]?.name ?? null, camera };
    views.render(store, 0, 0, 16, enemyIs, plates);

    // Nothing in the batch was skipped — every captain latched.
    for (const id of Object.keys(humans)) expect(nameplates.has(id)).toBe(true);

    // Captains: uppercase callsign in the enemy relation stroke's text-safe variant.
    for (const h of Object.values(humans)) {
      const rec = textLog.find((t) => t.text === h.name.toUpperCase());
      expect(rec).toBeDefined();
      expect(rec!.style.fill).toBe(textSafe(ENEMY));
    }
  });

  // The deliberate id-leak guard already pinned above (`resolvePlate — the latch
  // gate`, "a captain with an unsynced name does NOT resolve") carries into
  // the reveal unchanged: the "every hull" property above is scoped to hulls WITH
  // a resolved roster entry. An unsynced human is excluded from that set BY
  // DESIGN — never falls back to its session id — so it must not gain a plate
  // just because the reveal put many more contacts on screen at once.
  it('a captain whose name never synced still resolves NO plate inside a large reveal frame', () => {
    const nameplates = new NameplateLayer(stubLayer());
    const views = new ContactViews(stubLayer(), nameplates);
    const store = new ContactStore();

    const [first, second] = SHIP_CLASS_IDS;
    store.pushFrame(0, [contact('ace', first), contact('ghost', second)]);
    const plates = { nameOf: (id: string) => (id === 'ace' ? 'ace' : null), camera };
    views.render(store, 0, 0, 16, enemyIs, plates);

    expect(nameplates.has('ace')).toBe(true); // synced human: plates
    expect(nameplates.has('ghost')).toBe(false); // unsynced human: no plate, ever
  });
});

describe('NameplateLayer — Pixi Text lifecycle state machine', () => {
  it('set() creates the Text once, then diff-before-assigns on text (color always writes)', () => {
    const layer = new NameplateLayer(stubLayer());
    layer.set('a', 'HELLO', 0x111111);
    const t = textLog[0];
    expect(textLog).toHaveLength(1);
    expect(t.text).toBe('HELLO');
    expect(t.textWrites).toBe(1);

    layer.set('a', 'HELLO', 0x222222); // same text, new color
    expect(textLog).toHaveLength(1); // not recreated
    expect(t.textWrites).toBe(1); // text NOT re-assigned (avoids re-rasterize)
    expect(t.style.fill).toBe(0x222222); // color still updates

    layer.set('a', 'WORLD', 0x333333); // changed text
    expect(t.text).toBe('WORLD');
    expect(t.textWrites).toBe(2);
  });

  it('place() on an id without a plate is a no-op (no throw)', () => {
    const layer = new NameplateLayer(stubLayer());
    expect(() => layer.place('ghost', 10, 20, 1)).not.toThrow();
    expect(textLog).toHaveLength(0);
  });

  it('hide() then place(alpha>0) re-shows the plate', () => {
    // CURRENT behavior: place() re-shows whenever alpha>0, so own-plate
    // discipline relies on `main.ts` calling `place` only where the plate is
    // meant to be seen. It is NOT true that updateOwnPlate stops while
    // spectating (the stale claim this comment used to make): since Story 5.3
    // `renderSpectate` calls it every frame for the WRECK, and hides the own
    // plate only where there is no wreck to label. This pins the re-show
    // behavior, not a guarantee about who calls it.
    const layer = new NameplateLayer(stubLayer());
    layer.set('a', 'X', 0x1);
    const t = textLog[0];
    // a zoom whose name size is the mono (the Text), not the 5×7 pixel font
    const look = { halfPx: 0, zoom: MONO_ZOOM, blocks: null };
    expect(nameFitAt(MONO_ZOOM).pixel, 'premise: the mono shows at this zoom').toBe(false);
    layer.place('a', 10, 20, 1, look);
    expect(t.visible).toBe(true);
    layer.hide('a');
    expect(t.visible).toBe(false);
    layer.place('a', 10, 20, 0.5, look);
    expect(t.visible).toBe(true);
    expect(t.alpha).toBe(0.5);
  });

  it('remove() destroys the Text and drops it; a later set() recreates', () => {
    const layer = new NameplateLayer(stubLayer());
    layer.set('a', 'X', 0x1);
    const first = textLog[0];
    layer.remove('a');
    expect(first.destroyed).toBe(true);
    expect(layer.has('a')).toBe(false);

    layer.set('a', 'Y', 0x2); // recreate after removal
    expect(layer.has('a')).toBe(true);
    expect(textLog).toHaveLength(2);
    expect(textLog[1].text).toBe('Y');
  });
});

// STORY 12.3 REVIEW FIX PASS — the hull bar never waits on the name, and the
// pixel-font name is centred on its FOLDED width.
describe('the plate stack without a name, and the pixel name`s centre (12.3 review)', () => {
  /** A layer that keeps what is added to it, so the Graphics can be read. */
  function keepingLayer(): { layer: Container; kids: unknown[] } {
    const kids: unknown[] = [];
    return { layer: { addChild: (c: unknown) => kids.push(c), removeChild() {} } as unknown as Container, kids };
  }
  const isGraphics = (o: unknown): o is Graphics => o instanceof Graphics;

  it('an in-sight hull with a known step gets its hull bar before its name resolves; the name joining never moves it', () => {
    const { layer, kids } = keepingLayer();
    const plates = new NameplateLayer(layer);
    const look = { halfPx: 20, zoom: MONO_ZOOM, blocks: 3 };
    plates.place('a', 200, 300, 1, look);
    expect(plates.has('a'), 'no name latched yet').toBe(false);
    const bars = kids.filter(isGraphics);
    expect(bars).toHaveLength(1);
    const bar = bars[0];
    expect(bar.visible).toBe(true);
    expect({ x: bar.x, y: bar.y }).toEqual({ x: 200, y: plateStack(300).barTop });
    plates.set('a', 'ACE', 0x1);
    plates.place('a', 200, 300, 1, look);
    expect(plates.has('a')).toBe(true);
    expect(kids.filter(isGraphics)[0]).toBe(bar);
    expect({ x: bar.x, y: bar.y }).toEqual({ x: 200, y: plateStack(300).barTop });
  });

  it('a hull with no known step and no name draws nothing', () => {
    const { layer, kids } = keepingLayer();
    const plates = new NameplateLayer(layer);
    plates.place('a', 200, 300, 1, { halfPx: 20, zoom: MONO_ZOOM, blocks: null });
    expect(kids.filter(isGraphics).every((g) => !g.visible)).toBe(true);
  });

  it('place() reports whether it drew: name, bar only, nothing, alpha 0 (Eric 2026-12-13)', () => {
    const named = new NameplateLayer(stubLayer());
    named.set('a', 'ACE', 0x1);
    expect(named.place('a', 200, 300, 0.3, { halfPx: 20, zoom: MONO_ZOOM, blocks: null }), 'name, no bar').toBe(true);
    expect(named.place('a', 200, 300, 0, { halfPx: 20, zoom: MONO_ZOOM, blocks: 3 }), 'alpha 0').toBe(false);

    const barOnly = new NameplateLayer(stubLayer());
    expect(barOnly.place('b', 200, 300, 1, { halfPx: 20, zoom: MONO_ZOOM, blocks: 3 }), 'bar only').toBe(true);

    const empty = new NameplateLayer(stubLayer());
    expect(empty.place('c', 200, 300, 1, { halfPx: 20, zoom: MONO_ZOOM, blocks: null }), 'nothing to draw').toBe(false);
  });

  it('a decomposed name (base letter + combining mark) is centred on its folded width', () => {
    const { layer, kids } = keepingLayer();
    const plates = new NameplateLayer(layer);
    const name = 'ÉVE'; // É decomposed: four code points, three glyphs
    plates.set('a', name, 0xffffff);
    const PIXEL_ZOOM = 1e-4;
    expect(nameFitAt(PIXEL_ZOOM).pixel, 'premise: the pixel font shows at this zoom').toBe(true);
    plates.place('a', 100, 300, 1, { halfPx: 4, zoom: PIXEL_ZOOM, blocks: null });
    const pixel = kids.filter(isGraphics).find((g) => g.visible)!;
    expect(pixel).toBeDefined();
    const b = pixel.getLocalBounds();
    // integer pixels: an odd drawn width centres to the half pixel, no further
    expect(Math.abs(pixel.x + b.x + b.width / 2 - 100)).toBeLessThanOrEqual(0.5);
  });
});
