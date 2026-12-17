// THE LOBBY'S SIXTEEN BERTHS (3.4-lobby.md § Berths; host-managed bots, Eric
// 2026-12-14). Each served berth (site/pages.ts `berth`) has every box for
// every viewer — dot, callsign, "(Host)", the bot's tier, the ship, the × —
// so no state moves anything; this only fills them.
//
// The host sees "+ Add bot" on an empty berth (only that button adds one
// Normal bot: a click elsewhere on the berth — say the second click of a
// double-click on a × that repainted to an empty berth — adds nothing), a
// bot's tier as a menu button with its short list (Easy / Normal / Hard) and a
// × on every bot and every captain but themselves. Everyone else
// sees the tier as text and no controls. Bots are always ready. Once the lobby
// is not open (formed, or the start failed) every control is dead.
//
// The tier menu sits in the flow under its button; a negative bottom margin
// (playStyles.ts) lets it lie over the berths below without moving them. It
// closes on a pick, on Esc, on a click outside (that click ONLY closes it: it
// adds, removes or opens nothing), on focus leaving its cell, and when a state
// takes its bot (or the lobby) away. One open at a time. No optimistic state:
// an action is sent, and the berths repaint on the pushed state.
//
// Focus: a pushed state that rebuilds the cell holding focus puts focus on the
// rebuilt cell's button, else on the berth's nearest control — never on body.

import { BOT_DIFFICULTIES, DEFAULT_BOT_DIFFICULTY, type BotDifficulty } from '@salvo/shared/metaApi';
import { LOBBY_PAGE, PLAY_DIALOG } from '../copy.js';
import type { BerthArt } from './shipArt.js';

export interface LobbyMember {
  id: string;
  name: string;
  ready: boolean;
  slot: number;
  /** Their ship class as pushed ('' when none came). */
  cls: string;
}

/** One of the host's bots, in its berth. */
export interface LobbyBotSeat {
  id: string;
  slot: number;
  tier: BotDifficulty;
}

export type Occupant = { kind: 'captain'; p: LobbyMember } | { kind: 'bot'; b: LobbyBotSeat } | { kind: 'empty' };

/** How this viewer sees the berths. */
export interface BerthFrame {
  /** The viewer is the host: the bot and remove controls are theirs. */
  host: boolean;
  /** The lobby is open: the controls work. */
  live: boolean;
  hostId: string;
  /** The bot whose tier menu is open. */
  menu: string | null;
}

export interface BerthActions {
  add(slot: number): void;
  tier(bot: string, tier: BotDifficulty): void;
  remove(id: string): void;
}

/** Each slot's occupant: a captain, a bot, or nobody. */
export function occupants(players: readonly LobbyMember[], bots: readonly LobbyBotSeat[], n: number): Occupant[] {
  const out: Occupant[] = Array.from({ length: n }, () => ({ kind: 'empty' }));
  for (const b of bots) if (b.slot >= 0 && b.slot < n) out[b.slot] = { kind: 'bot', b };
  for (const p of players) if (p.slot >= 0 && p.slot < n) out[p.slot] = { kind: 'captain', p };
  return out;
}

export class Berths {
  private occ: Occupant[] = [];
  private frame: Omit<BerthFrame, 'menu'> | null = null;
  private menu: string | null = null;
  private art: BerthArt | null = null;

  /** A press outside the open menu closed it: its click is swallowed. */
  private swallow = false;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;

  /** Capture: a press outside the open menu closes it before anything else
   *  sees the press (and marks its click to be swallowed). */
  private readonly onDocPress = (e: Event): void => {
    this.swallow = false;
    if (this.menu === null || this.inOpenCell(e)) return;
    this.swallow = true;
    this.close(false);
  };

  /** Capture: a click outside the open menu (or the click of a press that
   *  closed it) only closes it — it never reaches a control. */
  private readonly onDocClick = (e: MouseEvent): void => {
    const outside = this.menu !== null && !this.inOpenCell(e);
    if (!this.swallow && !outside) return;
    this.swallow = false;
    e.stopPropagation();
    e.preventDefault();
    if (this.menu !== null) this.close(false);
  };

  /** Focus left the open menu's cell for another element: close it, once the
   *  focus has landed (a repaint's own focus moves stay inside the cell). */
  private readonly onFocusOut = (e: FocusEvent): void => {
    const to = e.relatedTarget;
    const cell = this.openCell();
    if (cell === null || !(to instanceof Node) || cell.contains(to)) return;
    const menu = this.menu;
    if (this.focusTimer !== null) clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => {
      this.focusTimer = null;
      const now = this.openCell();
      if (this.menu === menu && now !== null && !now.contains(document.activeElement)) this.close(false);
    }, 0);
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    this.swallow = false;
    if (this.menu === null) return;
    if (e.key === 'Escape') {
      e.preventDefault(); // the menu takes this Esc; the page's Leave does not
      this.close(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      this.stepFocus(e.key === 'ArrowDown' ? 1 : -1);
    }
  };

  constructor(
    private readonly lis: readonly HTMLElement[],
    private readonly actions: BerthActions,
  ) {
    lis.forEach((li, i) => li.addEventListener('click', (e) => this.onClick(i, e)));
    document.addEventListener('pointerdown', this.onDocPress, true);
    document.addEventListener('click', this.onDocClick, true);
    document.addEventListener('focusout', this.onFocusOut);
    document.addEventListener('keydown', this.onKey);
  }

  /** The ship art is here: every ship box takes the one size, then a repaint. */
  setArt(art: BerthArt): void {
    this.art = art;
    for (const li of this.lis) {
      const ship = li.querySelector<HTMLElement>('.berth-ship');
      if (ship === null) continue;
      ship.style.width = `${art.box.w}px`;
      ship.style.height = `${art.box.h}px`;
    }
    this.repaint();
  }

  paint(occ: Occupant[], frame: Omit<BerthFrame, 'menu'>): void {
    this.occ = occ;
    this.frame = frame;
    if (!this.menuStands()) this.menu = null;
    this.repaint();
  }

  /** The menu open now (the bot's id), for tests and the view. */
  get openMenu(): string | null {
    return this.menu;
  }

  stop(): void {
    document.removeEventListener('pointerdown', this.onDocPress, true);
    document.removeEventListener('click', this.onDocClick, true);
    document.removeEventListener('focusout', this.onFocusOut);
    document.removeEventListener('keydown', this.onKey);
    if (this.focusTimer !== null) clearTimeout(this.focusTimer);
    this.focusTimer = null;
  }

  private repaint(): void {
    const f = this.frame;
    if (f === null) return;
    const frame = { ...f, menu: this.menu };
    this.lis.forEach((li, i) => paintBerth(li, this.occ[i] ?? { kind: 'empty' }, frame, this.art));
  }

  private menuStands(): boolean {
    const f = this.frame;
    if (f === null || !f.host || !f.live) return false;
    return this.occ.some((o) => o.kind === 'bot' && o.b.id === this.menu);
  }

  /** The host's click on a berth: only a control acts. */
  private onClick(slot: number, e: MouseEvent): void {
    const o = this.occ[slot];
    if (o === undefined || !this.controlsLive()) return;
    const t = actOf(e.target);
    const act = t?.dataset.act ?? '';
    if (o.kind === 'empty') {
      if (act === 'add') this.actions.add(slot);
    } else if (act === 'remove') this.actions.remove(o.kind === 'bot' ? o.b.id : o.p.id);
    else if (o.kind === 'bot') this.onBotAct(act, o.b, t);
  }

  private controlsLive(): boolean {
    return this.frame !== null && this.frame.host && this.frame.live;
  }

  private onBotAct(act: string, b: LobbyBotSeat, t: HTMLElement | null): void {
    if (act === 'tier-open') {
      this.menu = this.menu === b.id ? null : b.id;
      this.repaint();
      if (this.menu !== null) this.focusIn(b.slot, '.berth-mi[aria-checked="true"]');
      return;
    }
    const tier = BOT_DIFFICULTIES.find((d) => d === t?.dataset.tier);
    if (act !== 'tier-pick' || tier === undefined) return;
    this.close(true);
    if (tier !== b.tier) this.actions.tier(b.id, tier);
  }

  private close(refocus: boolean): void {
    const slot = this.openSlot();
    this.menu = null;
    this.repaint();
    if (refocus && slot !== null) this.focusIn(slot, '.berth-tier-btn');
  }

  private openSlot(): number | null {
    const o = this.occ.find((x) => x.kind === 'bot' && x.b.id === this.menu);
    return o?.kind === 'bot' ? o.b.slot : null;
  }

  /** The event's path (as dispatched: its target may since be repainted
   *  away) runs through the open menu's cell. */
  private inOpenCell(e: Event): boolean {
    const cell = this.openCell();
    return cell !== null && e.composedPath().includes(cell);
  }

  private openCell(): HTMLElement | null {
    const slot = this.openSlot();
    return slot === null ? null : (this.lis[slot]?.querySelector<HTMLElement>('.berth-tier') ?? null);
  }

  private focusIn(slot: number, selector: string): void {
    this.lis[slot]?.querySelector<HTMLElement>(selector)?.focus();
  }

  private stepFocus(by: number): void {
    const items = [...(this.openCell()?.querySelectorAll<HTMLElement>('.berth-mi') ?? [])];
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + by + items.length) % items.length].focus();
  }
}

/** The control a click landed in, if any. */
function actOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>('[data-act]') : null;
}

/** One berth, as this viewer sees it. `art` null: the ship art has not loaded. */
export function paintBerth(li: HTMLElement, o: Occupant, f: BerthFrame, art: BerthArt | null = null): void {
  paintShip(li, o.kind === 'captain' ? o.p.cls : '', art);
  li.dataset.kind = o.kind;
  if (o.kind === 'empty') paintEmpty(li, f);
  else if (o.kind === 'bot') paintBot(li, o.b, f);
  else paintCaptain(li, o.p, f);
}

function paintEmpty(li: HTMLElement, f: BerthFrame): void {
  li.dataset.state = 'empty';
  if (f.host && f.live) li.dataset.add = 'on';
  else delete li.dataset.add;
  if (f.host) setCell(li, '.berth-name', `add:${f.live}`, (c) => c.replaceChildren(control('berth-add', LOBBY_PAGE.addBot, 'add', !f.live)));
  else setText(li, '.berth-name', LOBBY_PAGE.emptyBerth);
  setText(li, '.berth-host', '');
  setText(li, '.berth-tier', '');
  setText(li, '.berth-x', '');
  li.removeAttribute('aria-label');
}

function paintCaptain(li: HTMLElement, p: LobbyMember, f: BerthFrame): void {
  const isHostBerth = p.id === f.hostId;
  li.dataset.state = p.ready ? 'ready' : 'waiting';
  delete li.dataset.add;
  setText(li, '.berth-name', p.name);
  setText(li, '.berth-host', isHostBerth ? `(${LOBBY_PAGE.host})` : '');
  setText(li, '.berth-tier', '');
  paintX(li, f.host && !isHostBerth ? p.id : null, p.name, f.live);
  const words = [p.name, p.ready ? LOBBY_PAGE.isReady : LOBBY_PAGE.notReady, ...(isHostBerth ? [LOBBY_PAGE.host] : [])];
  li.setAttribute('aria-label', words.join(', '));
}

function paintBot(li: HTMLElement, b: LobbyBotSeat, f: BerthFrame): void {
  const word = PLAY_DIALOG.difficulties[b.tier];
  li.dataset.state = 'ready';
  delete li.dataset.add;
  setText(li, '.berth-name', LOBBY_PAGE.bot);
  setText(li, '.berth-host', '');
  if (f.host) {
    const open = f.menu === b.id;
    setCell(li, '.berth-tier', `menu:${b.id}:${b.tier}:${open}:${f.live}`, (c) => fillTierMenu(c, b, open, f.live));
  } else setCell(li, '.berth-tier', `word:${b.tier}`, (c) => c.replaceChildren(span('berth-tierword', word)));
  paintX(li, f.host ? b.id : null, LOBBY_PAGE.bot, f.live);
  li.setAttribute('aria-label', [LOBBY_PAGE.bot, word, LOBBY_PAGE.isReady].join(', '));
}

/** The × box: the remove control for `id`, or empty (the box stays). */
function paintX(li: HTMLElement, id: string | null, who: string, live: boolean): void {
  if (id === null) {
    setText(li, '.berth-x', '');
    return;
  }
  setCell(li, '.berth-x', `x:${id}:${who}:${live}`, (c) => {
    const x = control('berth-xbtn', '×', 'remove', !live);
    x.setAttribute('aria-label', `${LOBBY_PAGE.remove} ${who}`);
    c.replaceChildren(x);
  });
}

/** The host's tier box: "Normal ▾" and, while open, its list under it. */
function fillTierMenu(cell: HTMLElement, b: LobbyBotSeat, open: boolean, live: boolean): void {
  const btn = control('berth-tier-btn', PLAY_DIALOG.difficulties[b.tier], 'tier-open', !live);
  btn.id = `lobby-tier-${b.slot}`;
  btn.append(span('berth-caret', '▾'));
  btn.lastElementChild?.setAttribute('aria-hidden', 'true');
  btn.setAttribute('aria-haspopup', 'menu');
  btn.setAttribute('aria-expanded', String(open));
  btn.setAttribute('aria-label', `${LOBBY_PAGE.botTier}: ${PLAY_DIALOG.difficulties[b.tier]}`);
  if (!open) {
    cell.replaceChildren(btn);
    return;
  }
  const menu = document.createElement('span');
  menu.className = 'berth-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-labelledby', btn.id);
  for (const d of BOT_DIFFICULTIES) {
    const item = control('berth-mi', PLAY_DIALOG.difficulties[d], 'tier-pick', false);
    item.dataset.tier = d;
    item.tabIndex = -1;
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(d === b.tier));
    menu.append(item);
  }
  cell.replaceChildren(btn, menu);
}

function control(className: string, text: string, act: string, dead: boolean): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.dataset.act = act;
  b.textContent = text;
  if (dead) b.setAttribute('aria-disabled', 'true');
  return b;
}

function span(className: string, text: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = className;
  s.textContent = text;
  return s;
}

/** Fill a cell only when what it shows changed (a menu keeps its focus). A
 *  cell that held focus hands it on (`refocus`): never to body. */
function setCell(li: HTMLElement, selector: string, sig: string, fill: (cell: HTMLElement) => void): void {
  const cell = li.querySelector<HTMLElement>(selector);
  if (cell === null || cell.dataset.sig === sig) return;
  const held = cell.contains(document.activeElement);
  cell.dataset.sig = sig;
  fill(cell);
  if (held && !cell.contains(document.activeElement)) refocus(li, cell);
}

/** Focus the rebuilt cell's button, else the berth's nearest control, else
 *  the berth itself. */
function refocus(li: HTMLElement, cell: HTMLElement): void {
  const to = cell.querySelector<HTMLElement>('button') ?? li.querySelector<HTMLElement>('button');
  if (to !== null) {
    to.focus();
    return;
  }
  li.tabIndex = -1;
  li.focus();
}

function setText(li: HTMLElement, selector: string, text: string): void {
  setCell(li, selector, `t:${text}`, (c) => {
    c.textContent = text;
  });
}

/** The berth's ship box: drawn again only when the class changes. */
function paintShip(li: HTMLElement, cls: string, art: BerthArt | null): void {
  const box = li.querySelector<HTMLElement>('.berth-ship');
  if (box === null || art === null || box.dataset.class === cls) return;
  box.dataset.class = cls;
  box.innerHTML = cls === '' ? '' : art.svg(cls);
}

/** A pushed tier as a tier ('normal' for anything else). */
export function tierOf(v: unknown): BotDifficulty {
  return BOT_DIFFICULTIES.find((d) => d === v) ?? DEFAULT_BOT_DIFFICULTY;
}
