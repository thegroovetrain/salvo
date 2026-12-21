// THE PLAY DIALOG (Story 13.5; 2.2-play-dialog.md, picked split C; modal-window
// .md). A 520-wide modal over the page, one height on both tabs:
//   Matchmaking   Kind: Casual · Vs AI (exactly one picked; no Ranked —
//                 amendment 11 c) · Size: one 140 × 44 tick per size the kind
//                 has (Solo today; the last ticked can't be unticked) ·
//                 Difficulty: Easy · Normal · Hard (exactly one picked; shown
//                 ONLY under Vs AI — under any other kind the label and row
//                 are hidden and inert but keep their space, so the dialog
//                 keeps one size and Let's go never moves; layout A, Eric
//                 2026-12-13) · Let's go
//   Private lobby Create · Join by code (a 6-letter field + Join)
// Every button keeps its box: a failure fills the reserved line under it
// (38 a: the dialog stays open, today's words), Join shows busy in its own box.
// One door at a time: while Let's go, Create or Join is in flight, a press on
// any door is ignored (one place at a time — a queue ticket and a lobby berth
// never both come out of one dialog).
// Opens on Matchmaking at the last pick (Casual · Solo · Normal the first time), with
// focus on the open tab; Tab stays inside; Esc or X closes and focus goes back
// to PLAY. The page under it is dimmed from the top bar down.
//
// It paints and calls `DialogActions`; it never touches the network.

import { LOBBY_RULES, isWellFormedCode, normalizeCode } from '../../net/lobbyApi.js';
import { PLAY_DIALOG } from '../copy.js';
import {
  DIFFICULTIES,
  KIND_SIZES,
  QUEUE_KINDS,
  loadLastPick,
  type BotDifficulty,
  type PlayPick,
  type QueueKind,
  type QueueSize,
} from './storage.js';

/** What the dialog asks of the flow. Each resolves null when it went through
 *  (the dialog then closes or the page moves on), or the failure's words. */
export interface DialogActions {
  go(pick: PlayPick): Promise<string | null>;
  create(): Promise<string | null>;
  join(code: string): Promise<string | null>;
}

export type DialogTab = 'matchmaking' | 'lobby';

export interface OpenOptions {
  tab?: DialogTab;
  /** The code field's text (38 b: a dead invite's code). */
  code?: string;
  /** The answer on the Join line (38 b). */
  joinError?: string;
  /** The answer on the Let's go line (a requeue that could not join). */
  goError?: string;
}

/** The ids the dialog's parts carry (smokes drive them; 2.2 Object IDs). */
export const DIALOG_IDS = {
  dim: 'play-dialog-dim',
  dialog: 'queue-modal',
  close: 'queue-modal-close',
  tabMatchmaking: 'play-tab-matchmaking',
  tabLobby: 'play-tab-lobby',
  matchmaking: 'play-matchmaking',
  lobby: 'play-lobby',
  kind: 'queue-modal-kind',
  size: 'queue-modal-size',
  difficulty: 'queue-modal-difficulty',
  go: 'queue-modal-go',
  goError: 'queue-modal-error',
  create: 'play-lobby-create',
  createError: 'play-lobby-create-error',
  code: 'play-lobby-code',
  join: 'play-lobby-join',
  joinError: 'play-lobby-error',
} as const;

// --- small DOM helpers -------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls !== '') e.className = cls;
  if (text !== '') e.textContent = text;
  return e;
}

function button(cls: string, text: string, id = ''): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  if (id !== '') b.id = id;
  return b;
}

/** A reserved message line: its space is always kept (states.md). */
function reservedLine(id: string): HTMLElement {
  const p = el('p', 'reserved reserved-fail');
  p.id = id;
  p.setAttribute('aria-live', 'polite');
  return p;
}

function label(text: string): HTMLElement {
  return el('p', 'lab', text);
}

/** The X: an inline glyph (no icon library in the browser bundle). */
function closeGlyph(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M3 3l10 10M13 3L3 13');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  svg.appendChild(path);
  return svg;
}

function setOff(e: HTMLElement, off: boolean): void {
  if (off) e.setAttribute('aria-disabled', 'true');
  else e.removeAttribute('aria-disabled');
}

function isOff(e: HTMLElement): boolean {
  return e.getAttribute('aria-disabled') === 'true' || e.getAttribute('aria-busy') === 'true';
}

// --- the dialog ----------------------------------------------------------------------

interface Parts {
  dim: HTMLElement;
  dialog: HTMLElement;
  close: HTMLButtonElement;
  tabs: Record<DialogTab, HTMLButtonElement>;
  panes: Record<DialogTab, HTMLElement>;
  kinds: Map<QueueKind, HTMLButtonElement>;
  sizes: HTMLElement;
  difficulties: Map<BotDifficulty, HTMLButtonElement>;
  /** The Difficulty label and its row: hidden (space kept) unless Vs AI. */
  difficultySection: HTMLElement[];
  go: HTMLButtonElement;
  goError: HTMLElement;
  create: HTMLButtonElement;
  createError: HTMLElement;
  code: HTMLInputElement;
  join: HTMLButtonElement;
  joinError: HTMLElement;
}

function makeTabs(): { bar: HTMLElement; tabs: Record<DialogTab, HTMLButtonElement> } {
  const bar = el('div', 'tabs');
  bar.setAttribute('role', 'tablist');
  const tab = (id: string, controls: string, text: string): HTMLButtonElement => {
    const t = button('tab', text, id);
    t.setAttribute('role', 'tab');
    t.setAttribute('aria-controls', controls);
    return t;
  };
  const tabs = {
    matchmaking: tab(DIALOG_IDS.tabMatchmaking, DIALOG_IDS.matchmaking, PLAY_DIALOG.matchmaking),
    lobby: tab(DIALOG_IDS.tabLobby, DIALOG_IDS.lobby, PLAY_DIALOG.privateLobby),
  };
  bar.append(tabs.matchmaking, tabs.lobby);
  return { bar, tabs };
}

function pane(id: string, tabId: string): HTMLElement {
  const p = el('div', 'play-pane');
  p.id = id;
  p.setAttribute('role', 'tabpanel');
  p.setAttribute('aria-labelledby', tabId);
  return p;
}

function group(id: string, cls: string, name: string): HTMLElement {
  const g = el('div', cls);
  g.id = id;
  g.setAttribute('role', 'group');
  g.setAttribute('aria-label', name);
  return g;
}

function makeMatchmaking(p: Partial<Parts>): HTMLElement {
  const root = pane(DIALOG_IDS.matchmaking, DIALOG_IDS.tabMatchmaking);
  const kinds = group(DIALOG_IDS.kind, 'kind-row', PLAY_DIALOG.queueType);
  p.kinds = new Map();
  for (const k of QUEUE_KINDS) {
    const b = button('btn btn-choice', PLAY_DIALOG.kinds[k]);
    b.dataset.kind = k;
    kinds.appendChild(b);
    p.kinds.set(k, b);
  }
  p.sizes = group(DIALOG_IDS.size, 'tick-row', PLAY_DIALOG.teamSize);
  const difficulties = group(DIALOG_IDS.difficulty, 'difficulty-row', PLAY_DIALOG.difficulty);
  p.difficulties = new Map();
  for (const d of DIFFICULTIES) {
    const b = button('btn btn-choice', PLAY_DIALOG.difficulties[d]);
    b.dataset.difficulty = d;
    difficulties.appendChild(b);
    p.difficulties.set(d, b);
  }
  p.go = button('btn btn-primary btn-full', PLAY_DIALOG.go, DIALOG_IDS.go);
  p.goError = reservedLine(DIALOG_IDS.goError);
  const action = el('div', 'play-action');
  action.append(p.go, p.goError);
  p.difficultySection = [label(PLAY_DIALOG.difficulty), difficulties];
  root.append(label(PLAY_DIALOG.queueType), kinds, label(PLAY_DIALOG.teamSize), p.sizes, ...p.difficultySection, action);
  return root;
}

function makeCodeField(): HTMLInputElement {
  const input = el('input', 'field field-code');
  input.id = DIALOG_IDS.code;
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.maxLength = LOBBY_RULES.codeLength + 32; // a pasted prefix is trimmed off, not refused
  input.setAttribute('aria-describedby', DIALOG_IDS.joinError);
  return input;
}

function makeLobby(p: Partial<Parts>): HTMLElement {
  const root = pane(DIALOG_IDS.lobby, DIALOG_IDS.tabLobby);
  p.create = button('btn btn-primary btn-full', PLAY_DIALOG.create, DIALOG_IDS.create);
  p.createError = reservedLine(DIALOG_IDS.createError);
  p.code = makeCodeField();
  p.join = button('btn btn-outline btn-join', PLAY_DIALOG.join, DIALOG_IDS.join);
  p.joinError = reservedLine(DIALOG_IDS.joinError);
  const codeLabel = el('label', 'lab', PLAY_DIALOG.joinLabel);
  codeLabel.htmlFor = DIALOG_IDS.code;
  const row = el('div', 'join-row');
  row.append(p.code, p.join);
  const create = el('div', 'play-action');
  create.append(p.create, p.createError);
  const join = el('div', 'play-action');
  join.append(row, p.joinError);
  root.append(label(PLAY_DIALOG.createLabel), create, codeLabel, join);
  return root;
}

function makeParts(): Parts {
  const p: Partial<Parts> = {};
  p.dim = el('div', 'modal-dim');
  p.dim.id = DIALOG_IDS.dim;
  p.dialog = el('div', 'modal play-dialog');
  p.dialog.id = DIALOG_IDS.dialog;
  p.dialog.setAttribute('role', 'dialog');
  p.dialog.setAttribute('aria-modal', 'true');
  p.dialog.setAttribute('aria-labelledby', 'queue-modal-title');
  const title = el('h2', 'modal-title', PLAY_DIALOG.title);
  title.id = 'queue-modal-title';
  p.close = button('icon-close', '', DIALOG_IDS.close);
  p.close.setAttribute('aria-label', PLAY_DIALOG.close);
  p.close.appendChild(closeGlyph());
  const head = el('div', 'modal-head');
  head.append(title, p.close);
  const { bar, tabs } = makeTabs();
  p.tabs = tabs;
  const body = el('div', 'modal-body');
  p.panes = { matchmaking: makeMatchmaking(p), lobby: makeLobby(p) };
  body.append(p.panes.matchmaking, p.panes.lobby);
  p.dialog.append(head, bar, body);
  p.dim.appendChild(p.dialog);
  return p as Parts;
}

/** Every focusable part, in order (the Tab ring). */
function focusables(dialog: HTMLElement): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>('button, input')].filter((e) => !e.closest('[hidden], [inert]'));
}

export class PlayDialog {
  readonly parts: Parts;
  private pick: PlayPick;
  private tab: DialogTab = 'matchmaking';
  private readonly opener: Element | null;
  private closed = false;
  /** A door's request is in flight (the dialog-wide latch). */
  private busy = false;

  constructor(
    private readonly actions: DialogActions,
    opts: OpenOptions = {},
    private readonly onClose: () => void = () => undefined,
  ) {
    this.opener = document.activeElement;
    this.parts = makeParts();
    this.pick = loadLastPick();
    this.wire();
    this.paintPick();
    this.showTab(opts.tab ?? 'matchmaking');
    this.parts.code.value = normalizeCode(opts.code ?? '');
    this.paintJoin();
    this.parts.joinError.textContent = opts.joinError ?? '';
    this.parts.goError.textContent = opts.goError ?? '';
    document.body.prepend(this.parts.dim); // first: its flow place is the window's top left
    this.parts.tabs[this.tab].focus();
  }

  /** The current pick (kind + ticked sizes + the bots' tier). */
  get current(): PlayPick {
    return { kind: this.pick.kind, sizes: [...this.pick.sizes], difficulty: this.pick.difficulty };
  }

  /** Close: remove it, give focus back to what opened it. Idempotent. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    document.removeEventListener('keydown', this.onKey, true);
    this.parts.dim.remove();
    if (this.opener instanceof HTMLElement && this.opener.isConnected) this.opener.focus();
    this.onClose();
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  showTab(tab: DialogTab): void {
    this.tab = tab;
    for (const t of ['matchmaking', 'lobby'] as const) {
      const on = t === tab;
      this.parts.tabs[t].setAttribute('aria-selected', String(on));
      this.parts.tabs[t].tabIndex = on ? 0 : -1;
      this.parts.panes[t].hidden = !on;
    }
  }

  private wire(): void {
    const p = this.parts;
    p.close.addEventListener('click', () => this.close());
    p.tabs.matchmaking.addEventListener('click', () => this.showTab('matchmaking'));
    p.tabs.lobby.addEventListener('click', () => this.showTab('lobby'));
    for (const [k, b] of p.kinds) b.addEventListener('click', () => this.pickKind(k));
    for (const [d, b] of p.difficulties) b.addEventListener('click', () => this.pickDifficulty(d));
    p.go.addEventListener('click', () => void this.press(p.go, p.goError, () => this.actions.go(this.current)));
    p.create.addEventListener('click', () => void this.press(p.create, p.createError, () => this.actions.create()));
    p.code.addEventListener('input', () => this.onCodeInput());
    p.code.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void this.tryJoin();
    });
    p.join.addEventListener('click', () => void this.tryJoin());
    document.addEventListener('keydown', this.onKey, true);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    } else if (e.key === 'Tab') this.trapTab(e);
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (e.target as Element | null)?.getAttribute('role') === 'tab') {
      e.preventDefault();
      const next: DialogTab = this.tab === 'matchmaking' ? 'lobby' : 'matchmaking';
      this.showTab(next);
      this.parts.tabs[next].focus();
    }
  };

  /** Tab stays inside the dialog. */
  private trapTab(e: KeyboardEvent): void {
    const ring = focusables(this.parts.dialog);
    if (ring.length === 0) return;
    const at = ring.indexOf(document.activeElement as HTMLElement);
    const next = e.shiftKey ? (at <= 0 ? ring.length - 1 : at - 1) : (at + 1) % ring.length;
    e.preventDefault();
    ring[next].focus();
  }

  // --- matchmaking --------------------------------------------------------------------

  private pickKind(kind: QueueKind): void {
    if (kind === this.pick.kind) return;
    const have = KIND_SIZES[kind];
    // picking a kind never ticks anything in another, and never changes the tier
    this.pick = { kind, sizes: [have[0]], difficulty: this.pick.difficulty };
    this.parts.goError.textContent = '';
    this.paintPick();
  }

  /** Pick the bots' tier: Vs AI only (under any other kind the row is hidden). */
  private pickDifficulty(difficulty: BotDifficulty): void {
    if (this.pick.kind !== 'vsai' || difficulty === this.pick.difficulty) return;
    this.pick = { ...this.pick, sizes: [...this.pick.sizes], difficulty };
    this.paintDifficulty();
  }

  private paintPick(): void {
    for (const [k, b] of this.parts.kinds) b.setAttribute('aria-pressed', String(k === this.pick.kind));
    this.parts.sizes.replaceChildren(...KIND_SIZES[this.pick.kind].map((s) => this.tick(s)));
    this.paintDifficulty();
  }

  /** The tier row: the stored tier pressed; shown only under Vs AI —
   *  otherwise hidden and inert (not focusable, not read) with its space kept. */
  private paintDifficulty(): void {
    const shown = this.pick.kind === 'vsai';
    for (const [d, b] of this.parts.difficulties) b.setAttribute('aria-pressed', String(d === this.pick.difficulty));
    for (const e of this.parts.difficultySection) {
      e.toggleAttribute('inert', !shown);
      if (shown) e.removeAttribute('aria-hidden');
      else e.setAttribute('aria-hidden', 'true');
    }
  }

  /** One size tick: a checkbox in a label covering the whole 140 × 44 box. */
  private tick(size: QueueSize): HTMLElement {
    const box = el('label', 'tick');
    const input = el('input');
    input.type = 'checkbox';
    input.dataset.size = size;
    input.checked = this.pick.sizes.includes(size);
    input.addEventListener('click', (e) => {
      // The last ticked size can't be unticked: Let's go always has a queue.
      if (!input.checked && this.pick.sizes.length === 1 && this.pick.sizes[0] === size) e.preventDefault();
    });
    input.addEventListener('change', () => this.toggleSize(size, input.checked));
    box.append(input, el('span', 'tick-label', PLAY_DIALOG.sizes[size]));
    return box;
  }

  private toggleSize(size: QueueSize, on: boolean): void {
    const rest = this.pick.sizes.filter((s) => s !== size);
    const sizes = on ? [...rest, size] : rest;
    if (sizes.length === 0) return;
    this.pick = { ...this.pick, sizes: KIND_SIZES[this.pick.kind].filter((s) => sizes.includes(s)) };
  }

  // --- pressing a button that asks the server ------------------------------------------

  /** Press `btn`: busy (same box) while `ask` runs; its failure words on `line`. */
  private async press(btn: HTMLButtonElement, line: HTMLElement, ask: () => Promise<string | null>): Promise<void> {
    if (this.busy || isOff(btn) || this.closed) return;
    this.busy = true;
    line.textContent = '';
    btn.setAttribute('aria-busy', 'true');
    let failure: string | null;
    try {
      failure = await ask();
    } finally {
      btn.removeAttribute('aria-busy');
      this.busy = false;
    }
    if (failure !== null && !this.closed) line.textContent = failure;
  }

  // --- private lobby ---------------------------------------------------------------------

  private onCodeInput(): void {
    const prev = this.parts.code.dataset.last ?? '';
    const next = normalizeCode(this.parts.code.value, prev);
    this.parts.code.value = next;
    if (next !== prev) this.parts.joinError.textContent = ''; // editing clears the line
    this.paintJoin();
  }

  private paintJoin(): void {
    this.parts.code.dataset.last = this.parts.code.value;
    setOff(this.parts.join, !isWellFormedCode(this.parts.code.value));
  }

  private async tryJoin(): Promise<void> {
    const code = this.parts.code.value;
    if (this.busy || !isWellFormedCode(code) || isOff(this.parts.join)) return;
    const join = this.parts.join;
    join.textContent = PLAY_DIALOG.busy; // busy in its own box (row 21)
    try {
      await this.press(join, this.parts.joinError, () => this.actions.join(code));
    } finally {
      join.textContent = PLAY_DIALOG.join;
    }
  }
}

let open: PlayDialog | null = null;

/** Open the Play dialog (one at a time: an open one is closed first). */
export function openPlayDialog(actions: DialogActions, opts: OpenOptions = {}): PlayDialog {
  open?.close();
  const d = new PlayDialog(actions, opts, () => {
    if (open === d) open = null;
  });
  open = d;
  return d;
}

/** The open dialog, if any. */
export function openDialog(): PlayDialog | null {
  return open;
}
