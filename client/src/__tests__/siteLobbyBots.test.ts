// THE LOBBY PAGE'S BOTS (host-managed bots, Eric 2026-12-14; 3.4-lobby.md §
// Berths), on the REAL served lobby document: Autofill with bots, "+ Add bot",
// a bot's tier menu, × on bots and captains (never the host's), the guest's
// read-only view, the start rule with bots, dead controls once the lobby is
// not open, and a removed captain's way back to the front page. Contracts
// only: no copy or ruled number.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LOBBY_EVENT, LOBBY_REFUSAL, encodeSseEvent, type BotDifficulty } from '@salvo/shared/metaApi';
import { LobbyEnded, followLobby, type LobbyStateLike } from '../net/lobbyApi.js';
import { PLAY_DIALOG } from '../site/copy.js';
import { startLobbyPage } from '../site/lobby/page.js';
import { forgetSession } from '../site/lobby/session.js';
import { aboardLine } from '../site/lobby/view.js';
import { saveLobby, takeInviteFailure } from '../site/play/storage.js';
import { byId, fakeFlow, fakeNet, flush, lobbyDocument, state, type FakeLobbyNet } from './lobbyPageFixture.js';

const TICKET = 'stored-ticket-aaaaaaaa';

const bot = (id: string, slot: number, tier: BotDifficulty) => ({ id, slot, tier });

/** The host (me, slot 0), NOVA (slot 1), an Easy bot (2) and a Hard bot (3). */
const mixed = (over: Partial<LobbyStateLike> = {}): LobbyStateLike =>
  state({
    players: [
      { id: 'me', name: 'SASHA', ready: true, slot: 0 },
      { id: 'nova', name: 'NOVA', ready: false, slot: 1 },
    ],
    bots: [bot('b1', 2, 'easy'), bot('b2', 3, 'hard')],
    ...over,
  });

const asGuest = (over: Partial<LobbyStateLike> = {}): LobbyStateLike => mixed({ hostId: 'nova', ...over });

let stops: (() => void)[] = [];
let main: HTMLElement;
let net: FakeLobbyNet;
let flow: ReturnType<typeof fakeFlow>;

async function open(s: LobbyStateLike): Promise<void> {
  main = lobbyDocument();
  net = fakeNet();
  flow = fakeFlow();
  saveLobby({ code: 'KRAKEN', ticket: TICKET });
  stops.push(startLobbyPage(main, flow, net));
  await flush();
  net.push(TICKET, s);
}

const berth = (slot: number): HTMLElement => main.querySelector(`.lobby-berth[data-slot="${slot}"]`) as HTMLElement;
const inBerth = (slot: number, sel: string): HTMLElement | null => berth(slot).querySelector<HTMLElement>(sel);
const tierBtn = (slot: number): HTMLElement => inBerth(slot, '.berth-tier-btn') as HTMLElement;
const menus = (): HTMLElement[] => [...main.querySelectorAll<HTMLElement>('[role="menu"]')];
const autofill = (tier: BotDifficulty): HTMLElement => byId('lobby-autofill').querySelector(`[data-tier="${tier}"]`) as HTMLElement;
const pressEsc = (): void => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
};

beforeEach(() => {
  sessionStorage.clear();
  forgetSession();
  history.replaceState(null, '', '/lobby/KRAKEN');
});

afterEach(() => {
  for (const s of stops) s();
  stops = [];
});

describe('the served berths and autofill row', () => {
  it('every berth has the same boxes (tier and × included) and the autofill row is served hidden', () => {
    main = lobbyDocument();
    const shapes = new Set([...main.querySelectorAll('.lobby-berth')].map((li) => [...li.children].map((c) => c.className).join('|')));
    expect(shapes.size).toBe(1);
    const [shape] = shapes;
    expect(shape).toContain('berth-tier');
    expect(shape).toContain('berth-x');
    expect(byId('lobby-autofill').querySelectorAll('button[data-tier]')).toHaveLength(3);
    expect(byId('lobby-autofill').hasAttribute('inert')).toBe(true);
  });
});

describe("the host's view", () => {
  it('paints bots ready with their tier menu button and ×, captains with × but the host, empty berths as Add bot', async () => {
    await open(mixed());
    expect(byId('lobby-count').textContent).toBe(aboardLine(4));
    expect(byId('lobby-autofill').hasAttribute('inert')).toBe(false);
    expect(inBerth(0, '.berth-xbtn')).toBeNull();
    expect(inBerth(1, '.berth-xbtn')?.getAttribute('aria-label')).toContain('NOVA');
    expect(berth(2).dataset.state).toBe('ready');
    expect(berth(2).getAttribute('aria-label')).toContain(PLAY_DIALOG.difficulties.easy);
    expect(tierBtn(2).getAttribute('aria-haspopup')).toBe('menu');
    expect(tierBtn(2).getAttribute('aria-expanded')).toBe('false');
    expect(inBerth(2, '.berth-xbtn')).not.toBeNull();
    expect(inBerth(2, '.berth-ship')?.children).toHaveLength(0);
    expect(inBerth(4, 'button.berth-add')).not.toBeNull();
    expect(inBerth(4, '.berth-xbtn')).toBeNull();
  });

  it('autofill, Add bot, a tier pick and × send their paths; nothing changes until the state comes', async () => {
    await open(mixed());
    autofill('hard').click();
    (inBerth(4, '.berth-add') as HTMLElement).click();
    (inBerth(5, '.berth-add') as HTMLElement).click();
    tierBtn(2).click();
    (menus()[0].querySelector('[data-tier="hard"]') as HTMLElement).click();
    (inBerth(2, '.berth-xbtn') as HTMLElement).click();
    (inBerth(1, '.berth-xbtn') as HTMLElement).click();
    await flush();
    expect(net.sent).toEqual([
      { path: '/lobby/bot/fill', body: { tier: 'hard' } },
      { path: '/lobby/bot/add', body: { slot: 4, tier: 'normal' } },
      { path: '/lobby/bot/add', body: { slot: 5, tier: 'normal' } },
      { path: '/lobby/bot/tier', body: { bot: 'b1', tier: 'hard' } },
      { path: '/lobby/remove', body: { id: 'b1' } },
      { path: '/lobby/remove', body: { id: 'nova' } },
    ]);
    expect(berth(4).dataset.state).toBe('empty');
    expect(berth(2).dataset.kind).toBe('bot');
    expect(berth(1).dataset.kind).toBe('captain');
    net.push(TICKET, mixed({ bots: [bot('b1', 2, 'hard'), bot('b2', 3, 'hard'), bot('b3', 4, 'normal')] }));
    expect(berth(4).dataset.kind).toBe('bot');
    expect(tierBtn(2).textContent).toContain(PLAY_DIALOG.difficulties.hard);
  });

  it("the tier menu: one open at a time, the bot's tier checked; closes on a pick, Esc (without leaving), an outside click", async () => {
    await open(mixed());
    tierBtn(2).click();
    expect(menus()).toHaveLength(1);
    expect(tierBtn(2).getAttribute('aria-expanded')).toBe('true');
    const items = [...menus()[0].querySelectorAll('[role="menuitemradio"]')];
    expect(items).toHaveLength(3);
    expect(items.filter((i) => i.getAttribute('aria-checked') === 'true').map((i) => (i as HTMLElement).dataset.tier)).toEqual(['easy']);
    tierBtn(3).click(); // outside the open menu: only closes it
    expect(menus()).toHaveLength(0);
    tierBtn(3).click();
    expect(menus()).toHaveLength(1);
    expect(inBerth(3, '[role="menu"]')).not.toBeNull();
    pressEsc();
    expect(menus()).toHaveLength(0);
    expect(net.left).toEqual([]);
    expect(flow.calls.filter((c) => c.startsWith('navigate') || c === 'back')).toEqual([]);
    tierBtn(2).click();
    byId('lobby-count').click();
    expect(menus()).toHaveLength(0);
    tierBtn(2).click();
    (menus()[0].querySelector('[data-tier="easy"]') as HTMLElement).click(); // its own tier: closes, sends nothing
    expect(menus()).toHaveLength(0);
    await flush();
    expect(net.sent).toEqual([]);
  });

  it('an open menu closes when its bot goes, and when the lobby stops being open', async () => {
    await open(mixed());
    tierBtn(2).click();
    net.push(TICKET, mixed({ bots: [bot('b1', 2, 'easy'), bot('b2', 3, 'normal')] }));
    expect(menus()).toHaveLength(1); // another bot's change keeps it
    net.push(TICKET, mixed({ bots: [bot('b2', 3, 'normal')] }));
    expect(menus()).toHaveLength(0);
    tierBtn(3).click();
    net.push(TICKET, mixed({ phase: 'started' }));
    expect(menus()).toHaveLength(0);
  });

  it('one captain and one bot may start; the count holds captains and bots', async () => {
    await open(state({ bots: [bot('b1', 1, 'normal')] }));
    expect(byId('lobby-count').textContent).toBe(aboardLine(2));
    expect(byId('lobby-start').hasAttribute('aria-disabled')).toBe(false);
    expect(byId('lobby-start-hint').textContent).toBe('');
    net.push(TICKET, state());
    expect(byId('lobby-start').getAttribute('aria-disabled')).toBe('true');
    expect(byId('lobby-start-hint').textContent).not.toBe('');
  });

  it('every bot control is dead once the lobby formed or the start failed', async () => {
    for (const end of ['started', 'failed'] as const) {
      await open(mixed());
      if (end === 'started') net.push(TICKET, mixed({ phase: 'started' }));
      else {
        net.end(TICKET, new LobbyEnded('failed', 'formed words'));
        await flush();
      }
      const controls = [autofill('easy'), inBerth(4, '.berth-add'), tierBtn(2), inBerth(2, '.berth-xbtn'), inBerth(1, '.berth-xbtn')];
      for (const c of controls) expect(c?.getAttribute('aria-disabled'), end).toBe('true');
      for (const c of controls) c?.click();
      berth(5).click();
      expect(menus()).toHaveLength(0);
      await flush();
      expect(net.sent, end).toEqual([]);
      for (const s of stops) s();
      stops = [];
    }
  });
});

describe("a guest's view", () => {
  it('shows bots and their tiers as text, no ×, no Add bot, no menu, the autofill row hidden', async () => {
    await open(asGuest());
    expect(byId('lobby-autofill').hasAttribute('inert')).toBe(true);
    expect(main.querySelector('.berth-xbtn')).toBeNull();
    expect(main.querySelector('.berth-add')).toBeNull();
    expect(main.querySelector('.berth-tier-btn')).toBeNull();
    expect(inBerth(3, '.berth-tier')?.textContent).toBe(PLAY_DIALOG.difficulties.hard);
    expect(berth(3).dataset.state).toBe('ready');
    berth(5).click();
    await flush();
    expect(net.sent).toEqual([]);
  });

  it('the host handing the lobby over swaps the controls in the same boxes', async () => {
    await open(asGuest());
    net.push(TICKET, mixed());
    expect(tierBtn(2)).not.toBeNull();
    expect(inBerth(1, '.berth-xbtn')).not.toBeNull();
    net.push(TICKET, asGuest());
    expect(main.querySelector('.berth-tier-btn')).toBeNull();
    expect(main.querySelector('.berth-xbtn')).toBeNull();
  });
});

describe('a removed captain', () => {
  it("lands on the front page at once with the removal handed to the Play dialog, never re-joining", async () => {
    await open(asGuest());
    net.end(TICKET, new LobbyEnded('removed'));
    await flush();
    expect(net.joins).toEqual([]);
    expect(flow.calls).toContain('navigate:/:true');
    expect(takeInviteFailure()).toEqual({ code: 'KRAKEN', error: LOBBY_REFUSAL.removed });
  });

  it("the stream's removed event ends the follow as a removal", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(encodeSseEvent(LOBBY_EVENT.removed, {})));
      },
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })));
    try {
      const err = await followLobby(TICKET, new AbortController().signal, () => undefined).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(LobbyEnded);
      expect((err as LobbyEnded).kind).toBe('removed');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('review fixes (2026-12-14)', () => {
  const later = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

  it('C3: only the Add bot button adds; a click elsewhere on an empty berth (a double-click on × repainting) adds nothing', async () => {
    await open(mixed());
    const x = inBerth(2, '.berth-xbtn') as HTMLElement;
    x.click();
    net.push(TICKET, mixed({ bots: [bot('b2', 3, 'hard')] })); // b1 gone: berth 2 empty under the pointer
    (inBerth(2, '.berth-x') as HTMLElement).click();
    berth(2).click();
    (inBerth(2, '.berth-name') as HTMLElement).click();
    await flush();
    expect(net.sent).toEqual([{ path: '/lobby/remove', body: { id: 'b1' } }]);
  });

  it('C4: with a menu open, a click outside only closes it — no add, remove or open', async () => {
    await open(mixed());
    for (const outside of [() => inBerth(4, '.berth-add'), () => inBerth(1, '.berth-xbtn'), () => inBerth(2, '.berth-xbtn'), () => tierBtn(3)]) {
      tierBtn(2).click();
      expect(menus()).toHaveLength(1);
      (outside() as HTMLElement).click();
      expect(menus()).toHaveLength(0);
    }
    await flush();
    expect(net.sent).toEqual([]);
    (inBerth(4, '.berth-add') as HTMLElement).click(); // closed: the next click acts
    await flush();
    expect(net.sent).toHaveLength(1);
  });

  it('C4: a press outside closes the menu and swallows its click', async () => {
    await open(mixed());
    tierBtn(2).click();
    const add = inBerth(4, '.berth-add') as HTMLElement;
    add.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(menus()).toHaveLength(0);
    add.click();
    await flush();
    expect(net.sent).toEqual([]);
  });

  it('C5: a pushed state rebuilding the focused cell keeps focus on a control in the berth, never body', async () => {
    await open(mixed());
    tierBtn(2).focus();
    net.push(TICKET, mixed({ bots: [bot('b1', 2, 'normal'), bot('b2', 3, 'hard')] })); // b1's tier cell rebuilt
    expect(document.activeElement).toBe(tierBtn(2));
    (inBerth(2, '.berth-xbtn') as HTMLElement).focus();
    net.push(TICKET, mixed({ bots: [bot('b2', 3, 'hard')] })); // b1 gone: its × cell emptied
    expect(document.activeElement).not.toBe(document.body);
    expect(berth(2).contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(inBerth(2, '.berth-add'));
  });

  it('C5: the tier menu closes when focus leaves its cell, not while it moves inside', async () => {
    await open(mixed());
    tierBtn(2).click();
    const items = [...menus()[0].querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    items[1].focus();
    await later();
    expect(menus()).toHaveLength(1);
    (inBerth(1, '.berth-xbtn') as HTMLElement).focus();
    await later();
    expect(menus()).toHaveLength(0);
    expect(document.activeElement).toBe(inBerth(1, '.berth-xbtn'));
    await flush();
    expect(net.sent).toEqual([]);
  });

  it("C6: the ×'s label follows a captain's rename", async () => {
    await open(mixed());
    net.push(TICKET, mixed({ players: [{ id: 'me', name: 'SASHA', ready: true, slot: 0 }, { id: 'nova', name: 'ORION', ready: false, slot: 1 }] }));
    const label = inBerth(1, '.berth-xbtn')?.getAttribute('aria-label') ?? '';
    expect(label).toContain('ORION');
    expect(label).not.toContain('NOVA');
  });
});
