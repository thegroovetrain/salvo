// THE PLAY SLOT RENDERS THE QUEUE'S STATES (Story 13.5, epic-13 amendment 39,
// rulings Q3/Q4): each state paints its own words (from the copy map, never a
// literal here), the timer and the counter show only in their states, the X
// only while the state is cancellable (its box stays), line 1 the words alone and
// line 2 "timer · count" (39 l), `data-queue-state` names
// the state, the timer ticks locally from the last `elapsedSeconds`, and
// QUEUE_ERROR's words reach the Let's go line. Structure only; no dial.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LinkSeat } from '@salvo/shared';
import { QUEUE_CANCELLABLE, QUEUE_STATE, type QueueState, type QueueStateEvent } from '@salvo/shared/metaApi';
import { MOUNT_ERROR, PLAY_STORAGE, type QueuePick } from '../play/mountContract.js';
import { crawlableDocument } from '../seo/crawlable.js';
import { sitePages } from '../seo/site.js';
import type { QueueNet } from '../site/play/queueClient.js';
import { paintSlot, queueFace, slotEls, waitMmSs, type SlotState } from '../site/play/slot.js';
import { startPlayFlow } from '../site/play/flow.js';
import { openDialog } from '../site/play/dialog.js';
import { playFailedWords } from '../site/play/loader.js';
import { QueueEnded, type SeatWithBuild } from '../net/queue.js';
import { MetaError } from '../net/meta.js';
import { PLAY_DIALOG, PLAY_SLOT, QUEUE_WORDS } from '../site/copy.js';
import { PLAY_SLOT_RULES } from '../site/playStyles.js';

const CASUAL: QueuePick = { kind: 'casual', size: 'solo' };
const seat = (roomId: string): LinkSeat => ({ name: 'arena', sessionId: 's', roomId, processId: 'p', publicAddress: 'game.example:2567' });

interface StateNet extends QueueNet {
  joined: string[];
  left: string[];
  stateOn(ticket: string, ev: QueueStateEvent): void;
  seatOn(ticket: string, roomId: string): void;
  endOn(ticket: string, err: unknown): void;
  refuseNext(err: unknown): void;
  holdJoins(): void;
  release(): void;
}

function stateNet(): StateNet {
  let n = 0;
  let refusal: unknown = null;
  let held: (() => void)[] | null = null;
  const streams = new Map<string, { resolve: (s: SeatWithBuild) => void; reject: (e: unknown) => void; onState: (s: QueueStateEvent) => void }>();
  const net: StateNet = {
    joined: [],
    left: [],
    async join() {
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
    leave: (t) => void net.left.push(t),
    stateOn: (t, ev) => streams.get(t)?.onState(ev),
    seatOn: (t, roomId) => streams.get(t)?.resolve({ seat: seat(roomId), build: 'abc', pv: 7 }),
    endOn: (t, err) => streams.get(t)?.reject(err),
    refuseNext: (err) => void (refusal = err),
    holdJoins: () => void (held = []),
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

const byId = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const slot = (): HTMLElement => byId('play-slot');
const leaveBtn = (): HTMLButtonElement => byId<HTMLButtonElement>('play-leave');
/** Line 2 (amendment 39 l): the timer's line. */
const lineTwo = (): HTMLElement => byId('play-timer').parentElement as HTMLElement;

/** A queue started from the game's requeue hand-off (no dialog): its ticket. */
async function queued(net: StateNet): Promise<{ ticket: string; flow: NonNullable<ReturnType<typeof startPlayFlow>> }> {
  sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([CASUAL]));
  const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
  if (flow === null) throw new Error('no flow');
  await vi.waitFor(() => expect(slot().dataset.state).toBe('queued'));
  return { ticket: net.joined[0], flow };
}

/** One event per state the Meta API sends (amendment 39 Q2). */
const SEARCH = { elapsedSeconds: 12, humanCount: 5, maxPlayers: 16 };
const WIRE: QueueStateEvent[] = [
  { state: 'SEARCHING', ...SEARCH },
  { state: 'EXPANDING_SEARCH', ...SEARCH },
  { state: 'FINALIZING_LOBBY' },
  { state: 'MATCH_FOUND', matchId: 'm-1' },
  { state: 'WAITING_FOR_SERVER', queuePosition: 2 },
  { state: 'ALLOCATING_SERVER' },
];

/** Amendment 39 c: the timer from SEARCHING until MATCH_FOUND; the counter
 *  only while searching. */
const SHOWS: Record<string, { timer: boolean; counter: boolean }> = {
  SEARCHING: { timer: true, counter: true },
  EXPANDING_SEARCH: { timer: true, counter: true },
  FINALIZING_LOBBY: { timer: true, counter: false },
  MATCH_FOUND: { timer: false, counter: false },
  WAITING_FOR_SERVER: { timer: false, counter: false },
  ALLOCATING_SERVER: { timer: false, counter: false },
};

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  frontDocument();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
});

afterEach(() => {
  openDialog()?.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  history.replaceState(null, '', '/');
});

describe('each queue state in the slot (39 Q3)', () => {
  for (const ev of WIRE) {
    it(`${ev.state}: its words, data-queue-state, the timer/counter/X its state allows`, async () => {
      const net = stateNet();
      const { ticket, flow } = await queued(net);
      net.stateOn(ticket, ev);
      expect(slot().dataset.state).toBe('queued');
      expect(slot().dataset.queueState).toBe(ev.state);
      expect(byId('play-word').textContent).toBe(QUEUE_WORDS[ev.state]);
      expect(byId('play-timer').textContent !== '').toBe(SHOWS[ev.state].timer);
      expect(byId('play-queues').textContent !== '').toBe(SHOWS[ev.state].counter);
      if (SHOWS[ev.state].counter) expect(byId('play-queues').textContent).toBe(`${SEARCH.humanCount}/${SEARCH.maxPlayers}`);
      expect(leaveBtn().disabled).toBe(!QUEUE_CANCELLABLE.includes(ev.state));
      flow.stop();
    });

    it(`${ev.state}: line 2 holds the timer, then the dot only when the count shows too, then the count (39 l)`, async () => {
      const net = stateNet();
      const { ticket, flow } = await queued(net);
      net.stateOn(ticket, ev);
      const { timer, counter } = SHOWS[ev.state];
      const line2 = lineTwo();
      expect(byId('play-sep').textContent).toBe(timer && counter ? PLAY_SLOT.separator : '');
      expect(line2.textContent).toBe(byId('play-timer').textContent + byId('play-sep').textContent + byId('play-queues').textContent);
      expect(line2.textContent === '').toBe(!timer && !counter);
      flow.stop();
    });
  }

  it('line 1 is the words alone; the timer, the dot and the count share line 2 under it (39 l)', () => {
    const line2 = lineTwo();
    expect([...line2.children].map((c) => c.id)).toEqual(['play-timer', 'play-sep', 'play-queues']);
    expect(line2.contains(byId('play-word'))).toBe(false);
    expect(line2.parentElement).toBe(byId('play-word').parentElement);
    expect(byId('play-word').nextElementSibling).toBe(line2);
  });

  it('a count without a timer shows no dot', () => {
    const els = slotEls();
    if (els === null) throw new Error('no slot');
    paintSlot(els, 'queued', queueFace(QUEUE_STATE.searching, { state: 'SEARCHING', ...SEARCH }, null));
    expect(els.queues.textContent).toBe(`${SEARCH.humanCount}/${SEARCH.maxPlayers}`);
    expect(els.timer.textContent).toBe('');
    expect(els.sep.textContent).toBe('');
    paintSlot(els, 'queued', queueFace(QUEUE_STATE.searching, { state: 'SEARCHING', ...SEARCH }, 0));
    expect(els.sep.textContent).toBe(PLAY_SLOT.separator);
    paintSlot(els, 'idle');
    expect(lineTwo().textContent).toBe('');
  });

  it('QUEUE_JOINING while the join is in flight: its words, the X, and X cancels the join (its ticket left when back)', async () => {
    const net = stateNet();
    net.holdJoins();
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([CASUAL]));
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
    await vi.waitFor(() => expect(slot().dataset.queueState).toBe(QUEUE_STATE.joining));
    expect(slot().dataset.state).toBe('starting');
    expect(byId('play-word').textContent).toBe(QUEUE_WORDS[QUEUE_STATE.joining]);
    expect(byId('play-timer').textContent).toBe('');
    expect(byId('play-button').getAttribute('aria-disabled')).toBe('true');
    expect(leaveBtn().disabled).toBe(false);
    leaveBtn().click();
    expect(leaveBtn().disabled).toBe(true); // being cancelled: no second X
    net.release();
    await vi.waitFor(() => expect(slot().dataset.state).toBe('idle'));
    expect(net.left).toEqual(net.joined);
    expect(slot().dataset.queueState).toBeUndefined();
    flow?.stop();
  });

  it('every face keeps the one slot box: the X is disabled in place, never removed from the flow', () => {
    const style = document.createElement('style');
    style.textContent = PLAY_SLOT_RULES.join('\n');
    document.head.append(style);
    const els = slotEls();
    if (els === null) throw new Error('no slot');
    const faces: [SlotState, QueueState | null][] = [
      ['idle', null],
      ['lobby', null],
      ...Object.values(QUEUE_STATE).map((s): [SlotState, QueueState] => ['queued', s]),
      ['starting', QUEUE_STATE.joining],
      ['starting', QUEUE_STATE.connecting],
    ];
    const boxes = new Set<string>();
    const lineTwoHeight = getComputedStyle(lineTwo()).height;
    expect(lineTwoHeight).not.toBe('');
    expect(lineTwoHeight).not.toBe('auto');
    for (const [state, qs] of faces) {
      paintSlot(els, state, qs === null ? null : queueFace(qs, null, 0));
      const cs = getComputedStyle(els.slot);
      boxes.add(`${cs.width}×${cs.height}`);
      expect(getComputedStyle(lineTwo()).height).toBe(lineTwoHeight); // kept when empty: line 1 never moves
      expect(els.leave.hidden).toBe(false);
      if (state === 'queued') expect(getComputedStyle(els.leave).display).not.toBe('none');
    }
    expect(boxes.size).toBe(1);
    expect(PLAY_SLOT_RULES.some((r) => r.includes('.pq-leave:disabled') && r.includes('visibility:hidden'))).toBe(true);
    expect(PLAY_SLOT_RULES.some((r) => r.includes('queue-state'))).toBe(false); // no state restyles the box
    style.remove();
  });
});

describe('the X until the game starts; a match that came apart searches again (39 i, j)', () => {
  for (const ev of WIRE) {
    it(`${ev.state}: the X shows, and it leaves the queue`, async () => {
      const net = stateNet();
      const { ticket, flow } = await queued(net);
      net.stateOn(ticket, ev);
      expect(leaveBtn().disabled).toBe(false);
      leaveBtn().click();
      await vi.waitFor(() => expect(slot().dataset.state).toBe('idle'));
      expect(net.left).toEqual([ticket]);
      expect(leaveBtn().disabled).toBe(true); // idle: no X, its box kept
      flow.stop();
    });
  }

  it('the X never goes away on the way to the seat', async () => {
    const net = stateNet();
    const { ticket, flow } = await queued(net);
    for (const ev of WIRE) {
      net.stateOn(ticket, ev);
      expect(leaveBtn().disabled).toBe(false);
    }
    flow.stop();
  });

  it('back to SEARCHING from WAITING_FOR_SERVER: the counter, the X and the timer return — the clock carrying on from the join', async () => {
    vi.useFakeTimers();
    const net = stateNet();
    const { ticket, flow } = await queued(net);
    net.stateOn(ticket, { state: 'SEARCHING', elapsedSeconds: 30, humanCount: 3, maxPlayers: 16 });
    net.stateOn(ticket, { state: 'MATCH_FOUND', matchId: 'm-1' });
    net.stateOn(ticket, { state: 'WAITING_FOR_SERVER', queuePosition: 1 });
    expect(byId('play-timer').textContent).toBe('');
    expect(byId('play-queues').textContent).toBe('');
    await vi.advanceTimersByTimeAsync(20_000);

    net.stateOn(ticket, { state: 'SEARCHING', elapsedSeconds: 50, humanCount: 2, maxPlayers: 16 });
    expect(slot().dataset.state).toBe('queued');
    expect(slot().dataset.queueState).toBe(QUEUE_STATE.searching);
    expect(byId('play-word').textContent).toBe(QUEUE_WORDS[QUEUE_STATE.searching]);
    expect(byId('play-queues').textContent).toBe('2/16');
    expect(leaveBtn().disabled).toBe(false);
    expect(byId('play-timer').textContent).toBe(waitMmSs(50_000));
    await vi.advanceTimersByTimeAsync(4_000);
    expect(byId('play-timer').textContent).toBe(waitMmSs(54_000));
    flow.stop();
  });
});

describe('the wait timer ticks locally from the last elapsedSeconds', () => {
  it('counts on from each searching event, keeps counting while finalizing, and stops from MATCH_FOUND', async () => {
    vi.useFakeTimers();
    const net = stateNet();
    const { ticket, flow } = await queued(net);
    const fetched = vi.mocked(fetch);
    fetched.mockClear();
    net.stateOn(ticket, { state: 'SEARCHING', elapsedSeconds: 30, humanCount: 1, maxPlayers: 16 });
    expect(byId('play-timer').textContent).toBe(waitMmSs(30_000));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(byId('play-timer').textContent).toBe(waitMmSs(35_000));
    net.stateOn(ticket, { state: 'SEARCHING', elapsedSeconds: 90, humanCount: 2, maxPlayers: 16 });
    expect(byId('play-timer').textContent).toBe(waitMmSs(90_000));
    net.stateOn(ticket, { state: 'FINALIZING_LOBBY' });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(byId('play-timer').textContent).toBe(waitMmSs(93_000));
    net.stateOn(ticket, { state: 'MATCH_FOUND', matchId: 'm' });
    expect(byId('play-timer').textContent).toBe('');
    await vi.advanceTimersByTimeAsync(3_000);
    expect(byId('play-timer').textContent).toBe('');
    expect(fetched).not.toHaveBeenCalled(); // a display clock, never a poll
    flow.stop();
  });
});

describe('QUEUE_ERROR (39 Q4)', () => {
  it('a failed event: the slot back to idle, the words under Let\'s go', async () => {
    const net = stateNet();
    const { ticket, flow } = await queued(net);
    net.stateOn(ticket, { state: 'SEARCHING', ...SEARCH });
    net.endOn(ticket, new QueueEnded('server words', false, true));
    await vi.waitFor(() => expect(openDialog()).not.toBeNull());
    expect(byId('queue-modal-error').textContent).toBe(QUEUE_WORDS.QUEUE_ERROR);
    expect(slot().dataset.state).toBe('idle');
    expect(slot().dataset.queueState).toBeUndefined();
    flow.stop();
  });

  it("an unreachable Meta API at Let's go answers with QUEUE_ERROR's words; a refusal keeps its own", async () => {
    const net = stateNet();
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net, atSea: async () => false });
    await flow?.open();
    net.refuseNext(new TypeError('Failed to fetch'));
    byId('queue-modal-go').click();
    await vi.waitFor(() => expect(byId('queue-modal-error').textContent).toBe(QUEUE_WORDS.QUEUE_ERROR));
    expect(slot().dataset.state).toBe('idle');
    net.refuseNext(new MetaError('throttle words'));
    byId('queue-modal-go').click();
    await vi.waitFor(() => expect(byId('queue-modal-error').textContent).toBe('throttle words'));
    flow?.stop();
  });

  it('a requeue the Meta API cannot be reached for opens the dialog with QUEUE_ERROR\'s words', async () => {
    const net = stateNet();
    net.refuseNext(new TypeError('Failed to fetch'));
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([CASUAL]));
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net });
    await vi.waitFor(() => expect(byId('queue-modal-error')?.textContent).toBe(QUEUE_WORDS.QUEUE_ERROR));
    expect(slot().dataset.state).toBe('idle');
    flow?.stop();
  });

  it("the loader's words: a queue seat's failure is QUEUE_ERROR; at sea and a private lobby keep today's", () => {
    expect(playFailedWords(new Error('no stage'), false)).toBe(QUEUE_WORDS.QUEUE_ERROR);
    expect(playFailedWords(new Error(MOUNT_ERROR.sessionBusy), false)).toBe(PLAY_DIALOG.atSea);
    expect(playFailedWords(new Error('no stage'), true)).toBe(PLAY_DIALOG.unreachable);
  });
});
