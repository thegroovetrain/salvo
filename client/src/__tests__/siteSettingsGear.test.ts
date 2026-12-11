// THE TOP BAR'S GEAR (Story 13.6, site/settingsGear.ts): a click loads the
// settings window's chunk and opens the window over the page — the same
// component the game opens on Esc; no page load carries it; focus returns to
// the gear; the game load's stop closes it. Structure only.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crawlableDocument } from '../seo/crawlable.js';
import { SITE_PAGES } from '../seo/site.js';
import { settingsChunk, startSettingsGear } from '../site/settingsGear.js';

function frontDocument(): void {
  const page = SITE_PAGES.find((p) => p.key === 'front');
  if (page === undefined) throw new Error('front');
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  const html = crawlableDocument(readFileSync(abs, 'utf8'), abs, { version: '9.9.9', community: [] });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceWith(document.importNode(doc.body, true));
}

const win = (): HTMLElement | null => document.getElementById('settings-window');
const gear = (): HTMLElement => document.getElementById('settings-button') as HTMLElement;

let stop: () => void = () => undefined;

beforeEach(() => {
  localStorage.clear();
  frontDocument();
});

afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe('the gear', () => {
  it('loads nothing until it is pressed', () => {
    const load = vi.spyOn(settingsChunk, 'load');
    stop = startSettingsGear();
    expect(load).not.toHaveBeenCalled();
    expect(win()).toBeNull();
  });

  it('opens the settings window over the page, with no Abandon match', async () => {
    stop = startSettingsGear();
    gear().click();
    await vi.waitFor(() => expect(win()).not.toBeNull());
    expect(win()?.getAttribute('role')).toBe('dialog');
    expect((document.getElementById('settings-abandon') as HTMLButtonElement).hidden).toBe(true);
  });

  it('a second press while it is open opens no second window', async () => {
    stop = startSettingsGear();
    gear().click();
    await vi.waitFor(() => expect(win()).not.toBeNull());
    gear().click();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelectorAll('[role="dialog"]#settings-window')).toHaveLength(1);
  });

  it('closing returns focus to the gear', async () => {
    stop = startSettingsGear();
    gear().click();
    await vi.waitFor(() => expect(win()).not.toBeNull());
    (document.getElementById('settings-close') as HTMLElement).click();
    expect(win()).toBeNull();
    expect(document.activeElement).toBe(gear());
  });

  it('the stop (the game load) closes an open window', async () => {
    stop = startSettingsGear();
    gear().click();
    await vi.waitFor(() => expect(win()).not.toBeNull());
    stop();
    expect(win()).toBeNull();
  });
});
