// THE WEBSITE'S WORDS (Story 13.4). Node-safe, no imports.
//
// Approved words are marked so; every other string here is a DRAFT from the
// design specs (or the agent's, where the spec has none) that Eric settles on
// the rendered page at build (design log 2026-12-07; spec R9). The served
// markup marks each draft with `DRAFT_MARK` beside it, and nothing else.

/** The HTML comment that marks a draft word in the served markup. */
export const DRAFT_MARK = '<!-- draft: Eric settles at build -->';

/** The wordmark: "HULLCRACKER" + ".io" (1.1-front.md § Wordmark). */
export const WORDMARK = { name: 'HULLCRACKER', tld: '.io' } as const;

/** Front's hero (1.1-front.md § Hero). */
export const FRONT = {
  /** Approved: the 13.1 home description. */
  headline: 'Naval battle royale in your browser.',
  /** Approved. */
  leadApproved: 'Last hull floating wins.',
  /** Draft (1.1 Open Q5). */
  leadDraft: 'Free, no download, no pay-to-win.',
  /** "{n} online" — Eric 2026-12-06: "— online" until a count arrives. */
  onlineLabel: 'online',
  onlineUnknown: '—',
  /** Draft. */
  howToPlay: 'How to play →',
} as const;

/** The 404 page (plain-pages.md § Pages: title, one line, navigation). All
 *  drafts. */
export const NOT_FOUND = {
  title: 'Page not found',
  line: 'There is nothing at this address.',
  home: 'Home',
  guide: 'The Guide',
} as const;

/** The top bar's controls. Drafts (the specs' own drafts where they name one). */
export const BAR = {
  play: 'PLAY',
  guideMenu: 'Guide topics',
  serverStatus: 'Server status',
  serverTitle: 'Servers',
  signIn: 'Sign in',
  settings: 'Settings',
  /** Today's game shows this word in the empty callsign field (ui/home.ts);
   *  the site shows it until a saved callsign is read (1.1 Open Q8). */
  callsignUnset: 'CALLSIGN',
} as const;

/** The reserved ad gutter's accessible name (ad-gutter.md). */
export const AD_LABEL = 'Advertisement';

/** The server tooltip's status words (AC 6: Online / Maintenance / Down — the
 *  AC's own words, not drafts), keyed by the `/liveness` row status. */
export const SERVER_STATUS = {
  online: 'Online',
  maintenance: 'Maintenance',
  down: 'Down',
} as const;

/** The tooltip's one row when the server list cannot be read (the fetch
 *  failed, or no game server is listed). DRAFT (states.md has no words for
 *  it); Eric settles it at build. The page script writes it, so it carries no
 *  `DRAFT_MARK` in the markup — this comment is its mark. */
export const SERVER_UNREADABLE = 'Server status unavailable';

/** A ping that cannot be measured (server-status.md: "—"). */
export const PING_UNKNOWN = '—';
