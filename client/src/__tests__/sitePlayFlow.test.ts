// THE SITE'S PLAY FLOW (Story 13.5; R5, R6, R11; rows 5, 15): what the play
// flow keeps across pages and reloads, the queue client's ticket list, the
// play slot's faces, and the flow's boot (re-attach, the collapse hand-back).
// Structure and storage round-trips only: no copy, size or ruled number.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LinkSeat } from '@salvo/shared';
import { PLAY_STORAGE, type QueuePick } from '../play/mountContract.js';
import { crawlableDocument } from '../seo/crawlable.js';
import { sitePages } from '../seo/site.js';
import { QueueClient, type QueueNet } from '../site/play/queueClient.js';
import { paintSlot, queueFace, slotEls, waitMmSs } from '../site/play/slot.js';
import { startPlayFlow } from '../site/play/flow.js';
import { resetLoader } from '../site/play/loader.js';
import { openDialog } from '../site/play/dialog.js';
import {
  FIRST_PICK,
  LAST_PICK_KEY,
  cameFromSite,
  clearLobbyFrom,
  loadLastPick,
  loadLobby,
  loadQueue,
  markLobbyFrom,
  picksFor,
  saveInviteFailure,
  saveLastPick,
  saveLobby,
  saveQueue,
  takeInviteFailure,
  takeRequeue,
} from '../site/play/storage.js';
import { QueueEnded, type SeatWithBuild } from '../net/queue.js';
import { MetaError } from '../net/meta.js';
import { analytics } from '../analytics/index.js';
import { PLAY_DIALOG, QUEUE_WORDS } from '../site/copy.js';
import { DEFAULT_BOT_DIFFICULTY, QUEUE_STATE, type QueueStateEvent } from '@salvo/shared/metaApi';

const CASUAL: QueuePick = { kind: 'casual', size: 'solo' };
const VSAI: QueuePick = { kind: 'vsai', size: 'solo' };

const seat = (roomId: string): LinkSeat => ({ name: 'arena', sessionId: 's', roomId, processId: 'p', publicAddress: 'game.example:2567' });

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** A stand-in queue network: each ticket's stream waits until the test ends it. */
interface FakeNet extends QueueNet {
  joined: string[];
  left: string[];
  /** The kind each join sent, in order. */
  kinds: string[];
  /** The bots' tier each join sent (undefined: none), in order. */
  difficulties: (string | undefined)[];
  seatOn(ticket: string, roomId: string): void;
  /** Push a `state` event down a ticket's stream. */
  stateOn(ticket: string, ev: QueueStateEvent): void;
  endOn(ticket: string, err?: unknown): void;
  refuseNext(err: unknown): void;
  /** Hold every join until `release()` (a slow join). */
  holdJoins(): void;
  release(): void;
}

function fakeNet(): FakeNet {
  let n = 0;
  let refusal: unknown = null;
  let held: (() => void)[] | null = null;
  const streams = new Map<string, { resolve: (s: SeatWithBuild) => void; reject: (e: unknown) => void; onState: (s: QueueStateEvent) => void }>();
  const net: FakeNet = {
    joined: [],
    left: [],
    kinds: [],
    difficulties: [],
    async join(kind, _opts, difficulty) {
      net.kinds.push(kind);
      net.difficulties.push(difficulty);
      if (held !== null) await new Promise<void>((r) => held?.push(r));
      if (refusal !== null) {
        const err = refusal;
        refusal = null;
        throw err;
      }
      const t = `ticket-${++n}-aaaaaaaaaaaaaaaa`;
      net.joined.push(t);
      return t;
    },
    follow(ticket, signal, onState) {
      return new Promise((resolve, reject) => {
        streams.set(ticket, { resolve, reject, onState });
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    },
    leave(ticket) {
      net.left.push(ticket);
    },
    seatOn(ticket, roomId) {
      streams.get(ticket)?.resolve({ seat: seat(roomId), build: 'abc', pv: 7 });
    },
    stateOn(ticket, ev) {
      streams.get(ticket)?.onState(ev);
    },
    endOn(ticket, err = new Error('gone')) {
      streams.get(ticket)?.reject(err);
    },
    refuseNext(err) {
      refusal = err;
    },
    holdJoins() {
      held = [];
    },
    release() {
      const waiting = held ?? [];
      held = null;
      for (const r of waiting) r();
    },
  };
  return net;
}

function frontDocument(): void {
  const page = sitePages().find((p) => p.key === 'front');
  if (page === undefined) throw new Error('front');
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  const html = crawlableDocument(readFileSync(abs, 'utf8'), abs, { version: '9.9.9', community: [] });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceWith(document.importNode(doc.body, true));
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  openDialog()?.close();
  vi.useRealTimers();
});

describe('what the play flow keeps', () => {
  it('a queue round-trips through sessionStorage, and a malformed one is nothing', () => {
    const q = { tickets: ['t-1', 't-2'], picks: [CASUAL, CASUAL], startedAt: 1234 };
    saveQueue(q);
    expect(loadQueue()).toEqual(q);
    sessionStorage.setItem(PLAY_STORAGE.queue, JSON.stringify({ tickets: [], picks: [CASUAL], startedAt: 1 }));
    expect(loadQueue()).toBeNull();
    sessionStorage.setItem(PLAY_STORAGE.queue, JSON.stringify({ tickets: ['t'], picks: [{ kind: 'ranked', size: 'solo' }], startedAt: 1 }));
    expect(loadQueue()).toBeNull();
    sessionStorage.setItem(PLAY_STORAGE.queue, '{not json');
    expect(loadQueue()).toBeNull();
  });

  it('a stored queue whose tickets and picks differ in number, or whose tickets repeat, is nothing', () => {
    sessionStorage.setItem(PLAY_STORAGE.queue, JSON.stringify({ tickets: ['t-1', 't-2'], picks: [CASUAL], startedAt: 1 }));
    expect(loadQueue()).toBeNull();
    sessionStorage.setItem(PLAY_STORAGE.queue, JSON.stringify({ tickets: ['t-1'], picks: [CASUAL, CASUAL], startedAt: 1 }));
    expect(loadQueue()).toBeNull();
    sessionStorage.setItem(PLAY_STORAGE.queue, JSON.stringify({ tickets: ['t-1', 't-1'], picks: [CASUAL, CASUAL], startedAt: 1 }));
    expect(loadQueue()).toBeNull();
  });

  it('a lobby berth round-trips, and so does where it was reached from', () => {
    saveLobby({ code: 'KRAKEN', ticket: 'tk' });
    expect(loadLobby()).toEqual({ code: 'KRAKEN', ticket: 'tk' });
    expect(cameFromSite('KRAKEN')).toBe(false);
    markLobbyFrom('KRAKEN');
    expect(cameFromSite('KRAKEN')).toBe(true);
    expect(cameFromSite('OTHERS')).toBe(false);
    clearLobbyFrom();
    expect(cameFromSite('KRAKEN')).toBe(false);
  });

  it("the game's collapse requeue is taken once (R11)", () => {
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([VSAI]));
    expect(takeRequeue()).toEqual([VSAI]);
    expect(sessionStorage.getItem(PLAY_STORAGE.requeue)).toBeNull();
    expect(takeRequeue()).toBeNull();
  });

  it("a dead invite's answer is handed over once (38 b)", () => {
    saveInviteFailure({ code: 'KRAKEN', error: 'x' });
    expect(takeInviteFailure()).toEqual({ code: 'KRAKEN', error: 'x' });
    expect(takeInviteFailure()).toBeNull();
  });

  it('the last pick round-trips; the first time (or a pick that no longer exists) is Casual · Solo', () => {
    expect(loadLastPick()).toEqual(FIRST_PICK);
    saveLastPick({ kind: 'vsai', sizes: ['solo'], difficulty: 'hard' });
    expect(loadLastPick()).toEqual({ kind: 'vsai', sizes: ['solo'], difficulty: 'hard' });
    localStorage.setItem(LAST_PICK_KEY, JSON.stringify({ kind: 'ranked', sizes: ['solo'] }));
    expect(loadLastPick()).toEqual(FIRST_PICK);
    localStorage.setItem(LAST_PICK_KEY, JSON.stringify({ kind: 'casual', sizes: ['trio'] }));
    expect(loadLastPick().sizes.length).toBe(1);
  });

  it('a pick stored before tiers (or with an unknown tier) loads with Normal; garbage still fails closed', () => {
    localStorage.setItem(LAST_PICK_KEY, JSON.stringify({ kind: 'vsai', sizes: ['solo'] }));
    expect(loadLastPick()).toEqual({ kind: 'vsai', sizes: ['solo'], difficulty: DEFAULT_BOT_DIFFICULTY });
    localStorage.setItem(LAST_PICK_KEY, JSON.stringify({ kind: 'vsai', sizes: ['solo'], difficulty: 'insane' }));
    expect(loadLastPick().difficulty).toBe(DEFAULT_BOT_DIFFICULTY);
    localStorage.setItem(LAST_PICK_KEY, '{not json');
    expect(loadLastPick()).toEqual(FIRST_PICK);
  });

  it('a Vs AI pick joins with its tier, a Casual one with none', () => {
    expect(picksFor({ kind: 'vsai', sizes: ['solo'], difficulty: 'easy' })).toEqual([{ ...VSAI, difficulty: 'easy' }]);
    expect(picksFor({ kind: 'casual', sizes: ['solo'], difficulty: 'easy' })).toEqual([CASUAL]);
  });

  it("a stored queue or hand-back keeps a Vs AI pick's tier; one without it is still a pick; a bad or stray tier is dropped, never the pick", () => {
    const hard: QueuePick = { ...VSAI, difficulty: 'hard' };
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([hard]));
    expect(takeRequeue()).toEqual([hard]);
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([VSAI]));
    expect(takeRequeue()).toEqual([VSAI]);
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([{ ...VSAI, difficulty: 'insane' }]));
    expect(takeRequeue()).toEqual([VSAI]);
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([{ ...CASUAL, difficulty: 'hard' }]));
    expect(takeRequeue()).toEqual([CASUAL]);
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([{ ...VSAI, difficulty: null }]));
    expect(takeRequeue()).toEqual([VSAI]);
    saveQueue({ tickets: ['t-1'], picks: [hard], startedAt: 1 });
    expect(loadQueue()?.picks).toEqual([hard]);
  });
});

describe('the queue client', () => {
  const hooks = () => ({ onQueued: vi.fn(), onIdle: vi.fn(), onSeat: vi.fn() });

  it('joins each pick by its kind: Casual and Vs AI through the one join', async () => {
    const net = fakeNet();
    await new QueueClient(hooks(), net).start([CASUAL, VSAI], {});
    expect(net.kinds).toEqual(['casual', 'vsai']);
  });

  it('joins one queue per pick and keeps the tickets, picks and start (R5/R6)', async () => {
    const net = fakeNet();
    const h = hooks();
    const q = new QueueClient(h, net, () => 5000);
    await q.start([CASUAL, CASUAL], {});
    expect(net.joined).toHaveLength(2);
    expect(loadQueue()).toEqual({ tickets: net.joined, picks: [CASUAL, CASUAL], startedAt: 5000 });
    expect(h.onQueued).toHaveBeenCalledTimes(1);
  });

  it('a refusal leaves any ticket already taken, queues nothing, and throws', async () => {
    const net = fakeNet();
    const q = new QueueClient(hooks(), net);
    const err = new MetaError('refused');
    const realJoin = net.join.bind(net);
    let calls = 0;
    net.join = async (kind, opts) => {
      if (++calls === 2) throw err;
      return realJoin(kind, opts);
    };
    await expect(q.start([CASUAL, CASUAL], {})).rejects.toBe(err);
    expect(net.left).toEqual(net.joined);
    expect(q.queued).toBe(false);
    expect(loadQueue()).toBeNull();
  });

  it('X leaves every ticket at once and forgets the queue', async () => {
    const net = fakeNet();
    const h = hooks();
    const q = new QueueClient(h, net);
    await q.start([CASUAL, CASUAL], {});
    q.leaveAll();
    expect(net.left.sort()).toEqual([...net.joined].sort());
    await flush(); // the answers come back (R1): every ticket left
    expect(loadQueue()).toBeNull();
    expect(h.onIdle).toHaveBeenCalledTimes(1);
  });

  it('the first seat wins: every other ticket is left', async () => {
    const net = fakeNet();
    const h = hooks();
    const q = new QueueClient(h, net);
    await q.start([CASUAL, CASUAL], {});
    net.seatOn(net.joined[1], 'room-1');
    await flush();
    expect(h.onSeat).toHaveBeenCalledTimes(1);
    expect(h.onSeat.mock.calls[0][0].seat.roomId).toBe('room-1');
    expect(net.left).toEqual([net.joined[0]]);
    expect(loadQueue()).toBeNull();
  });

  it('a stored queue re-attaches its own tickets (a reload or a real navigation)', () => {
    const net = fakeNet();
    saveQueue({ tickets: ['t-9'], picks: [VSAI], startedAt: 42 });
    const followed = vi.spyOn(net, 'follow');
    const q = new QueueClient(hooks(), net);
    expect(q.reattach()).toBe(true);
    expect(followed.mock.calls[0][0]).toBe('t-9');
    expect(q.current?.startedAt).toBe(42);
    expect(new QueueClient(hooks(), fakeNet()).reattach()).toBe(true);
    sessionStorage.clear();
    expect(new QueueClient(hooks(), fakeNet()).reattach()).toBe(false);
  });

  it('a stream that ends without a seat ends the queue when it was the last ticket', async () => {
    const net = fakeNet();
    const h = hooks();
    const q = new QueueClient(h, net);
    await q.start([CASUAL], {});
    net.endOn(net.joined[0]);
    await flush();
    expect(q.queued).toBe(false);
    expect(h.onIdle).toHaveBeenCalledTimes(1);
    expect(loadQueue()).toBeNull();
  });
});

describe('the queue client, when a join or a stream goes wrong', () => {
  const hooks = () => ({ onQueued: vi.fn(), onIdle: vi.fn(), onSeat: vi.fn() });

  it('a second start while a join is in flight is refused: one join, one ticket', async () => {
    const net = fakeNet();
    net.holdJoins();
    const q = new QueueClient(hooks(), net);
    const first = q.start([CASUAL], {});
    const second = q.start([CASUAL], {});
    expect(q.starting).toBe(true);
    net.release();
    await Promise.all([first, second]);
    expect(net.kinds).toHaveLength(1);
    expect(loadQueue()?.tickets).toEqual(net.joined);
    expect(net.left).toEqual([]);
  });

  it('X while the join is in flight cancels it: every ticket is left as soon as it is back, nothing is queued', async () => {
    const net = fakeNet();
    net.holdJoins();
    const h = { ...hooks(), onStarting: vi.fn() };
    const q = new QueueClient(h, net);
    const started = q.start([CASUAL, CASUAL], {});
    await flush();
    q.leaveAll();
    net.release();
    await flush();
    net.release(); // the second pick's join, if one was sent
    expect(await started).toBe(false);
    expect(net.joined.length).toBeGreaterThan(0);
    expect(net.left.sort()).toEqual([...net.joined].sort());
    expect(q.queued).toBe(false);
    expect(q.starting).toBe(false);
    expect(loadQueue()).toBeNull();
    expect(h.onQueued).not.toHaveBeenCalled();
    expect(h.onStarting).toHaveBeenLastCalledWith(false);
  });

  it('a stop (the page torn down) while the join is in flight leaves every ticket it returns', async () => {
    const net = fakeNet();
    net.holdJoins();
    const q = new QueueClient(hooks(), net);
    const started = q.start([CASUAL], {});
    await flush();
    q.stop();
    net.release();
    expect(await started).toBe(false);
    expect(net.left).toEqual(net.joined);
    expect(loadQueue()).toBeNull();
  });

  it('a stored ticket another tab holds (a duplicated tab) is dropped, never left and never followed', async () => {
    saveQueue({ tickets: ['t-9'], picks: [CASUAL], startedAt: 1 });
    const net = fakeNet();
    const asked: string[][] = [];
    net.claims = { hold: vi.fn(), release: vi.fn(), heldElsewhere: async (t) => (asked.push([...t]), true) };
    const followed = vi.spyOn(net, 'follow');
    const h = hooks();
    const q = new QueueClient(h, net);
    expect(q.reattach()).toBe(true);
    expect(q.starting).toBe(true); // PLAY dims while the others are asked
    await flush();
    expect(asked).toEqual([['t-9']]);
    expect(followed).not.toHaveBeenCalled();
    expect(net.left).toEqual([]);
    expect(loadQueue()).toBeNull();
    expect(q.queued).toBe(false);
    expect(q.starting).toBe(false);
  });

  it('a stored ticket no other tab claims re-attaches, and this tab then holds it', async () => {
    saveQueue({ tickets: ['t-9'], picks: [CASUAL], startedAt: 1 });
    const net = fakeNet();
    const hold = vi.fn();
    net.claims = { hold, release: vi.fn(), heldElsewhere: async () => false };
    const followed = vi.spyOn(net, 'follow');
    const q = new QueueClient(hooks(), net);
    q.reattach();
    await flush();
    expect(followed.mock.calls[0][0]).toBe('t-9');
    expect(hold).toHaveBeenCalledWith('t-9');
    expect(q.queued).toBe(true);
  });

  it('a ticket whose transport was lost is left before the queue is forgotten', async () => {
    const net = fakeNet();
    const q = new QueueClient(hooks(), net);
    await q.start([CASUAL], {});
    const storedWhenLeft: unknown[] = [];
    const leave = net.leave.bind(net);
    net.leave = (t) => {
      storedWhenLeft.push(loadQueue());
      leave(t);
    };
    net.endOn(net.joined[0], new QueueEnded('', true));
    await flush();
    expect(net.left).toEqual(net.joined);
    expect(storedWhenLeft[0]).not.toBeNull();
    expect(loadQueue()).toBeNull();
  });

  it('a match that could not be formed (a failed event) ends the queue as failed; a plain end does not', async () => {
    const net = fakeNet();
    const h = hooks();
    const q = new QueueClient(h, net);
    await q.start([CASUAL], {});
    net.endOn(net.joined[0], new QueueEnded('formed words', false, true));
    await flush();
    expect(h.onIdle).toHaveBeenCalledWith(true);
    await q.start([CASUAL], {});
    net.endOn(net.joined[1], new QueueEnded(''));
    await flush();
    expect(h.onIdle).toHaveBeenLastCalledWith(false);
  });
});

describe('the play slot', () => {
  beforeEach(frontDocument);

  it('shows one face per state in the same slot; the setup button is disabled while queued, starting or in a forming lobby, open in an open lobby', () => {
    const els = slotEls();
    if (els === null) throw new Error('no slot');
    const setup = document.getElementById('setup-button') as HTMLElement;
    paintSlot(els, 'queued', queueFace(QUEUE_STATE.searching));
    expect(els.slot.dataset.state).toBe('queued');
    expect(setup.getAttribute('aria-disabled')).toBe('true');
    paintSlot(els, 'lobby');
    expect(els.slot.dataset.queueState).toBeUndefined();
    expect(els.play.getAttribute('aria-disabled')).toBe('true');
    expect(setup.hasAttribute('aria-disabled')).toBe(false);
    paintSlot(els, 'lobby', null, true);
    expect(setup.getAttribute('aria-disabled')).toBe('true');
    paintSlot(els, 'starting', queueFace(QUEUE_STATE.connecting));
    expect(setup.getAttribute('aria-disabled')).toBe('true');
    paintSlot(els, 'idle');
    expect(els.play.hasAttribute('aria-disabled')).toBe(false);
    expect(setup.hasAttribute('aria-disabled')).toBe(false);
  });

  it('PLAY, the queued display and the X all live inside the one slot box', () => {
    const slot = document.getElementById('play-slot') as HTMLElement;
    for (const id of ['play-button', 'play-queued', 'play-word', 'play-timer', 'play-queues', 'play-leave']) {
      expect(slot.contains(document.getElementById(id)), id).toBe(true);
    }
    expect(document.getElementById('play-queued')?.getAttribute('role')).toBe('status');
    expect(document.getElementById('play-leave')?.getAttribute('aria-label')).toBeTruthy();
  });
});

describe('the play flow', () => {
  beforeEach(() => {
    frontDocument();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    history.replaceState(null, '', '/');
  });

  it('PLAY opens the dialog; Let\'s go queues, closes it, and shows the queued slot; X goes back to PLAY', async () => {
    const net = fakeNet();
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
    if (flow === null) throw new Error('no flow');
    expect(document.getElementById('queue-modal')).toBeNull(); // the dialog's chunk loads on PLAY
    (document.getElementById('play-button') as HTMLElement).click();
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    (document.getElementById('queue-modal-go') as HTMLElement).click();
    await vi.waitFor(() => expect(openDialog()).toBeNull());
    expect(document.getElementById('play-slot')?.dataset.state).toBe('queued');
    expect(net.kinds).toEqual(['casual']);
    (document.getElementById('play-leave') as HTMLElement).click();
    expect((document.getElementById('play-leave') as HTMLButtonElement).disabled).toBe(true); // the answer is out: no second X
    await vi.waitFor(() => expect(document.getElementById('play-slot')?.dataset.state).toBe('idle'));
    expect(net.left).toEqual(net.joined);
    flow.stop();
  });

  it("a refused Let's go keeps the dialog open with the words on its reserved line (38 a)", async () => {
    const net = fakeNet();
    net.refuseNext(new MetaError('refused words'));
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
    (document.getElementById('play-button') as HTMLElement).click();
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    (document.getElementById('queue-modal-go') as HTMLElement).click();
    await vi.waitFor(() => expect(document.getElementById('queue-modal-error')?.textContent).toBe('refused words'));
    expect(openDialog()).not.toBeNull();
    expect(document.getElementById('play-slot')?.dataset.state).toBe('idle');
    flow?.stop();
  });

  it('re-attaches a stored queue at boot; until its first state it reads joining, then its timer counts from the stored start', () => {
    vi.useFakeTimers();
    saveQueue({ tickets: ['t-1'], picks: [CASUAL], startedAt: Date.now() - 65_000 });
    const net = fakeNet();
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
    expect(document.getElementById('play-slot')?.dataset.state).toBe('queued');
    expect(document.getElementById('play-slot')?.dataset.queueState).toBe(QUEUE_STATE.joining);
    net.stateOn('t-1', { state: QUEUE_STATE.finalizing });
    expect(document.getElementById('play-timer')?.textContent).toBe(waitMmSs(65_000));
    flow?.stop();
  });

  it('a Vs AI hand-back rejoins with the same tier (requeue keeps the difficulty)', async () => {
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([{ ...VSAI, difficulty: 'easy' }]));
    const net = fakeNet();
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
    await vi.waitFor(() => expect(net.kinds).toEqual(['vsai']));
    expect(net.difficulties).toEqual(['easy']);
    expect(loadQueue()?.picks).toEqual([{ ...VSAI, difficulty: 'easy' }]);
    flow?.stop();
  });

  it('joins the queues the game handed back at once, and clears the hand-back (R11)', async () => {
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([VSAI]));
    const net = fakeNet();
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
    await vi.waitFor(() => expect(net.kinds).toEqual(['vsai']));
    expect(sessionStorage.getItem(PLAY_STORAGE.requeue)).toBeNull();
    expect(document.getElementById('play-slot')?.dataset.state).toBe('queued');
    flow?.stop();
  });

  // --- the wait goes on across a match that ended before it started (39 m) ---

  it("a queue's seat keeps when its wait began, and the hand-back's queue counts on from there", async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const began = Date.now() - 65_000;
    saveQueue({ tickets: ['t-1'], picks: [CASUAL], startedAt: began });
    const net = fakeNet();
    const never = new Promise<never>(() => undefined);
    const loader = { importMount: () => never, fail: vi.fn(), fetchImpl: (async () => new Response('{}', { status: 404 })) as typeof fetch };
    const first = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net, loader });
    net.stateOn('t-1', { state: QUEUE_STATE.searching, elapsedSeconds: 65, humanCount: 1, maxPlayers: 16 });
    net.seatOn('t-1', 'room-1');
    await flush();
    expect(loadQueue()).toBeNull(); // the seat ended that queue
    first?.stop();
    resetLoader();

    // The room ended before the game started; the game handed the picks back
    // 30 s later and the site boots on the remembered page.
    vi.setSystemTime(Date.now() + 30_000);
    frontDocument();
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([CASUAL]));
    const again = fakeNet();
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: again });
    await vi.waitFor(() => expect(document.getElementById('play-slot')?.dataset.state).toBe('queued'));
    again.stateOn(again.joined[0], { state: QUEUE_STATE.searching, elapsedSeconds: 0, humanCount: 1, maxPlayers: 16 });
    expect(document.getElementById('play-word')?.textContent).toBe(QUEUE_WORDS[QUEUE_STATE.searching]);
    expect(document.getElementById('play-timer')?.textContent).toBe(waitMmSs(95_000));
    // ...and a reload re-attaches with the same start.
    expect(loadQueue()?.startedAt).toBe(began);
    flow?.stop();
  });

  it("Let's go starts a new wait: an earlier seat's start is not carried into it", async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    saveQueue({ tickets: ['t-1'], picks: [CASUAL], startedAt: Date.now() - 65_000 });
    const net = fakeNet();
    const mounts: ((m: { mountGame?: undefined }) => void)[] = [];
    const loader = { importMount: () => new Promise<{ mountGame?: undefined }>((r) => mounts.push(r)), fail: vi.fn(), fetchImpl: (async () => new Response('{}', { status: 404 })) as typeof fetch };
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net, loader });
    net.stateOn('t-1', { state: QUEUE_STATE.searching, elapsedSeconds: 65, humanCount: 1, maxPlayers: 16 });
    net.seatOn('t-1', 'room-1');
    await vi.waitFor(() => expect(mounts).toHaveLength(1));
    (document.getElementById('play-leave') as HTMLElement).click(); // the X while CONNECTING: the seat is not used
    expect(document.getElementById('play-slot')?.dataset.state).toBe('idle');
    (document.getElementById('play-button') as HTMLElement).click();
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    (document.getElementById('queue-modal-go') as HTMLElement).click();
    await vi.waitFor(() => expect(document.getElementById('play-slot')?.dataset.state).toBe('queued'));
    net.stateOn(net.joined[0], { state: QUEUE_STATE.searching, elapsedSeconds: 0, humanCount: 1, maxPlayers: 16 });
    expect(document.getElementById('play-timer')?.textContent).toBe(waitMmSs(0));
    flow?.stop();
    resetLoader();
  });

  it('opens the dialog on Private lobby with the code and the answer after a dead invite (38 b)', async () => {
    saveInviteFailure({ code: 'KRAKEN', error: 'gone words' });
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: fakeNet() });
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    expect(document.getElementById('play-tab-lobby')?.getAttribute('aria-selected')).toBe('true');
    expect((document.getElementById('play-lobby-code') as HTMLInputElement).value).toBe('KRAKEN');
    expect(document.getElementById('play-lobby-error')?.textContent).toBe('gone words');
    flow?.stop();
  });

  it("Let's go reports the kind picked to the funnel once it joins", async () => {
    const pick = vi.spyOn(analytics, 'modePick');
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: fakeNet() });
    (document.getElementById('play-button') as HTMLElement).click();
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    (document.querySelector('#queue-modal-kind [data-kind="vsai"]') as HTMLElement).click();
    (document.getElementById('queue-modal-go') as HTMLElement).click();
    await vi.waitFor(() => expect(pick).toHaveBeenCalledTimes(1));
    expect(pick).toHaveBeenCalledWith('soloVsAi');
    pick.mockRestore();
    flow?.stop();
  });

  it("another tab at sea: Let's go, Create and Join show the answer on their own line and call nothing", async () => {
    const net = fakeNet();
    const lobbyNet = { create: vi.fn(), join: vi.fn(), follow: vi.fn(), control: vi.fn(), leave: vi.fn() };
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net, lobbyNet, atSea: async () => true });
    (document.getElementById('play-button') as HTMLElement).click();
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    const line = (id: string): string | null | undefined => document.getElementById(id)?.textContent;
    (document.getElementById('queue-modal-go') as HTMLElement).click();
    await vi.waitFor(() => expect(line('queue-modal-error')).toBe(PLAY_DIALOG.atSea));
    (document.getElementById('play-lobby-create') as HTMLElement).click();
    await vi.waitFor(() => expect(line('play-lobby-create-error')).toBe(PLAY_DIALOG.atSea));
    const code = document.getElementById('play-lobby-code') as HTMLInputElement;
    code.value = 'KRAKEN';
    code.dispatchEvent(new Event('input'));
    (document.getElementById('play-lobby-join') as HTMLElement).click();
    await vi.waitFor(() => expect(line('play-lobby-error')).toBe(PLAY_DIALOG.atSea));
    expect(net.kinds).toEqual([]);
    expect(lobbyNet.create).not.toHaveBeenCalled();
    expect(lobbyNet.join).not.toHaveBeenCalled();
    flow?.stop();
  });

  it('PLAY is disabled in its own box while a requeue join is in flight, so no second join starts', async () => {
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([CASUAL]));
    const net = fakeNet();
    net.holdJoins();
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
    await vi.waitFor(() => expect(net.kinds).toHaveLength(1));
    const play = document.getElementById('play-button') as HTMLElement;
    expect(play.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById('play-slot')?.dataset.state).not.toBe('queued');
    play.click();
    await flush();
    expect(openDialog()).toBeNull();
    net.release();
    await vi.waitFor(() => expect(document.getElementById('play-slot')?.dataset.state).toBe('queued'));
    expect(net.kinds).toHaveLength(1);
    flow?.stop();
  });

  it('a queue whose match could not be formed opens the dialog on Matchmaking with the words under Let\'s go (38 a)', async () => {
    const net = fakeNet();
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
    (document.getElementById('play-button') as HTMLElement).click();
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    (document.getElementById('queue-modal-go') as HTMLElement).click();
    await vi.waitFor(() => expect(openDialog()).toBeNull());
    net.endOn(net.joined[0], new QueueEnded('formed words', false, true));
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    expect(document.getElementById('play-tab-matchmaking')?.getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('queue-modal-error')?.textContent).toBe(QUEUE_WORDS.QUEUE_ERROR);
    expect(document.getElementById('play-slot')?.dataset.state).toBe('idle');
    flow?.stop();
  });

  it("the game's could-not-play words open the dialog on Matchmaking at boot, once", async () => {
    sessionStorage.setItem(PLAY_STORAGE.playFailed, 'load words');
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: fakeNet() });
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    expect(document.getElementById('play-tab-matchmaking')?.getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('queue-modal-error')?.textContent).toBe('load words');
    expect(sessionStorage.getItem(PLAY_STORAGE.playFailed)).toBeNull();
    flow?.stop();
  });

  it('a seat hands its build and pv to the loader; while the game loads the slot is starting (its X showing) and PLAY and the doors refuse', async () => {
    const net = fakeNet();
    let imported = '';
    const never = new Promise<never>(() => undefined);
    const flow = startPlayFlow({
      navigate: vi.fn(),
      teardown: vi.fn(),
      queueNet: net,
      loader: { importMount: (url) => ((imported = url), never), fail: vi.fn(), fetchImpl: (async () => new Response('{}', { status: 404 })) as typeof fetch },
    });
    (document.getElementById('play-button') as HTMLElement).click();
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    (document.getElementById('queue-modal-go') as HTMLElement).click();
    await vi.waitFor(() => expect(document.getElementById('play-slot')?.dataset.state).toBe('queued'));
    net.seatOn(net.joined[0], 'room-1');
    await vi.waitFor(() => expect(imported).not.toBe(''));
    expect(document.getElementById('play-slot')?.dataset.state).toBe('starting');
    expect(document.getElementById('play-slot')?.dataset.queueState).toBe(QUEUE_STATE.connecting);
    expect(document.getElementById('play-word')?.textContent).toBe(QUEUE_WORDS[QUEUE_STATE.connecting]);
    expect((document.getElementById('play-leave') as HTMLButtonElement).disabled).toBe(false);
    expect(document.getElementById('play-button')?.getAttribute('aria-disabled')).toBe('true');
    (document.getElementById('play-button') as HTMLElement).click();
    await flush();
    expect(openDialog()).toBeNull();
    await flow?.open(); // even an open dialog's doors refuse
    (document.getElementById('queue-modal-go') as HTMLElement).click();
    await flush();
    expect(net.kinds).toHaveLength(1);
    flow?.stop();
  });

  it('the X while the game loads (CONNECTING, 39 j) aborts the load: idle, the seat never mounted — and the next seat still loads', async () => {
    resetLoader();
    const net = fakeNet();
    const mounts: Array<(m: { mountGame: () => Promise<void> }) => void> = [];
    const mountGame = vi.fn(async () => undefined);
    const teardown = vi.fn();
    const fail = vi.fn();
    const flow = startPlayFlow({
      navigate: vi.fn(),
      teardown,
      queueNet: net,
      loader: {
        importMount: () => new Promise((resolve) => mounts.push(resolve)),
        fail,
        fetchImpl: (async () => new Response('{}', { status: 404 })) as typeof fetch,
      },
    });
    const slot = (): HTMLElement => document.getElementById('play-slot') as HTMLElement;
    const x = (): HTMLButtonElement => document.getElementById('play-leave') as HTMLButtonElement;
    const seatFromQueue = async (n: number): Promise<void> => {
      (document.getElementById('play-button') as HTMLElement).click();
      await vi.waitFor(() => expect(openDialog()).not.toBeNull());
      (document.getElementById('queue-modal-go') as HTMLElement).click();
      await vi.waitFor(() => expect(slot().dataset.state).toBe('queued'));
      net.seatOn(net.joined[n], `room-${n}`);
      await vi.waitFor(() => expect(mounts).toHaveLength(n + 1));
      expect(slot().dataset.queueState).toBe(QUEUE_STATE.connecting);
    };
    const before = location.pathname;
    await seatFromQueue(0);
    x().click();
    expect(slot().dataset.state).toBe('idle');
    expect(slot().dataset.queueState).toBeUndefined();
    expect(document.getElementById('play-button')?.getAttribute('aria-disabled')).toBeNull();
    mounts[0]({ mountGame }); // the import lands after the captain left
    await flush();
    expect(mountGame).not.toHaveBeenCalled();
    expect(teardown).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
    expect(location.pathname).toBe(before);

    await seatFromQueue(1); // PLAY works again, and its seat loads
    mounts[1]({ mountGame });
    await vi.waitFor(() => expect(mountGame).toHaveBeenCalledTimes(1));
    expect(teardown).toHaveBeenCalledTimes(1);
    flow?.stop();
    resetLoader();
  });

  it("a lobby seat loading shows no X (the X is the queue's); the lobby page's abortSeat stops the load, once", async () => {
    resetLoader();
    const mounts: Array<(m: { mountGame: () => Promise<void> }) => void> = [];
    const mountGame = vi.fn(async () => undefined);
    const teardown = vi.fn();
    const flow = startPlayFlow({
      navigate: vi.fn(),
      teardown,
      queueNet: fakeNet(),
      loader: {
        importMount: () => new Promise((resolve) => mounts.push(resolve)),
        fail: vi.fn(),
        fetchImpl: (async () => new Response('{}', { status: 404 })) as typeof fetch,
      },
    });
    if (flow === null) throw new Error('no flow');
    const slot = document.getElementById('play-slot') as HTMLElement;
    const x = document.getElementById('play-leave') as HTMLButtonElement;
    flow.setInLobby(true);
    flow.seat({ seat: seat('room-L'), build: 'abc', pv: 7 });
    await vi.waitFor(() => expect(mounts).toHaveLength(1));
    expect(slot.dataset.queueState).toBe(QUEUE_STATE.connecting);
    expect(x.disabled).toBe(true);
    x.click(); // a disabled X does nothing, even if a click reaches it
    expect(slot.dataset.state).toBe('starting');
    expect(flow.abortSeat()).toBe(true);
    expect(flow.abortSeat()).toBe(false); // nothing left loading
    expect(slot.dataset.state).toBe('lobby');
    mounts[0]({ mountGame });
    await flush();
    expect(mountGame).not.toHaveBeenCalled();
    expect(teardown).not.toHaveBeenCalled();
    flow.stop();
    resetLoader();
  });

  it("the lobby page's leave of a queue while its join is in flight leaves the ticket once it is back", async () => {
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([CASUAL]));
    const net = fakeNet();
    net.holdJoins();
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
    await vi.waitFor(() => expect(net.kinds).toHaveLength(1));
    flow?.leaveQueue();
    net.release();
    await vi.waitFor(() => expect(net.left).toHaveLength(1));
    expect(net.left).toEqual(net.joined);
    expect(loadQueue()).toBeNull();
    expect(document.getElementById('play-slot')?.dataset.state).toBe('idle');
    flow?.stop();
  });

  it('Create whose first state names no code leaves the berth before answering', async () => {
    const left: string[] = [];
    const lobbyNet = {
      create: vi.fn(async () => ({ ticket: 'created-1-aaaaaaaaaaaa', you: 'me' })),
      join: vi.fn(),
      follow: vi.fn((_t: string, _s: AbortSignal, onState: (s: object) => void) => {
        queueMicrotask(() => onState({ phase: 'open' }));
        return new Promise<never>(() => undefined);
      }),
      control: vi.fn(),
      leave: (t: string) => void left.push(t),
    };
    const navigate = vi.fn();
    const flow = startPlayFlow({ navigate, teardown: vi.fn(), queueNet: fakeNet(), lobbyNet, atSea: async () => false });
    await flow?.open({ tab: 'lobby' });
    (document.getElementById('play-lobby-create') as HTMLElement).click();
    await vi.waitFor(() => expect(document.getElementById('play-lobby-create-error')?.textContent).toBe(PLAY_DIALOG.unreachable));
    expect(left).toEqual(['created-1-aaaaaaaaaaaa']);
    expect(navigate).not.toHaveBeenCalled();
    flow?.stop();
  });

  it("a lobby page that cannot load hands off like a dead invite: the stored berth left, today's words for the front page's dialog", () => {
    saveLobby({ code: 'KRAKEN', ticket: 'tk' });
    history.replaceState(null, '', '/lobby/KRAKEN');
    const navigate = vi.fn();
    const flow = startPlayFlow({ navigate, teardown: vi.fn(), queueNet: fakeNet() });
    const fetched = vi.mocked(fetch);
    fetched.mockClear();
    flow?.lobbyPageFailed('KRAKEN');
    expect(loadLobby()).toBeNull();
    expect(String(fetched.mock.calls[0]?.[0] ?? '')).toContain('/lobby/leave');
    expect(navigate).toHaveBeenCalledWith('/', true);
    expect(takeInviteFailure()).toEqual({ code: 'KRAKEN', error: PLAY_DIALOG.unreachable });
    flow?.stop();
  });

  it('leaves a stored lobby berth when booting off the lobby page', () => {
    saveLobby({ code: 'KRAKEN', ticket: 'tk' });
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: fakeNet() });
    expect(loadLobby()).toBeNull();
    flow?.stop();
  });
});
