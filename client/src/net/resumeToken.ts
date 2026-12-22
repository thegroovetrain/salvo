// THE RESUME TOKEN (Story 6.7, Eric ruling R2) — the SDK's reconnection token,
// persisted so a PAGE REFRESH resumes the match instead of losing it.
//
// WHY THE REFRESH CASE NEEDED ANYTHING AT ALL: `room.reconnectionToken` lives on
// the Room object, so it dies with the tab's JS heap. The SDK's in-page
// auto-reconnect never notices (it still holds the Room), but a reload starts
// from nothing — which is why a refresh used to lose a live match outright while
// a wifi blip did not.
//
// `sessionStorage`, NOT `localStorage` (R2). It survives a refresh, is scoped
// PER TAB so a second tab cannot inherit a session it never held, and dies with
// the tab — tab-close resume was offered and declined. The server's 60s grace
// bounds the token's usefulness either way, so this is a SCOPING choice, not a
// credential-lifetime one.
//
// AND ROOT MEANS RESUME. There is no match URL (R0 — withdrawn): `hullcracker.io/`
// is the only address, so a reload of it can only mean "put me back". Leaving is
// the explicit act it has been since amendment 19 — the results modal's RETURN TO
// PORT or settings' ABANDON MATCH, *never ESC, never a page refresh*
// (`ui/settings.ts`). Every one of those deliberate exits clears this key, so a
// player who left can never be dragged back by a later reload.
//
// FAIL OPEN, like every other `hullcracker.*` key (ui/home.ts loadSavedName,
// net/connection.ts loadColorPref): blocked/private-mode storage throws on
// `getItem`/`setItem` itself, and a browser that cannot persist a token simply
// behaves the way the game did before this story.

/** sessionStorage key for the persisted reconnection token — the same
 *  `hullcracker.*` family as the name/class/color/horn/session keys. */
export const RESUME_TOKEN_KEY = 'hullcracker.resume';

/**
 * Is this a token the SDK could even try?
 *
 * `Client.reconnect()` splits on `:` and THROWS on anything that is not
 * `roomId:token` (verified in @colyseus/sdk 0.18.2 `build/Client.mjs`:131-134),
 * so the shape is checked here rather than discovered as an exception on the
 * boot path.
 * A malformed value reads as ABSENT — which is the same landing as an expired
 * one: the home screen.
 */
function wellFormed(raw: string | null): raw is string {
  if (raw === null) return false;
  const [roomId, token] = raw.split(':');
  return !!roomId && !!token;
}

/** The persisted reconnection token, or null when there is nothing to resume
 *  (absent key, malformed value, or storage we cannot read). */
export function loadResumeToken(): string | null {
  try {
    const raw = sessionStorage.getItem(RESUME_TOKEN_KEY);
    return wellFormed(raw) ? raw : null;
  } catch {
    return null; // blocked/private-mode storage — nothing to resume
  }
}

/**
 * Persist the token. Called on EVERY ack, not once at connect (ruling R9): a
 * successful in-page resume ROTATES the token server-side, so a write-once
 * client would carry a dead pre-resume token into the next refresh and fast-fail
 * deterministically on a session that was fully entitled to resume.
 */
export function saveResumeToken(token: string): void {
  if (!wellFormed(token)) return; // never persist something reconnect() would throw on
  try {
    sessionStorage.setItem(RESUME_TOKEN_KEY, token);
  } catch {
    // storage unavailable — a refresh simply loses the match, as it always did
  }
}

/** Forget the stored token — and the private flag, the game server's address,
 *  the queue picks and the game build's mount riding beside it. Called on ANY resume failure AND on every
 *  deliberate leave, so a departure can never be undone by a later reload. */
export function clearResumeToken(): void {
  try {
    sessionStorage.removeItem(RESUME_TOKEN_KEY);
    sessionStorage.removeItem(RESUME_PRIVATE_KEY);
    sessionStorage.removeItem(RESUME_ADDRESS_KEY);
    sessionStorage.removeItem(RESUME_QUEUES_KEY);
    sessionStorage.removeItem(RESUME_MOUNT_KEY);
  } catch {
    // storage unavailable — there was nothing to clear anyway
  }
}

// THE PRIVATE FLAG (cycle 167 review). Whether the live session came through a
// private lobby decides what a cohort collapse does — the front page, never the
// Standard queue (game/matchContext.ts `collapseHandBack`). It lives in the
// game's memory (`matchContext`),
// which a refresh wipes, so a reload during a private arena's boarding would
// resume the match as if it were Standard. It is persisted HERE, beside the
// token whose session it describes, with the same scope (per tab, dies with the
// tab), the same fail-open idiom, and the same lifetime: `clearResumeToken`
// takes it too.

/** sessionStorage key for "the session behind the resume token is private". */
export const RESUME_PRIVATE_KEY = 'hullcracker.resumePrivate';

/** Persist (true) or forget (false) the private flag. */
export function savePrivateMatch(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(RESUME_PRIVATE_KEY, '1');
    else sessionStorage.removeItem(RESUME_PRIVATE_KEY);
  } catch {
    // storage unavailable — a refresh simply forgets the session was private
  }
}

/** Was the session being resumed a private one? False when unknown. */
export function loadPrivateMatch(): boolean {
  try {
    return sessionStorage.getItem(RESUME_PRIVATE_KEY) === '1';
  } catch {
    return false;
  }
}

// THE GAME SERVER'S ADDRESS (Story 13.3). A match lives on ONE game server, and
// the token alone does not say which: the seat named it (`publicAddress`), and a
// reload has to go straight back there. So the address is persisted HERE, beside
// the token whose session it locates, with the same scope (per tab, dies with
// the tab), the same fail-open idiom and the same lifetime: `clearResumeToken`
// takes it too. A bare host[:port], no scheme.

/** sessionStorage key for "the game server the resume token belongs to". */
export const RESUME_ADDRESS_KEY = 'hullcracker.resumeAddress';

/** Persist the address a seat named — or forget it when the seat named none
 *  (so a stale address can never outlive the session it located). */
export function saveResumeAddress(address: string | undefined): void {
  try {
    if (address) sessionStorage.setItem(RESUME_ADDRESS_KEY, address);
    else sessionStorage.removeItem(RESUME_ADDRESS_KEY);
  } catch {
    // storage unavailable — a refresh simply loses the match, as it always did
  }
}

/** The game server the stored token belongs to, or null when none was kept. */
export function loadResumeAddress(): string | null {
  try {
    return sessionStorage.getItem(RESUME_ADDRESS_KEY);
  } catch {
    return null;
  }
}

// THE QUEUE PICKS (Story 13.5, R11). A collapse hands the captain back to the
// queues the match came from (game/matchContext.ts), which the seat named; a
// reload has no seat, so the picks are persisted beside the token, with its
// scope and its lifetime: `clearResumeToken` takes them too. The JSON and its
// validation are game/matchContext.ts's; this module owns only the key.

/** sessionStorage key for "the queues the session behind the token came from"
 *  (JSON QueuePick[]). */
export const RESUME_QUEUES_KEY = 'hullcracker.resumeQueues';

// THE GAME BUILD (Story 13.5 review, F4). The site chooses the game build by
// protocol (the seat names it), so the match may run on the PREVIOUS build
// while `/play/` serves the current one. A reload must come back on the build
// the match was mounted from, so the mount stores its own `mount.js` path here
// at seat time, with the token's scope and lifetime: `clearResumeToken` takes
// it too. Only a same-origin `/game/<commit>/mount.js` path is ever kept or
// read back.

/** sessionStorage key for "the game build the session behind the token runs
 *  on" (a `/game/<commit>/mount.js` path). */
export const RESUME_MOUNT_KEY = 'hullcracker.resumeMount';

/** Is this a game build's mount path: `/game/<commit>/mount.js`, the commit a
 *  plain token (the build's own rule, vite.config.ts) and never `.` / `..`? */
export function isGameMountPath(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const m = /^\/game\/([A-Za-z0-9._-]{1,64})\/mount\.js$/.exec(raw);
  return m !== null && m[1] !== '.' && m[1] !== '..';
}

/** Persist the mount path — or forget any kept one when this build has none
 *  (dev, a build served at `/`), so a stale path never outlives its session. */
export function saveResumeMount(path: string): void {
  try {
    if (isGameMountPath(path)) sessionStorage.setItem(RESUME_MOUNT_KEY, path);
    else sessionStorage.removeItem(RESUME_MOUNT_KEY);
  } catch {
    // storage unavailable — a reload comes back on the current build
  }
}

/** The kept mount path, or null when none (or not a game build's path). */
export function loadResumeMount(): string | null {
  try {
    const raw = sessionStorage.getItem(RESUME_MOUNT_KEY);
    return isGameMountPath(raw) ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Leave a room whose match will not be played here. The leave's ack can re-save
 * the token (net/connection.ts persists on every ack), so it is forgotten now
 * and again once the leave settles.
 */
export function leaveForGood(room: { leave: () => Promise<unknown> }): void {
  clearResumeToken();
  void room
    .leave()
    .catch(() => undefined)
    .finally(clearResumeToken);
}
