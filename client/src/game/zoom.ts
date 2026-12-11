// CAMERA ZOOM (Story 2.1, Eric ruling 2026-07-24): the user zoom step, the
// spectate zoom, the debounced fog re-bake and the wheel binding.

import { CLIENT_CONFIG } from '../config.js';
import { canUserZoom, stepZoom } from '../render/camera.js';
import { fogZoomStale } from '../render/fog.js';
import { wheelZoom } from '../render/spectate.js';
import type { ZoneView } from '../sim/zoneView.js';
import { wheelScrollsSurface } from '../ui/settings.js';
import { FOG_REBAKE_DEBOUNCE_MS } from './frameLoop.js';
import type { Game } from './gameTypes.js';
import { conningNow } from './inputHooks.js';
import { openSurfaces } from './offerSpend.js';

// --- camera zoom (Story 2.1, Eric ruling 2026-07-24) --------------------------

/**
 * Apply an alive user-zoom target (clamped by Camera.setUserZoom between the
 * whole-map fit and the close framing, amendment 142; the ring fit is a waypoint) and schedule the fog re-bake the new zoom
 * needs. CONNING-ONLY (canUserZoom): inert while spectating (the spectate wheel
 * path below owns zoom there), while sunk-awaiting-respawn, AND before the
 * first frame ever lands (no `you` yet = not conning). Client-render-only — fog
 * visibility stays server-authoritative, so zoom is never an information
 * exploit (the fog hole scales with the zoom; what is revealed does not).
 *
 * Story 5.2 widens it through the sinking window: framing is part of aiming,
 * and a captain fighting their last five seconds must not have the camera go
 * rigid under them. It costs nothing on the anti-cheat side for the same reason
 * it never did — zoom reveals no water the server has not already sent.
 */
function applyUserZoom(g: Game, next: number, sx: number, sy: number): void {
  if (!canUserZoom(g.state.spectating, conningNow(g))) return;
  const before = g.camera.userZoom;
  // THE STRATEGIC ZOOM (Story 11.8): out about the anchor, in toward (sx, sy).
  g.camera.zoomUserAbout(sx, sy, next);
  if (g.camera.userZoom === before) return;
  scheduleZoomFogRebake(g);
}

/** X (+1, in) / Z (-1, out) keyboard zoom step (chokepoint onZoom hook): at
 *  the LAST KNOWN cursor (Eric 2026-10-14; alive too since Story 11.8), or at
 *  the screen centre before any pointermove has reported one (NaN → centre). */
export function handleZoomStep(g: Game, dir: 1 | -1): void {
  const sx = g.mouse.hasPosition ? g.mouse.screenPos.x : NaN;
  const sy = g.mouse.hasPosition ? g.mouse.screenPos.y : NaN;
  if (g.state.spectating) {
    spectateZoomAt(g, sx, sy, stepZoom(g.camera.zoomFactor, dir * CLIENT_CONFIG.zoom.keyStep, g.camera.zoomDetent));
    return;
  }
  applyUserZoom(g, stepZoom(g.camera.userZoom, dir * CLIENT_CONFIG.zoom.keyStep, g.camera.aliveZoomDetents), sx, sy);
}

/**
 * THE SPECTATE ZOOM (Eric 2026-10-14: *"The full zoom-out needs to apply to
 * spectate mode, as well. In this case, the zoom in/out should be localized
 * around my mouse cursor (since my ship has sunk/is otherwise nonexistent)."*).
 * The range is the alive range (Camera.spectateZoomLimits — close framing in,
 * the whole-map fit out, the ring fit a waypoint — amendment 142) and the
 * strategic-zoom rules of Story 11.8 apply (Camera.zoomAbout: out about the
 * anchor, in toward (sx, sy)). No fog re-bake: the fog is off for the whole
 * spectate.
 */
function spectateZoomAt(g: Game, sx: number, sy: number, next: number): void {
  g.camera.zoomAbout(sx, sy, next);
}

/**
 * The fog's sight hole is baked at a pixel radius derived from the zoom, so a
 * zoom change needs a re-bake — a full-canvas OffscreenCanvas draw, debounced
 * to the trailing edge of a zoom burst (wheel spins / held X/Z) exactly like
 * the resize path, so smooth zooming never hitches on per-event bakes.
 */
function scheduleZoomFogRebake(g: Game): void {
  cancelZoomFogRebake(g);
  g.fogZoomTimer = setTimeout(() => {
    g.fogZoomTimer = null;
    g.fog.rebake(g.stage.app.screen.width, g.stage.app.screen.height, g.camera.zoom);
  }, FOG_REBAKE_DEBOUNCE_MS);
}

/**
 * Drop any pending debounced zoom re-bake. Called at every hard boundary that
 * ends the alive zoom's life — spectate entry, return to port, room leave — so
 * a trailing-edge bake can never fire against a torn-down stage.
 */
export function cancelZoomFogRebake(g: Game): void {
  if (g.fogZoomTimer === null) return;
  clearTimeout(g.fogZoomTimer);
  g.fogZoomTimer = null;
}

/**
 * THE LIVE RING FEEDS THE CAMERA, every alive frame (Story 9.8, rulings
 * 127/128): the zoom-out limit re-fits to the ring and the centre slide aims at
 * its centre. A captain sitting at the out limit is carried in as the ring
 * closes — which moves the zoom EVERY tick, so the fog re-bake runs on
 * HYSTERESIS: only once the zoom has drifted more than `redrawZoomFrac` (the
 * same 2 % sub-pixel precedent the terrain and storm layers redraw on) from
 * the zoom the fog was last baked at, and never re-arming a bake already
 * pending (re-arming every frame would starve the trailing-edge debounce).
 */
export function feedCameraRing(g: Game, zv: ZoneView): void {
  g.camera.setRing(zv.cur.cx, zv.cur.cy, zv.cur.r);
  // SPECTATE RIDES THE SAME FEED (Eric 2026-10-14): the spectate ring waypoint is
  // the live ring fit too (the out limit is the map, amendment 142). The fog is hidden for the whole spectate, so there
  // is nothing to re-bake.
  if (g.state.spectating) return;
  if (g.fogZoomTimer !== null) return;
  if (!fogZoomStale(g.fog.bakedZoom, g.camera.zoom, CLIENT_CONFIG.terrain.redrawZoomFrac)) return;
  scheduleZoomFogRebake(g);
}

/**
 * The one wheel listener: while SPECTATING it zooms at the cursor across the
 * alive range (Eric 2026-10-14 — render/spectate.ts wheelZoom into
 * Camera.zoomAbout); while ALIVE it drives the smooth user zoom
 * (Story 2.1; since Story 9.8 a log step between the whole-map fit (ring waypoint on the way) and the
 * close framing).
 *
 * Returns a disposer for the same reason bindVisibility does: it must not
 * outlive the session it steers.
 */
export function bindWheelZoom(game: Game): () => void {
  const onWheel = (e: WheelEvent): void => {
    // A WHEEL AIMED AT THE RESULTS MODAL IS NOT A CAMERA INTENT (review
    // finding). The modal is a scrollable panel and Story 5.3 made it taller
    // — match log, boons, last offer — so scrolling it is now an ordinary
    // action. This listener is on `window`, so every one of those ticks also
    // drove the spectate zoom behind it, which CLEARS the reveal target and
    // pops the backdrop from the whole-map framing to the clamp floor. It was
    // near-invisible before (the dim was almost opaque and the zoom stayed
    // inside [0.5, 1]); against the 0.62 dim it destroys the reveal by
    // reading a scroll as a zoom.
    //
    // THE ESC MENU IS THE SAME CASE (Eric 2026-10-01, cycle 162): the settings
    // overlay is a scrollable panel too, and a wheel over it is the player
    // scrolling the menu — the pure `wheelScrollsSurface` names both surfaces.
    if (wheelScrollsSurface(openSurfaces(game))) return;
    if (game.state.spectating) {
      spectateZoomAt(game, e.clientX, e.clientY, wheelZoom(game.camera.zoomFactor, e.deltaY, game.camera.zoomDetent));
      return;
    }
    const amount = -e.deltaY * CLIENT_CONFIG.zoom.wheelRate;
    applyUserZoom(game, stepZoom(game.camera.userZoom, amount, game.camera.aliveZoomDetents), e.clientX, e.clientY);
  };
  window.addEventListener('wheel', onWheel, { passive: true });
  return () => window.removeEventListener('wheel', onWheel);
}
