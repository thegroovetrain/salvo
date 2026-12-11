// THE QUEUE'S LEAVE READS ITS ANSWER; SEVERAL TICKETS SHOW THEIR FURTHEST
// STATE (Story 13.5, amendment 39 a/j; review gate R1–R4). A leave keeps the
// queue as it is (its X gone) until every ticket's leave is back, then idle —
// a leave is never refused (39 j), so any answer is left. A re-attached queue
// offers no X before its first state; a lost stream's ticket is left, then
// drops out. With several tickets the slot shows the most advanced state and
// the match-found cue rings once per queue. The
// wait's start only ever moves earlier. A body-less or 5xx refusal of a join
// reads as QUEUE_ERROR. Structure only; no dial.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { QueueStateEvent } from '@salvo/shared/metaApi';
import { PLAY_STORAGE, type QueuePick } from '../play/mountContract.js';
import { QueueClient, type LeaveAnswer, type QueueHooks, type QueueNet } from '../site/play/queueClient.js';
import { loadQueue } from '../site/play/storage.js';
import { queueFailureWords } from '../site/play/flow.js';
import { QueueEnded, leaveQueueTicket, type SeatWithBuild } from '../net/queue.js';
import { metaPost } from '../net/meta.js';
import { QUEUE_WORDS } from '../site/copy.js';

const CASUAL: QueuePick = { kind: 'casual', size: 'solo' };
const VSAI: QueuePick = { kind: 'vsai', size: 'solo' };
const SEARCHING = (elapsedSeconds: number): QueueStateEvent => ({ state: 'SEARCHING', elapsedSeconds, humanCount: 2, maxPlayers: 16 });
const FOUND: QueueStateEvent = { state: 'MATCH_FOUND', matchId: 'm-1' };

interface Stream {
  resolve: (s: SeatWithBuild) => void;
  reject: (e: unknown) => void;
  onState: (s: QueueStateEvent) => void;
  signal: AbortSignal;
}

interface LeaveNet extends QueueNet {
  joined: string[];
  left: string[];
  follows: string[];
  streams: Map<string, Stream>;
  answer(ticket: string, a: LeaveAnswer): void;
}

/** A net whose leaves wait until `answer` is called for their ticket. */
function leaveNet(): LeaveNet {
  let n = 0;
  const pending = new Map<string, (a: LeaveAnswer) => void>();
  const net: LeaveNet = {
    joined: [],
    left: [],
    follows: [],
    streams: new Map(),
    async join() {
      const t = `ticket-${++n}-aaaaaaaaaaaaaaaa`;
      net.joined.push(t);
      return t;
    },
    follow(ticket, signal, onState) {
      net.follows.push(ticket);
      return new Promise((resolve, reject) => {
        net.streams.set(ticket, { resolve, reject, onState, signal });
        signal.addEventListener('abort', () => reject(new QueueEnded('')));
      });
    },
    leave(t) {
      net.left.push(t);
      return new Promise<LeaveAnswer>((r) => pending.set(t, r));
    },
    answer(t, a) {
      pending.get(t)?.(a);
      pending.delete(t);
    },
  };
  return net;
}

interface Seen {
  idle: number;
  seats: QueueSeat[];
  cues: number;
}
type QueueSeat = Parameters<QueueHooks['onSeat']>[0];

function client(net: QueueNet, now: () => number = Date.now): { q: QueueClient; seen: Seen } {
  const seen: Seen = { idle: 0, seats: [], cues: 0 };
  const q = new QueueClient(
    {
      onQueued: () => undefined,
      onIdle: () => void seen.idle++,
      onSeat: (s) => void seen.seats.push(s),
      onMatchFound: () => void seen.cues++,
    },
    net,
    now,
  );
  return { q, seen };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('a leave reads its answer (R1)', () => {
  it('while the answers are out the queue stays, its X gone and its streams open; all left → idle', async () => {
    const net = leaveNet();
    const { q, seen } = client(net);
    await q.start([CASUAL, VSAI], {});
    const [a, b] = net.joined;
    net.streams.get(a)?.onState(SEARCHING(1));
    q.leaveAll();
    expect(q.queued).toBe(true);
    expect(q.cancellable).toBe(false);
    expect(net.streams.get(a)?.signal.aborted).toBe(false);
    q.leaveAll(); // no second press
    expect(net.left).toEqual([a, b]);
    net.answer(a, 'left');
    await flush();
    expect(q.queued).toBe(true);
    net.answer(b, 'left');
    await flush();
    expect(q.queued).toBe(false);
    expect(seen.idle).toBe(1);
    expect(loadQueue()).toBeNull();
  });

  it('a leave that could not be sent counts as left (the presence grace drops the ticket)', async () => {
    const net = leaveNet();
    const { q, seen } = client(net);
    await q.start([CASUAL], {});
    q.leaveAll();
    net.answer(net.joined[0], 'unsent');
    await flush();
    expect(q.queued).toBe(false);
    expect(seen.idle).toBe(1);
  });

  it('a re-attached queue offers no X before its first state event', () => {
    sessionStorage.setItem(PLAY_STORAGE.queue, JSON.stringify({ tickets: ['ticket-0-aaaaaaaaaaaaaaaa'], picks: [CASUAL], startedAt: Date.now() }));
    const net = leaveNet();
    const { q } = client(net);
    expect(q.reattach()).toBe(true);
    expect(q.queued).toBe(true);
    expect(q.cancellable).toBe(false);
    net.streams.get('ticket-0-aaaaaaaaaaaaaaaa')?.onState(SEARCHING(4));
    expect(q.cancellable).toBe(true);
  });

  it('a lost stream is left, then ends the queue (never followed again)', async () => {
    const net = leaveNet();
    const { q, seen } = client(net);
    await q.start([CASUAL], {});
    net.streams.get(net.joined[0])?.reject(new QueueEnded('', true));
    await flush();
    expect(net.left).toEqual([net.joined[0]]);
    net.answer(net.joined[0], 'left');
    await flush();
    expect(q.queued).toBe(false);
    expect(seen.idle).toBe(1);
    expect(net.follows).toEqual([net.joined[0]]);
  });
});

describe('the real leave: any answer is left (39 j)', () => {
  const answering = (res: () => Response | Promise<Response>): void => {
    vi.stubEnv('VITE_META_URL', 'http://meta.test');
    vi.stubGlobal('fetch', vi.fn(async () => res()));
  };

  it('200 → left; any refusal → left; unreachable → unsent', async () => {
    answering(() => new Response(JSON.stringify({ left: true }), { status: 200 }));
    expect(await leaveQueueTicket('t')).toBe('left');
    answering(() => new Response(JSON.stringify({ error: 'refused' }), { status: 409 }));
    expect(await leaveQueueTicket('t')).toBe('left');
    answering(() => new Response('', { status: 500 }));
    expect(await leaveQueueTicket('t')).toBe('left');
    answering(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await leaveQueueTicket('t')).toBe('unsent');
  });
});

describe('several tickets: the furthest state (R2)', () => {
  it('shows the most advanced state of any live ticket; the X stays in every one (39 j)', async () => {
    const net = leaveNet();
    const { q } = client(net);
    await q.start([CASUAL, VSAI], {});
    const [a, b] = net.joined;
    net.streams.get(a)?.onState(FOUND);
    net.streams.get(b)?.onState(SEARCHING(9));
    expect(q.state).toBe('MATCH_FOUND');
    expect(q.cancellable).toBe(true);
  });

  it('the match-found cue rings once per queue run, whichever ticket finds it', async () => {
    const net = leaveNet();
    const { q, seen } = client(net);
    await q.start([CASUAL, VSAI], {});
    const [a, b] = net.joined;
    net.streams.get(a)?.onState(SEARCHING(1));
    net.streams.get(b)?.onState(SEARCHING(1));
    net.streams.get(a)?.onState(FOUND);
    expect(seen.cues).toBe(1);
    net.streams.get(a)?.reject(new QueueEnded('', false, true)); // its match could not be made
    await flush();
    expect(q.state).toBe('SEARCHING');
    net.streams.get(b)?.onState(FOUND);
    expect(seen.cues).toBe(1);
  });
});

describe('the wait clock never steps back (R4)', () => {
  it('a later searching event with a floored elapsedSeconds never moves the start later', async () => {
    let t = 100_000;
    const net = leaveNet();
    const { q } = client(net, () => t);
    await q.start([CASUAL], {});
    const [a] = net.joined;
    net.streams.get(a)?.onState(SEARCHING(30));
    const first = q.waitFrom ?? NaN;
    t += 1_900; // 31.9 s in; the server floors it to 31
    net.streams.get(a)?.onState(SEARCHING(31));
    expect(q.waitFrom ?? NaN).toBeLessThanOrEqual(first);
    t += 10_000;
    net.streams.get(a)?.onState(SEARCHING(45)); // a server whose clock says earlier: the start moves earlier
    expect(q.waitFrom).toBe(t - 45_000);
  });
});

describe('a join refused without words reads as QUEUE_ERROR (R3)', () => {
  const refusing = (status: number, body: string, type = 'text/html'): void => {
    vi.stubEnv('VITE_META_URL', 'http://meta.test');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status, headers: { 'Content-Type': type } })));
  };
  const wordsFor = async (): Promise<string> => {
    try {
      await metaPost('/queue/join', {});
    } catch (err) {
      return queueFailureWords(err);
    }
    throw new Error('not refused');
  };

  it("a proxy's 502/504 page, a 5xx with words and a body-less 4xx: QUEUE_ERROR", async () => {
    refusing(502, '<html>Bad Gateway</html>');
    expect(await wordsFor()).toBe(QUEUE_WORDS.QUEUE_ERROR);
    refusing(504, '');
    expect(await wordsFor()).toBe(QUEUE_WORDS.QUEUE_ERROR);
    refusing(503, JSON.stringify({ error: 'no match', kind: 'unavailable' }), 'application/json');
    expect(await wordsFor()).toBe(QUEUE_WORDS.QUEUE_ERROR);
    refusing(404, '<html>nope</html>');
    expect(await wordsFor()).toBe(QUEUE_WORDS.QUEUE_ERROR);
  });

  it("the version gate's and the throttle's own words stay", async () => {
    refusing(426, JSON.stringify({ error: 'version words', kind: 'version' }), 'application/json');
    expect(await wordsFor()).toBe('version words');
    refusing(429, JSON.stringify({ error: 'throttle words', kind: 'throttled' }), 'application/json');
    expect(await wordsFor()).toBe('throttle words');
  });
});
