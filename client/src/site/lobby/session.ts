// ONE LOBBY BERTH (Story 13.5; R5). A captain's ticket in one private lobby,
// followed on its pushed stream. The session outlives the page swap (the
// dialog's Create / Join opens it, then the lobby page attaches to it), and
// its `{ code, ticket }` is kept in sessionStorage so a reload of `/lobby/CODE`
// re-attaches the same berth within the Meta API's grace.
//
// It holds the latest state, hands every state to whoever listens, resolves
// the seat or the end, and sends the controls in order (each POST waits for
// the one before, so two quick presses reach the lobby in the order made).

import type { LinkSeat } from '@salvo/shared';
import {
  LobbyEnded,
  createLobbyTicket,
  followLobby,
  joinLobbyTicket,
  leaveLobbyTicket,
  lobbyControl,
  type LobbyEntry,
  type LobbyStateLike,
} from '../../net/lobbyApi.js';
import type { SeatWithBuild } from '../../net/queue.js';
import { clearLobby, saveLobby } from '../play/storage.js';
import { LAZY_CLAIMS } from '../play/claims.js';
import type { Claims } from '../play/tabClaim.js';

/** The network a lobby uses; injected in tests. */
export interface LobbyNet {
  create(opts: Record<string, unknown>): Promise<LobbyEntry>;
  join(code: string, opts: Record<string, unknown>): Promise<LobbyEntry>;
  follow(ticket: string, signal: AbortSignal, onState: (s: LobbyStateLike) => void): Promise<SeatWithBuild>;
  control(path: string, ticket: string, body: Record<string, unknown>): Promise<boolean>;
  leave(ticket: string): void;
  /** Which tab holds a ticket (absent: never asked, a stored berth
   *  re-attaches at once). */
  claims?: Claims;
}

export const REAL_LOBBY_NET: LobbyNet = {
  create: createLobbyTicket,
  join: joinLobbyTicket,
  follow: followLobby,
  control: lobbyControl,
  leave: leaveLobbyTicket,
  claims: LAZY_CLAIMS,
};

/** How a session ended. */
export type LobbyOutcome =
  | { kind: 'seat'; seat: LinkSeat; build: string; pv: number }
  | { kind: 'left' }
  | { kind: 'ended'; ended: LobbyEnded };

export interface SessionListener {
  onState(state: LobbyStateLike): void;
  onOutcome(outcome: LobbyOutcome): void;
}

export class LobbySession {
  private ctrl = new AbortController();
  private latest: LobbyStateLike | null = null;
  private outcome: LobbyOutcome | null = null;
  private readonly listeners = new Set<SessionListener>();
  private sends: Promise<unknown> = Promise.resolve();
  private firstState: Promise<LobbyStateLike | null>;
  private resolveFirst: (s: LobbyStateLike | null) => void = () => undefined;

  constructor(
    readonly ticket: string,
    /** The lobby's code; '' until the first state names it (a fresh Create). */
    public code: string,
    private readonly net: LobbyNet = REAL_LOBBY_NET,
  ) {
    this.firstState = new Promise((resolve) => {
      this.resolveFirst = resolve;
    });
    net.claims?.hold(ticket); // this tab holds the berth (a duplicated tab asks)
    void this.run();
  }

  /** The latest pushed state, if any. */
  get state(): LobbyStateLike | null {
    return this.latest;
  }

  /** Whether the session still holds its berth. */
  get live(): boolean {
    return this.outcome === null;
  }

  /** Resolves the first state, or null when the session ended before one. */
  first(): Promise<LobbyStateLike | null> {
    return this.firstState;
  }

  /** Listen; a late listener is handed the latest state (and the outcome, if
   *  it already came). Returns the unsubscribe. */
  listen(l: SessionListener): () => void {
    this.listeners.add(l);
    if (this.latest !== null) l.onState(this.latest);
    if (this.outcome !== null) l.onOutcome(this.outcome);
    return () => void this.listeners.delete(l);
  }

  /** One control (`/lobby/ready` …), after every control before it. */
  send(path: string, body: Record<string, unknown>): void {
    if (!this.live) return;
    this.sends = this.sends.then(() => this.net.control(path, this.ticket, body)).catch(() => undefined);
  }

  /** The ship changed while aboard (amendment 47): `/lobby/join` again with
   *  this berth's own ticket, so the Meta API replaces the seat's join options
   *  in place. In order with the controls; a refusal is dropped as theirs is
   *  (the stream says what happened to the lobby). */
  refit(opts: Record<string, unknown>): void {
    if (!this.live || this.code === '') return;
    this.sends = this.sends.then(() => this.net.join(this.code, { ...opts, ticket: this.ticket })).catch(() => undefined);
  }

  /** LEAVE: let go of the stream, tell the lobby, forget the berth. */
  leave(): void {
    if (!this.live) return;
    this.finish({ kind: 'left' });
    this.ctrl.abort();
    this.net.leave(this.ticket);
  }

  private async run(): Promise<void> {
    let got: SeatWithBuild;
    try {
      got = await this.net.follow(this.ticket, this.ctrl.signal, (s) => this.onState(s));
    } catch (err) {
      const ended = err instanceof LobbyEnded ? err : new LobbyEnded('over');
      // A lost transport: the Meta API may still hold the berth. Leave it
      // before it is forgotten (finish clears the stored berth).
      if (ended.kind === 'lost') this.net.leave(this.ticket);
      this.finish({ kind: 'ended', ended });
      return;
    }
    this.finish({ kind: 'seat', seat: got.seat, build: got.build, pv: got.pv });
  }

  private onState(s: LobbyStateLike): void {
    if (!this.live) return;
    if (this.code === '' && typeof s.code === 'string') {
      this.code = s.code;
      saveLobby({ code: s.code, ticket: this.ticket });
    }
    this.latest = s;
    this.resolveFirst(s);
    for (const l of [...this.listeners]) l.onState(s);
  }

  private finish(o: LobbyOutcome): void {
    if (this.outcome !== null) return;
    this.outcome = o;
    this.net.claims?.release(this.ticket);
    clearLobby();
    this.resolveFirst(null);
    for (const l of [...this.listeners]) l.onOutcome(o);
  }
}

/** The one live session, if any (it outlives the page swap). */
let current: LobbySession | null = null;

export function currentSession(): LobbySession | null {
  return current !== null && current.live ? current : null;
}

/** Open a session on a ticket (stored at once when the code is known). */
export function openSession(entry: LobbyEntry, code: string, net: LobbyNet = REAL_LOBBY_NET): LobbySession {
  current?.leave();
  if (code !== '') saveLobby({ code, ticket: entry.ticket });
  current = new LobbySession(entry.ticket, code, net);
  return current;
}

/** Forget the session (tests). */
export function forgetSession(): void {
  current = null;
}
