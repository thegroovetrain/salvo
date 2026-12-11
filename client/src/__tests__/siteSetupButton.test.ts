// THE SETUP BUTTON (Story 13.5, site/setup.ts): a click loads the ship
// picker's chunk and opens it; Confirm repaints the button at once; a
// disabled button (queued, in a lobby) opens nothing. Structure only.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crawlableDocument } from '../seo/crawlable.js';
import { SITE_PAGES } from '../seo/site.js';
import { startSetupButton } from '../site/setup.js';
import { openPicker } from '../site/picker/index.js';

function frontDocument(): void {
  const page = SITE_PAGES.find((p) => p.key === 'front');
  if (page === undefined) throw new Error('front');
  const abs = join(process.cwd(), page.sourceSuffix.replace(/^\/client\//, ''));
  const html = crawlableDocument(readFileSync(abs, 'utf8'), abs, { version: '9.9.9', community: [] });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceWith(document.importNode(doc.body, true));
}

const picker = (): HTMLElement | null => document.getElementById('front-ship-picker');
const setup = (): HTMLElement => document.getElementById('setup-button') as HTMLElement;

let stop: () => void = () => undefined;

beforeEach(() => {
  localStorage.clear();
  frontDocument();
  stop = startSetupButton();
});

afterEach(() => {
  stop();
  if (picker() !== null) openPicker().close();
});

describe('the setup button', () => {
  it('opens the ship picker, and Confirm repaints the button', async () => {
    setup().click();
    await vi.waitFor(() => expect(picker()).not.toBeNull());
    const name = document.getElementById('front-ship-picker-name') as HTMLInputElement;
    name.value = 'Nemo';
    name.dispatchEvent(new Event('input'));
    (document.getElementById('front-ship-picker-confirm') as HTMLElement).click();
    expect(picker()).toBeNull();
    expect(document.getElementById('setup-callsign')?.textContent?.toUpperCase()).toBe('NEMO');
  });

  it('an emptied callsign leaves the button showing the ship only', async () => {
    (document.getElementById('setup-callsign') as HTMLElement).textContent = 'OLD';
    setup().click();
    await vi.waitFor(() => expect(picker()).not.toBeNull());
    const name = document.getElementById('front-ship-picker-name') as HTMLInputElement;
    name.value = '';
    name.dispatchEvent(new Event('input'));
    (document.getElementById('front-ship-picker-confirm') as HTMLElement).click();
    expect(document.getElementById('setup-callsign')?.textContent).toBe('');
  });

  it('does nothing while disabled', async () => {
    await import('../site/picker/index.js'); // the chunk is ready: only the guard keeps it shut
    setup().setAttribute('aria-disabled', 'true');
    setup().click();
    await new Promise((r) => setTimeout(r, 20));
    expect(picker()).toBeNull();
  });
});
