// THE PLAY DIALOG (Story 13.5; 2.2-play-dialog.md; rows 14–21; 38 a): it opens
// on the last pick, one kind is picked, the last size can't be unticked, the
// code field keeps six letters A–Z, Join waits for six, failures fill their
// reserved line without adding or moving anything, Esc and X close it.
// Structure only: no copy, size or ruled number is pinned.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LOBBY_RULES, normalizeCode, isWellFormedCode } from '../net/lobbyApi.js';
import { openDialog, openPlayDialog, type DialogActions } from '../site/play/dialog.js';
import { BOT_DIFFICULTIES, DEFAULT_BOT_DIFFICULTY } from '@salvo/shared/metaApi';
import { saveLastPick } from '../site/play/storage.js';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

function actions(over: Partial<DialogActions> = {}): DialogActions {
  return {
    go: vi.fn(async () => null),
    create: vi.fn(async () => null),
    join: vi.fn(async () => null),
    ...over,
  };
}

const byId = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const e = document.getElementById(id);
  if (e === null) throw new Error(`no #${id}`);
  return e as T;
};

function typeCode(text: string): void {
  const input = byId<HTMLInputElement>('play-lobby-code');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** The dialog's element tree as tag/id/class, to show nothing was added or moved. */
function shape(root: Element): string {
  return [...root.querySelectorAll('*')].map((e) => `${e.tagName}#${e.id}.${e.className}`).join('|');
}

beforeEach(() => {
  document.body.innerHTML = '<button id="play-button">PLAY</button>';
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => openDialog()?.close());

const tierButtons = (): HTMLElement[] => [...byId('queue-modal-difficulty').querySelectorAll<HTMLElement>('button')];
const tierButton = (d: string): HTMLElement => tierButtons().find((b) => b.dataset.difficulty === d) as HTMLElement;
const pressedTiers = (): (string | undefined)[] =>
  tierButtons().filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.difficulty);
const pickKind = (k: string): void => byId('queue-modal-kind').querySelector<HTMLElement>(`[data-kind="${k}"]`)?.click();

describe('the Play dialog', () => {
  it('opens on Matchmaking with Casual · Solo the first time, focus on the open tab', () => {
    openPlayDialog(actions());
    expect(byId('play-tab-matchmaking').getAttribute('aria-selected')).toBe('true');
    expect(byId('play-lobby').hidden).toBe(true);
    expect(document.activeElement).toBe(byId('play-tab-matchmaking'));
    const pressed = [...byId('queue-modal-kind').querySelectorAll('[aria-pressed="true"]')] as HTMLElement[];
    expect(pressed.map((b) => b.dataset.kind)).toEqual(['casual']);
    const ticks = [...byId('queue-modal-size').querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(ticks.filter((t) => t.checked).map((t) => t.dataset.size)).toEqual(['solo']);
  });

  it('opens on the last pick', () => {
    saveLastPick({ kind: 'vsai', sizes: ['solo'], difficulty: 'easy' });
    openPlayDialog(actions());
    const pressed = [...byId('queue-modal-kind').querySelectorAll<HTMLElement>('[aria-pressed="true"]')];
    expect(pressed.map((b) => b.dataset.kind)).toEqual(['vsai']);
    expect(pressedTiers()).toEqual(['easy']);
  });

  it('offers no Ranked and keeps exactly one kind picked', () => {
    openPlayDialog(actions());
    const kinds = [...byId('queue-modal-kind').querySelectorAll<HTMLElement>('button')];
    expect(kinds.map((b) => b.dataset.kind)).toEqual(['casual', 'vsai']);
    kinds[1].click();
    expect(kinds.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  });

  it("Let's go sends the current pick", async () => {
    const a = actions();
    openPlayDialog(a);
    byId('queue-modal-kind').querySelector<HTMLElement>('[data-kind="vsai"]')?.click();
    byId('queue-modal-go').click();
    await flush();
    expect(a.go).toHaveBeenCalledWith({ kind: 'vsai', sizes: ['solo'], difficulty: DEFAULT_BOT_DIFFICULTY });
  });

  it("the last ticked size can't be unticked", () => {
    openPlayDialog(actions());
    const tick = byId('queue-modal-size').querySelector<HTMLInputElement>('input[type="checkbox"]') as HTMLInputElement;
    tick.click();
    expect(tick.checked).toBe(true);
    expect(openDialog()?.current.sizes).toEqual(['solo']);
  });

  it('switches tabs one at a time, the panes the same element boxes', () => {
    openPlayDialog(actions());
    byId('play-tab-lobby').click();
    expect(byId('play-matchmaking').hidden).toBe(true);
    expect(byId('play-lobby').hidden).toBe(false);
    expect(byId('play-matchmaking').className).toBe(byId('play-lobby').className);
  });

  it('the code field keeps six letters A–Z, upper case, whatever is typed or pasted', () => {
    openPlayDialog(actions(), { tab: 'lobby' });
    typeCode('kra4k-en');
    expect(byId<HTMLInputElement>('play-lobby-code').value).toBe('KRAKEN');
    typeCode('KRAKENX'); // typing past a full field keeps it
    expect(byId<HTMLInputElement>('play-lobby-code').value).toBe('KRAKEN');
    expect(normalizeCode('code: abcdef')).toBe('ABCDEF'); // a pasted prefix is dropped
    expect(normalizeCode('a'.repeat(LOBBY_RULES.codeLength + 3)).length).toBe(LOBBY_RULES.codeLength);
  });

  it('Join waits for six letters; Enter joins at six', async () => {
    const a = actions();
    openPlayDialog(a, { tab: 'lobby' });
    const join = byId('play-lobby-join');
    typeCode('KRAKE');
    expect(join.getAttribute('aria-disabled')).toBe('true');
    join.click();
    expect(a.join).not.toHaveBeenCalled();
    typeCode('KRAKEN');
    expect(join.hasAttribute('aria-disabled')).toBe(false);
    expect(isWellFormedCode('KRAKEN')).toBe(true);
    byId('play-lobby-code').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush();
    expect(a.join).toHaveBeenCalledWith('KRAKEN');
  });

  it('a failure fills the reserved line under its button: nothing is added, moved or resized', async () => {
    openPlayDialog(actions({ go: async () => 'go words', create: async () => 'create words', join: async () => 'join words' }));
    const dialog = byId('queue-modal');
    const before = shape(dialog);
    const lines = ['queue-modal-error', 'play-lobby-create-error', 'play-lobby-error'].map((id) => byId(id));
    for (const line of lines) {
      expect(line.className).toContain('reserved');
      expect(line.textContent).toBe('');
    }
    byId('queue-modal-go').click();
    await flush();
    byId('play-lobby-create').click();
    await flush();
    typeCode('KRAKEN');
    byId('play-lobby-join').click();
    await flush();
    expect(lines.map((l) => l.textContent)).toEqual(['go words', 'create words', 'join words']);
    expect(shape(dialog)).toBe(before);
    // each line sits right under its own button, in the same action box
    expect(byId('queue-modal-go').nextElementSibling).toBe(lines[0]);
    expect(byId('play-lobby-create').nextElementSibling).toBe(lines[1]);
    expect(byId('play-lobby-join').parentElement?.nextElementSibling).toBe(lines[2]);
    expect(openDialog()).not.toBeNull(); // 38 a: the dialog stays open
  });

  it('one door at a time: while one is asking, a press on any door is ignored', async () => {
    let answer: (v: string | null) => void = () => undefined;
    const a = actions({ go: vi.fn(() => new Promise<string | null>((r) => (answer = r))) });
    openPlayDialog(a);
    byId('queue-modal-go').click();
    byId('play-lobby-create').click();
    typeCode('KRAKEN');
    byId('play-lobby-join').click();
    byId('queue-modal-go').click();
    await flush();
    expect(a.go).toHaveBeenCalledTimes(1);
    expect(a.create).not.toHaveBeenCalled();
    expect(a.join).not.toHaveBeenCalled();
    answer(null);
    await flush();
    byId('play-lobby-create').click();
    await flush();
    expect(a.create).toHaveBeenCalledTimes(1);
  });

  it('editing the code clears its failure line; the field keeps the code', async () => {
    openPlayDialog(actions({ join: async () => 'join words' }), { tab: 'lobby' });
    typeCode('KRAKEN');
    byId('play-lobby-join').click();
    await flush();
    expect(byId<HTMLInputElement>('play-lobby-code').value).toBe('KRAKEN');
    expect(byId('play-lobby-error').textContent).not.toBe('');
    typeCode('KRAKE');
    expect(byId('play-lobby-error').textContent).toBe('');
  });

  it('Join shows busy in its own box while asking, then comes back', async () => {
    let answer: (v: string | null) => void = () => undefined;
    openPlayDialog(actions({ join: () => new Promise((r) => (answer = r)) }), { tab: 'lobby' });
    typeCode('KRAKEN');
    const join = byId('play-lobby-join');
    const label = join.textContent;
    join.click();
    expect(join.getAttribute('aria-busy')).toBe('true');
    expect(join.textContent).not.toBe(label);
    expect(byId('play-lobby').contains(join)).toBe(true);
    answer('no');
    await flush();
    expect(join.hasAttribute('aria-busy')).toBe(false);
    expect(join.textContent).toBe(label);
  });

  it('Esc and X close it and give focus back to PLAY', () => {
    const play = byId('play-button');
    play.focus();
    openPlayDialog(actions());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(openDialog()).toBeNull();
    expect(document.getElementById('queue-modal')).toBeNull();
    expect(document.activeElement).toBe(play);
    openPlayDialog(actions());
    byId('queue-modal-close').click();
    expect(openDialog()).toBeNull();
  });

  it('is a modal dialog, the first thing in the body (its dim sits in the flow under the bar)', () => {
    openPlayDialog(actions());
    const d = byId('queue-modal');
    expect(d.getAttribute('role')).toBe('dialog');
    expect(d.getAttribute('aria-modal')).toBe('true');
    expect(document.body.firstElementChild).toBe(byId('play-dialog-dim'));
  });
});

describe("the Play dialog's difficulty row (layout A, Eric 2026-12-13)", () => {
  it('is always there, one button per tier, Normal picked the first time', () => {
    openPlayDialog(actions());
    expect(tierButtons().map((b) => b.dataset.difficulty)).toEqual([...BOT_DIFFICULTIES]);
    expect(pressedTiers()).toEqual([DEFAULT_BOT_DIFFICULTY]);
  });

  it('is hidden under Casual (with its label: inert, out of the Tab ring, not read), shown and pickable under Vs AI', () => {
    openPlayDialog(actions());
    const row = byId('queue-modal-difficulty');
    const lab = row.previousElementSibling as HTMLElement;
    const hidden = (e: HTMLElement): boolean => e.hasAttribute('inert') && e.getAttribute('aria-hidden') === 'true';
    pickKind('casual');
    expect(hidden(row) && hidden(lab)).toBe(true);
    tierButton('hard').click();
    expect(openDialog()?.current.difficulty).toBe(DEFAULT_BOT_DIFFICULTY);
    tierButtons()[0].focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    for (let i = 0; i < 20; i++) {
      expect(row.contains(document.activeElement)).toBe(false);
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    }

    pickKind('vsai');
    expect(row.hasAttribute('inert') || lab.hasAttribute('inert')).toBe(false);
    expect(row.hasAttribute('aria-hidden') || lab.hasAttribute('aria-hidden')).toBe(false);
    expect(tierButtons().some((b) => b.hasAttribute('aria-disabled'))).toBe(false);
    tierButton('hard').click();
    expect(pressedTiers()).toEqual(['hard']);
  });

  it("picking Hard under Vs AI, then Let's go, hands the pick with that tier to go()", async () => {
    const a = actions();
    openPlayDialog(a);
    pickKind('vsai');
    tierButton('hard').click();
    byId('queue-modal-go').click();
    await flush();
    expect(a.go).toHaveBeenCalledWith({ kind: 'vsai', sizes: ['solo'], difficulty: 'hard' });
  });

  it('switching kind never changes the picked tier', () => {
    openPlayDialog(actions());
    pickKind('vsai');
    tierButton('easy').click();
    pickKind('casual');
    expect(pressedTiers()).toEqual(['easy']);
    pickKind('vsai');
    expect(pressedTiers()).toEqual(['easy']);
    expect(openDialog()?.current.difficulty).toBe('easy');
  });

  it('adds or removes no element when the kind or the tier changes (its space is kept: one size on every kind)', () => {
    openPlayDialog(actions());
    const before = shape(byId('queue-modal'));
    pickKind('vsai');
    tierButton('hard').click();
    pickKind('casual');
    expect(shape(byId('queue-modal'))).toBe(before);
  });
});
