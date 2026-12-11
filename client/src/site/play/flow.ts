// THE PLAY FLOW (Story 13.5). The bar's play slot, the Play dialog, the queue,
// the lobby glue and the game loader, wired together once per page life by
// `site/main.ts` (the bar is never swapped, so neither is this):
//
//   PLAY → the dialog. Let's go → one queue per ticked size; the dialog closes
//   and the slot shows the queued display. Create / Join → a lobby berth, then
//   the lobby page (`/lobby/CODE`). Any failure stays in the dialog (38 a).
//   X → every queue left at once.
//   Boot: a stored queue re-attaches (R5); a collapse requeue handed back by
//   the game joins those queues at once (R11); a stored lobby berth off the
//   lobby page is left (the captain left that page); a dead invite's answer
//   opens the dialog on Private lobby (38 b) — on boot and after each swap.
//   A seat (queue or lobby) → the game loader (R1/R2/R10).

import type { LinkSeat } from '@salvo/shared';
import type { QueuePick } from '../../play/mountContract.js';
import { savedJoinOptions } from '../../net/joinOptions.js';
import { MetaError } from '../../net/meta.js';
import { PLAY_DIALOG } from '../copy.js';
import { SITE_SWAPPED } from '../swap.js';
import { REAL_LOBBY_NET, openSession, type LobbyNet } from '../lobby/session.js';
import type { LobbyPageFlow } from '../lobby/page.js';
import { leaveLobbyTicket } from '../../net/lobbyApi.js';
import { openDialog, openPlayDialog, type DialogActions, type OpenOptions } from './dialog.js';
import { loadGame, prefetchGame, type LoaderDeps } from './loader.js';
import { QueueClient, REAL_QUEUE_NET, type QueueNet } from './queueClient.js';
import { isDisabled, paintSlot, slotEls, startTimer, type SlotEls } from './slot.js';
import {
  clearLobby,
  loadLobby,
  markLobbyFrom,
  picksFor,
  saveLastPick,
  takeInviteFailure,
  takeRequeue,
  type PlayPick,
} from './storage.js';

/** The words for a failed request: the Meta API's own `error`, or today's
 *  unreachable line. */
export function failureWords(err: unknown): string {
  return err instanceof MetaError ? err.message : PLAY_DIALOG.unreachable;
}

export interface PlayFlowDeps {
  /** Go to a site page through the swap (`replace`: in place of this entry). */
  navigate(path: string, replace: boolean): void;
  /** Let go of everything the site runs before the game takes the document. */
  teardown(): void;
  queueNet?: QueueNet;
  lobbyNet?: LobbyNet;
  loader?: Omit<LoaderDeps, 'teardown'>;
}

export interface PlayFlow extends LobbyPageFlow {
  /** Open the Play dialog. */
  open(opts?: OpenOptions): void;
  /** Whether a queue is running. */
  readonly queued: boolean;
  /** Undo everything (tests). */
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
  private readonly queue: QueueClient;
  private readonly lobbyNet: LobbyNet;
  private readonly onSwapped = (): void => this.takeInviteFailure();

  constructor(
    private readonly els: SlotEls,
    private readonly deps: PlayFlowDeps,
  ) {
    this.lobbyNet = deps.lobbyNet ?? REAL_LOBBY_NET;
    this.queue = new QueueClient(
      {
        onQueued: () => this.showQueued(),
        onIdle: () => this.paint(),
        onSeat: (s) => this.loadSeat(s.seat, s.build, false, s.picks),
      },
      deps.queueNet ?? REAL_QUEUE_NET,
    );
    els.play.addEventListener('click', this.onPlay);
    els.leave.addEventListener('click', this.onLeave);
    els.setup?.addEventListener('click', this.onSetup, true);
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
  }

  /** A stored berth while not on the lobby page: the captain left that page. */
  private leaveStrayLobby(): void {
    const stored = loadLobby();
    if (stored === null || location.pathname.startsWith('/lobby/')) return;
    leaveLobbyTicket(stored.ticket);
    clearLobby();
  }

  /** R11: join the queues the game handed back, at once (no dialog); a
   *  failure opens the dialog with the words under Let's go. */
  private async requeue(picks: QueuePick[]): Promise<void> {
    try {
      await this.queue.start(picks, savedJoinOptions());
      prefetchGame();
    } catch (err) {
      this.open({ goError: failureWords(err) });
    }
  }

  /** 38 b: a dead invite's answer, on the front page. */
  private takeInviteFailure(): void {
    if (location.pathname !== '/') return;
    const f = takeInviteFailure();
    if (f !== null) this.open({ tab: 'lobby', code: f.code, joinError: f.error });
  }

  // --- the slot -----------------------------------------------------------------------

  private paint(): void {
    this.stopTimer();
    this.stopTimer = () => undefined;
    const q = this.queue.current;
    if (q !== null) {
      paintSlot(this.els, 'queued', q.picks);
      this.stopTimer = startTimer(this.els, q.startedAt);
    } else paintSlot(this.els, this.inLobby ? 'lobby' : 'idle');
  }

  private showQueued(): void {
    openDialog()?.close();
    this.paint();
  }

  private readonly onPlay = (): void => {
    if (isDisabled(this.els.play) || this.queue.queued) return;
    this.open();
  };

  private readonly onLeave = (): void => this.leaveQueue();

  /** The setup button is dead while queued or in a lobby (its own click is
   *  wired by the picker; this only stops it). */
  private readonly onSetup = (e: Event): void => {
    if (this.els.setup !== null && isDisabled(this.els.setup)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  // --- the dialog ---------------------------------------------------------------------

  open(opts: OpenOptions = {}): void {
    openPlayDialog(this.actions, opts);
  }

  private readonly actions: DialogActions = {
    go: (pick) => this.go(pick),
    create: () => this.create(),
    join: (code) => this.join(code),
  };

  private async go(pick: PlayPick): Promise<string | null> {
    saveLastPick(pick);
    try {
      await this.queue.start(picksFor(pick), savedJoinOptions());
    } catch (err) {
      return failureWords(err);
    }
    prefetchGame();
    return null;
  }

  private async create(): Promise<string | null> {
    let entry;
    try {
      entry = await this.lobbyNet.create(savedJoinOptions());
    } catch (err) {
      return failureWords(err);
    }
    const session = openSession(entry, '', this.lobbyNet);
    const first = await session.first();
    if (first === null || session.code === '') return PLAY_DIALOG.unreachable;
    this.enterLobby(session.code);
    return null;
  }

  private async join(code: string): Promise<string | null> {
    let entry;
    try {
      entry = await this.lobbyNet.join(code, savedJoinOptions());
    } catch (err) {
      return failureWords(err);
    }
    openSession(entry, code, this.lobbyNet);
    this.enterLobby(code);
    return null;
  }

  /** The dialog's lobby is open: to its page (Leave comes back here). */
  private enterLobby(code: string): void {
    prefetchGame();
    markLobbyFrom(code);
    openDialog()?.close();
    this.deps.navigate(`/lobby/${code}`, false);
  }

  // --- LobbyPageFlow ------------------------------------------------------------------

  setInLobby(on: boolean): void {
    this.inLobby = on;
    if (on) prefetchGame();
    this.paint();
  }

  leaveQueue(): void {
    this.queue.leaveAll();
  }

  seat(o: { seat: LinkSeat; build: string }): void {
    this.loadSeat(o.seat, o.build, true, []);
  }

  navigate(path: string, replace: boolean): void {
    this.deps.navigate(path, replace);
  }

  back(): void {
    history.back();
  }

  // --- the seat -----------------------------------------------------------------------

  private loadSeat(seat: LinkSeat, build: string, isPrivate: boolean, queues: readonly QueuePick[]): void {
    openDialog()?.close();
    void loadGame({ seat, build, private: isPrivate, queues }, { ...this.deps.loader, teardown: () => this.teardown() });
  }

  private teardown(): void {
    this.stop();
    this.deps.teardown();
  }

  stop(): void {
    this.stopTimer();
    this.els.play.removeEventListener('click', this.onPlay);
    this.els.leave.removeEventListener('click', this.onLeave);
    this.els.setup?.removeEventListener('click', this.onSetup, true);
    document.removeEventListener(SITE_SWAPPED, this.onSwapped);
  }
}
