// THE WEBSITE'S WORDS (Story 13.4). Node-safe: no imports but a type.
//
// Approved words are marked so; every other string here is a DRAFT from the
// design specs (or the agent's, where the spec has none) that Eric settles on
// the rendered page at build (design log 2026-12-07; spec R9). The served
// markup marks each draft with `DRAFT_MARK` beside it, and nothing else.

import type { QueueState } from '@salvo/shared/metaApi';

/** The HTML comment that marks a draft word in the served markup. */
export const DRAFT_MARK = '<!-- draft: Eric settles at build -->';

/** The wordmark: "HULLCRACKER" + ".io" (1.1-front.md § Wordmark). */
export const WORDMARK = { name: 'HULLCRACKER', tld: '.io' } as const;

/** The big wordmark on Front's title screen: the game's home wordmark,
 *  "HULLCRACKER" + ".IO" (1.1-front.md § Title screen). */
export const TITLE_WORDMARK = { name: 'HULLCRACKER', tld: '.IO' } as const;

/** Front's fixed words (1.1-front.md). */
export const FRONT = {
  /** "{n} online" — Eric 2026-12-06: "— online" until a count arrives. */
  onlineLabel: 'online',
  onlineUnknown: '—',
} as const;

/** The game section, Eric's words (2026-12-10, epic-13 amendments 28 and 34):
 *  the label, the H2, his lines, then a link to How to Play (`link-action`:
 *  "How to play →", the original 1.1 spec's words). */
export const FRONT_GAME = {
  label: 'What is Hullcracker?',
  heading: 'Fast-paced, free-to-play naval battle royale in your browser.',
  lines: [
    'Many ships, one ocean, one winner. Sink or swim in this battle for supremacy.',
    'A nasty storm is closing in. Stay inside the ring or it will drown you.',
    'Last hull floating wins.',
  ],
  howToPlay: 'How to play →',
} as const;

/** The latest-updates section's label and its link to News
 *  (`front-updates-label`, `front-updates-all`). DRAFTS. */
export const FRONT_UPDATES_LABEL = 'Latest updates';
export const FRONT_UPDATES_ALL = 'All news';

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
  menu: 'Menu',
  serverStatus: 'Server status',
  serverTitle: 'Servers',
  signIn: 'Sign in',
  settings: 'Settings',
} as const;

/** The footer's copyright notice holder (Eric 2026-12-10, amendment 31: "footer
 *  needs a copyright notice"; Hullcracker.io as the approved privacy policy names
 *  the site's operator). The year is the build's. */
export const COPYRIGHT_HOLDER = 'Hullcracker.io';

/** The reserved ad gutter's accessible name (ad-gutter.md). */
export const AD_LABEL = 'Advertisement';

/** The server tooltip's status words (AC 6: Online / Maintenance / Down — the
 *  AC's own words, not drafts), keyed by the `/liveness` row status. */
export const SERVER_STATUS = {
  online: 'Online',
  maintenance: 'Maintenance',
  down: 'Down',
} as const;

/** The tooltip's first row: the Meta API itself (amendment 36, Eric's "where's
 *  the indicator of the API's status?"). */
export const API_ROW_NAME = 'API';

/** The tooltip's one row when the server list cannot be read (the fetch
 *  failed, or no game server is listed). DRAFT (states.md has no words for
 *  it); Eric settles it at build. The page script writes it, so it carries no
 *  `DRAFT_MARK` in the markup — this comment is its mark. */
export const SERVER_UNREADABLE = 'Server status unavailable';

/** A ping that cannot be measured (server-status.md: "—"). */
export const PING_UNKNOWN = '—';

/** The play slot's queued display (1.1-front.md § `front-top-bar-play`,
 *  play-slot.md). DRAFT. */
export const PLAY_SLOT = {
  /** The X's accessible name. */
  leave: 'Leave the queue',
  /** Between the wait and the count on line 2: "00:42 · 3/12" (amendment 39 l). */
  separator: '·',
} as const;

/** The queue's words, one per state (epic-13 amendment 39 b): Eric's words,
 *  verbatim and APPROVED (not drafts). The play slot's top line shows the
 *  current state's; `QUEUE_ERROR`'s go on the Play dialog's Let's go line
 *  (39 Q4); `SYNCHRONIZING`'s belong to the game's boarding screen. */
export const QUEUE_WORDS: Record<QueueState, string> = {
  QUEUE_JOINING: 'Joining queue...',
  SEARCHING: 'Searching for match...',
  EXPANDING_SEARCH: 'Expanding search...',
  FINALIZING_LOBBY: 'Finalizing lobby...',
  MATCH_FOUND: 'Match found!',
  WAITING_FOR_SERVER: 'Awaiting game server...',
  ALLOCATING_SERVER: 'Allocating server...',
  CONNECTING: 'Connecting to match...',
  SYNCHRONIZING: 'Synchronizing game state...',
  QUEUE_ERROR: 'Matchmaking failed. Please try again.',
};

/** The Play dialog (2.2-play-dialog.md, split C mock). DRAFTS, except
 *  `unreachable` and `atSea`: today's words for a Meta API that cannot be reached (the
 *  game's `connectErrorStatus`), reused verbatim (spec: today's failure
 *  strings). A refusal shows the response's own `error` words. */
export const PLAY_DIALOG = {
  title: 'Play',
  close: 'Close',
  matchmaking: 'Matchmaking',
  privateLobby: 'Private lobby',
  /** The captions over the kind row and the size ticks (Eric 2026-12-21, epic-13
   *  amendment 65: "Kind" -> "Queue Type", "Size" -> "Team Size"). */
  queueType: 'Queue Type',
  teamSize: 'Team Size',
  kinds: { casual: 'Casual', vsai: 'Vs AI' },
  sizes: { solo: 'Solo' },
  difficulty: 'Difficulty',
  difficulties: { easy: 'Easy', normal: 'Normal', hard: 'Hard' },
  go: "Let's go",
  createLabel: 'Create a lobby',
  create: 'Create',
  joinLabel: 'Join by code',
  join: 'Join',
  /** A button waiting on the server, in its own box (states.md § Busy). */
  busy: '…',
  unreachable: 'CONNECTION FAILED — IS THE SERVER RUNNING ON :2567?',
  /** Another tab holds the game's session lock (play/seaLock.ts): today's
   *  words, verbatim (app/sessionLock.ts). */
  atSea: 'ALREADY AT SEA IN ANOTHER TAB — CLOSE IT TO DEPLOY',
} as const;

/** The lobby page (3.4-lobby.md, the two-column mock). DRAFTS. */
export const LOBBY_PAGE = {
  title: 'Lobby',
  titleSuffix: ' — Hullcracker.io',
  codeLabel: 'Lobby code',
  copyCode: 'Copy lobby code',
  copyLink: 'Copy invite link',
  youAreHost: 'You are host',
  seedLabel: 'Map seed',
  seedPlaceholder: 'Optional',
  autofill: 'Autofill with bots',
  /** An empty berth, to the host (adds one Normal bot there). */
  addBot: '+ Add bot',
  /** A bot's berth (its tier beside it). */
  bot: 'BOT',
  /** The × on a berth: "Remove NOVA" / "Remove bot". */
  remove: 'Remove',
  /** The tier menu's label: "Bot difficulty". */
  botTier: 'Bot difficulty',
  start: 'Start now',
  ready: 'Ready',
  unready: 'Unready',
  leave: 'Leave',
  startHint: '2 captains or a bot required',
  aboard: 'aboard',
  startsIn: 'Starts in',
  host: 'Host',
  emptyBerth: '—',
  berths: 'Berths',
  /** A berth's state in text (3.4 § Accessibility). */
  isReady: 'ready',
  notReady: 'not ready',
} as const;

/** The guide's frame words (2.3-guide). DRAFTS. */
export const GUIDE = {
  crumb: 'Guide',
  sideLabel: 'Guide pages',
  /** The header over the ship pages (it has no page of its own). */
  ships: 'Ships',
  /** The smoke cloud's two rows in its upgrade table. */
  growthStart: 'Starting size',
  growthEnd: 'Final size',
} as const;

/** The News reader's list label. DRAFT. */
export const NEWS_LIST_LABEL = 'All posts';

/** "{Page} — Hullcracker.io" (plain-pages.md / 2.3-guide Page title, draft). */
export const PAGE_TITLE_SUFFIX = ' — Hullcracker.io';
