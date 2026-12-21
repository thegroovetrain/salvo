// THE CONSOLES (HUD bar, weapon rows, ability squares): layout and readouts
// each frame, the hover flyouts, console presses and their denied pulses.

import {
  CONFIG,
  DEFAULT_SHIFT,
  EQUIPMENT_IS_WEAPON,
  NO_CARDS,
  SLOT_BOOST,
  turretMounts,
} from '@salvo/shared';
import { amberPulseWinner } from '../render/attention.js';
import { consoleAbilityKey, consoleRowKey } from '../render/flashBudget.js';
import { conning, type OwnStatus } from '../render/hud.js';
import {
  ABILITY_KINDS,
  type BarHover,
  barHoverAt,
  consoleHit,
  type ConsoleHit,
  consoleLayout,
  type ConsoleLayout,
  openWaterOffset,
  rowSlot,
  WEAPON_ROW_KINDS,
  type WeaponRowKind,
} from '../render/console/layout.js';
import type { CardStatRow } from '../ui/boonCopy.js';
import {
  type AbilityModel,
  abilityModels,
  consoleReadouts,
  detentIndexOf,
  helmKinematics,
  hoverPreview,
  hullAmberChannel,
  hullFraction,
  hullHoldsLit,
  NO_SHIFT_WINDOW,
  type PreviewMarks,
  type Readout,
  type ReadoutShip,
  rowTableReadouts,
  type ShiftWindow,
  shiftWindowFor,
  shipFold,
  type WeaponRowModel,
  weaponRowModels,
} from '../render/console/readouts.js';
import type { HudBarView } from '../render/console/hudBar.js';
import {
  abilityFlyout,
  cardFlyout,
  cardOpensBox,
  type FlyoutModel,
  type FoldPair,
  previewTarget,
  rowCardFlyout,
  shipCardFlyouts,
  weaponFlyout,
} from '../render/console/flyout.js';
import type { FlyoutItem } from '../ui/hudFlyout.js';
import { DeniedPulse } from '../render/deniedFire.js';
import { abilityAtSquare, abilitySquare, HOTBAR_SQUARE_COUNT } from '../render/hotbarSquares.js';
import { KeyboardInput } from '../input/keyboard.js';
import type { ScreenPoint } from '../input/mouse.js';
import type { RenderPose } from '../sim/prediction.js';
import { settings } from '../settings/store.js';
import { hudHeight, hudPoint, hudWidth } from './frameLoop.js';
import type { ConsoleCache, Game } from './gameTypes.js';
import { activeWindows, modalOpen } from './inputHooks.js';
import { boostUntilNow, helmAxes, publicState } from './ownState.js';

/**
 * THE HUD BAR, one call (Story 12.3 Part B; the consoles' contract, Story
 * 10.10). It shows while the player is CONNING a hull in-match — the held start
 * line and the dev/sandbox ready room included (the weapons and abilities
 * dimmed at the line, see `dim`) and the WHOLE sinking window: amendment 10
 * keeps every fitted slot activatable all the way down, so the surface those
 * slots live on stays on screen. It dies with the hull at FOUNDER (spectate /
 * reveal) and on return to port. SPACE-HOME follows it (AC 28): the camera's
 * focus is the centre of the open water beside the bar while it shows.
 *
 * Called after renderFiring so this frame's denied pulses are resolved.
 */
export function updateConsoles(
  g: Game,
  status: OwnStatus,
  pose: RenderPose,
  ringUrgent: boolean,
  freeze: boolean,
  nowSec: number,
  nowMs: number,
): void {
  if (!conning(status)) {
    hideConsoles(g);
    return;
  }
  const layout = consoleLayoutNow(g);
  const shiftWin = shiftWindowNow(g);
  const readouts = consoleReadoutsNow(g, shiftWin);
  const preview = hoverMarksNow(g, shiftWin);
  const frame: ConsoleFrame = { status, pose, readouts, preview, ringUrgent, freeze, nowSec, nowMs };
  const rows = weaponRowModels(weaponsInput(g, frame));
  const abilities = abilityModels(abilitiesInput(g, status));
  const hover = barHoverAt(layout.bar, hudPoint(g, g.mouse.screenPos), { shown: g.consolesShown, inside: g.mouse.pointerInside, onCanvas: g.mouse.pointerOnCanvas });
  g.hudBar.update(hudBarView(g, frame, rows, abilities, hover), layout.bar);
  g.consolesShown = true;
  // Space-home at the centre of the open water beside the SCALED bar (fix 10).
  g.camera.setFocusOffset(openWaterOffset(layout.side, layout.bar.scale) * g.uiScale);
  updateFlyout(g, layout, status, rows, abilities, hover);
}

/** One frame's shared bar inputs. */
interface ConsoleFrame {
  status: OwnStatus;
  pose: RenderPose;
  readouts: readonly Readout[];
  preview: PreviewMarks | null;
  ringUrgent: boolean;
  freeze: boolean;
  nowSec: number;
  nowMs: number;
}

/** The bar gone with the hull (founder / spectate / port); the camera's focus
 *  back on the screen centre. */
export function hideConsoles(g: Game): void {
  g.hudBar.hide();
  g.flyout.hide();
  g.consolesShown = false;
  g.camera.setFocusOffset(0);
}

/** A TRANSIENT pose gap: the bar hidden, its breathing state (and the focus) kept. */
export function hideConsolesTransient(g: Game): void {
  g.hudBar.hideTransient();
  g.flyout.hide();
  g.consolesShown = false;
}

/**
 * EVERY CONSOLE NUMBER (O7), off the own fold — memoised on the fold's
 * identity (`applyOwnStats` swaps `ownStats` / `ownSlots` together whenever the
 * class, the cards, the Shift or the index bonus change), so a frame with
 * nothing new reuses the same array and the consoles redraw nothing — and on
 * the running Shift window (`shiftWindowNow`), so ENGINES / ARMOR move exactly
 * when a Speed Boost / Hunker window opens or closes.
 */
function consoleReadoutsNow(g: Game, shiftWin: ShiftWindow): readonly Readout[] {
  const c = g.consoleCache;
  if (c.stats === g.ownStats && c.slots === g.ownSlots && c.window === shiftWin) return c.readouts;
  c.stats = g.ownStats;
  c.slots = g.ownSlots;
  c.window = shiftWin;
  c.readouts = consoleReadouts({ stats: g.ownStats, loadout: g.ownSlots, cards: g.state.net.you?.cards ?? NO_CARDS, cls: g.ownClass, window: shiftWin });
  return c.readouts;
}

/**
 * The fitted Shift's running window this frame — the same sources
 * `activeWindows` reads: the fitted Shift slot, the prediction-aware
 * `boostUntilNow` for Speed Boost, the server's self-private `you.hunkerUntil`
 * for Hunker. A frozen constant
 * (`shiftWindowFor`), so the per-frame path allocates nothing.
 */
function shiftWindowNow(g: Game): ShiftWindow {
  const you = g.state.net.you;
  if (!you) return NO_SHIFT_WINDOW;
  const now = g.clock.serverNow();
  return shiftWindowFor(g.ownSlots[SLOT_BOOST] ?? null, now < boostUntilNow(g), now < (you.hunkerUntil ?? 0));
}

/**
 * THE LAYOUT (the pure spine), recomputed only when the logical viewport,
 * the countdown flag (REDRAW in the offer group) or the HUD SIDE changes — the
 * bar, its flyout and the offer group draw from, and the press gate hit-tests
 * against, this ONE object.
 */
export function consoleLayoutNow(g: Game): ConsoleLayout {
  const c = g.consoleCache;
  const w = hudWidth(g);
  const h = hudHeight(g);
  const countdown = (publicState(g).matchPhase ?? 'waiting') === 'countdown';
  // The player's HUD SIDE (AC 28) is in the key: a settings change re-lays.
  const side = settings.current.hudSide;
  const key = `${w}|${h}|${countdown ? 1 : 0}|${side}`;
  if (c.layout !== null && key === c.layoutKey) return c.layout;
  c.layoutKey = key;
  c.layout = consoleLayout(w, h, { countdown, side });
  return c.layout;
}

/** THE HOVER PREVIEW (R18 / AC 36): the hovered offer card's marks — a REAL
 *  re-fold of `effectiveStats` with the card (`hoverPreview`), memoised on
 *  (line, fold), and the tile they point at (`previewTarget`). A REFUSED card
 *  (the shared `pickRefusal` over the replayed slot ids — the refusal
 *  `offerView` greys it on) previews nothing: no amber lie. Both re-folds
 *  carry the same Shift window, so an open window marks nothing. */
function hoverMarksNow(g: Game, shiftWin: ShiftWindow): PreviewMarks | null {
  const c = g.consoleCache;
  if (c.previewLine === g.hoverLine && c.previewStats === g.ownStats && c.previewWindow === shiftWin) return c.preview;
  c.previewLine = g.hoverLine;
  c.previewStats = g.ownStats;
  c.previewWindow = shiftWin;
  const ship = ownReadoutShip(g, shiftWin);
  c.preview = ship ? hoverPreview(ship, g.hoverLine, g.ownSlots) : null;
  c.target = previewTarget(c.preview);
  targetFolds(c, ship, g.hoverLine);
  return c.preview;
}

/** The before / after reads the target's boxes diff: a ship-stat card's two
 *  folds, a weapon card's two row tables. */
function targetFolds(c: ConsoleCache, ship: ReadoutShip | null, line: string | null): void {
  const t = c.target;
  c.folds = ship !== null && t?.kind === 'ship' ? foldPair(ship, line) : null;
  c.rowTables = ship !== null && t?.kind === 'row' ? rowTablePair(ship, t.row, line) : null;
}

/** A weapon row's whole stat table without and with a hovered card line, or null. */
function rowTablePair(ship: ReadoutShip, kind: WeaponRowKind, line: string | null): ConsoleCache['rowTables'] {
  if (line === null) return null;
  const before = rowTableReadouts(ship, kind);
  const after = rowTableReadouts(ship, kind, line);
  return before === null || after === null ? null : { before, after };
}

/** The own ship's fold inputs under the running Shift window, or null. */
function ownReadoutShip(g: Game, shiftWin: ShiftWindow): ReadoutShip | null {
  const you = g.state.net.you;
  return you ? { cls: you.cls, cards: you.cards, ib: you.ib ?? {}, shift: you.shift ?? DEFAULT_SHIFT, window: shiftWin } : null;
}

/** The own fold without and with a hovered card line, or null. */
function foldPair(ship: ReadoutShip, line: string | null): FoldPair | null {
  if (line === null) return null;
  const before = shipFold(ship);
  const after = shipFold(ship, line);
  return before === null || after === null ? null : { before, after };
}

/** The bar's frame — the sources the consoles read, unchanged: the hull off
 *  `status`, the throttle off the predicted pose and the helm axes, the level
 *  verbatim off `you`, the rows and buttons off the loadout and the PREDICTED
 *  turrets / launchers / heat. */
function hudBarView(g: Game, f: ConsoleFrame, rows: readonly WeaponRowModel[], abilities: readonly AbilityModel[], hover: BarHover | null): HudBarView {
  const { status, pose } = f;
  const you = g.state.net.you;
  const frac = hullFraction(status.hp, status.stats.maxHp);
  // THE AMBER COROLLARY's hull half: held lit when the ring outranks it.
  const hullWins = amberPulseWinner({ ring: f.ringUrgent, hullGauge: hullAmberChannel(frac) }) === 'hullGauge';
  return {
    hp: status.hp,
    maxHp: status.stats.maxHp,
    repairHp: status.repairHp,
    hullHold: hullHoldsLit(frac, hullWins),
    speed: pose.speed,
    orderedDetent: detentIndexOf(helmAxes(g).throttle),
    // The boost's cap through the ONE shared mutator, as the predictor steps it.
    kin: helmKinematics(status.stats.kinematics, CONFIG.boost.factor, status.boostActive),
    lvl: you?.lvl ?? 0,
    xp: you?.xp ?? 0,
    pts: you?.pts ?? 0,
    freeze: f.freeze,
    nowSec: f.nowSec,
    nowMs: f.nowMs,
    uiScale: g.uiScale,
    rows,
    abilities,
    readouts: f.readouts,
    preview: f.preview,
    ib: you?.ib ?? null, // the level-up flash (Story 12.4)
    previewTarget: g.consoleCache.target,
    hover,
    turrets: turretMounts(status.cls).length,
    denied: consoleDenied(g, status),
    motion: settings.current.motion,
    // The held start line (and a focused overlay): the controls dim, keys AND
    // clicks off — NEVER an offer (R3).
    dim: modalOpen(g), // never at the start line (Eric 2026-12-21, epic-13 amendment 68)
  };
}

/** Where the flyout opens: the model, the tile's index and its section. */
interface FlyoutAt {
  model: FlyoutModel;
  row: number;
  ability: boolean;
}

/** What the ONE flyout shows this frame and where (AC 34 / 36), or null: a
 *  hovered card that changes a weapon or ability tile opens its changes
 *  there; else the tile under the pointer opens its stats. (A ship-stat card
 *  opens its boxes in `updateFlyout`.) */
function flyoutNow(
  g: Game,
  status: OwnStatus,
  rows: readonly WeaponRowModel[],
  abilities: readonly AbilityModel[],
  hover: BarHover | null,
  card: { id: string; name: string; rows: Parameters<typeof cardFlyout>[1] } | null,
): FlyoutAt | null {
  if (card !== null) return cardOpensBox(card.id) ? cardFlyoutAt(g.consoleCache, card.name, card.rows) : null;
  if (hover === null) return null;
  if (hover.kind === 'ability') {
    const i = ABILITY_KINDS.indexOf(hover.ability);
    return { model: abilityFlyout(abilities[i], status.stats, g.state.net.you?.shift ?? DEFAULT_SHIFT), row: i, ability: true };
  }
  const i = WEAPON_ROW_KINDS.indexOf(hover.row);
  const model = rows[i] === undefined ? null : weaponFlyout(rows[i]);
  return model === null ? null : { model, row: i, ability: false };
}

/** A hovered card's flyout at the tile it changes (none for a ship card): a
 *  weapon card's is its row table's fold diff (`rowCardFlyout`), an ability
 *  card's its face rows. */
function cardFlyoutAt(c: ConsoleCache, name: string, rows: readonly CardStatRow[]): FlyoutAt | null {
  const t = c.target;
  if (t === null || t.kind === 'ship') return null;
  const model = t.kind === 'row' ? rowCardModel(c, name, rows) : cardFlyout(name, rows);
  if (model === null) return null;
  return t.kind === 'row'
    ? { model, row: WEAPON_ROW_KINDS.indexOf(t.row), ability: false }
    : { model, row: ABILITY_KINDS.indexOf(t.ability), ability: true };
}

/** A hovered weapon card's box, memoised on its tables and face rows (the
 *  offer's card objects are stable while it is shown). */
function rowCardModel(c: ConsoleCache, name: string, rows: readonly CardStatRow[]): FlyoutModel | null {
  const m = c.rowCard;
  if (m.tables === c.rowTables && m.rows === rows && m.name === name) return m.model;
  m.tables = c.rowTables;
  m.name = name;
  m.rows = rows;
  m.model = c.rowTables === null ? null : rowCardFlyout(name, c.rowTables.before, c.rowTables.after, rows);
  return m.model;
}

/** Open the flyout(s) beside the bar, level with their rows — or close them.
 *  A hovered SHIP-stat card opens one box per tile whose shown stats it
 *  moves (Eric 2026-11-20); anything else opens at most one. */
function updateFlyout(
  g: Game,
  layout: ConsoleLayout,
  status: OwnStatus,
  rows: readonly WeaponRowModel[],
  abilities: readonly AbilityModel[],
  hover: BarHover | null,
): void {
  const card = g.hoverLine === null ? null : g.offerGroup.hoveredCard();
  if (card !== null && g.consoleCache.target?.kind === 'ship') {
    const items = shipFlyoutItems(g, layout, rows, abilities);
    if (items.length === 0) g.flyout.hide();
    else g.flyout.showAll(items, g.uiScale, g.stage.app.screen.height);
    return;
  }
  const f = flyoutNow(g, status, rows, abilities, hover, card);
  const anchor = f === null ? null : flyoutAnchor(layout, f);
  if (f === null || anchor === null) g.flyout.hide();
  else g.flyout.show(f.model, anchor, g.uiScale, g.stage.app.screen.height);
}

/** Where a box opens: the bar's water-side edge, level with its tile's top
 *  (bar space × the bar's fit factor to the logical screen); null for a
 *  tile the layout does not hold. */
function flyoutAnchor(layout: ConsoleLayout, f: { row: number; ability: boolean }): FlyoutItem['anchor'] | null {
  const tile = f.ability ? layout.bar.abilities.tiles[f.row] : layout.bar.weapons.tiles[f.row];
  return tile === undefined ? null : { x: layout.bar.openEdge, y: tile.y * layout.bar.scale, side: layout.side };
}

/** A hovered ship-stat card's boxes, placed (`shipCardFlyouts`), memoised on
 *  the marks, the readouts the rows print and the layout. */
function shipFlyoutItems(g: Game, layout: ConsoleLayout, rows: readonly WeaponRowModel[], abilities: readonly AbilityModel[]): readonly FlyoutItem[] {
  const c = g.consoleCache;
  const key = c.shipItemsKey;
  if (key.preview === c.preview && key.readouts === c.readouts && key.layout === layout) return c.shipItems;
  key.preview = c.preview;
  key.readouts = c.readouts;
  key.layout = layout;
  const boxes = c.preview === null ? [] : shipCardFlyouts(rows, abilities, c.preview, c.folds, g.state.net.you?.shift ?? DEFAULT_SHIFT);
  c.shipItems = boxes.flatMap((b) => {
    const anchor = flyoutAnchor(layout, b);
    return anchor === null ? [] : [{ model: b.model, anchor }];
  });
  return c.shipItems;
}

/** The five rows' inputs (readouts.ts `WeaponsInput`). */
function weaponsInput(g: Game, f: ConsoleFrame): Parameters<typeof weaponRowModels>[0] {
  const { status } = f;
  const you = g.state.net.you;
  return {
    stats: status.stats, cards: you?.cards ?? NO_CARDS, cls: status.cls, loadout: status.loadout, ammo: status.ammo,
    turrets: g.ownBattery.turrets, launchers: g.ownLaunchers.states, racks: you?.racks ?? [],
    sec: { heat: g.ownBattery.heat }, primedSlot: status.primedSlot, readouts: f.readouts,
  };
}

/** The three buttons' inputs (readouts.ts `AbilitiesInput`). */
function abilitiesInput(g: Game, status: OwnStatus): Parameters<typeof abilityModels>[0] {
  const you = g.state.net.you;
  return {
    stats: status.stats, cards: you?.cards ?? NO_CARDS, shift: you?.shift ?? DEFAULT_SHIFT, nowMs: g.clock.serverNow(),
    repairReadyAt: you?.repairReadyAt, smokeReadyAt: you?.smokeReadyAt,
    shiftAmmo: status.ammo[SLOT_BOOST] ?? null, shiftActiveMsLeft: activeWindows(g, status)[SLOT_BOOST] ?? 0,
  };
}

/** The square each ability button speaks for (C · V · Shift). */
const ABILITY_BUTTON_SQUARE: readonly number[] = ABILITY_KINDS.map((k) => (k === 'shift' ? SLOT_BOOST : abilitySquare(k)));

/**
 * Per row-button / ability button denied state: the per-square latch
 * (predicted ability denials + unmatched SERVER denials — Story 1.10) OR, for
 * the SELECTED weapon, this frame's denied-fire click pulse. The hotbar's
 * wiring, re-pointed at the consoles; written into the cache's reused arrays.
 */
function consoleDenied(g: Game, status: OwnStatus): { rows: boolean[]; abilities: boolean[] } {
  const d = g.consoleCache.denied;
  for (let i = 0; i < WEAPON_ROW_KINDS.length; i++) d.rows[i] = squareDenied(g, status, rowSlot(WEAPON_ROW_KINDS[i]));
  for (let i = 0; i < ABILITY_KINDS.length; i++) d.abilities[i] = squareDenied(g, status, ABILITY_BUTTON_SQUARE[i]);
  return d;
}

function squareDenied(g: Game, status: OwnStatus, square: number | null): boolean {
  if (square === null) return false;
  const id = status.loadout[square] ?? null;
  const isWeapon = id !== null && EQUIPMENT_IS_WEAPON[id];
  return g.abilityFlash[square] === true || (isWeapon && square === status.primedSlot && g.deniedFlash);
}

/** The flash-budget element each per-square pulse claims (Story 10.10, O10):
 *  a weapon row's `consoleRow(i)`, an ability button's `consoleAbility(i)`. */
function squareFlashKey(square: number): string {
  const ability = square === SLOT_BOOST ? 'shift' : abilityAtSquare(square);
  if (ability !== null) return consoleAbilityKey(ABILITY_KINDS.indexOf(ability));
  const row = WEAPON_ROW_KINDS.findIndex((k) => rowSlot(k) === square);
  return consoleRowKey(row >= 0 ? row : square);
}

const SQUARE_FLASH_KEYS: readonly string[] = Array.from({ length: HOTBAR_SQUARE_COUNT }, (_, s) => squareFlashKey(s));

/**
 * A pointerdown landed somewhere on the canvas (input/mouse.ts's injected
 * console gate, amendment 11). If it fell on a console, hand it to the SAME
 * keyboard entry the keys use — ONE decision path (the suspension, the
 * fail-closed fitted check, the ability FIFO, the prime toggle), so a click
 * cannot drift from its key. The press is reported SWALLOWED either way — a
 * console is never a shot. The ship console swallows with no action (as the HP
 * globe did), and so do the MAIN BATTERY / SECONDARIES rows (LMB / RMB are
 * their keys — O9). A press anywhere else returns false and fires as ever.
 */
export function handleConsolePress(g: Game | null, p: ScreenPoint): boolean {
  const hit = consoleHitAt(g, p);
  if (hit === null) return false;
  consoleAction(g!.keyboard, hit);
  return true;
}

/** Would a press at `p` be swallowed by a console? Acts on nothing (review
 *  gate C3a — the right button's gate). */
export function consoleCovers(g: Game | null, p: ScreenPoint): boolean {
  return consoleHitAt(g, p) !== null;
}

/** The console element under a raw screen point — only while the consoles are
 *  on screen, against the very layout they were drawn from. */
function consoleHitAt(g: Game | null, p: ScreenPoint): ConsoleHit | null {
  if (g === null || !g.consolesShown || g.consoleCache.layout === null) return null;
  return consoleHit(g.consoleCache.layout, hudPoint(g, p));
}

/** A console press IS its key: Q / E / R rows toggle their slot's prime, C / V
 *  press their ability, the Shift button its slot; the rest swallow. */
function consoleAction(keyboard: KeyboardInput, hit: ConsoleHit): void {
  if (hit.kind === 'ability') {
    if (hit.ability === 'shift') keyboard.slotAction(SLOT_BOOST);
    else keyboard.abilityAction(hit.ability);
    return;
  }
  if (hit.kind === 'slot' && hit.slot !== null && hit.row !== 'mainBattery') keyboard.slotAction(hit.slot);
}

/**
 * Weapon arc/marker + crosshair while alive; hidden once sunk. Also derives
 * the denied-click predicate — a fresh click (clickCount advanced since last
 * frame) that is out of arc OR not ready blips red; click-on-cooldown blips
 * too now that firing is click-to-fire (see render/deniedFire.ts) — and feeds
 * it into the rate-limited pulse; g.deniedFlash carries this frame's result
 * to hud.update() for the chip flash. NOT gated on the waiting/countdown
 * "weapons safe" phase: the server fires all weapons there too (only damage
 * is suppressed), so denying fire on that phase alone would red-pulse
 * "denied" while shells visibly leave the tube.
 */
/**
 * ONE chrome one-shot's claim against the aggregate flash budget (Story 4.8,
 * amendment 240), latched for the flash's whole life.
 *
 * The claim happens at the ONSET and nowhere else — `DeniedPulse.onsetAt` is the
 * read-only report of the frame `update()` accepted a trigger on — because the
 * budget counts onsets: claiming per lit frame would charge one 80ms flash five
 * times over and hold the window permanently full, starving the very animations
 * it exists to protect. The verdict then rides the rest of the flash unchanged,
 * so a mark can never switch form halfway through its own life.
 */
export function claimPulseFlash(g: Game, key: string, pulse: DeniedPulse, live: boolean, nowMs: number, was: boolean): boolean {
  if (!live) return false; // no flash on screen, nothing to degrade
  if (!pulse.onsetAt(nowMs)) return was; // mid-life: carry the onset's verdict
  return g.flashBudget.claim(key, nowMs) === 'degrade';
}

/**
 * Drive every per-slot one-shot pulse for this frame, and claim the ones the
 * ratified floor scopes as ELEMENTS (render/flashBudget.ts FLASH_ELEMENTS).
 *
 * Deliberately OUTSIDE renderFiring's alive gate: a dead press is denied too and
 * must still pulse, and a spend is legal while dead (the consoles are simply
 * hidden there). Story 10.10 retired the hotbar's ACTIVATED pop and FIT pulse
 * (nothing on the consoles drew them) and the FIT frame's budget key.
 */
export function drivePulses(g: Game, nowMs: number): void {
  for (let s = 0; s < g.abilityPulse.length; s++) {
    // Ability denied pulse (Story 1.6): consume each slot's one-shot press latch
    // into its rate-limited pulse (per-slot since Story 1.8 — the ML fits two
    // ability slots). Chips-only feedback, never fed into the weapon-arc/reticle
    // denied visuals (nothing is aimed).
    g.abilityFlash[s] = g.abilityPulse[s].update(g.abilityDeniedPress[s], nowMs);
    g.abilityDeniedPress[s] = false;
    g.abilityDegraded[s] = claimPulseFlash(g, SQUARE_FLASH_KEYS[s], g.abilityPulse[s], g.abilityFlash[s], nowMs, g.abilityDegraded[s]);
  }
}
