// A CONTENT PAGE'S MARKDOWN → ITS HTML (Story 13.7, AC 1, 3, 4, 11). Build
// time only (markdown-it never reaches the browser).
//
//   - `## Heading` → an H2 with a stable, unique id; the list of them is the
//     page's sub-navigation (`toc`), built from the headers (amendment 51 (3)).
//     A `#` in the body is an error (the title is the page's one H1), and so is
//     a heading that skips a level.
//   - The placeholders (`placeholders.ts`): `::: entry <lineId>` … `:::`,
//     `:::: upgrades <heading words>` … `::::` (four colons: it holds entries,
//     whose `:::` would otherwise close it), `{{ship <classId>}}` and
//     `{{link discord|reddit}}` on a line of their own, `{{km <name>}}`, `[[KEY]]`.
//   - Raw HTML is never let through (`html: false`); an HTML comment
//     `<!-- … -->` is a note to the editor and is dropped before rendering.
//   - Any unknown placeholder, card line, ship or distance name stops the
//     build with the file and line.

import MarkdownIt, { type StateBlock, type StateCore, type StateInline, type Token } from 'markdown-it';
import anchor from 'markdown-it-anchor';
import container from 'markdown-it-container';
import { unescapeHtml } from '../seo/escape.js';
import {
  distanceNames,
  entryClose,
  entryOpen,
  isCardLine,
  isDistanceName,
  isShipId,
  keyCap,
  kmPlaceholder,
  shipBlock,
  communityBlock,
  isCommunityService,
  upgradesOpen,
  UPGRADES_CLOSE,
} from './placeholders.js';

/** Where a body came from, for error messages. */
export interface SourceRef {
  /** Path under `client/content/`. */
  rel: string;
  /** The file line of the body's first line (1-based). */
  bodyLine: number;
}

/** One sub-navigation row: a `##` heading's words and its id. */
export interface TocEntry {
  text: string;
  id: string;
}

export interface RenderedBody {
  html: string;
  toc: TocEntry[];
  /** The first top-level paragraph's plain text ('' when there is none). */
  firstParagraph: string;
}

/** The meta description's length cap (design log row 24: ~155 characters). */
const DESCRIPTION_MAX = 155;

/** A heading's id: lowercase words joined by "-". */
export function headingSlug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'section'
  );
}

/** A build-stopping error at a body line (0-based). */
function failAt(src: SourceRef, line: number, message: string): never {
  throw new Error(`client/content/${src.rel}:${src.bodyLine + line}: ${message}`);
}

/** Drop `<!-- … -->` notes, keeping every line break (line numbers hold). */
export function stripComments(body: string): string {
  return body.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ''));
}

const PLACEHOLDER_RE = /\{\{([^{}]*)\}\}/g;
const FENCE_RE = /^\s*(`{3,}|~{3,})/;
const CONTAINER_RE = /^\s*(:{3,})\s*(.*)$/;

/** One `{{…}}` on a line. */
function checkPlaceholder(src: SourceRef, n: number, line: string, inner: string): void {
  const [name = '', arg = '', ...extra] = inner.trim().split(/\s+/);
  if (extra.length > 0 || arg === '') failAt(src, n, `"{{${inner}}}" takes one word after its name`);
  if (name === 'km') {
    if (!isDistanceName(arg)) failAt(src, n, `unknown distance "${arg}" (known: ${distanceNames().join(', ')})`);
  } else if (Object.hasOwn(BLOCKS, name)) {
    const block = BLOCKS[name as BlockName];
    if (!block.known(arg)) failAt(src, n, `unknown ${block.what} "${arg}"`);
    if (line.trim() !== `{{${inner}}}`) failAt(src, n, `{{${name} …}} goes on a line of its own`);
  } else {
    failAt(src, n, `unknown placeholder "{{${inner}}}" (known: {{ship …}}, {{link …}}, {{km …}})`);
  }
}

/** One `:::` line. */
function checkContainer(src: SourceRef, n: number, params: string): void {
  if (params === '') return; // a closing fence
  const [name, ...rest] = params.split(/\s+/);
  if (name === 'entry') {
    if (rest.length !== 1 || !isCardLine(rest[0])) failAt(src, n, `unknown card line "${rest.join(' ')}" in "::: entry"`);
  } else if (name === 'upgrades') {
    if (rest.length === 0) failAt(src, n, '":::: upgrades" needs its heading words');
  } else {
    failAt(src, n, `unknown block "::: ${name}" (known: entry, upgrades)`);
  }
}

/** Every placeholder in the body, checked line by line (code fences skipped). */
export function checkPlaceholders(body: string, src: SourceRef): void {
  let fenced = false;
  body.split('\n').forEach((line, n) => {
    if (FENCE_RE.test(line)) fenced = !fenced;
    if (fenced) return;
    const c = CONTAINER_RE.exec(line);
    if (c !== null) checkContainer(src, n, c[2].trim());
    for (const m of line.matchAll(PLACEHOLDER_RE)) checkPlaceholder(src, n, line, m[1]);
    const rest = line.replace(PLACEHOLDER_RE, '');
    if (rest.includes('{{') || rest.includes('}}')) failAt(src, n, 'an unclosed "{{ … }}" placeholder');
  });
}

// --- markdown-it -----------------------------------------------------------

/** The placeholders that are a block on a line of their own: what each draws
 *  and how its word is checked. `{{link discord}}` / `{{link reddit}}` draw the
 *  community link the build's settings give (nothing when unset: Eric ruling
 *  R3), for the Contact page (Eric 2026-12-11: "Where are the links to discord
 *  and reddit?"). */
const BLOCKS = {
  ship: { what: 'ship', known: isShipId, draw: (arg: string) => (isShipId(arg) ? shipBlock(arg) : '') },
  link: { what: 'community link (known: discord, reddit)', known: isCommunityService, draw: communityBlock },
} as const;
type BlockName = keyof typeof BLOCKS;

/** `{{ship id}}` / `{{link service}}` on its own line: a block. */
function blockRule(state: StateBlock, startLine: number, _endLine: number, silent: boolean): boolean {
  const line = state.src.slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine]).trim();
  const m = /^\{\{\s*(ship|link)\s+(\S+)\s*\}\}$/.exec(line);
  if (m === null) return false;
  if (silent) return true;
  const t = state.push('hc_block', m[1], 0);
  t.info = m[2];
  t.map = [startLine, startLine + 1];
  t.block = true;
  state.line = startLine + 1;
  return true;
}

/** `[[KEY]]` inline: a key cap. */
function kbdRule(state: StateInline, silent: boolean): boolean {
  const { src, pos } = state;
  if (!src.startsWith('[[', pos)) return false;
  const end = src.indexOf(']]', pos + 2);
  const key = end === -1 ? '' : src.slice(pos + 2, end).trim();
  if (key === '' || key.includes('[')) return false;
  if (!silent) state.push('kbd', 'kbd', 0).content = key;
  state.pos = end + 2;
  return true;
}

/** `{{km name}}` inline: a distance. */
function kmRule(state: StateInline, silent: boolean): boolean {
  const { src, pos } = state;
  if (!src.startsWith('{{', pos)) return false;
  const m = /^\{\{\s*km\s+(\S+)\s*\}\}/.exec(src.slice(pos));
  if (m === null) return false;
  if (!silent) state.push('km', '', 0).content = m[1];
  state.pos += m[0].length;
  return true;
}

/** What the container renderers need while rendering one body. */
interface Env {
  /** The entries open, innermost last. */
  entries: string[];
  [key: string | symbol]: unknown;
}

/** The level each entry / upgrades heading takes: one under the heading it
 *  sits in (an entry in an upgrades box: one under the box's heading). */
function levelsRule(state: StateCore): void {
  let last = 1;
  const boxes: number[] = [];
  for (const t of state.tokens) {
    if (t.type === 'heading_open') last = Number(t.tag.slice(1));
    else if (t.type === 'container_upgrades_open') boxes.push((t.meta = { level: Math.min(last + 1, 6) }).level);
    else if (t.type === 'container_upgrades_close') boxes.pop();
    else if (t.type === 'container_entry_open') t.meta = { level: Math.min((boxes.at(-1) ?? last) + 1, 6) };
  }
}

/** The body's first block, when a paragraph, is the page's lead. */
function leadRule(state: StateCore): void {
  if (state.tokens[0]?.type === 'paragraph_open') state.tokens[0].attrJoin('class', 'lead');
}

function makeMd() {
  const md = new MarkdownIt('default', { html: false, linkify: false, typographer: false });
  md.block.ruler.before('paragraph', 'hc_block', blockRule, { alt: ['paragraph'] });
  md.inline.ruler.before('link', 'kbd', kbdRule);
  md.inline.ruler.before('emphasis', 'km', kmRule);
  md.renderer.rules.hc_block = (tokens, idx) => BLOCKS[tokens[idx].tag as BlockName].draw(tokens[idx].info);
  md.renderer.rules.kbd = (tokens, idx) => keyCap(tokens[idx].content);
  md.renderer.rules.km = (tokens, idx) => kmPlaceholder(tokens[idx].content);
  md.use(container, 'entry', {
    validate: (params: string) => /^entry\s+\S+$/.test(params.trim()),
    render(tokens: Token[], idx: number, _o: unknown, env: Env): string {
      const t = tokens[idx];
      if (t.nesting === 1) {
        const id = t.info.trim().split(/\s+/)[1];
        env.entries.push(id);
        return entryOpen(id, (t.meta as { level: number }).level);
      }
      return entryClose(env.entries.pop() ?? '');
    },
  });
  md.use(container, 'upgrades', {
    validate: (params: string) => /^upgrades\s+\S/.test(params.trim()),
    render(tokens: Token[], idx: number): string {
      const t = tokens[idx];
      if (t.nesting !== 1) return UPGRADES_CLOSE;
      return upgradesOpen(t.info.trim().replace(/^upgrades\s+/, ''), (t.meta as { level: number }).level);
    },
  });
  md.use(anchor, { level: 2, slugify: headingSlug, tabIndex: false });
  md.core.ruler.push('hc_levels', levelsRule);
  md.core.ruler.push('hc_lead', leadRule);
  return md;
}

type Md = ReturnType<typeof makeMd>;

let shared: Md | null = null;
const markdown = (): Md => (shared ??= makeMd());

/** Text of an inline token, as a reader sees it (tags dropped). */
function plainText(md: Md, inline: Token | undefined): string {
  if (inline === undefined) return '';
  const html = md.renderer.renderInline(inline.children ?? [], md.options, { entries: [] } satisfies Env);
  return unescapeHtml(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

/** The headings: one `#` is an error, and no heading may skip a level. */
function checkHeadings(tokens: Token[], src: SourceRef): void {
  let last = 1;
  for (const t of tokens) {
    if (t.type !== 'heading_open') continue;
    const level = Number(t.tag.slice(1));
    const line = t.map?.[0] ?? 0;
    if (level === 1) failAt(src, line, 'a "#" heading: the page title is its one H1, so start at "##"');
    if (level > last + 1) failAt(src, line, `a "${'#'.repeat(level)}" heading skips a level (the one before is "${'#'.repeat(last)}")`);
    last = level;
  }
}

/** The `##` rows of the sub-navigation. */
function tocOf(md: Md, tokens: Token[]): TocEntry[] {
  const out: TocEntry[] = [];
  tokens.forEach((t, i) => {
    if (t.type === 'heading_open' && t.tag === 'h2') out.push({ text: plainText(md, tokens[i + 1]), id: String(t.attrGet('id') ?? '') });
  });
  return out;
}

/** Render one body. Throws (file + line) on anything it cannot draw. */
export function renderBody(body: string, src: SourceRef): RenderedBody {
  const md = markdown();
  const text = stripComments(body);
  checkPlaceholders(text, src);
  const env: Env = { entries: [] };
  const tokens = md.parse(text, env);
  checkHeadings(tokens, src);
  let html: string;
  try {
    html = md.renderer.render(tokens, md.options, env);
  } catch (e) {
    throw new Error(`client/content/${src.rel}: ${(e as Error).message}`);
  }
  const at = tokens.findIndex((t) => t.type === 'paragraph_open' && t.level === 0);
  const first = at === -1 ? '' : plainText(md, tokens[at + 1]);
  return { html, toc: tocOf(md, tokens), firstParagraph: first };
}

/** The meta description from a page's first paragraph: its first sentence,
 *  cut at a word to ~155 characters (design log row 24, amendment 51 (8)). */
export function firstSentence(text: string): string {
  const m = /^.*?[.!?](?=\s|$)/.exec(text);
  const sentence = (m === null ? text : m[0]).trim();
  if (sentence.length <= DESCRIPTION_MAX) return sentence;
  const cut = sentence.slice(0, DESCRIPTION_MAX - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 1)).trimEnd()}…`;
}
