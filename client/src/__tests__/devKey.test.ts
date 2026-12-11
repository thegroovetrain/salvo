// THE DEV KEY IN THE BROWSER (Story 13.3, AC 19): read ONCE from the page URL's
// fragment, kept in localStorage, stripped from the address bar, sent as a
// header on every Meta API call and stream — and never anywhere else: not to a
// game server, not in a URL.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TICKET_HEADER } from '@salvo/shared';
import { probeServer, resumeConnection } from '../net/connection.js';
import { DEV_KEY_STORAGE, __resetDevKey, adoptDevKey, devKey } from '../net/devKey.js';
import { startLivenessStream } from '../net/liveness.js';
import { metaFetch, metaPost, metaUrl } from '../net/meta.js';
import { followStream } from '../net/metaStream.js';
import { saveResumeAddress, saveResumeToken } from '../net/resumeToken.js';

const KEY = 'k3y-For_the.dev~stack';

/** Put the page at `url` (same origin), as a tester's link would. */
function landOn(url: string): void {
  history.replaceState(null, '', url);
  __resetDevKey();
}

interface Seen {
  url: string;
  authorization: string | null;
  ticket: string | null;
  body: string;
}

/** Record every `fetch`, answering each with `answer`. */
function watchFetch(answer: () => Response = () => new Response('{}', { status: 200 })): Seen[] {
  const seen: Seen[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    seen.push({
      url: input instanceof Request ? input.url : String(input),
      authorization: headers.get('authorization'),
      ticket: headers.get(TICKET_HEADER),
      body: typeof init?.body === 'string' ? init.body : '',
    });
    return Promise.resolve(answer());
  });
  return seen;
}

/** Open the live stream until its first request is sent, then stop it. */
async function readLiveStream(seen: Seen[]): Promise<void> {
  const before = seen.length;
  const stream = startLivenessStream(() => undefined);
  await vi.waitFor(() => expect(seen.length).toBe(before + 1));
  stream.stop();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  landOn('/');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  landOn('/');
});

describe('adopting the key from the link', () => {
  it('reads it from the fragment, keeps it, and strips it from the address bar', () => {
    landOn(`/#key=${KEY}`);
    adoptDevKey();
    expect(devKey()).toBe(KEY);
    expect(localStorage.getItem(DEV_KEY_STORAGE)).toBe(KEY);
    expect(location.hash).toBe('');
    expect(location.href).not.toContain(KEY);
  });

  it('strips it without navigating: the path, the query and the history length stay', () => {
    landOn(`/how-to-play/?direct=1#key=${KEY}`);
    const entries = history.length;
    adoptDevKey();
    expect(location.pathname).toBe('/how-to-play/');
    expect(location.search).toBe('?direct=1');
    expect(location.hash).toBe('');
    expect(history.length).toBe(entries);
  });

  it('leaves any other fragment parameter exactly where it was', () => {
    landOn(`/#section=guns&key=${KEY}&x=1`);
    adoptDevKey();
    expect(devKey()).toBe(KEY);
    expect(location.hash).toBe('#section=guns&x=1');
  });

  it('reads the fragment ONCE: a key that appears later is never picked up', () => {
    landOn('/');
    adoptDevKey();
    expect(devKey()).toBeNull();
    history.replaceState(null, '', `/#key=${KEY}`);
    adoptDevKey();
    expect(devKey()).toBeNull();
    expect(localStorage.getItem(DEV_KEY_STORAGE)).toBeNull();
  });

  it('a later visit with no fragment uses the key that was kept', () => {
    landOn(`/#key=${KEY}`);
    adoptDevKey();
    landOn('/'); // a new page load: nothing in the address bar
    expect(devKey()).toBe(KEY);
  });

  it('a new link replaces the key that was kept', () => {
    localStorage.setItem(DEV_KEY_STORAGE, 'the-old-key');
    landOn(`/#key=${KEY}`);
    expect(devKey()).toBe(KEY);
    expect(localStorage.getItem(DEV_KEY_STORAGE)).toBe(KEY);
  });

  it('holds no key when there is none — the local stack', () => {
    expect(devKey()).toBeNull();
    expect(localStorage.getItem(DEV_KEY_STORAGE)).toBeNull();
  });

  it('a fragment value that could not ride a header is stripped and never kept or sent', () => {
    for (const bad of ['', 'has%20space', 'line%0Abreak', 'x'.repeat(300)]) {
      localStorage.clear();
      landOn(`/#key=${bad}`);
      expect(devKey(), bad).toBeNull();
      expect(location.hash, bad).toBe('');
      expect(localStorage.getItem(DEV_KEY_STORAGE), bad).toBeNull();
    }
  });

  it('still adopts the key for this page when storage is blocked', () => {
    landOn(`/#key=${KEY}`);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage is blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage is blocked');
    });
    expect(devKey()).toBe(KEY);
    expect(location.hash).toBe('');
  });

  it('never logs the key', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    landOn(`/#key=${KEY}`);
    adoptDevKey();
    devKey();
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(KEY);
  });
});

describe('sending the key', () => {
  it('rides every Meta API call as an Authorization header — never in the URL or the body', async () => {
    landOn(`/#key=${KEY}`);
    const seen = watchFetch();
    await metaPost('/play/solo', { pv: 1, name: 'ADA' });
    await metaFetch('/queue/leave', { method: 'POST', body: '{}', keepalive: true });
    await readLiveStream(seen);
    expect(seen).toHaveLength(3);
    for (const call of seen) {
      expect(call.authorization, call.url).toBe(`Bearer ${KEY}`);
      expect(new URL(call.url).origin, call.url).toBe(new URL(metaUrl()).origin);
      expect(call.url).not.toContain(KEY);
      expect(call.body).not.toContain(KEY);
    }
  });

  it('rides a pushed stream’s request too, beside the ticket — neither in the URL', async () => {
    landOn(`/#key=${KEY}`);
    const seen = watchFetch(() => new Response('', { status: 404 }));
    await followStream({
      path: '/queue/stream',
      ticket: 'abc',
      signal: new AbortController().signal,
      onEvent: () => undefined,
    }).catch(() => undefined);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0].url).toBe(`${metaUrl()}/queue/stream`);
    expect(seen[0].authorization).toBe(`Bearer ${KEY}`);
    expect(seen[0].ticket).toBe('abc');
  });

  it('keeps the caller’s own headers beside it', async () => {
    landOn(`/#key=${KEY}`);
    let sent: Headers | undefined;
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      sent = new Headers(init?.headers);
      return Promise.resolve(new Response('{}'));
    });
    await metaPost('/lobby/create', { pv: 1 });
    expect(sent?.get('content-type')).toBe('application/json');
    expect(sent?.get('authorization')).toBe(`Bearer ${KEY}`);
  });

  it('with no key, nothing is added: the local stack’s requests are exactly as before', async () => {
    const seen = watchFetch();
    await metaPost('/play/solo', { pv: 1 });
    await readLiveStream(seen);
    expect(seen.map((c) => c.authorization)).toEqual([null, null]);
  });

  it('the server probe asks the Meta API and carries no key (an opaque ping cannot)', async () => {
    landOn(`/#key=${KEY}`);
    const seen = watchFetch();
    expect(await probeServer()).toBe(true);
    expect(seen).toHaveLength(1);
    expect(new URL(seen[0].url).origin).toBe(new URL(metaUrl()).origin);
    expect(seen[0].authorization).toBeNull();
    expect(seen[0].url).not.toContain(KEY);
  });

  it('is NEVER sent to a game server: a resume goes there bare', async () => {
    landOn(`/#key=${KEY}`);
    expect(devKey()).toBe(KEY);
    saveResumeToken('arena-9:reconnect-token');
    saveResumeAddress('game-1.test:2567');
    // The game server refuses: all this test wants is what was SENT to it.
    const seen = watchFetch(() => new Response(JSON.stringify({ code: 525, error: 'expired' }), { status: 400, headers: { 'Content-Type': 'application/json' } }));
    await resumeConnection().catch(() => undefined);
    const toGame = seen.filter((c) => new URL(c.url).host === 'game-1.test:2567');
    expect(toGame.length).toBeGreaterThan(0);
    for (const call of seen) {
      expect(call.authorization, call.url).toBeNull();
      expect(call.url).not.toContain(KEY);
      expect(call.body).not.toContain(KEY);
    }
  });
});
