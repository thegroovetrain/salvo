// The lobby page's test fixtures (siteLobby*.test.ts): the REAL served lobby
// document, a fake Meta API lobby net and a fake play flow.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LinkSeat } from '@salvo/shared';
import { LobbyEnded, type LobbyEntry, type LobbyStateLike } from '../net/lobbyApi.js';
import type { SeatWithBuild } from '../net/queue.js';
import { crawlableDocument } from '../seo/crawlable.js';
import { sitePages } from '../seo/site.js';
import type { LobbyPageFlow } from '../site/lobby/page.js';
import type { LobbyNet } from '../site/lobby/session.js';

export const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

export const seat: LinkSeat = { name: 'arena', sessionId: 's', roomId: 'R1', processId: 'p', publicAddress: 'game.example:2567' };

/** The last served lobby document as parsed (its head). */
let served: Document | null = null;

/** The head of the last served lobby document. */
export function servedDoc(): Document | null {
  return served;
}

export function lobbyDocument(): HTMLElement {
  const page = sitePages().find((p) => p.key === 'lobby');
  if (page === undefined) throw new Error('no lobby page');
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  const html = crawlableDocument(readFileSync(abs, 'utf8'), abs, { version: '9.9.9', community: [] });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  served = doc;
  document.body.replaceWith(document.importNode(doc.body, true));
  return document.getElementById('page') as HTMLElement;
}

export interface FakeLobbyNet extends LobbyNet {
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

export function fakeNet(): FakeLobbyNet {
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

export function fakeFlow(): LobbyPageFlow & { calls: string[] } {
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

export const state = (over: Partial<LobbyStateLike> = {}): LobbyStateLike => ({
  code: 'KRAKEN',
  you: 'me',
  hostId: 'me',
  seedText: '',
  bots: [],
  countdownEndT: 0,
  forced: false,
  phase: 'open',
  players: [{ id: 'me', name: 'SASHA', ready: false, slot: 0 }],
  ...over,
});

export const byId = (id: string): HTMLElement => {
  const e = document.getElementById(id);
  if (e === null) throw new Error(`no #${id}`);
  return e;
};
