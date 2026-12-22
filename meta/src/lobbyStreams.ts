// THE LOBBIES' OPEN STREAMS (Story 13.3; epic-13 amendment 13) — the lobby's
// push rule over this copy's open streams (streamHub.ts holds the streams, the
// once-a-second re-read and the "something changed" channel).
//
//   aboard / forming   the lobby's whole state, as that member is shown it —
//                      once when the stream opens, then each time the lobby's
//                      version moves. (The countdown is an end time, so
//                      nothing has to be pushed while it runs.)
//   outcome            `seat` or `failed`, then the stream ends
//   removed            `removed` (the host removed this captain), then the
//                      stream ends
//   gone               `gone`, then the stream ends
//
// The once-a-second read is also what keeps each captain aboard "seen", and
// what keeps their lobby's record and code from expiring — an open lobby's,
// and a started one's for as long as it waits for a game server with room
// (epic-13 amendment 15 c).

import { FORM_FAILED_ERROR, LOBBY_EVENT, type LobbyFailedEvent, type LobbySeatEvent } from '@salvo/shared';
import { LOBBY_KEYS, type LobbyAttendance, type LobbyMark, type LobbyPort } from './lobbyPort.js';
import { lobbyState, type LobbyLog } from './lobbyService.js';
import type { PushPort } from './pushPort.js';
import type { SseStream } from './sse.js';
import { StreamHub } from './streamHub.js';

export interface LobbyStreamsDeps {
  store: LobbyPort;
  push: PushPort;
  log: LobbyLog;
  /** How long a vouched-for OPEN lobby lives on (LOBBY_TIMING.recordTtlMs). */
  recordTtlMs: number;
  /** How long a vouched-for STARTED lobby lives on while it waits for its
   *  match (LOBBY_TIMING.markTtlMs). */
  heldTtlMs: number;
  /** Test seams; the defaults are 1 Hz and the hub's heartbeat. */
  tickMs?: number;
  heartbeatMs?: number;
}

export class LobbyStreams {
  private readonly hub: StreamHub;
  /** What each open stream was last pushed: `<lobby id>:<version>`. */
  private readonly pushed = new Map<string, string>();

  constructor(private readonly deps: LobbyStreamsDeps) {
    this.hub = new StreamHub({
      push: deps.push,
      channel: LOBBY_KEYS.channel,
      name: 'lobby',
      log: deps.log,
      tickMs: deps.tickMs,
      heartbeatMs: deps.heartbeatMs,
      refresh: (tickets) => this.refresh(tickets),
      onDetach: (ticket) => {
        this.pushed.delete(ticket);
        // The grace runs from NOW: one last "seen", so a captain whose
        // connection dropped has the whole grace to come back.
        void this.attend([ticket]).catch(() => undefined);
      },
    });
  }

  start(): Promise<void> {
    return this.hub.start();
  }

  stop(): Promise<void> {
    return this.hub.stop();
  }

  /** How many streams this copy holds. */
  get size(): number {
    return this.hub.size;
  }

  /** Is there anything to stream for this ticket? (Asking counts as seeing it.) */
  async lookup(ticket: string): Promise<boolean> {
    const attendance = await this.attend([ticket]);
    return this.eventFor(ticket, attendance.marks[0] ?? { kind: 'gone' }, attendance).event !== LOBBY_EVENT.gone;
  }

  /** Hold `stream` for `ticket` and push its lobby at once. */
  attach(ticket: string, stream: SseStream): Promise<void> {
    this.pushed.delete(ticket);
    return this.hub.attach(ticket, stream);
  }

  /** Ask for a re-read of every open stream now. */
  request(): void {
    this.hub.request(true);
  }

  /** Resolves once no refresh is running or wanted (the tests). */
  settled(): Promise<void> {
    return this.hub.settled();
  }

  private attend(tickets: readonly string[]): Promise<LobbyAttendance> {
    return this.deps.store.attend(tickets, this.deps.recordTtlMs, this.deps.heldTtlMs);
  }

  private async refresh(tickets: string[]): Promise<void> {
    const attendance = await this.attend(tickets);
    for (const [i, ticket] of tickets.entries()) {
      const stream = this.hub.get(ticket);
      if (stream !== undefined) this.push(ticket, stream, attendance.marks[i] ?? { kind: 'gone' }, attendance);
    }
  }

  /** What this ticket's stream should say now. `version` is set for a state. */
  private eventFor(ticket: string, mark: LobbyMark, attendance: LobbyAttendance): { event: string; data: unknown; version?: string } {
    if (mark.kind === 'outcome') {
      if (mark.outcome.k === 'seat') {
        const seat: LobbySeatEvent = { seat: mark.outcome.seat, build: mark.outcome.build, pv: mark.outcome.pv };
        return { event: LOBBY_EVENT.seat, data: seat };
      }
      const failed: LobbyFailedEvent = { error: FORM_FAILED_ERROR };
      return { event: LOBBY_EVENT.failed, data: failed };
    }
    if (mark.kind === 'removed') return { event: LOBBY_EVENT.removed, data: {} };
    const lobby = mark.kind === 'gone' ? undefined : attendance.lobbies.get(mark.lobbyId);
    const seat = lobby?.record.seats.find((s) => s.ticket === ticket);
    if (lobby === undefined || seat === undefined) return { event: LOBBY_EVENT.gone, data: {} };
    return { event: LOBBY_EVENT.state, data: lobbyState(lobby.record, seat.id), version: `${lobby.record.id}:${lobby.v}` };
  }

  private push(ticket: string, stream: SseStream, mark: LobbyMark, attendance: LobbyAttendance): void {
    const next = this.eventFor(ticket, mark, attendance);
    if (next.version !== undefined) {
      if (this.pushed.get(ticket) === next.version) return;
      this.pushed.set(ticket, next.version);
      stream.send(next.event, next.data);
      return;
    }
    // Usually the captain's own leave; the same word also ends a lobby Redis
    // lost. `<lobby id>:<version>` is what the stream was last told.
    if (next.event === LOBBY_EVENT.gone) this.deps.log.info('lobby.stream.gone', { lobbyId: this.pushed.get(ticket)?.split(':')[0] });
    stream.send(next.event, next.data);
    this.pushed.delete(ticket);
    this.hub.end(ticket);
  }
}
