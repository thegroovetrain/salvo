// THIS BROWSER'S LOBBY ID (Eric 2026-12-14: a removed captain is kept out by
// browser, never by address). A random id made once and kept in localStorage
// (an in-memory one when storage fails), sent as `browser` on every lobby
// create and join — the dialog's Create / Join and the lobby page's own join.
// Contracts only: no copy or ruled number.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crawlableDocument } from '../seo/crawlable.js';
import { sitePages } from '../seo/site.js';
import { startPlayFlow } from '../site/play/flow.js';
import { openDialog } from '../site/play/dialog.js';
import { startLobbyPage } from '../site/lobby/page.js';
import { forgetSession, type LobbyNet } from '../site/lobby/session.js';
import type { QueueNet } from '../site/play/queueClient.js';
import type { LobbyEntry, LobbyStateLike } from '../net/lobbyApi.js';
import type { SeatWithBuild } from '../net/queue.js';
import { LOBBY_BROWSER_KEY, lobbyBrowserId } from '../site/play/storage.js';
import { fakeFlow, fakeNet, flush, lobbyDocument } from './lobbyPageFixture.js';

const SHAPE = /^[A-Za-z0-9_-]{22,}$/;

function frontDocument(): void {
  const page = sitePages().find((p) => p.key === 'front');
  if (page === undefined) throw new Error('front');
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  const html = crawlableDocument(readFileSync(abs, 'utf8'), abs, { version: '9.9.9', community: [] });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceWith(document.importNode(doc.body, true));
}

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

function lobbyNetStub() {
  return {
    create: vi.fn(async (_opts: Record<string, unknown>): Promise<LobbyEntry> => ({ ticket: 'created-1-aaaaaaaaaaaa', you: 'me' })),
    join: vi.fn(async (_code: string, _opts: Record<string, unknown>): Promise<LobbyEntry> => ({ ticket: 'joined-1-aaaaaaaaaaaa', you: 'me' })),
    follow: vi.fn((_t: string, _s: AbortSignal, onState: (s: LobbyStateLike) => void): Promise<SeatWithBuild> => {
      queueMicrotask(() => onState({ phase: 'open', code: 'KRAKEN' }));
      return never();
    }),
    control: vi.fn(async () => true),
    leave: vi.fn(),
  } satisfies LobbyNet;
}

const queueNetStub: QueueNet = { join: async () => 'q-ticket', follow: () => never(), leave: () => undefined };

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  forgetSession();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  forgetSession();
  history.replaceState(null, '', '/');
});

describe("this browser's lobby id", () => {
  it('is random base64url, made once and kept in localStorage', () => {
    const id = lobbyBrowserId();
    expect(id).toMatch(SHAPE);
    expect(localStorage.getItem(LOBBY_BROWSER_KEY)).toBe(id);
    expect(lobbyBrowserId()).toBe(id);
    localStorage.clear();
    const other = lobbyBrowserId();
    expect(other).toMatch(SHAPE);
  });

  it('a kept id that is not one is replaced', () => {
    localStorage.setItem(LOBBY_BROWSER_KEY, 'short');
    const id = lobbyBrowserId();
    expect(id).toMatch(SHAPE);
    expect(localStorage.getItem(LOBBY_BROWSER_KEY)).toBe(id);
  });

  it('blocked storage: an in-memory id, the same for the page', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const id = lobbyBrowserId();
    expect(id).toMatch(SHAPE);
    expect(lobbyBrowserId()).toBe(id);
  });
});

describe('the id rides every lobby create and join', () => {
  it("the lobby page's own join", async () => {
    history.replaceState(null, '', '/lobby/KRAKEN');
    const net = fakeNet();
    const stop = startLobbyPage(lobbyDocument(), fakeFlow(), net);
    await flush();
    expect(net.joins).toEqual(['KRAKEN']);
    expect(net.joinOpts[0].browser).toBe(lobbyBrowserId());
    stop();
  });

  it("the Play dialog's Create and Join", async () => {
    frontDocument();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    const lobbyNet = lobbyNetStub();
    const flow = startPlayFlow({ navigate: vi.fn(), teardown: vi.fn(), queueNet: queueNetStub, lobbyNet, atSea: async () => false });
    await flow?.open({ tab: 'lobby' });
    (document.getElementById('play-lobby-create') as HTMLElement).click();
    await vi.waitFor(() => expect(lobbyNet.create).toHaveBeenCalledTimes(1));
    expect(lobbyNet.create.mock.calls[0][0].browser).toBe(lobbyBrowserId());
    await flush();
    forgetSession();
    openDialog()?.close();
    await flow?.open({ tab: 'lobby' });
    const code = document.getElementById('play-lobby-code') as HTMLInputElement;
    code.value = 'KRAKEN';
    code.dispatchEvent(new Event('input'));
    (document.getElementById('play-lobby-join') as HTMLElement).click();
    await vi.waitFor(() => expect(lobbyNet.join).toHaveBeenCalledTimes(1));
    expect(lobbyNet.join.mock.calls[0][0]).toBe('KRAKEN');
    expect(lobbyNet.join.mock.calls[0][1].browser).toBe(lobbyBrowserId());
    openDialog()?.close();
    flow?.stop();
  });
});
