// Remote-contact rendering: one ShipView per contact id, posed by sampling its
// SnapshotBuffer at serverNow() - interpDelay. Lifecycle wears the 150ms sight
// fade (fade.ts): a view fades IN when its id first appears in the ContactStore
// and fades OUT (holding its last pose) once the store prunes it, then is
// destroyed. A contact that drops from sight but was just painted hands off
// visually for free — the hull fades out while its blip keeps decaying; no
// coupling needed.
//
// TWO MULTIPLIERS DRIVE A HULL'S ALPHA, AND THEY ARE DIFFERENT THINGS. The Fader
// is a LIFECYCLE ramp (a contact appears / is pruned); the `softness` callback is
// a SPATIAL one — the sight-boundary feather hulls used to get for free from the
// fog composite, and lost this cycle when the `ship` layer moved ABOVE it so
// radar paint would stop covering the ships it represents (render/stage.ts).
// They compose multiplicatively into the one `setFade` channel. The NAMEPLATE
// deliberately keeps the Fader alone: plates still render below the fog, so
// softening them here would apply the same feather twice.
//
// Story 10.4 (Eric's ruling R6): each contact draws in its RELATION color
// (hullArt/relationColor.ts — resolved through the `relationOf` callback threaded
// into render(); a contact is every ship but our own, so in play that is the
// enemy red). The contact's turrets point along the latest frame's `Contact.tu` (ContactStore
// `turretAnglesOf`); none on the wire holds them at rest. Its deck torpedo
// launchers (Story 10.6) point along `Contact.lu` (`launcherAnglesOf`), drawn
// as the generic housing; none on the wire draws none.
//
// THE RAIN LOOK (Story 11.6, Eric's A+D — render/rainSight.ts): `render`'s
// `rain` is the frame's eye (the own hull through this frame's rain, smoke and
// distance haze; null for a spectator), handed to every hull view after its
// pose, so each dissolves by what lies between the observer and its own parts.
// THE NAME TAG (Eric 2026-11-15): drawn only while the hull's center is within
// the observer's effective class-and-name sight (`RainEye.sightU`); beyond it
// the hull draws, fading, with no plate (`plateInSight`).
//
// Story 1.13 (Class Silhouettes): each contact also floats a truesight nameplate
// (render/nameplates.ts). The plate rides this view's SAME snapshot sample (its
// last-applied world pose) projected to screen space, and its alpha is this
// view's Fader alpha every frame — so it fades in/out with the hull for free.
// Text + color latch once the roster name resolves (`plated`); an unresolved
// human gets NO plate (never a session id) and retries per frame.

import type { Container } from 'pixi.js';
import { CONFIG, DEFAULT_CLASS_ID, type HullId } from '@salvo/shared';
import { CLIENT_CONFIG } from '../config.js';
import type { ContactStore } from '../net/snapshots.js';
import type { Point } from './camera.js';
import { ShipView } from './ships.js';
import { relationStroke, relationStyle, type Relation } from '../hullArt/relationColor.js';
import { NameplateLayer, latchPlate, type PlateLook } from './nameplates.js';
import { bracketHalfPx } from './brackets.js';
import { Fader } from './fade.js';
import { plateInSight, type RainEye } from './rainSight.js';

/** Start a contact's fade-out once unseen for this much FRAME time (ms) — read
 *  against `ServerClock.frameNow()`, never `serverNow()` (see `render`). */
export const CONTACT_STALE_MS = CONFIG.tick.interpDelayMs + 300;

/** A contact id's relation to the viewer (hullArt/relationColor.ts `relationOf`
 *  bound to the own id). */
export type RelationFor = (id: string) => Relation;

/**
 * The SPATIAL alpha multiplier for a hull at a world point — the sight-boundary
 * feather (render/fog.ts `hullSightSoftness`), with the caller's exemptions
 * applied (an owned star-shell zone reveals a hull beyond the bubble, and a
 * spectator has no bubble at all). main.ts owns it because only main.ts knows the
 * own pose, the effective sight radius and the active zones; this module only
 * multiplies it in. The sight feather is retired by epic-9 amendment 212
 * (cycle 203): hulls draw at full alpha, so main.ts now hands 1 everywhere.
 *
 * TWO CONSUMERS, ONE VALUE PER HULL PER FRAME: the silhouette and — since the
 * plate rose above the fog this cycle — the nameplate. Both read it at the SAME world point (the hull view's last-applied pose),
 * so a hull and its label can never disagree about how far into the feather they
 * are.
 */
export type HullSoftness = (x: number, y: number) => number;

/** No bubble, no softening — spectate frames are unfogged, and any caller that
 *  has no observer fails toward the hull being fully VISIBLE. */
export const NO_SOFTENING: HullSoftness = () => 1;

/** Per-frame nameplate driving context (Story 1.13). */
export interface PlateFrame {
  /** Roster callsign for a contact id, or null while unsynced — NOT the id
   *  fallback (an unresolved human gets no plate, never a session id). */
  nameOf: (id: string) => string | null;
  /** World→screen projector + current zoom (the same camera transform the hull
   *  gets), for screen-space plate placement. */
  camera: { worldToScreen(p: Point): Point; zoom: number };
}

interface FadingView {
  view: ShipView;
  fader: Fader;
  /** The contact's hull id, cached at creation (a contact never changes hull
   *  mid-life). The plate offset reads the VIEW's own hull (`drawnLengthU`),
   *  never a live store.classOf() — once the store prunes the contact its class
   *  entry is DELETED, and a re-read would pop the plate to the default hull
   *  during the fade-out. */
  hull: HullId;
  /** The relation the hull is painted in (repainted only when it changes). */
  relation: Relation;
  /** True once the nameplate's text + color have resolved and been set —
   *  latched, so a later roster leave keeps the plate (position/alpha only). */
  plated: boolean;
  /** The hull bar's blocks (Story 12.3, `Contact.hb`) as of the last frame
   *  that carried them — held through the fade-out after a prune; null until
   *  one does (no bar). */
  blocks: number | null;
}

/** The empty angle list (a contact with no `tu` holds its turrets at rest). */
const NO_ANGLES: readonly number[] = [];

export class ContactViews {
  private views = new Map<string, FadingView>();
  /** Ids the client knows are sinking or sunk (the seen `sunk` event —
   *  `sinkFlash`/`setSink`/`markSunk`), cleared by `markSpawn`. Held HERE, not
   *  on the view, so a view created mid-window or rebuilt after founder starts
   *  with it. Their plates keep the name but draw no hull bar (Eric 2026-11-23);
   *  the wire still carries `hb: 1` for a sinking hull. */
  private readonly down = new Set<string>();
  /** This frame's rain eye (`render`'s argument), read by `updateView`. */
  private rain: RainEye | null = null;
  /** The plate look scratch, rewritten per plate (no per-frame allocation). */
  private readonly look: PlateLook = { halfPx: 0, zoom: 1, blocks: null };

  constructor(
    private readonly layer: Container,
    private readonly nameplates: NameplateLayer,
    /** The countermeasure cloud paint under a world point (render/
     *  countermeasure.ts `coverAt`, Story 9.3). A plate under paint at least
     *  `plateHideAlpha` thick is hidden — never the hull. Defaults to no cover. */
    private readonly coverAt: (x: number, y: number) => number = () => 0,
  ) {}

  /** How many contact views are live, including fading ones (tests/debug). */
  get count(): number {
    return this.views.size;
  }

  /** Every live contact hull view, fading ones included — the corner
   *  brackets' read (Story 11.8, render/brackets.ts). Hulls only: a radar
   *  paint is never a view here, so it never wears a bracket. */
  *shipViews(): IterableIterator<ShipView> {
    for (const fv of this.views.values()) yield fv.view;
  }

  /** Brief hit flash on a contact (no-op if not currently viewed). */
  flash(id: string): void {
    this.views.get(id)?.view.flash();
  }

  /**
   * THE KILL FLASH (Story 5.2 fix): the confirmation beat on an enemy hull at
   * SINK-ENTRY. No-op if the hull is not currently viewed, exactly like
   * `flash`/`markSunk` — a sinking we witnessed but whose contact we do not
   * hold draws nothing rather than inventing a view at an invented position.
   */
  sinkFlash(id: string): void {
    this.down.add(id);
    const fv = this.views.get(id);
    if (!fv) return;
    fv.view.sinkFlash();
  }

  /**
   * THE PROGRESSIVE SETTLE (Story 5.2 fix): drive a witnessed enemy's window
   * fraction, 0 at sink-entry → 1 at founder. Pushed per frame by
   * net/roomBindings.ts, which owns the deferred-wreck queue and the only exact
   * reading of the server clock. Silently no-ops for an unviewed hull.
   */
  setSink(id: string, progress: number): void {
    this.down.add(id);
    const fv = this.views.get(id);
    if (!fv) return;
    fv.view.setSink(progress);
  }

  /** Tint a contact as sunk; it fades until the store prunes it. The terminal
   *  value of the settle above (`setSink(1)`), so the founder handover is a
   *  continuation rather than a step — see render/ships.ts `hullLook`. */
  markSunk(id: string): void {
    this.down.add(id);
    const fv = this.views.get(id);
    if (!fv) return;
    fv.view.setDowned(true);
  }

  /** Restore a contact on (re)spawn — its hull bar shows again. */
  markSpawn(id: string): void {
    this.down.delete(id);
    const fv = this.views.get(id);
    if (!fv) return;
    fv.view.setDowned(false);
  }

  /**
   * Sample + draw every contact at `renderTime`, advance fades by `dtMs`,
   * destroy views that have fully faded out. `relationOf` resolves each
   * contact's relation color (Story 10.4); `plates` drives the truesight
   * nameplate per contact (Story 1.13).
   * `softness` is the frame's sight-boundary feather (see `HullSoftness`);
   * omitted, hulls draw at full strength, which is the pre-lift behaviour and
   * the right degradation for a caller with no observer.
   * `staleNow` is the STALENESS clock the prune reads — pass
   * `ServerClock.frameNow()`, NOT `serverNow()`: under a lagging server
   * `serverNow()` runs ahead of the frames and pruned contacts that were in
   * every one of them (2026-10-14, see net/clock.ts `frameNow`).
   */
  render(
    store: ContactStore,
    renderTime: number,
    staleNow: number,
    dtMs: number,
    relationOf: RelationFor,
    plates: PlateFrame,
    softness: HullSoftness = NO_SOFTENING,
    rain: RainEye | null = null,
  ): void {
    store.prune(staleNow, CONTACT_STALE_MS);
    this.rain = rain;
    // Only start/keep a view for ids whose buffer can actually produce a pose.
    // A respawn's frame-contacts push can land in the same tick as the spawn
    // event's buffer clear (see net/roomBindings.ts), leaving a briefly empty
    // buffer for a returning id; skipping view creation here (rather than
    // relying on push/clear ordering) means we never draw a fresh view at its
    // ShipView default (0,0) before real position data exists.
    for (const id of store.ids()) {
      const buf = store.get(id);
      if (buf && buf.size > 0) this.viewFor(id, store, relationOf).fader.show();
    }
    for (const [id, fv] of this.views) {
      if (this.updateView(id, fv, store, renderTime, dtMs, relationOf, plates, softness)) {
        this.nameplates.remove(id);
        fv.view.destroy();
        this.views.delete(id);
      }
    }
  }

  /** Advance one view (recolor probe, pose, fade, nameplate); returns true once
   *  the view has fully faded out and should be destroyed. */
  private updateView(
    id: string,
    fv: FadingView,
    store: ContactStore,
    renderTime: number,
    dtMs: number,
    relationOf: RelationFor,
    plates: PlateFrame,
    softness: HullSoftness,
  ): boolean {
    this.recolor(id, fv, relationOf);
    const s = store.get(id)?.sampleAt(renderTime);
    if (s) {
      fv.view.update(s.x, s.y, s.heading);
      fv.view.setTurretAngles(store.turretAnglesOf(id) ?? NO_ANGLES);
      // Story 10.6 (I7): the launcher ANGLES only — the generic housing, since
      // a sighted hull's tube count is not on the wire.
      fv.view.setLaunchers(store.launcherAnglesOf(id) ?? NO_ANGLES, null);
      fv.blocks = store.hullBlocksOf(id) ?? fv.blocks;
    }
    else if (!store.get(id)) fv.fader.hide(); // pruned: hold last pose, fade out
    // The feather reads the view's LAST-APPLIED pose (the same one the plate
    // rides), so a fading-out hull keeps softening against where it actually is
    // rather than snapping to full strength for its last 150ms.
    const p = fv.view.gfx.position;
    fv.view.setFade(fv.fader.update(dtMs) * softness(p.x, p.y));
    fv.view.setRain(this.rain, dtMs);
    this.drivePlate(id, fv, plates, softness);
    return fv.fader.hidden;
  }

  /**
   * Latch (once) the plate's text/color, then position + fade it every frame.
   * Placement rides the hull view's last-applied WORLD pose (gfx.position) — the
   * SAME snapshot sample the hull drew — projected to screen.
   *
   * ALPHA IS `fader × softness`, THE SAME PRODUCT THE HULL WEARS, and the feather half of it arrived this cycle because the plate moved
   * ABOVE the fog (render/stage.ts — Eric: a name is *"never obscured by
   * terrain"*). Under the shipped root order the fog composite physically painted
   * over `plateRoot`, so a plate near the rim of the sight bubble dimmed for
   * free; lifting it into `chartRoot` lifts it over `fogSprite` too, and
   * DESIGN.md's Nameplate row still promises plates fade with truesight
   * resolution. This is the identical bill epic-5 amendment 22 paid when the
   * hulls moved. The `softness` value is the frame's, computed ONCE per hull by
   * `updateView` — never a second evaluation here — and the fader half still
   * holds through the 150ms fade-out on prune, which the product can never
   * invert (softness ∈ (0, 1]).
   *
   * SAMPLED AT `gp` — THE HULL'S WORLD POSE — RATHER THAN AT THE PLATE'S OWN
   * POSITION, deliberately. The plate is drawn above the hull's bounding circle
   * (up to ~73u in world terms for a battleship at typical zoom, against an
   * 82.5u feather band), so a screen-space fog texture used to fade it by its
   * own position and this does not reproduce that. It reproduces something
   * better: the label fades WITH the hull it labels, which is the whole point
   * of the one-softness-per-hull contract above — a hull and its own callsign
   * can never disagree about how far into the feather they are. Feeding it the
   * projected `sc` here would be the classic wrong-coordinate bug and every
   * feather assertion would still pass, so `nameplatesAboveTerrain.test.ts`
   * pins the sample point directly against a camera where screen != world.
   */
  private drivePlate(
    id: string,
    fv: FadingView,
    plates: PlateFrame,
    softness: HullSoftness,
  ): void {
    if (!fv.plated) {
      const r = latchPlate(false, plates.nameOf(id), relationStroke(fv.relation));
      if (r.plate) this.nameplates.set(id, r.plate.text, r.plate.color);
      fv.plated = r.latched;
    }
    const gp = fv.view.gfx.position;
    const sc = plates.camera.worldToScreen({ x: gp.x, y: gp.y });
    // Story 12.3: the plate (name + hull bar) stacks on the corner bracket's
    // top edge — the SAME half the bracket draws at (`bracketHalfPx` of the
    // drawn length), so the two can never disagree.
    const look = this.look;
    look.zoom = plates.camera.zoom;
    look.halfPx = bracketHalfPx(fv.view.drawnLengthU() * look.zoom);
    // A hull known to be sinking keeps its name but loses its bar (Eric
    // 2026-11-23) — null is the plate's "no bar" (render/nameplates.ts).
    look.blocks = this.down.has(id) ? null : fv.blocks;
    // UNDER THICK COUNTERMEASURE PAINT THE NAME GOES (Eric 2026-10-12: "I don't
    // want someone's nameplate sticking out from behind the smoke, that gives it
    // away"). Sampled at the hull pose like the feather; the hull itself is
    // never hidden here — the overlay already shows partials.
    // ...and BEYOND THE CLASS-AND-NAME SIGHT the name goes too (Story 11.6,
    // Eric 2026-11-15): the hull still draws there, fading in the haze.
    const covered = this.coverAt(gp.x, gp.y) >= CLIENT_CONFIG.countermeasure.plateHideAlpha;
    const shown = !covered && plateInSight(this.rain, gp.x, gp.y) ? 1 : 0;
    // An ENEMY's drawn plate (name or bar) puts its corner brackets at full
    // alpha (Eric 2026-12-13, render/brackets.ts); a hidden one — or an own-
    // relation contact (a spectator's own id) — leaves them the hull's.
    const drawn = this.nameplates.place(id, sc.x, sc.y - look.halfPx, fv.fader.alpha * softness(gp.x, gp.y) * shown, look);
    fv.view.setPlateShown(drawn && fv.relation === 'enemy');
  }

  /** Repaint a captain hull (and its plate) if its relation moved — one
   *  compare per frame; in play a contact's relation never changes. */
  private recolor(id: string, fv: FadingView, relationOf: RelationFor): void {
    const r = relationOf(id);
    if (r === fv.relation) return;
    fv.relation = r;
    const style = relationStyle(r);
    fv.view.setColors(style.stroke, style.fill);
    fv.plated = false;
  }

  private viewFor(id: string, store: ContactStore, relationOf: RelationFor): FadingView {
    let fv = this.views.get(id);
    if (!fv) {
      // A contact's hull id is static (set on first sighting) — render its true
      // silhouette. Default guards a never-sighted id.
      const hullId = store.classOf(id) ?? DEFAULT_CLASS_ID;
      const relation = relationOf(id);
      const style = relationStyle(relation);
      const fader = new Fader();
      fv = { view: new ShipView(style, hullId), fader, hull: hullId, relation, plated: false, blocks: null };
      this.layer.addChild(fv.view.gfx);
      this.views.set(id, fv);
    }
    return fv;
  }
}
