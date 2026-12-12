// THE LOBBY PAGE (Story 13.5; 3.4-lobby.md; R5; rows 25–28; 38 b), on the REAL
// served lobby document: the code off the address, the berth (the dialog's
// session, a stored ticket re-attached, else a join), host-only boxes kept for
// everyone, a dead invite handed to the front page's dialog, Leave going back
// or to the front page. Structure and intent only: no copy or ruled number.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHIP_CLASS_IDS, type LinkSeat } from '@salvo/shared';
import { LOBBY_SEED_DEBOUNCE_MS } from '../config.js';
import { LOBBY_RULES, LobbyEnded, type LobbyEntry, type LobbyStateLike } from '../net/lobbyApi.js';
import { MetaError } from '../net/meta.js';
import type { SeatWithBuild } from '../net/queue.js';
import { crawlableDocument } from '../seo/crawlable.js';
import { sitePages } from '../seo/site.js';
import { codeFromPath, startLobbyPage, type LobbyPageFlow } from '../site/lobby/page.js';
import { forgetSession, openSession, type LobbyNet } from '../site/lobby/session.js';
import { SEED_DEBOUNCE_MS, inviteLink } from '../site/lobby/view.js';
import { SETUP_SAVED } from '../site/setup.js';
import { PLAY_DIALOG } from '../site/copy.js';
import { cameFromSite, loadLobby, markLobbyFrom, saveLobby, takeInviteFailure } from '../site/play/storage.js';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const seat: LinkSeat = { name: 'arena', sessionId: 's', roomId: 'R1', processId: 'p', publicAddress: 'game.example:2567' };

/** The last served lobby document as parsed (its head). */
let served: Document | null = null;

function lobbyDocument(): HTMLElement {
  const page = sitePages().find((p) => p.key === 'lobby');
  if (page === undefined) throw new Error('no lobby page');
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  const html = crawlableDocument(readFileSync(abs, 'utf8'), abs, { version: '9.9.9', community: [] });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  served = doc;
  document.body.replaceWith(document.importNode(doc.body, true));
  return document.getElementById('page') as HTMLElement;
}

interface FakeLobbyNet extends LobbyNet {
  joins: string[];
  joinOpts: Record<string, unknown>[];
  followed: string[];
  left: string[];
  sent: { path: string; body: Record<string, unknown> }[];
  push(ticket: string, s: LobbyStateLike): void;
  end(ticket: string, e: LobbyEnded): void;
  seatOn(ticket: string): void;
  refuseJoin: unknown;
}

function fakeNet(): FakeLobbyNet {
  let n = 0;
  const streams = new Map<string, { onState: (s: LobbyStateLike) => void; resolve: (s: SeatWithBuild) => void; reject: (e: unknown) => void }>();
  const net: FakeLobbyNet = {
    joins: [],
    joinOpts: [],
    followed: [],
    left: [],
    sent: [],
    refuseJoin: null,
    async create(): Promise<LobbyEntry> {
      return { ticket: `created-${++n}-aaaaaaaaaaaa`, you: 'me' };
    },
    async join(code, opts): Promise<LobbyEntry> {
      net.joins.push(code);
      net.joinOpts.push(opts);
      if (net.refuseJoin !== null) throw net.refuseJoin;
      return { ticket: `joined-${++n}-aaaaaaaaaaaa`, you: 'me' };
    },
    follow(ticket, signal, onState) {
      net.followed.push(ticket);
      return new Promise((resolve, reject) => {
        streams.set(ticket, { onState, resolve, reject });
        signal.addEventListener('abort', () => reject(new LobbyEnded('over')));
      });
    },
    async control(path, _ticket, body) {
      net.sent.push({ path, body });
      return true;
    },
    leave(ticket) {
      net.left.push(ticket);
    },
    push(ticket, s) {
      streams.get(ticket)?.onState(s);
    },
    end(ticket, e) {
      streams.get(ticket)?.reject(e);
    },
    seatOn(ticket) {
      streams.get(ticket)?.resolve({ seat, build: 'b1', pv: 7 });
    },
  };
  return net;
}

function fakeFlow(): LobbyPageFlow & { calls: string[] } {
  const calls: string[] = [];
  let loading = false;
  return {
    calls,
    setInLobby: (on) => calls.push(`inLobby:${on}`),
    setLobbyForming: (on) => calls.push(`forming:${on}`),
    leaveQueue: () => calls.push('leaveQueue'),
    seat: (o) => {
      loading = true;
      calls.push(`seat:${o.seat.roomId}:${o.build}:${o.pv}`);
    },
    abortSeat: () => {
      calls.push('abortSeat');
      const was = loading;
      loading = false;
      return was;
    },
    navigate: (path, replace) => calls.push(`navigate:${path}:${replace}`),
    back: () => calls.push('back'),
  };
}

const state = (over: Partial<LobbyStateLike> = {}): LobbyStateLike => ({
  code: 'KRAKEN',
  you: 'me',
  hostId: 'me',
  seedText: '',
  botFill: false,
  countdownEndT: 0,
  forced: false,
  phase: 'open',
  players: [{ id: 'me', name: 'SASHA', ready: false, slot: 0 }],
  ...over,
});

const byId = (id: string): HTMLElement => {
  const e = document.getElementById(id);
  if (e === null) throw new Error(`no #${id}`);
  return e;
};

let stops: (() => void)[] = [];

beforeEach(() => {
  sessionStorage.clear();
  forgetSession();
  history.replaceState(null, '', '/lobby/KRAKEN');
});

afterEach(() => {
  for (const s of stops) s();
  stops = [];
});

describe("the lobby page's seed debounce mirrors the game's", () => {
  it('holds the site copy equal to client/src/config.ts (config.ts pulls CONFIG into any bundle)', () => {
    expect(SEED_DEBOUNCE_MS).toBe(LOBBY_SEED_DEBOUNCE_MS);
  });
});

describe('the lobby address', () => {
  it('reads a six-letter code in any case, and nothing else', () => {
    expect(codeFromPath('/lobby/KRAKEN')).toBe('KRAKEN');
    expect(codeFromPath('/lobby/kraken/')).toBe('KRAKEN');
    expect(codeFromPath('/lobby/KRAK')).toBe('');
    expect(codeFromPath('/lobby/KRAK3N')).toBe('');
    expect(codeFromPath('/lobby/')).toBe('');
    expect(codeFromPath('/lobby/KRAKEN/x')).toBe('');
  });

  it('builds the invite link from the page origin', () => {
    expect(inviteLink('KRAKEN', 'https://example.test')).toBe('https://example.test/lobby/KRAKEN');
  });
});

describe('the lobby page', () => {
  it('serves every box (sixteen berths, the host-only boxes) with no state painted', () => {
    const main = lobbyDocument();
    expect(main.dataset.page).toBe('lobby');
    expect(main.querySelectorAll('.lobby-berth')).toHaveLength(LOBBY_RULES.berths);
    for (const id of ['lobby-code', 'lobby-copy-link', 'lobby-host-line', 'lobby-seed-box', 'lobby-bot-fill-slot', 'lobby-start-cell',
      'lobby-ready', 'lobby-leave', 'lobby-start-hint', 'lobby-count', 'lobby-countdown', 'lobby-berths']) {
      expect(main.querySelector(`#${id}`), id).not.toBeNull();
    }
    expect(served?.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex');
    expect(served?.head.querySelector('link[rel="canonical"]')).toBeNull();
    expect(main.querySelector('h1')).not.toBeNull();
  });

  it('opening an invite cold leaves any queue, disables the slot, joins at once and paints the state', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    const flow = fakeFlow();
    stops.push(startLobbyPage(main, flow, net));
    expect(flow.calls.slice(0, 2)).toEqual(['leaveQueue', 'inLobby:true']);
    await flush();
    expect(net.joins).toEqual(['KRAKEN']);
    expect(loadLobby()?.code).toBe('KRAKEN');
    net.push(net.followed[0], state());
    expect(byId('lobby-code').textContent).toBe('KRAKEN');
    expect(main.querySelector('.lobby-berth[data-slot="0"]')?.getAttribute('data-state')).toBe('waiting');
    expect(main.querySelector('.lobby-berth[data-slot="1"]')?.getAttribute('data-state')).toBe('empty');
  });

  it('the picker’s Confirm while the lobby is open re-joins the same berth with its ticket; forming tells the flow', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    const flow = fakeFlow();
    saveLobby({ code: 'KRAKEN', ticket: 'stored-ticket-aaaaaaaa' });
    stops.push(startLobbyPage(main, flow, net));
    await flush();
    net.push('stored-ticket-aaaaaaaa', state());
    expect(flow.calls).toContain('forming:false');
    document.dispatchEvent(new Event(SETUP_SAVED));
    await flush();
    expect(net.joins).toEqual(['KRAKEN']);
    expect(net.joinOpts[0].ticket).toBe('stored-ticket-aaaaaaaa');
    expect(net.followed).toEqual(['stored-ticket-aaaaaaaa']); // the same berth: no new stream
    net.push('stored-ticket-aaaaaaaa', state({ phase: 'started' }));
    expect(flow.calls.at(-1)).toBe('forming:true');
  });

  it('each member’s berth shows their ship (and a new one when it changes); an empty berth none; "(Host)" beside the host’s name', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    saveLobby({ code: 'KRAKEN', ticket: 'stored-ticket-aaaaaaaa' });
    stops.push(startLobbyPage(main, fakeFlow(), net));
    await flush();
    const [first, second] = SHIP_CLASS_IDS;
    const players = (cls: string) => [
      { id: 'me', name: 'SASHA', ready: false, slot: 0, cls: first },
      { id: 'b', name: 'BO', ready: false, slot: 1, cls },
    ];
    net.push('stored-ticket-aaaaaaaa', state({ players: players(first) }));
    const shipOf = (slot: number) => main.querySelector(`.lobby-berth[data-slot="${slot}"] .berth-ship`) as HTMLElement;
    await vi.waitFor(() => expect(shipOf(1).querySelector('svg')?.getAttribute('data-hull')).toBe(first));
    net.push('stored-ticket-aaaaaaaa', state({ players: players(second) }));
    expect(shipOf(1).querySelector('svg')?.getAttribute('data-hull')).toBe(second);
    expect(shipOf(2).querySelector('svg')).toBeNull();
    const sizes = new Set([0, 1, 2].map((i) => `${shipOf(i).style.width}x${shipOf(i).style.height}`));
    expect(sizes.size).toBe(1); // one box in every berth, filled or not
    const host = main.querySelector('.lobby-berth[data-slot="0"] .berth-host') as HTMLElement;
    expect(host.previousElementSibling?.classList.contains('berth-name')).toBe(true);
    expect(host.textContent).not.toBe('');
    expect((main.querySelector('.lobby-berth[data-slot="1"] .berth-host') as HTMLElement).textContent).toBe('');
  });

  it('a reload re-attaches the stored ticket for this code (same berth), no join', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    saveLobby({ code: 'KRAKEN', ticket: 'stored-ticket-aaaaaaaa' });
    stops.push(startLobbyPage(main, fakeFlow(), net));
    await flush();
    expect(net.followed).toEqual(['stored-ticket-aaaaaaaa']);
    expect(net.joins).toEqual([]);
  });

  it("a duplicated tab's copy of a berth another tab holds is dropped, never left nor followed; this tab joins afresh", async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    const asked: string[][] = [];
    net.claims = { hold: vi.fn(), release: vi.fn(), heldElsewhere: async (t) => (asked.push([...t]), true) };
    saveLobby({ code: 'KRAKEN', ticket: 'stored-ticket-aaaaaaaa' });
    stops.push(startLobbyPage(main, fakeFlow(), net, async () => false));
    await flush();
    expect(asked).toEqual([['stored-ticket-aaaaaaaa']]);
    expect(net.followed).not.toContain('stored-ticket-aaaaaaaa');
    expect(net.left).not.toContain('stored-ticket-aaaaaaaa');
    expect(net.joins).toEqual(['KRAKEN']);
  });

  it('a stored berth no other tab claims re-attaches after the ask, and the session holds it', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    const hold = vi.fn();
    net.claims = { hold, release: vi.fn(), heldElsewhere: async () => false };
    saveLobby({ code: 'KRAKEN', ticket: 'stored-ticket-aaaaaaaa' });
    stops.push(startLobbyPage(main, fakeFlow(), net));
    await flush();
    expect(net.followed).toEqual(['stored-ticket-aaaaaaaa']);
    expect(hold).toHaveBeenCalledWith('stored-ticket-aaaaaaaa');
    expect(net.joins).toEqual([]);
  });

  it('a stored ticket the Meta API no longer knows joins afresh, once', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    saveLobby({ code: 'KRAKEN', ticket: 'stored-ticket-aaaaaaaa' });
    stops.push(startLobbyPage(main, fakeFlow(), net));
    await flush();
    net.end('stored-ticket-aaaaaaaa', new LobbyEnded('over'));
    await flush();
    expect(net.joins).toEqual(['KRAKEN']);
  });

  it('a berth whose transport was lost is left before it is forgotten, then joined afresh', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    saveLobby({ code: 'KRAKEN', ticket: 'stored-ticket-aaaaaaaa' });
    const storedWhenLeft: unknown[] = [];
    const leave = net.leave.bind(net);
    net.leave = (t) => {
      storedWhenLeft.push(loadLobby());
      leave(t);
    };
    stops.push(startLobbyPage(main, fakeFlow(), net));
    await flush();
    net.end('stored-ticket-aaaaaaaa', new LobbyEnded('lost'));
    await flush();
    expect(net.left).toEqual(['stored-ticket-aaaaaaaa']);
    expect(storedWhenLeft[0]).not.toBeNull();
    expect(net.joins).toEqual(['KRAKEN']);
  });

  it('a seat forgets where the lobby was reached from', async () => {
    markLobbyFrom('KRAKEN');
    const main = lobbyDocument();
    const net = fakeNet();
    stops.push(startLobbyPage(main, fakeFlow(), net));
    await flush();
    net.seatOn(net.followed[0]);
    await flush();
    expect(cameFromSite('KRAKEN')).toBe(false);
  });

  it('leaving the page inside the site forgets where the lobby was reached from', async () => {
    markLobbyFrom('KRAKEN');
    const main = lobbyDocument();
    const stop = startLobbyPage(main, fakeFlow(), fakeNet());
    await flush();
    stop();
    expect(cameFromSite('KRAKEN')).toBe(false);
  });

  it("a start that could not form the match keeps the page, with the words on the start hint's reserved line (38 a)", async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    const flow = fakeFlow();
    stops.push(startLobbyPage(main, flow, net));
    await flush();
    net.push(net.followed[0], state({ botFill: true }));
    const hintParent = byId('lobby-start-hint').parentElement;
    net.end(net.followed[0], new LobbyEnded('failed', 'formed words'));
    await flush();
    expect(byId('lobby-start-hint').textContent).toBe('formed words');
    expect(byId('lobby-start-hint').parentElement).toBe(hintParent);
    expect(byId('lobby-start').getAttribute('aria-disabled')).toBe('true');
    expect(byId('lobby-ready').getAttribute('aria-disabled')).toBe('true');
    expect(flow.calls.filter((c) => c.startsWith('navigate'))).toEqual([]);
    byId('lobby-leave').click();
    expect(flow.calls).toContain('navigate:/:true');
  });

  it("attaches to the dialog's live session for this code (no second join)", async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    const s = openSession({ ticket: 'dialog-ticket-aaaaaaaa', you: 'me' }, 'KRAKEN', net);
    stops.push(startLobbyPage(main, fakeFlow(), net));
    await flush();
    expect(net.joins).toEqual([]);
    expect(s.live).toBe(true);
  });

  it('host-only boxes keep their place for everyone: a guest sees values in the same boxes and an empty Start box', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    stops.push(startLobbyPage(main, fakeFlow(), net));
    await flush();
    net.push(net.followed[0], state());
    expect(byId('lobby-start-cell').children).toHaveLength(1);
    expect(byId('lobby-seed-box').querySelector('input')).not.toBeNull();
    expect(byId('lobby-bot-fill-slot').querySelector('button[role="switch"]')).not.toBeNull();
    const hostShape = ['lobby-seed-box', 'lobby-bot-fill-slot', 'lobby-start-cell'].map((id) => byId(id).parentElement);
    net.push(net.followed[0], state({ hostId: 'someone-else', players: [{ id: 'someone-else', name: 'H', ready: true, slot: 0 }, { id: 'me', name: 'SASHA', ready: false, slot: 1 }] }));
    expect(byId('lobby-start-cell').children).toHaveLength(0);
    expect(byId('lobby-seed-box').querySelector('input')).toBeNull();
    expect(byId('lobby-seed-box').children).toHaveLength(1);
    expect(byId('lobby-bot-fill-slot').querySelector('[role="switch"][aria-readonly="true"]')).not.toBeNull();
    expect(['lobby-seed-box', 'lobby-bot-fill-slot', 'lobby-start-cell'].map((id) => byId(id).parentElement)).toEqual(hostShape);
  });

  it('Start now is dim while not allowed, with the hint on its reserved line', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    stops.push(startLobbyPage(main, fakeFlow(), net));
    await flush();
    net.push(net.followed[0], state());
    expect(byId('lobby-start').getAttribute('aria-disabled')).toBe('true');
    expect(byId('lobby-start-hint').textContent).not.toBe('');
    net.push(net.followed[0], state({ botFill: true }));
    expect(byId('lobby-start').hasAttribute('aria-disabled')).toBe(false);
    expect(byId('lobby-start-hint').textContent).toBe('');
  });

  it('Ready sends the flipped mark; a seat loads the game', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    const flow = fakeFlow();
    stops.push(startLobbyPage(main, flow, net));
    await flush();
    net.push(net.followed[0], state());
    byId('lobby-ready').click();
    await flush();
    expect(net.sent).toEqual([{ path: '/lobby/ready', body: { ready: true } }]);
    net.seatOn(net.followed[0]);
    await flush();
    expect(flow.calls).toContain('seat:R1:b1:7');
  });

  it('a dead, full or started invite goes to the front page with the answer handed over (38 b)', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    net.refuseJoin = new MetaError('LOBBY FULL');
    const flow = fakeFlow();
    stops.push(startLobbyPage(main, flow, net));
    await flush();
    expect(flow.calls).toContain('navigate:/:true');
    expect(takeInviteFailure()).toEqual({ code: 'KRAKEN', error: 'LOBBY FULL' });
    expect(loadLobby()).toBeNull();
  });

  it('an invite while another tab is at sea sends no join and hands the answer to the front page', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    const flow = fakeFlow();
    stops.push(startLobbyPage(main, flow, net, async () => true));
    await flush();
    expect(net.joins).toEqual([]);
    expect(flow.calls).toContain('navigate:/:true');
    expect(takeInviteFailure()).toEqual({ code: 'KRAKEN', error: PLAY_DIALOG.atSea });
  });

  it('a malformed lobby address is a dead invite at once', () => {
    history.replaceState(null, '', '/lobby/NOPE');
    const main = lobbyDocument();
    const flow = fakeFlow();
    stops.push(startLobbyPage(main, flow, fakeNet()));
    expect(flow.calls).toEqual(['navigate:/:true']);
  });

  it('Leave goes back to the page before after the dialog, else to the front page (row 27)', async () => {
    for (const fromSite of [true, false]) {
      sessionStorage.clear();
      forgetSession();
      if (fromSite) markLobbyFrom('KRAKEN');
      const main = lobbyDocument();
      const net = fakeNet();
      const flow = fakeFlow();
      stops.push(startLobbyPage(main, flow, net));
      await flush();
      byId('lobby-leave').click();
      expect(net.left).toHaveLength(1);
      expect(loadLobby()).toBeNull();
      expect(flow.calls).toContain(fromSite ? 'back' : 'navigate:/:true');
    }
  });

  it('Leave while the started lobby loads its game: the load stopped, the berth left, the front page — never back to the lobby', async () => {
    markLobbyFrom('KRAKEN'); // reached from the site: an ordinary Leave would go back
    const main = lobbyDocument();
    const net = fakeNet();
    const flow = fakeFlow();
    stops.push(startLobbyPage(main, flow, net));
    await flush();
    const ticket = net.followed[0];
    net.seatOn(ticket);
    await flush();
    byId('lobby-leave').click();
    const after = flow.calls.slice(flow.calls.indexOf('seat:R1:b1:7') + 1);
    expect(after).toEqual(['abortSeat', 'navigate:/:true']);
    expect(net.left).toEqual([ticket]);
    expect(loadLobby()).toBeNull();
  });

  it('leaving the page inside the site while the started lobby loads its game stops the load', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    const flow = fakeFlow();
    const stop = startLobbyPage(main, flow, net);
    await flush();
    net.seatOn(net.followed[0]);
    await flush();
    stop();
    expect(flow.calls).toContain('abortSeat');
    expect(net.left).toEqual([net.followed[0]]);
  });

  it('leaving the page inside the site leaves the lobby and frees the slot', async () => {
    const main = lobbyDocument();
    const net = fakeNet();
    const flow = fakeFlow();
    const stop = startLobbyPage(main, flow, net);
    await flush();
    stop();
    expect(net.left).toHaveLength(1);
    expect(flow.calls).toContain('inLobby:false');
  });
});
