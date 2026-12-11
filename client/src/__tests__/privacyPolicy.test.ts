import { beforeEach, describe, expect, it } from 'vitest';
import {
  POLICY_ADSENSE_DISCLOSURE, POLICY_CONTACT, POLICY_SECTIONS, POLICY_TITLE, POLICY_UPDATED,
} from '../privacy/policyCopy.js';
import { privacyMarkup } from '../privacy/pageMarkup.js';

describe('privacy policy — structure', () => {
  it('carries a title and a stamped date', () => {
    expect(POLICY_TITLE.length).toBeGreaterThan(0);
    // The date must stay STAMPED (the file's own rule: it records when the
    // contents last changed), but pinning today's value would only force a test
    // edit on every future policy change without proving the stamp is current.
    expect(POLICY_UPDATED).toMatch(/\d{1,2} [A-Z][a-z]+ \d{4}$/);
  });

  it('every section still has a heading and body under it', () => {
    expect(POLICY_SECTIONS.length).toBeGreaterThan(0);
    for (const s of POLICY_SECTIONS) {
      expect(s.heading.trim().length, s.heading).toBeGreaterThan(0);
      const body = (s.paragraphs?.length ?? 0) + (s.bullets?.length ?? 0)
        + (s.trailing?.length ?? 0);
      expect(body, s.heading).toBeGreaterThan(0);
    }
  });
});

// The page as SERVED: the build string the site frame wraps (Story 13.4; the
// frame itself is pinned in `siteShell.test.ts`).
describe('privacy page, served', () => {
  const HOST_ID = 'privacy-host';
  const page = (): HTMLElement => document.getElementById(HOST_ID) as HTMLElement;

  beforeEach(() => {
    document.getElementById(HOST_ID)?.remove();
    document.body.insertAdjacentHTML('afterbegin', `<div id="${HOST_ID}">${privacyMarkup()}</div>`);
  });

  it('one h1 (the title), one section per policy section', () => {
    expect(page().querySelectorAll('h1')).toHaveLength(1);
    expect(page().querySelector('h1')?.textContent).toBe(POLICY_TITLE);
    expect(page().querySelectorAll('section')).toHaveLength(POLICY_SECTIONS.length);
  });

  it('renders the date line, the contact address and Google’s required AdSense disclosure', () => {
    expect(page().querySelector('.plain-date')?.textContent).toBe(POLICY_UPDATED);
    expect(page().textContent).toContain(POLICY_CONTACT);
    expect(page().textContent).toContain(POLICY_ADSENSE_DISCLOSURE);
  });
});
