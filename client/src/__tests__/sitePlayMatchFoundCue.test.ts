// THE MATCH-FOUND BELL (Story 13.5, epic-13 amendment 39 g′): the slot's
// queue entering MATCH_FOUND loads the cue's chunk and plays it, once. Staying
// in MATCH_FOUND, a re-attached queue (after a reload) whose first event is
// already MATCH_FOUND, and every other state do not. The cue's loader is a
// seam; no sound is made here. Structure only; no dial.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { QueueStateEvent } from '@salvo/shared/metaApi';
import { PLAY_STORAGE, type QueuePick } from '../play/mountContract.js';
import { crawlableDocument } from '../seo/crawlable.js';
import { SITE_PAGES } from '../seo/site.js';
import type { QueueNet } from '../site/play/queueClient.js';
import { startPlayFlow } from '../site/play/flow.js';
import { MATCH_FOUND_RECIPE } from '../audio/matchFoundCue.js';
import { HORN_BELL } from '../audio/synth/candidates/hornVoices.js';
import type { SeatWithBuild } from '../net/queue.js';

const CASUAL: QueuePick = { kind: 'casual', size: 'solo' };

interface StateNet extends QueueNet {
  joined: string[];
  stateOn(ticket: string, ev: QueueStateEvent): void;
}

function stateNet(): StateNet {
  let n = 0;
  const streams = new Map<string, (s: QueueStateEvent) => void>();
  const net: StateNet = {
    joined: [],
    async join() {
      const t = `ticket-${++n}-aaaaaaaaaaaaaaaa`;
      net.joined.push(t);
      return t;
    },
    follow(ticket, signal, onState) {
      streams.set(ticket, onState);
      return new Promise<SeatWithBuild>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    },
    leave: () => undefined,
    stateOn: (t, ev) => streams.get(t)?.(ev),
  };
  return net;
}

function frontDocument(): void {
  const page = SITE_PAGES.find((p) => p.key === 'front');
  if (page === undefined) throw new Error('front');
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  const html = crawlableDocument(readFileSync(abs, 'utf8'), abs, { version: '9.9.9', community: [] });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceWith(document.importNode(doc.body, true));
}

const slot = (): HTMLElement => document.getElementById('play-slot') as HTMLElement;

const SEARCHING: QueueStateEvent = { state: 'SEARCHING', elapsedSeconds: 3, humanCount: 2, maxPlayers: 16 };
const FINALIZING: QueueStateEvent = { state: 'FINALIZING_LOBBY' };
const FOUND: QueueStateEvent = { state: 'MATCH_FOUND', matchId: 'm-1' };
const WAITING: QueueStateEvent = { state: 'WAITING_FOR_SERVER' };
const ALLOCATING: QueueStateEvent = { state: 'ALLOCATING_SERVER' };

/** A flow with a counting cue loader. `stored`: re-attach a stored queue
 *  (a reload) instead of joining one (the game's requeue hand-off). */
async function flowWithCue(stored: boolean): Promise<{ net: StateNet; ticket: string; loads: ReturnType<typeof vi.fn>; plays: ReturnType<typeof vi.fn> }> {
  const net = stateNet();
  const plays = vi.fn();
  const loads = vi.fn(async () => ({ playMatchFound: plays }));
  if (stored) sessionStorage.setItem(PLAY_STORAGE.queue, JSON.stringify({ tickets: ['ticket-0-aaaaaaaaaaaaaaaa'], picks: [CASUAL], startedAt: Date.now() }));
  else sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([CASUAL]));
  const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net, matchFoundCue: loads });
  if (flow === null) throw new Error('no flow');
  await vi.waitFor(() => expect(slot().dataset.state).toBe('queued'));
  return { net, ticket: stored ? 'ticket-0-aaaaaaaaaaaaaaaa' : net.joined[0], loads, plays };
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  frontDocument();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

describe('the match-found bell (39 g′)', () => {
  it('entering MATCH_FOUND loads the cue and plays it once; staying in it and the states after do not', async () => {
    const { net, ticket, loads, plays } = await flowWithCue(false);
    net.stateOn(ticket, SEARCHING);
    net.stateOn(ticket, FINALIZING);
    expect(loads).not.toHaveBeenCalled();
    net.stateOn(ticket, FOUND);
    net.stateOn(ticket, FOUND);
    net.stateOn(ticket, WAITING);
    net.stateOn(ticket, ALLOCATING);
    await vi.waitFor(() => expect(plays).toHaveBeenCalledTimes(1));
    expect(loads).toHaveBeenCalledTimes(1);
  });

  it('a queue joined on this page whose first event is MATCH_FOUND plays it (from joining)', async () => {
    const { net, ticket, plays } = await flowWithCue(false);
    net.stateOn(ticket, FOUND);
    await vi.waitFor(() => expect(plays).toHaveBeenCalledTimes(1));
  });

  it('a re-attached queue already in MATCH_FOUND does not ring again', async () => {
    const { net, ticket, loads } = await flowWithCue(true);
    net.stateOn(ticket, FOUND);
    net.stateOn(ticket, WAITING);
    await Promise.resolve();
    expect(loads).not.toHaveBeenCalled();
  });

  it('a re-attached queue that moves on from searching into MATCH_FOUND rings', async () => {
    const { net, ticket, plays } = await flowWithCue(true);
    net.stateOn(ticket, SEARCHING);
    net.stateOn(ticket, FOUND);
    await vi.waitFor(() => expect(plays).toHaveBeenCalledTimes(1));
  });

  it('a waiting match that came apart: back in SEARCHING, the NEXT match found rings again — once (39 i)', async () => {
    const { net, ticket, loads, plays } = await flowWithCue(false);
    net.stateOn(ticket, SEARCHING);
    net.stateOn(ticket, FOUND);
    net.stateOn(ticket, WAITING);
    await vi.waitFor(() => expect(plays).toHaveBeenCalledTimes(1));
    net.stateOn(ticket, SEARCHING); // another captain left the match
    net.stateOn(ticket, FINALIZING);
    expect(plays).toHaveBeenCalledTimes(1);
    net.stateOn(ticket, { state: 'MATCH_FOUND', matchId: 'm-2' });
    net.stateOn(ticket, { state: 'MATCH_FOUND', matchId: 'm-2' });
    net.stateOn(ticket, WAITING);
    net.stateOn(ticket, ALLOCATING);
    await vi.waitFor(() => expect(plays).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(plays).toHaveBeenCalledTimes(2);
    expect(loads).toHaveBeenCalledTimes(2);
  });

  it('a re-attached queue first seen waiting, then sent back to SEARCHING, rings for the match found after', async () => {
    const { net, ticket, plays } = await flowWithCue(true);
    net.stateOn(ticket, WAITING);
    net.stateOn(ticket, SEARCHING);
    expect(plays).not.toHaveBeenCalled();
    net.stateOn(ticket, { state: 'MATCH_FOUND', matchId: 'm-2' });
    await vi.waitFor(() => expect(plays).toHaveBeenCalledTimes(1));
  });

  it('a cue chunk that fails to load is silent', async () => {
    const net = stateNet();
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    sessionStorage.setItem(PLAY_STORAGE.requeue, JSON.stringify([CASUAL]));
    startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: net, matchFoundCue: () => Promise.reject(new Error('chunk')) });
    await vi.waitFor(() => expect(slot().dataset.state).toBe('queued'));
    net.stateOn(net.joined[0], FOUND);
    await new Promise((r) => setTimeout(r, 0));
    expect(slot().dataset.queueState).toBe('MATCH_FOUND');
    err.mockRestore();
  });
});

describe('the cue is the Bell horn as auditioned', () => {
  it('is HORN_BELL, only its ring changed', () => {
    const bell = HORN_BELL.candidates[0].recipe;
    expect(MATCH_FOUND_RECIPE.layers).toHaveLength(bell.layers.length);
    MATCH_FOUND_RECIPE.layers.forEach((l, i) => expect({ ...l, env: { ...l.env, tauMs: undefined } }).toEqual({ ...bell.layers[i], env: { ...bell.layers[i].env, tauMs: undefined } }));
  });

  it('playMatchFound never throws without Web Audio', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const { playMatchFound } = await import('../audio/matchFoundCue.js');
    expect(() => playMatchFound()).not.toThrow();
  });
});
