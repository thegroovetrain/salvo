// The LIVE DATA (Story 6.6; pushed since epic-13 amendment 37) — the client half
// of the Meta API's `GET /liveness/stream`. It answers the only question the
// port could not answer before: is anyone here, and is a Standard match about
// to start? The page holds ONE server-sent-events stream; the Meta API pushes a
// payload when it changes. NOTHING HERE POLLS: the only repeated requests are
// reconnects after a dropped stream (Eric: "i don't want the page making
// repeated requests").
//
// IT ASKS THE META API (Story 13.3, AC 18) — the one program that sees the
// queue, the lobbies and every game server — through `metaFetch`, like every
// other request before a match.
//
// THIS IS A REAL FETCH, NOT THE `probeServer` NO-CORS PING. `probeServer`
// (net/connection.ts) deliberately uses `mode:'no-cors'` because it only needs
// to know whether the Meta API answered AT ALL — an opaque response is enough
// for a health light and reads no body. This one reads the stream, so it is a
// normal CORS request, which the Meta API allows from the Portal's origin.
//
// EVERYTHING HERE FAILS SAFE. A network error, a non-2xx, a stall, a dropped
// stream, or an event whose payload does not hold ALL resolve to `null` —
// "unavailable" — and nothing in this module ever throws into the home
// screen. The home renders no liveness block in that case (the mode buttons
// carry nothing at all since 2026-08-19 — epic-6 amendment 50), and the deploy
// doors stay fully usable: the port must never be blocked, delayed or
// error-toasted by a decorative-until-it-arrives number.
//
// THE COUNTDOWN'S CLOCK. The payload carries an ABSOLUTE `queue.deadlineAt` (so
// a client can tick a smooth countdown between 10s polls) plus `serverNow` (so a
// wrong client clock cannot corrupt it). `localizeDeadline()` folds the two
// together ONCE, at the boundary, rewriting `deadlineAt` into the CLIENT's own
// epoch. Doing the correction here rather than in the UI keeps the skew explicit
// and keeps exactly one place that knows about it.
//
// NOTE (Eric rulings 2026-08-18 and 2026-08-19): `deadlineAt` lost its consumer
// when the SOLO sub-line stopped counting down, and as of epic-6 amendment 50 the
// sub-line is DELETED — so it is now the WHOLE `queue` block, not just
// `deadlineAt`, that has no client reader at all. The localization is retained
// because it is a property of the PAYLOAD's contract, not of one reader: the
// field is on the wire, absolute, and in the server's epoch, and any future
// reader that takes it raw is wrong. (The queue modal's countdown is fed by the
// live queue status push instead, which carries a RELATIVE `startsInMs`.)
//
// CONSEQUENCE, LEDGERED NOT TAKEN: `parseLiveness` still fails the WHOLE payload
// closed when `queue` is malformed (`isQueue` below), so a server that reshapes
// a block nothing renders would blank PLAYERS ONLINE / LIVE GAMES. Relaxing that
// contradicts this module's ratified all-or-nothing guard, and deleting the block
// is a wire decision — both need a ruling. See deferred-work.md.
//
// THE OPEN STREAM IS THE TAB'S PRESENCE. Since Eric's 2026-08-18 widening of
// `playersOnline` to include home-screen viewers, the stream carries this tab's
// ephemeral presence id as `?c=`, and the Meta API keeps it counted while the
// stream is open — see `presenceId` below.

import type { LivenessPayload, LivenessServer } from '@salvo/shared';
import { LIVENESS_EVENT, LIVENESS_HEARTBEAT_MS, LIVENESS_STREAM_PATH, LIVENESS_UNAVAILABLE_EVENT, drainSse } from '@salvo/shared/metaApi';
import { isGameAddress, metaFetch } from './meta.js';

// --- the presence id (Eric ruling 2026-08-18) ---------------------------------

/**
 * THIS TAB'S EPHEMERAL PRESENCE ID — the `c` query parameter on the live
 * stream.
 *
 * `playersOnline` now counts home-screen viewers, and a player standing in port
 * holds no room and no socket, so the driver cannot see them. THE OPEN STREAM
 * IS THE PRESENCE: while it is open the Meta API keeps this id in its presence
 * set (meta/src/liveStreams.ts), the count is the live size of that set, and a
 * closed tab drops out on the TTL by itself. No extra request exists, and there
 * is nothing to unsubscribe.
 *
 * IT IS ANONYMOUS BY CONSTRUCTION AND MUST STAY THAT WAY. It is a fresh random
 * value per tab, held in memory only: NOT the callsign, NOT the colour
 * preference, NOT anything in localStorage, and deliberately NOT persisted —
 * persisting it would make it a device identifier, and a per-tab value is also
 * the correct granularity, since two tabs are two viewers.
 *
 * THIS IS A STATEMENT ABOUT THIS ENDPOINT, NOT A PROJECT-WIDE VOW (Story 7.2,
 * Eric ruling R3). Story 7.2 ships consent-gated GA4, whose `client_id` IS a
 * persisted device identifier — the exact thing this comment refuses. The two
 * do not contradict: nothing here changed and this counter still persists
 * nothing. (Since Story 7.4 the GA4 tag loads at boot under Consent Mode
 * ADVANCED, and what it may STORE is governed by consent signals — Google's own
 * CMP in the EEA/UK/CH, the settings ANALYTICS row everywhere. That widened what
 * GA4 does, and left this endpoint byte-identical.) What the ruling settled is that the
 * player may choose to be identified for analytics; what this paragraph settles
 * is that the population counter never asks. See the privacy policy, which
 * names the GA4 cookie explicitly, and epic-7 amendment 14.
 */
let presenceIdCache: string | null = null;

/** A random id, degrading through three tiers so this can never throw or return
 *  an empty string: `randomUUID` (every current browser and jsdom ≥22), then
 *  `getRandomValues` (older secure contexts), then a clock+`Math.random`
 *  fallback. The fallback's collision odds do not matter — an occasional
 *  collision undercounts by one, which is strictly better than a poll that
 *  crashes and takes the whole register with it. */
function makePresenceId(): string {
  const c: Partial<Crypto> | undefined = globalThis.crypto;
  try {
    if (typeof c?.randomUUID === 'function') return c.randomUUID();
    if (typeof c?.getRandomValues === 'function') {
      const bytes = c.getRandomValues(new Uint8Array(16));
      return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // an insecure context, or a hostile shim — fall through
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/** This tab's presence id, minted ONCE and stable for the tab's whole life (a
 *  new id per poll would count one viewer as six a minute). */
export function presenceId(): string {
  if (presenceIdCache === null) presenceIdCache = makePresenceId();
  return presenceIdCache;
}

/** The stream's PATH on the Meta API (`metaFetch` supplies the origin).
 *
 *  It carries the tab's presence id as `c` — see `presenceId`. Encoded even
 *  though every generator above is URL-safe: the encoding is what keeps that
 *  true if the fallback is ever changed. */
export function livenessPath(countMe = true): string {
  // `countMe: false` READS the register without CLAIMING a place in it. The one
  // caller is the pooled wait (Eric ruling 2026-08-18): the player keeps seeing
  // a live count, but the server already counts them through their queue-room
  // socket, so also beaconing as a home-screen viewer would count one person
  // twice and read `2` to somebody sitting alone in the pool. The route serves
  // a `c`-less request normally and simply records nobody.
  return countMe ? `${LIVENESS_STREAM_PATH}?c=${encodeURIComponent(presenceId())}` : LIVENESS_STREAM_PATH;
}

// --- the shape guard (pure, tested) ------------------------------------------

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** `deadlineAt` is nullable BY CONTRACT (null = unarmed), so null passes here
 *  while `undefined`/NaN/'123' do not. */
function finiteOrNull(v: unknown): boolean {
  return v === null || finite(v);
}

function isModeCount(v: unknown): boolean {
  if (v === null || typeof v !== 'object') return false;
  const m = v as { players?: unknown; games?: unknown };
  return finite(m.players) && finite(m.games);
}

/** `queue: null` is the NORMAL empty state (the room auto-disposes), so it is
 *  valid; a queue object with a missing or non-numeric field is not. */
function isQueue(v: unknown): boolean {
  if (v === null) return true;
  if (typeof v !== 'object') return false;
  const q = v as { pooled?: unknown; min?: unknown; cap?: unknown; deadlineAt?: unknown };
  return finite(q.pooled) && finite(q.min) && finite(q.cap) && finiteOrNull(q.deadlineAt);
}

function isModes(v: unknown): boolean {
  if (v === null || typeof v !== 'object') return false;
  const m = v as { standard?: unknown; soloVsAi?: unknown };
  return isModeCount(m.standard) && isModeCount(m.soloVsAi);
}

const SERVER_STATUSES: ReadonlySet<unknown> = new Set<LivenessServer['status']>(['online', 'maintenance', 'down']);

/** A server row is a label, a KNOWN status and a BARE address (the seat's own
 *  rule): the site builds a ping URL from `address`, so anything carrying a
 *  scheme, credentials or a query is refused, never trusted. */
function isServerRow(v: unknown): boolean {
  if (v === null || typeof v !== 'object') return false;
  const r = v as { name?: unknown; status?: unknown; address?: unknown };
  return typeof r.name === 'string' && r.name !== '' && SERVER_STATUSES.has(r.status) && isGameAddress(r.address);
}

/** The server list (Story 13.4) under the same all-or-nothing rule as every
 *  other block: one malformed row — or no list at all — fails the WHOLE
 *  payload, because a tooltip naming a server that is not there is the
 *  `PLAYERS ONLINE: NaN` of the server list. (An empty list is valid: no
 *  game server is up.) */
function isServers(v: unknown): boolean {
  return Array.isArray(v) && v.every(isServerRow);
}

/** The longest `apiName` taken — the Meta API's registry caps a game server's
 *  name the same way. */
const API_NAME_MAX = 128;

function isApiName(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '' && v.length <= API_NAME_MAX;
}

/** The optional `apiName` (epic-13 amendment 36 (b)) is a label, not a count:
 *  a malformed one is DROPPED and the rest of the payload stands (the API row
 *  then reads its fallback), never a failed read. */
function withApiName(p: LivenessPayload): LivenessPayload {
  if (p.apiName === undefined || isApiName(p.apiName)) return p;
  const rest = { ...p };
  delete rest.apiName;
  return rest;
}

/**
 * STRICT shape guard: a payload is either wholly trustworthy or it is
 * `null` (unavailable). There is no partial render — a home screen showing
 * `PLAYERS ONLINE: NaN` is worse than one showing nothing, and a
 * non-conforming server (an old deploy, a proxy's error page, a captive
 * portal's HTML) must resolve to the same silent absence as an outage.
 */
export function parseLiveness(raw: unknown): LivenessPayload | null {
  if (raw === null || typeof raw !== 'object') return null;
  const p = raw as { playersOnline?: unknown; liveGames?: unknown; serverNow?: unknown; queue?: unknown; modes?: unknown; servers?: unknown };
  if (!finite(p.playersOnline) || !finite(p.liveGames) || !finite(p.serverNow)) return null;
  if (!isQueue(p.queue) || !isModes(p.modes) || !isServers(p.servers)) return null;
  return withApiName(raw as LivenessPayload);
}

// --- clock skew (pure, tested) -----------------------------------------------

/** How far AHEAD of this client's clock the server's clock runs, in ms, at the
 *  instant the payload was received. Negative when the client is ahead. */
export function skewOffsetMs(p: LivenessPayload, receivedAtMs: number): number {
  return p.serverNow - receivedAtMs;
}

/**
 * Rewrite `queue.deadlineAt` from the SERVER's epoch into THIS CLIENT's, so a
 * countdown taken as `deadlineAt - Date.now()` is correct even on a machine
 * whose clock is minutes off. Returns the payload untouched when there is no
 * deadline to move (no queue room, or an unarmed pool), and never mutates.
 */
export function localizeDeadline(p: LivenessPayload, receivedAtMs: number): LivenessPayload {
  const q = p.queue;
  if (q === null || q.deadlineAt === null) return p;
  return { ...p, queue: { ...q, deadlineAt: q.deadlineAt - skewOffsetMs(p, receivedAtMs) } };
}

// --- the stream (epic-13 amendment 37: pushed, never polled) -------------------

/**
 * THE STREAM'S CLOCKS, in ms. Transport only. A dropped stream is re-opened
 * after a delay starting at `retryFirst` and doubling with each failure up to
 * `retryMax`, every wait drawn at random from [0, delay] (full jitter, so a
 * Meta API restart is not met by every tab at once). The delay goes back to
 * `retryFirst` only once a connection delivered a payload: a stream that
 * answers 200 and then ends or stalls without one is a failure like any other.
 * An open stream never re-asks — the Meta API pushes a change (or
 * `unavailable`, which keeps the stream), and its heartbeat keeps the line
 * from looking stalled.
 *
 * A HIDDEN TAB LETS GO (Eric 2026-12-20). Once the tab has been hidden for
 * `hiddenGrace` the stream is closed (`null` is published) and nothing is
 * re-asked while it stays hidden; a forgotten background tab no longer holds a
 * Meta API connection and a place in "online" for days. The moment the tab is
 * visible again the stream reopens at once, with no backoff wait. A shorter
 * hide changes nothing.
 */
export const LIVENESS_STREAM = {
  /** The stream must answer (its headers) this soon. */
  connectTimeout: 5000,
  /** An open stream that goes this long without a byte is treated as dropped:
   *  three of the Meta API's heartbeats. */
  stallTimeout: LIVENESS_HEARTBEAT_MS * 3,
  retryFirst: 1000,
  retryMax: 30_000,
  /** A tab hidden this long lets go of the stream; it reopens as soon as the
   *  tab is visible (Eric 2026-12-20: 5 minutes). */
  hiddenGrace: 5 * 60_000,
} as const;

export interface LivenessStream {
  /** Close the stream, stop reconnecting, and publish nothing more.
   *  Idempotent. */
  stop(): void;
}

export interface LivenessStreamOpts {
  /**
   * Whether this stream is this tab's home-screen PRESENCE (`?c=`) or merely
   * READS. Default true. The pooled wait passes false: the queue already counts
   * that player, so being present here too would count them twice (Eric ruling
   * 2026-08-18).
   */
  countMe?: boolean;
  /** Injected in tests — the client clock the skew correction is taken against. */
  now?: () => number;
  /** Injected in tests — the tab's visibility. Default: `document`'s; null (or
   *  no `document`) means the stream never lets go. */
  visibility?: PageVisibility | null;
}

/** Whether the tab is hidden, and a way to hear when that changes. */
export interface PageVisibility {
  isHidden(): boolean;
  /** Returns the unsubscribe. */
  onChange(listener: () => void): () => void;
}

/** The page's own visibility, or null where there is no `document`. */
function documentVisibility(): PageVisibility | null {
  if (typeof document === 'undefined') return null;
  return {
    isHidden: () => document.hidden,
    onChange(listener) {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
  };
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

/** One event's payload: parsed and shape-checked, else null (unavailable). */
function eventPayload(data: string): LivenessPayload | null {
  try {
    return parseLiveness(JSON.parse(data));
  } catch {
    return null;
  }
}

/** Publish one event off the stream: a payload (null when malformed), or
 *  null for `unavailable` — the stream stays open either way. Returns whether
 *  it was a good payload. */
function onEvent(event: { event: string; data: string }, publish: (p: LivenessPayload | null) => void): boolean {
  if (event.event === LIVENESS_UNAVAILABLE_EVENT) publish(null);
  if (event.event !== LIVENESS_EVENT) return false;
  const payload = eventPayload(event.data);
  publish(payload);
  return payload !== null;
}

/** Read events off an open stream, publishing each payload, until it ends. */
async function readStream(body: ReadableStream<Uint8Array>, signal: AbortSignal, publish: (p: LivenessPayload | null) => void, alive: () => void): Promise<void> {
  const reader = body.getReader();
  // An abort (stop, a stall) ends the read even where the body ignores it.
  signal.addEventListener('abort', () => void reader.cancel().catch(() => undefined), { once: true });
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    alive();
    const drained = drainSse(buffer + decoder.decode(value, { stream: true }));
    buffer = drained.rest;
    for (const event of drained.events) onEvent(event, publish);
  }
}

/** Open the stream once and follow it until it drops (or `stop`). Returns
 *  whether it delivered a payload, so only a stream that worked resets the
 *  backoff. */
async function streamOnce(path: string, cancel: AbortSignal, publishRaw: (p: LivenessPayload | null) => void): Promise<boolean> {
  let delivered = false;
  const publish = (p: LivenessPayload | null): void => {
    if (p !== null) delivered = true;
    publishRaw(p);
  };
  const ctrl = new AbortController();
  const abort = (): void => ctrl.abort();
  cancel.addEventListener('abort', abort);
  let watchdog = setTimeout(abort, LIVENESS_STREAM.connectTimeout);
  const alive = (): void => {
    clearTimeout(watchdog);
    watchdog = setTimeout(abort, LIVENESS_STREAM.stallTimeout);
  };
  try {
    const res = await metaFetch(path, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok || res.body === null) return false;
    alive();
    await readStream(res.body, ctrl.signal, publish, alive);
  } catch {
    // network error, abort, stall: the stream dropped
  } finally {
    clearTimeout(watchdog);
    cancel.removeEventListener('abort', abort);
    ctrl.abort(); // whatever is left of the response is not wanted
  }
  return delivered;
}

/** One reconnect wait: jittered within [delay/2, delay], so tabs never reconnect in step and the wait never collapses toward zero. */
function jittered(delay: number): number {
  return delay / 2 + Math.random() * (delay / 2);
}

/**
 * The hidden-tab gate. Each "wanted period" has its own AbortController: a tab
 * hidden for `hiddenGrace` PARKS (the period is aborted, which ends the open
 * request or the backoff sleep), and turning visible RESUMES (a fresh period,
 * and the parked loop is woken). `dispose` (stop) clears the timer, drops the
 * listener and wakes a parked loop so it can end.
 */
interface HiddenGate {
  /** The current period's signal: aborted on park and on stop. */
  signal(): AbortSignal;
  /** Resolves at once unless parked; else when visible again (or stopped). */
  whileParked(): Promise<void>;
  dispose(): void;
}

function makeHiddenGate(cancel: AbortSignal, visibility: PageVisibility | null): HiddenGate {
  let period = new AbortController();
  let parked = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wake: (() => void) | null = null;
  const endPeriod = (): void => period.abort();
  cancel.addEventListener('abort', endPeriod);
  const park = (): void => {
    timer = undefined;
    // A page woken from sleep can run an overdue timer before its
    // `visibilitychange`: a tab already visible again is not parked.
    if (visibility?.isHidden() !== true) return;
    parked = true;
    period.abort();
  };
  const resume = (): void => {
    parked = false;
    period = new AbortController();
    wake?.();
    wake = null;
  };
  const onChange = (): void => {
    if (visibility?.isHidden()) {
      if (timer === undefined && !parked) timer = setTimeout(park, LIVENESS_STREAM.hiddenGrace);
      return;
    }
    clearTimeout(timer);
    timer = undefined;
    if (parked) resume();
  };
  const unsubscribe = visibility?.onChange(onChange);
  onChange(); // a tab that opens hidden starts the clock at once
  return {
    signal: () => period.signal,
    whileParked: () => (parked && !cancel.aborted ? new Promise<void>((r) => (wake = r)) : Promise.resolve()),
    dispose(): void {
      clearTimeout(timer);
      unsubscribe?.();
      cancel.removeEventListener('abort', endPeriod);
      period.abort();
      wake?.();
      wake = null;
    },
  };
}

/** The reconnect loop: follow the stream, publish null when it drops, wait out
 *  the backoff; while parked, wait for the tab to come back, then connect at
 *  once with the backoff reset. */
async function followStream(path: string, cancel: AbortSignal, gate: HiddenGate, publish: (p: LivenessPayload | null) => void): Promise<void> {
  let delay: number = LIVENESS_STREAM.retryFirst;
  while (!cancel.aborted) {
    const signal = gate.signal();
    if (await streamOnce(path, signal, publish)) delay = LIVENESS_STREAM.retryFirst;
    publish(null);
    if (!signal.aborted) {
      await sleep(jittered(delay), signal);
      delay = Math.min(delay * 2, LIVENESS_STREAM.retryMax);
    }
    if (signal.aborted) {
      await gate.whileParked();
      delay = LIVENESS_STREAM.retryFirst;
    }
  }
}

/**
 * Follow the Meta API's live stream (`GET /liveness/stream`) for as long as the
 * caller wants it. Each pushed payload is published (its deadline localized to
 * this client's clock); an `unavailable` event, a dropped stream or one that
 * cannot be opened is published as `null` (unavailable) — a dropped one is
 * re-opened with jittered backoff. Those
 * reconnects are the ONLY repeated requests: an open stream asks nothing.
 * A tab hidden for `hiddenGrace` lets the stream go until it is visible again.
 * Read with `fetch` (not `EventSource`) so the dev key rides a header.
 */
export function startLivenessStream(
  onLiveness: (payload: LivenessPayload | null) => void,
  opts: LivenessStreamOpts = {},
): LivenessStream {
  const cancel = new AbortController();
  const path = livenessPath(opts.countMe ?? true);
  const now = opts.now ?? ((): number => Date.now());
  const publish = (raw: LivenessPayload | null): void => {
    if (cancel.signal.aborted) return; // stopped: paint nothing
    try {
      onLiveness(raw === null ? null : localizeDeadline(raw, now()));
    } catch {
      // a throwing consumer must not kill the stream
    }
  };
  const gate = makeHiddenGate(cancel.signal, opts.visibility === undefined ? documentVisibility() : opts.visibility);
  void followStream(path, cancel.signal, gate, publish);
  return {
    stop(): void {
      cancel.abort();
      gate.dispose();
    },
  };
}
