// THE PLAY FLOW (Story 13.5). The bar's play slot, the Play dialog, the queue,
// the lobby glue and the game loader, wired together once per page life by
// `site/main.ts` (the bar is never swapped, so neither is this):
//
//   PLAY → the dialog. Let's go → one queue per ticked size; the slot shows
//   "Joining queue..." while the join is in flight, then the dialog closes and
//   the slot renders the queue's states (amendment 39, `slot.ts`). Create /
//   Join → a lobby berth, then the lobby page (`/lobby/CODE`). Any failure
//   stays in the dialog (38 a).
//   X → every queue left at once — in every state until the game starts
//   (amendment 39 j). While a queue seat's game is loading (CONNECTING) the X
//   aborts the load: the slot goes back to idle and the seat is not used. The
//   X is the queue's: a lobby seat loading shows none — the lobby page's
//   Leave aborts that load (`abortSeat`) and goes to the front page.
//   While a queue join is in flight PLAY is hidden and disabled (no second
//   join). QUEUE_ERROR (39 Q4): a queue that ends on a `failed` event, an
//   unreachable Meta API at Let's go (or a requeue) and a game that could not
//   be loaded or seated all answer "Matchmaking failed. Please try again." under
//   Let's go, the slot back to idle; a refusal keeps the Meta API's own words
//   (version mismatch, the throttle), another tab at sea today's.
//   Boot: a stored queue re-attaches (R5); a collapse requeue handed back by
//   the game joins those queues at once (R11), its shown wait counting on
//   from when the wait before that match began (amendment 39 m); a stored lobby berth off the
//   lobby page is left (the captain left that page); a dead invite's answer
//   opens the dialog on Private lobby (38 b) — on boot and after each swap;
//   the loader's "could not play" words (the game could not load, or the seat
//   could not be used) open it on Matchmaking, under Let's go (38 a).
//   A seat (queue or lobby) → the game loader (R1/R2/R10). From the seat until
//   the game mounts (or the way out) the slot shows "Connecting to match..."
//   (the X for a queue seat only) and PLAY and the dialog's doors refuse: the
//   seat is the one place this captain is.
//   One place at a time: X (or the lobby page's leave of a queue) while a queue
//   join is in flight cancels it — its tickets are left when they come back.
//
// FRONT STAYS LIGHT (orchestrator ruling 3): only the slot, the queue client
// and the loader load with the page. The Play dialog is its own chunk, loaded
// on PLAY (or when a dead invite's answer opens it); the join options (which
// read `@salvo/shared`'s sanitizers) and the lobby session load only when a
// door is pressed. The match-found bell (amendment 39 g′) is its own chunk,
// loaded the first time a queue enters MATCH_FOUND. Before every door, another tab at sea is asked about
// (`seaLock.ts`, ruling 4): if one holds the game, the door is not knocked on.

import type { LinkSeat } from '@salvo/shared';
import type { QueuePick } from '../../play/mountContract.js';
import { analytics } from '../../analytics/index.js';
import { MetaError } from '../../net/meta.js';
import { QUEUE_STATE } from '@salvo/shared/metaApi';
import { PLAY_DIALOG, QUEUE_WORDS } from '../copy.js';
import { SITE_SWAPPED } from '../swap.js';
import type { LobbyNet } from '../lobby/session.js';
import type { LobbyPageFlow } from '../lobby/page.js';
import { leaveLobbyTicket } from '../../net/lobbyApi.js';
import type { DialogActions, OpenOptions } from './dialog.js';
import { loadGame, prefetchGame, type LoaderDeps } from './loader.js';
import { QueueClient, REAL_QUEUE_NET, type QueueNet } from './queueClient.js';
import { atSeaElsewhere } from './seaLock.js';
import { isDisabled, paintSlot, queueFace, slotEls, startTimer, type QueueFace, type SlotEls, type SlotState } from './slot.js';
import {
  clearLobby,
  clearLobbyFrom,
  loadLobby,
  loadQueue,
  markLobbyFrom,
  picksFor,
  saveInviteFailure,
  saveLastPick,
  saveQueue,
  saveWaitStart,
  takeInviteFailure,
  takePlayFailure,
  takeRequeue,
  takeWaitStart,
  withLobbyBrowser,
  type PlayPick,
} from './storage.js';

type DialogModule = typeof import('./dialog.js');

let dialogModule: DialogModule | null = null;

/** The Play dialog's chunk (loaded once, on first use). */
export async function loadDialog(): Promise<DialogModule> {
  dialogModule ??= await import('./dialog.js');
  return dialogModule;
}

/** Close the Play dialog, if its chunk is loaded and one is open. */
function closeDialog(): void {
  dialogModule?.openDialog()?.close();
}

/** The saved deploy, read only when a door is pressed (its sanitizers pull
 *  `@salvo/shared` values Front does not need). */
async function joinOptions(): Promise<Record<string, unknown>> {
  return (await import('../../net/joinOptions.js')).savedJoinOptions();
}

/** The lobby session module (the dialog's Create / Join and the lobby page). */
function lobbySession(): Promise<typeof import('../lobby/session.js')> {
  return import('../lobby/session.js');
}

/** The words for a failed request: the Meta API's own `error`, or today's
 *  unreachable line. */
export function failureWords(err: unknown): string {
  return err instanceof MetaError ? err.message : PLAY_DIALOG.unreachable;
}

/** The words for a failed queue join (39 Q4): a refusal's own words (the
 *  version gate, the throttle), else QUEUE_ERROR's — for an unreachable Meta
 *  API, any 5xx (a proxy's 502/504 page among them) and any answer without
 *  the Meta API's own words. */
export function queueFailureWords(err: unknown): string {
  if (!(err instanceof MetaError)) return QUEUE_WORDS.QUEUE_ERROR;
  if (err.code !== undefined) return err.message; // the version gate
  return err.worded && err.status < 500 ? err.message : QUEUE_WORDS.QUEUE_ERROR;
}

export interface PlayFlowDeps {
  /** Go to a site page through the swap (`replace`: in place of this entry). */
  navigate(path: string, replace: boolean): void;
  /** Let go of everything the site runs before the game takes the document. */
  teardown(): void;
  queueNet?: QueueNet;
  lobbyNet?: LobbyNet;
  loader?: Omit<LoaderDeps, 'teardown'>;
  /** Whether another tab holds the game (injected in tests). */
  atSea?: () => Promise<boolean>;
  /** The match-found cue's chunk (amendment 39 g′; injected in tests). */
  matchFoundCue?: () => Promise<MatchFoundCue>;
}

interface MatchFoundCue {
  playMatchFound(): void;
}

/** The cue is its own chunk, loaded only when a match is found. */
const loadMatchFoundCue = (): Promise<MatchFoundCue> => import('../../audio/matchFoundCue.js');

export interface PlayFlow extends LobbyPageFlow {
  /** Open the Play dialog. */
  open(opts?: OpenOptions): Promise<void>;
  /** Whether a queue is running. */
  readonly queued: boolean;
  /** The lobby page's chunk could not be loaded: today's unreachable words
   *  for the front page's dialog on Private lobby (the dead-invite hand-off,
   *  38 b), any stored berth left. */
  lobbyPageFailed(code: string): void;
  /** Undo everything (the site is torn down, or tests). */
  stop(): void;
}

/** Wire the play flow onto the bar. Null when the frame has no play slot. */
export function startPlayFlow(deps: PlayFlowDeps): PlayFlow | null {
  const els = slotEls();
  if (els === null) return null;
  return new Flow(els, deps);
}

class Flow implements PlayFlow {
  private stopTimer: () => void = () => undefined;
  private inLobby = false;
  /** The lobby's match has started forming: the setup button closes (amendment 47). */
  private lobbyForming = false;
  /** A seat came: the game is loading (until it mounts or the way out). */
  private loadingSeat = false;
  /** The loading seat is a private lobby's (no slot X: the lobby page's
   *  Leave is its way out). */
  private seatPrivate = false;
  /** Aborts the load of the seat's game (the X while CONNECTING). */
  private loadAbort: AbortController | null = null;
  /** When the running (or last) queue's shown wait began; kept at its seat. */
  private waitSeen: number | null = null;
  /** Amendment 39 m: the wait start a collapse hand-back's queue counts on
   *  from (the wait before the match that never started). */
  private waitCarried: number | null = null;
  private readonly queue: QueueClient;
  private readonly onSwapped = (): void => {
    this.takeInviteFailure();
    this.takePlayFailure();
  };

  constructor(
    private readonly els: SlotEls,
    private readonly deps: PlayFlowDeps,
  ) {
    this.queue = new QueueClient(
      {
        onQueued: () => this.showQueued(),
        onStarting: () => this.paint(),
        onState: () => this.paint(),
        onChange: () => this.paint(),
        onMatchFound: () => this.matchFound(),
        onIdle: (failed) => this.idle(failed === true),
        onSeat: (s) => this.loadSeat(s, false, s.picks),
      },
      deps.queueNet ?? REAL_QUEUE_NET,
    );
    els.play.addEventListener('click', this.onPlay);
    els.leave.addEventListener('click', this.onLeave);
    document.addEventListener(SITE_SWAPPED, this.onSwapped);
    this.paint();
    this.boot();
  }

  get queued(): boolean {
    return this.queue.queued;
  }

  private boot(): void {
    this.leaveStrayLobby();
    const requeue = takeRequeue();
    if (requeue !== null) void this.requeue(requeue);
    else if (this.queue.reattach()) prefetchGame();
    this.takeInviteFailure();
    this.takePlayFailure();
  }

  /** 38 a: the loader's hand-off when the game could not be played. */
  private takePlayFailure(): void {
    if (location.pathname.startsWith('/lobby/')) return;
    const words = takePlayFailure();
    if (words !== null) void this.open({ tab: 'matchmaking', goError: words });
  }

  /** The queue is over without a seat; a match that could not be formed is
   *  answered under Let's go with QUEUE_ERROR's words (38 a, 39 Q4). */
  private idle(failed: boolean): void {
    this.paint();
    if (failed) void this.open({ tab: 'matchmaking', goError: QUEUE_WORDS.QUEUE_ERROR });
  }

  /** A stored berth while not on the lobby page: the captain left that page. */
  private leaveStrayLobby(anywhere = false): void {
    const stored = loadLobby();
    if (stored === null || (!anywhere && location.pathname.startsWith('/lobby/'))) return;
    leaveLobbyTicket(stored.ticket);
    clearLobby();
  }

  /** R11: join the queues the game handed back, at once (no dialog); a
   *  failure opens the dialog with the words under Let's go. */
  private async requeue(picks: QueuePick[]): Promise<void> {
    this.waitCarried = takeWaitStart();
    try {
      await this.queue.start(picks, await joinOptions());
      this.storeCarriedWait();
      prefetchGame();
    } catch (err) {
      this.waitCarried = null;
      void this.open({ goError: queueFailureWords(err) });
    }
  }

  /** Amendment 39 m: the stored queue starts when the carried wait began, so a
   *  reload's re-attach counts on from it too. */
  private storeCarriedWait(): void {
    const q = loadQueue();
    if (q === null || this.waitCarried === null || this.waitCarried >= q.startedAt) return;
    saveQueue({ ...q, startedAt: this.waitCarried });
  }

  /** When the running queue's shown wait began: the queue's own start, or the
   *  carried one when that is earlier. */
  private waitFrom(): number | null {
    const own = this.queue.waitFrom;
    if (own === null || this.waitCarried === null) return own;
    return Math.min(own, this.waitCarried);
  }

  /** 38 b: a dead invite's answer, on the front page. */
  private takeInviteFailure(): void {
    if (location.pathname !== '/') return;
    const f = takeInviteFailure();
    if (f !== null) void this.open({ tab: 'lobby', code: f.code, joinError: f.error });
  }

  // --- the slot -----------------------------------------------------------------------

  private paint(): void {
    this.stopTimer();
    this.stopTimer = () => undefined;
    if (this.queue.queued) this.waitSeen = this.waitFrom();
    const [state, face] = this.slotFace();
    paintSlot(this.els, state, face, this.lobbyForming);
    if (face?.timerFrom != null) this.stopTimer = startTimer(this.els, face.timerFrom);
  }

  /** What the slot shows now: the seat loading, a queue (its state), a lobby,
   *  a join in flight, or PLAY. */
  private slotFace(): [SlotState, QueueFace | null] {
    if (this.loadingSeat) return ['starting', queueFace(QUEUE_STATE.connecting, null, null, !this.seatPrivate)];
    const st = this.queue.state;
    const q = this.queue;
    if (q.queued && st !== null) return ['queued', queueFace(st, q.stateEvent, this.waitFrom(), q.cancellable)];
    if (this.inLobby) return ['lobby', null];
    return st === null ? ['idle', null] : ['starting', queueFace(st, null, null, q.cancellable)];
  }

  /** Amendment 39 g′: the bell, once, as the slot enters MATCH_FOUND. */
  private matchFound(): void {
    (this.deps.matchFoundCue ?? loadMatchFoundCue)()
      .then((cue) => cue.playMatchFound())
      .catch(() => undefined); // no sound is not an error
  }

  private showQueued(): void {
    closeDialog();
    this.paint();
  }

  private readonly onPlay = (): void => {
    if (isDisabled(this.els.play) || this.loadingSeat || this.queue.queued || this.queue.starting) return;
    void this.open();
  };

  private readonly onLeave = (): void => {
    if (this.loadingSeat) {
      if (!this.seatPrivate) this.abortLoad();
      return;
    }
    if (!this.queue.cancellable) return;
    this.leaveQueue();
    this.paint(); // a join being cancelled loses its X at once
  };

  /** The X while the seat's game loads (amendment 39 j): the load is aborted
   *  and the seat is not used — to the game server the captain never boards.
   *  False when no load was running (or the game already took the page). */
  private abortLoad(): boolean {
    if (this.loadAbort === null) return false;
    this.loadAbort.abort();
    this.loadAbort = null;
    this.loadingSeat = false;
    this.paint();
    return true;
  }

  // --- the dialog ---------------------------------------------------------------------

  async open(opts: OpenOptions = {}): Promise<void> {
    try {
      (await loadDialog()).openPlayDialog(this.actions, opts);
    } catch (err) {
      console.error('[site] the Play dialog could not be loaded', err);
    }
  }

  /** Ruling 4: today's words when another tab holds the game, else null. */
  private async seaWords(): Promise<string | null> {
    return (await (this.deps.atSea ?? atSeaElsewhere)()) ? PLAY_DIALOG.atSea : null;
  }

  private async lobbyNet(): Promise<LobbyNet> {
    return this.deps.lobbyNet ?? (await lobbySession()).REAL_LOBBY_NET;
  }

  /** The dialog's doors; each refuses while a seat is loading. */
  private readonly actions: DialogActions = {
    go: (pick) => (this.loadingSeat ? Promise.resolve(null) : this.go(pick)),
    create: () => (this.loadingSeat ? Promise.resolve(null) : this.create()),
    join: (code) => (this.loadingSeat ? Promise.resolve(null) : this.join(code)),
  };

  private async go(pick: PlayPick): Promise<string | null> {
    saveLastPick(pick);
    this.waitCarried = null; // a new wait: nothing is carried into it
    this.waitSeen = null;
    const atSea = await this.seaWords();
    if (atSea !== null) return atSea;
    let started;
    try {
      started = await this.queue.start(picksFor(pick), await joinOptions());
    } catch (err) {
      return queueFailureWords(err);
    }
    if (!started) return null; // a join already in flight takes the slot
    analytics.modePick(pick.kind === 'vsai' ? 'soloVsAi' : 'standard');
    prefetchGame();
    return null;
  }

  private async create(): Promise<string | null> {
    const atSea = await this.seaWords();
    if (atSea !== null) return atSea;
    let net, entry, lobby;
    try {
      [net, lobby] = await Promise.all([this.lobbyNet(), lobbySession()]);
      entry = await net.create(withLobbyBrowser(await joinOptions()));
    } catch (err) {
      return failureWords(err);
    }
    const session = lobby.openSession(entry, '', net);
    const first = await session.first();
    if (first === null || session.code === '') {
      session.leave(); // no code to go to: the berth is not kept
      return PLAY_DIALOG.unreachable;
    }
    this.enterLobby(session.code);
    return null;
  }

  private async join(code: string): Promise<string | null> {
    const atSea = await this.seaWords();
    if (atSea !== null) return atSea;
    let net, entry, lobby;
    try {
      [net, lobby] = await Promise.all([this.lobbyNet(), lobbySession()]);
      entry = await net.join(code, withLobbyBrowser(await joinOptions()));
    } catch (err) {
      return failureWords(err);
    }
    lobby.openSession(entry, code, net);
    this.enterLobby(code);
    return null;
  }

  /** The dialog's lobby is open: to its page (Leave comes back here). */
  private enterLobby(code: string): void {
    prefetchGame();
    markLobbyFrom(code);
    closeDialog();
    this.deps.navigate(`/lobby/${code}`, false);
  }

  // --- LobbyPageFlow ------------------------------------------------------------------

  setInLobby(on: boolean): void {
    this.inLobby = on;
    if (!on) this.lobbyForming = false;
    if (on) prefetchGame();
    this.paint();
  }

  setLobbyForming(on: boolean): void {
    if (this.lobbyForming === on) return;
    this.lobbyForming = on;
    this.paint();
  }

  leaveQueue(): void {
    this.queue.leaveAll();
  }

  seat(o: { seat: LinkSeat; build: string; pv: number }): void {
    this.loadSeat(o, true, []);
  }

  abortSeat(): boolean {
    return this.abortLoad();
  }

  navigate(path: string, replace: boolean): void {
    this.deps.navigate(path, replace);
  }

  lobbyPageFailed(code: string): void {
    this.leaveStrayLobby(true);
    clearLobbyFrom();
    saveInviteFailure({ code, error: PLAY_DIALOG.unreachable });
    this.deps.navigate('/', true);
  }

  back(): void {
    history.back();
  }

  // --- the seat -----------------------------------------------------------------------

  private loadSeat({ seat, build, pv }: { seat: LinkSeat; build: string; pv: number }, isPrivate: boolean, queues: readonly QueuePick[]): void {
    this.loadingSeat = true;
    this.seatPrivate = isPrivate;
    if (!isPrivate && this.waitSeen !== null) saveWaitStart(this.waitSeen); // 39 m
    this.loadAbort = new AbortController();
    closeDialog();
    this.paint();
    void loadGame({ seat, build, pv, private: isPrivate, queues }, { ...this.deps.loader, teardown: () => this.teardown(), signal: this.loadAbort.signal });
  }

  private teardown(): void {
    this.stop();
    this.deps.teardown();
  }

  stop(): void {
    this.loadAbort = null; // the site is gone (or the game took the page): nothing to abort
    this.queue.stop();
    this.stopTimer();
    this.els.play.removeEventListener('click', this.onPlay);
    this.els.leave.removeEventListener('click', this.onLeave);
    document.removeEventListener(SITE_SWAPPED, this.onSwapped);
  }
}
