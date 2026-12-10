// THE PRIVACY PAGE, AS ITS ONE BUILD STRING (Story 7.2, Eric ruling R8;
// Story 13.1; Story 13.4: re-hosted in the website's plain frame).
//
// The policy's text column, built ONCE at build time: `seo/crawlable.ts`
// writes it into `dist/privacy/index.html` inside the site frame
// (`site/document.ts`), so the served HTML IS the policy. Plain semantic
// elements styled by the site stylesheet; THE TEXT IS UNCHANGED (its old
// "BACK TO PORT" link and ESC binding retired with the game's page chrome —
// the top bar replaces them). Pure and Node-safe: the copy, nothing else.

import { escapeHtml } from '../seo/escape.js';
import { POLICY_SECTIONS, POLICY_TITLE, POLICY_UPDATED, type PolicySection } from './policyCopy.js';

const p = (text: string): string => `<p>${escapeHtml(text)}</p>`;

/** One policy section → its h2, paragraphs, bullets, then trailing prose. */
function sectionBlock(section: PolicySection): string {
  const parts = [`<h2>${escapeHtml(section.heading)}</h2>`, ...(section.paragraphs ?? []).map(p)];
  if (section.bullets !== undefined) {
    parts.push(`<ul>${section.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`);
  }
  parts.push(...(section.trailing ?? []).map(p));
  return `<section>${parts.join('')}</section>`;
}

/** The privacy page's text column, as served: title, date line, sections. */
export function privacyMarkup(): string {
  return (
    `<h1 class="h-page">${escapeHtml(POLICY_TITLE)}</h1>` +
    `<p class="plain-date">${escapeHtml(POLICY_UPDATED)}</p>` +
    POLICY_SECTIONS.map(sectionBlock).join('')
  );
}
