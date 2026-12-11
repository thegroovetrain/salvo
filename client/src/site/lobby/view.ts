// THE LOBBY PAGE'S PAINT (Story 13.5; 3.4-lobby.md, the picked two-column mock).
// Today's lobby (cycle 167, ui/lobbyModal.ts) moved onto a page: the code
// (a click copies its six letters), Copy invite link, the "You are host" line
// (when the role passes to this captain), the map seed and bot-fill (the
// host's controls; everyone else sees the values read-only IN THE SAME
// BOXES), Start now (host only; dim with the hint while not allowed, dim once
// forced; a non-host's box stays empty), Ready / Unready, Leave (and Esc);
// right, "N/16 aboard", the countdown, sixteen sticky berths (each with its
// captain's ship on the right, amendment 47).
//
// Every box is in the served markup (site/pages.ts `lobbyContent`); this only
// fills them, so no state changes the size of anything. Once the lobby has
// formed (phase 'started') every control but Leave is dead; so is every
// control but Leave when the start could not form the match (`fail`: today's
// words on the start hint's reserved line, 38 a).

import { LOBBY_RULES } from '@salvo/shared/lobbyRules';
import { clampSeedText, type LobbyStateLike } from '../../net/lobbyApi.js';
import { LOBBY_PAGE } from '../copy.js';
import { elapsedMmSs } from '../play/slot.js';
import type { BerthArt } from './shipArt.js';

export interface LobbyMember {
  id: string;
  name: string;
  ready: boolean;
  slot: number;
  /** Their ship class as pushed ('' when none came). */
  cls: string;
}

/** The plain fold of a pushed state. */
export interface LobbyModel {
  code: string;
  you: string;
  hostId: string;
  seedText: string;
  botFill: boolean;
  countdownEndT: number;
  forced: boolean;
  open: boolean;
  players: LobbyMember[];
}

export function lobbyModel(s: LobbyStateLike): LobbyModel {
  return {
    code: s.code ?? '',
    you: s.you ?? '',
    hostId: s.hostId ?? '',
    seedText: s.seedText ?? '',
    botFill: s.botFill === true,
    countdownEndT: s.countdownEndT ?? 0,
    forced: s.forced === true,
    open: s.phase !== 'started',
    players: (s.players ?? []).map((p, i) => ({ id: p.id ?? '', name: p.name ?? '', ready: p.ready === true, slot: p.slot ?? i, cls: p.cls ?? '' })),
  };
}

export function isHost(m: LobbyModel): boolean {
  return m.hostId !== '' && m.hostId === m.you;
}

export function myReady(m: LobbyModel): boolean {
  return m.players.some((p) => p.id === m.you && p.ready);
}

/** Today's rule 2: a start is legal with two captains aboard, or bot-fill on. */
export function startEligible(m: LobbyModel): boolean {
  return m.players.length >= 2 || m.botFill;
}

/** Start now forces the countdown: lit with no count and during an all-ready
 *  one, dim once forced, dead once formed (Eric R3). */
export function startEnabled(m: LobbyModel): boolean {
  return startEligible(m) && m.open && !(m.countdownEndT > 0 && m.forced);
}

/** "N/16 aboard". */
export function aboardLine(n: number): string {
  return `${n}/${LOBBY_RULES.berths} ${LOBBY_PAGE.aboard}`;
}

/** The countdown's m:ss (rounded up, as today's readout). */
export function countdownText(deadlineAt: number | null, now: number): string {
  return deadlineAt === null ? '' : elapsedMmSs(Math.ceil(Math.max(0, deadlineAt - now) / 1000) * 1000);
}

/** The invite link for a code (copied by Copy invite link). */
export function inviteLink(code: string, origin: string = location.origin): string {
  return `${origin}/lobby/${code}`;
}

export interface LobbyActions {
  ready(on: boolean): void;
  seed(text: string): void;
  botFill(on: boolean): void;
  start(): void;
  leave(): void;
}

/** The page's boxes, by id (in the served markup). */
interface Els {
  code: HTMLButtonElement;
  copyLink: HTMLButtonElement;
  hostLine: HTMLElement;
  seedBox: HTMLElement;
  botFillSlot: HTMLElement;
  startCell: HTMLElement;
  ready: HTMLButtonElement;
  leave: HTMLButtonElement;
  hint: HTMLElement;
  count: HTMLElement;
  countdown: HTMLElement;
  berths: HTMLElement[];
}

function byId<T extends HTMLElement>(root: ParentNode, id: string): T | null {
  return root.querySelector<T>(`#${id}`);
}

/** The lobby page's boxes in `main`, or null when any is missing. */
export function lobbyEls(main: ParentNode): Els | null {
  const ids = ['lobby-code', 'lobby-copy-link', 'lobby-host-line', 'lobby-seed-box', 'lobby-bot-fill-slot', 'lobby-start-cell',
    'lobby-ready', 'lobby-leave', 'lobby-start-hint', 'lobby-count', 'lobby-countdown'] as const;
  const found = ids.map((id) => byId(main, id));
  if (found.some((e) => e === null)) return null;
  const [code, copyLink, hostLine, seedBox, botFillSlot, startCell, ready, leave, hint, count, countdown] = found as HTMLElement[];
  const berths = [...main.querySelectorAll<HTMLElement>('.lobby-berth')];
  return {
    code: code as HTMLButtonElement, copyLink: copyLink as HTMLButtonElement, hostLine, seedBox, botFillSlot, startCell,
    ready: ready as HTMLButtonElement, leave: leave as HTMLButtonElement, hint, count, countdown, berths,
  };
}

function setOff(e: HTMLElement, off: boolean): void {
  if (off) e.setAttribute('aria-disabled', 'true');
  else e.removeAttribute('aria-disabled');
}

function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => undefined);
}

/** The bot-fill switch: the host's (a button) or a read-only one. */
function makeSwitch(host: boolean): HTMLElement {
  const sw = document.createElement(host ? 'button' : 'span');
  sw.id = 'lobby-bot-fill';
  sw.className = host ? 'switch' : 'switch switch-ro';
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-labelledby', 'lobby-bot-fill-label');
  if (host) (sw as HTMLButtonElement).type = 'button';
  else sw.setAttribute('aria-readonly', 'true');
  return sw;
}

function makeSeedInput(): HTMLInputElement {
  const input = document.createElement('input');
  input.id = 'lobby-seed';
  input.className = 'field';
  input.type = 'text';
  input.maxLength = LOBBY_RULES.seedTextMax;
  input.placeholder = LOBBY_PAGE.seedPlaceholder;
  input.autocomplete = 'off';
  input.setAttribute('aria-labelledby', 'lobby-seed-label');
  return input;
}

function makeSeedValue(): HTMLElement {
  const span = document.createElement('span');
  span.id = 'lobby-seed';
  span.className = 'field field-ro';
  span.setAttribute('aria-labelledby', 'lobby-seed-label');
  return span;
}

function makeStart(): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'lobby-start';
  b.className = 'btn btn-primary btn-full';
  b.textContent = LOBBY_PAGE.start;
  return b;
}

const TICK_MS = 250;

/** The seed goes out this long after the last key: the game's own
 *  `LOBBY_SEED_DEBOUNCE_MS` (client/src/config.ts), mirrored because
 *  config.ts pulls CONFIG into any bundle that imports it;
 *  `siteLobby.test.ts` holds the two equal. */
export const SEED_DEBOUNCE_MS = 400;

export class LobbyView {
  private model: LobbyModel | null = null;
  private role: 'host' | 'guest' | null = null;
  private seedInput: HTMLInputElement | null = null;
  private seedTimer: ReturnType<typeof setTimeout> | null = null;
  private seedSent: string | null = null;
  private wantReady: boolean | null = null;
  private wantBotFill: boolean | null = null;
  private handedOff = false;
  private deadlineAt: number | null = null;
  private tick: ReturnType<typeof setInterval> | null = null;
  /** The roster's ship art, once its chunk has loaded (amendment 47). */
  private art: BerthArt | null = null;

  constructor(
    private readonly els: Els,
    private readonly actions: LobbyActions,
    private readonly now: () => number = Date.now,
  ) {
    els.code.addEventListener('click', () => this.model !== null && copyText(this.model.code));
    els.copyLink.addEventListener('click', () => this.model !== null && copyText(inviteLink(this.model.code)));
    els.ready.addEventListener('click', () => this.toggleReady());
    els.leave.addEventListener('click', () => actions.leave());
    import('./shipArt.js')
      .then((m) => this.takeArt(m.berthArt(window.innerWidth, window.innerHeight)))
      .catch((err: unknown) => console.error('[site] the roster ship art could not be loaded', err));
  }

  /** The ship art is here: every berth's ship box takes the one size, then the
   *  roster is painted again with its ships. */
  takeArt(art: BerthArt): void {
    this.art = art;
    for (const li of this.els.berths) {
      const ship = li.querySelector<HTMLElement>('.berth-ship');
      if (ship === null) continue;
      ship.style.width = `${art.box.w}px`;
      ship.style.height = `${art.box.h}px`;
    }
    if (this.model !== null) this.paintRoster(this.model);
  }

  /** Show the code before the first state (from the URL). */
  showCode(code: string): void {
    this.els.code.textContent = code;
  }

  /** Fold one state (and its anchored deadline) in. */
  paint(m: LobbyModel, deadlineAt: number | null): void {
    if (this.model !== null && this.model.hostId !== '' && this.model.hostId !== m.hostId && isHost(m)) this.handedOff = true;
    if (!isHost(m)) this.handedOff = false;
    this.model = m;
    this.deadlineAt = deadlineAt;
    this.els.code.textContent = m.code;
    this.els.hostLine.textContent = this.handedOff ? LOBBY_PAGE.youAreHost : '';
    this.syncRole(isHost(m));
    this.paintOptions(m);
    this.paintRoster(m);
    if (this.wantReady === myReady(m)) this.wantReady = null;
    this.paintReady();
    setOff(this.els.ready, !m.open);
    if (m.open) this.paintCountdown();
    this.retick();
  }

  /** The start could not form the match (the lobby is over): the words on
   *  the start hint's reserved line, every control but Leave dead. */
  fail(words: string): void {
    if (this.model !== null) this.model = { ...this.model, open: false };
    this.stop();
    this.els.countdown.replaceChildren();
    const start = this.els.startCell.firstElementChild as HTMLElement | null;
    if (start !== null) setOff(start, true);
    setOff(this.els.ready, true);
    const sw = this.els.botFillSlot.firstElementChild as HTMLElement | null;
    if (sw !== null && this.role === 'host') setOff(sw, true);
    if (this.seedInput !== null) this.seedInput.disabled = true;
    this.els.hint.textContent = words;
  }

  /** Stop the local clocks (the page is going). */
  stop(): void {
    if (this.tick !== null) clearInterval(this.tick);
    this.tick = null;
    if (this.seedTimer !== null) clearTimeout(this.seedTimer);
    this.seedTimer = null;
  }

  // --- the host's boxes ---------------------------------------------------------------

  private syncRole(host: boolean): void {
    const role = host ? 'host' : 'guest';
    if (role === this.role) return;
    this.role = role;
    this.wantBotFill = null;
    if (this.seedTimer !== null) clearTimeout(this.seedTimer);
    this.seedInput = host ? this.wireSeed(makeSeedInput()) : null;
    this.els.seedBox.replaceChildren(this.seedInput ?? makeSeedValue());
    const sw = makeSwitch(host);
    if (host) sw.addEventListener('click', () => this.flipBotFill());
    this.els.botFillSlot.replaceChildren(sw);
    if (host) {
      const start = makeStart();
      start.addEventListener('click', () => {
        if (start.getAttribute('aria-disabled') !== 'true') this.actions.start();
      });
      this.els.startCell.replaceChildren(start);
    } else this.els.startCell.replaceChildren();
  }

  /** The seed goes out on Enter, on blur, and a moment after the last key —
   *  only when it differs from what was last sent (today's rule). */
  private wireSeed(input: HTMLInputElement): HTMLInputElement {
    this.seedSent = null;
    const send = (): void => {
      if (this.seedTimer !== null) clearTimeout(this.seedTimer);
      this.seedTimer = null;
      const text = clampSeedText(input.value);
      if (text === (this.seedSent ?? this.model?.seedText ?? '')) return;
      this.seedSent = text;
      this.actions.seed(text);
    };
    input.addEventListener('input', () => {
      if (this.seedTimer !== null) clearTimeout(this.seedTimer);
      this.seedTimer = setTimeout(send, SEED_DEBOUNCE_MS);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') send();
    });
    input.addEventListener('blur', send);
    return input;
  }

  private shownBotFill(): boolean {
    return this.wantBotFill ?? this.model?.botFill ?? false;
  }

  private flipBotFill(): void {
    const m = this.model;
    if (m === null || !m.open) return;
    const next = !this.shownBotFill();
    this.wantBotFill = next;
    this.actions.botFill(next);
    this.paintOptions(m);
  }

  private paintOptions(m: LobbyModel): void {
    if (this.wantBotFill === m.botFill) this.wantBotFill = null;
    const sw = this.els.botFillSlot.firstElementChild as HTMLElement | null;
    sw?.setAttribute('aria-checked', String(this.shownBotFill()));
    if (sw !== null) setOff(sw, this.role === 'host' && !m.open);
    this.paintSeed(m);
    const intended = { ...m, botFill: this.shownBotFill() };
    const start = this.els.startCell.firstElementChild as HTMLElement | null;
    if (start !== null) setOff(start, !startEnabled(intended));
    this.els.hint.textContent = this.role === 'host' && m.open && !startEligible(intended) ? LOBBY_PAGE.startHint : '';
  }

  /** The host's field (left alone while typed in), or the read-only value. */
  private paintSeed(m: LobbyModel): void {
    const input = this.seedInput;
    if (input === null) {
      const v = this.els.seedBox.firstElementChild;
      if (v !== null) v.textContent = m.seedText;
      return;
    }
    if (document.activeElement !== input) input.value = m.seedText;
    input.disabled = !m.open;
  }

  // --- everyone's ------------------------------------------------------------------------

  private shownReady(): boolean {
    return this.wantReady ?? (this.model !== null && myReady(this.model));
  }

  private paintReady(): void {
    this.els.ready.textContent = this.shownReady() ? LOBBY_PAGE.unready : LOBBY_PAGE.ready;
  }

  private toggleReady(): void {
    if (this.model === null || !this.model.open) return;
    const next = !this.shownReady();
    this.wantReady = next;
    this.actions.ready(next);
    this.paintReady();
  }

  /** Each captain at the server's sticky slot; the rest stay empty. */
  private paintRoster(m: LobbyModel): void {
    this.els.count.textContent = aboardLine(m.players.length);
    const bySlot = new Map(m.players.map((p) => [p.slot, p]));
    this.els.berths.forEach((li, i) => paintBerth(li, bySlot.get(i), m.hostId, this.art));
  }

  private paintCountdown(): void {
    const text = countdownText(this.deadlineAt, this.now());
    const el = this.els.countdown;
    if (text === '') {
      el.replaceChildren();
      return;
    }
    const digits = document.createElement('span');
    digits.className = 'lobby-countdown-digits';
    digits.textContent = text;
    el.replaceChildren(`${LOBBY_PAGE.startsIn} `, digits);
  }

  /** The local repaint exists only while a countdown stands in an open lobby. */
  private retick(): void {
    const counting = this.deadlineAt !== null && this.model?.open === true;
    if (counting && this.tick === null) this.tick = setInterval(() => this.paintCountdown(), TICK_MS);
    else if (!counting && this.tick !== null) {
      clearInterval(this.tick);
      this.tick = null;
    }
  }
}

/** One berth: the dot, the callsign, "(Host)" right after it, the ship on the
 *  right (amendment 47; none for an empty berth); its state in text for
 *  readers. `art` null: the ship art has not loaded yet. */
export function paintBerth(li: HTMLElement, p: LobbyMember | undefined, hostId: string, art: BerthArt | null = null): void {
  paintShip(li, p?.cls ?? '', art);
  if (p === undefined) {
    li.dataset.state = 'empty';
    setText(li, '.berth-name', LOBBY_PAGE.emptyBerth);
    setText(li, '.berth-host', '');
    li.removeAttribute('aria-label');
    return;
  }
  const isHostBerth = p.id === hostId;
  li.dataset.state = p.ready ? 'ready' : 'waiting';
  setText(li, '.berth-name', p.name);
  setText(li, '.berth-host', isHostBerth ? `(${LOBBY_PAGE.host})` : '');
  const words = [p.name, p.ready ? LOBBY_PAGE.isReady : LOBBY_PAGE.notReady, ...(isHostBerth ? [LOBBY_PAGE.host] : [])];
  li.setAttribute('aria-label', words.join(', '));
}

function setText(li: HTMLElement, selector: string, text: string): void {
  const el = li.querySelector(selector);
  if (el !== null) el.textContent = text;
}

/** The berth's ship box: drawn again only when the class changes. */
function paintShip(li: HTMLElement, cls: string, art: BerthArt | null): void {
  const box = li.querySelector<HTMLElement>('.berth-ship');
  if (box === null || art === null || box.dataset.class === cls) return;
  box.dataset.class = cls;
  box.innerHTML = cls === '' ? '' : art.svg(cls);
}
