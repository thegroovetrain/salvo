// THE SITE PAGE'S COLD LOAD (Story 13.4; Eric 2026-12-10: site pages count
// visits). `site/main.ts` boots on import, so each case loads a real served
// document, resets the module graph and imports it fresh — in its own file,
// because the boot leaves its document listeners behind.
//
// Nothing here touches the network: jsdom does not fetch the GA tag, so every
// `gtag(...)` command stays parked in `window.dataLayer` to be read.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crawlableDocument } from '../seo/crawlable.js';
import { SITE_PAGES } from '../seo/site.js';
import { consentDefaultsScript } from '../ads/adsHead.js';
import { CONSENT_DEFAULTS_MARKER } from '../analytics/consentMarker.js';
import { CONSENT_KEY } from '../analytics/consent.js';

const g = globalThis as unknown as Record<string, unknown>;

function load(key: 'privacy' | 'howToPlay'): void {
  const page = SITE_PAGES.find((p) => p.key === key);
  if (page === undefined) throw new Error(key);
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  const html = crawlableDocument(readFileSync(abs, 'utf8'), abs, { version: '9.9.9', community: [] });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.head.replaceWith(document.importNode(doc.head, true));
  document.body.replaceWith(document.importNode(doc.body, true));
  document.title = doc.title;
  history.replaceState(null, '', page.path);
}

/** The dataLayer as plain arrays (entries are `arguments` objects). */
function commands(): unknown[][] {
  const dl = g.dataLayer as ArrayLike<unknown>[] | undefined;
  return dl ? dl.map((e) => Array.from(e)) : [];
}

const verbs = (): string[] => commands().map((c) => (c[0] === 'consent' || c[0] === 'event' ? `${String(c[0])}:${String(c[1])}` : String(c[0])));

/** Run the build-time head block the way the page's parser would. */
function runInjectedHead(): void {
  const body = consentDefaultsScript().split('\n').slice(1, -1).join('\n');
  new Function(body)();
}

async function bootSite(): Promise<void> {
  vi.resetModules();
  await import('../site/main.js');
}

beforeEach(() => {
  vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TESTONLY000');
  localStorage.clear();
  delete g.dataLayer;
  delete g.gtag;
  delete g[CONSENT_DEFAULTS_MARKER];
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete g.dataLayer;
  delete g.gtag;
  delete g[CONSENT_DEFAULTS_MARKER];
  history.replaceState(null, '', '/');
});

describe('a site page cold load', () => {
  it('sends exactly one page view, for the page it shows', async () => {
    load('privacy');
    await bootSite();
    const views = commands().filter((c) => c[0] === 'event');
    expect(views).toHaveLength(1);
    expect(views[0][1]).toBe('page_view');
    expect(views[0][2]).toEqual({ page_location: `${location.origin}/privacy/`, page_path: '/privacy/', page_title: document.title });
  });

  it('with the ad head in the page: the head states the consent defaults once, analytics does not restate them — as on the game page', async () => {
    load('howToPlay');
    runInjectedHead();
    await bootSite();
    // `set`: the safe page ahead of every hit (analytics/pageParams.ts).
    expect(verbs()).toEqual(['consent:default', 'consent:default', 'js', 'config', 'set', 'event:page_view']);
  });

  it('without the ad head: analytics states the defaults itself, then counts the page', async () => {
    load('howToPlay');
    await bootSite();
    // `set`: the safe page ahead of every hit (analytics/pageParams.ts).
    expect(verbs()).toEqual(['consent:default', 'consent:default', 'js', 'config', 'set', 'event:page_view']);
  });

  it('a stored ANALYTICS denial is re-asserted at boot and the page is not counted', async () => {
    localStorage.setItem(CONSENT_KEY, 'denied');
    load('privacy');
    runInjectedHead();
    await bootSite();
    expect(verbs()).toEqual(['consent:default', 'consent:default', 'js', 'config', 'consent:update']);
  });
});
