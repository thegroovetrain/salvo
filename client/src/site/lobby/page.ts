// THE LOBBY PAGE'S BEHAVIOR (Story 13.5; 3.4-lobby.md; R5; rows 25–28; 38 b).
// `/lobby/CODE` is the lobby page and the invite link: opening it joins at once.
//
//   1. the CODE is read off the address;
//   2. the play slot and the setup button go disabled (row 5); a running
//      queue is left first (row 28: one place at a time);
//   3. the berth: the dialog's live session for this code, else the stored
//      ticket for this code re-attached (a reload keeps the berth), else a
//      fresh `/lobby/join` (every join carries this browser's random lobby id,
//      `play/storage.ts`, what a removal bans);
//   4. states paint the page; the seat loads the game (private: true);
//   5. a re-attached ticket the Meta API no longer knows (or one whose stream
//      was lost — the session leaves it first) joins afresh, once; a refusal
//      (dead, full, started) goes to the front page with the Play dialog open
//      on Private lobby, the code in its field and the answer on its line
//      (38 b). A captain the host removed lands there at once: their stream
//      ends `removed` and no re-join is tried (this browser is banned from
//      the lobby while it lives); the answer is REMOVED FROM THE LOBBY. A
//      lobby whose start could not form the match stays on the page with
//      today's words on the start hint's reserved line, every control but
//      Leave dead (38 a);
//   5′. the picker's Confirm while the lobby is open re-joins the berth with
//      the saved setup (`SETUP_SAVED`, amendment 47); the setup button closes
//      once the match starts forming;
//   6. Leave (or Esc) leaves and goes back to the page before, or to the front
//      page after arriving by invite link (row 27). Leaving the page any other
//      way inside the site (a link, Back) leaves the lobby too; a reload or a
//      closed tab does not (the grace keeps the berth for a reload). Once the
//      seat came (the lobby started, the game loading), Leave aborts the load,
//      leaves the berth and goes to the front page — never back to a lobby
//      that already started; leaving the page another way aborts it too.
//   7. a stored ticket is asked about first (`play/tabClaim.ts`): a duplicated
//      tab carries a copy of its source's berth; when another tab holds it the
//      copy is dropped WITHOUT being left and this tab joins afresh, as any
//      new tab opening the invite link does;
//   8. a fresh join first asks whether another tab holds the game (ruling 4,
//      `play/seaLock.ts`): if one does, the join is not sent and the captain
//      goes to the front page with that answer (the 38 b hand-off).
//
// A LAZY CHUNK: `site/main.ts`'s lobby starter imports this file, so pages
// other than the lobby page never carry the lobby view.

import { LOBBY_REFUSAL } from '@salvo/shared/metaApi';
import { MetaError } from '../../net/meta.js';
import { codeFromPath, makeDeadlineAnchor } from '../../net/lobbyApi.js';
import { savedJoinOptions } from '../../net/joinOptions.js';
import { LOBBY_PAGE, PLAY_DIALOG } from '../copy.js';
import { SETUP_SAVED } from '../setup.js';
import type { StopPage } from '../starters.js';
import { atSeaElsewhere } from '../play/seaLock.js';
import { cameFromSite, clearLobby, clearLobbyFrom, loadLobby, saveInviteFailure, withLobbyBrowser } from '../play/storage.js';
import { REAL_LOBBY_NET, currentSession, openSession, type LobbyNet, type LobbyOutcome, type LobbySession } from './session.js';
import { LobbyView, lobbyEls, lobbyModel } from './view.js';

/** The lobby code an address names (lives with the lobby wire so the bar's
 *  module can read it when this chunk cannot load). */
export { codeFromPath };

/** What the lobby page asks of the play flow (site/play/flow.ts). */
export interface LobbyPageFlow {
  /** The slot and the setup button: in a lobby, or not. */
  setInLobby(on: boolean): void;
  /** The lobby's match has started forming: the setup button closes
   *  (amendment 47). */
  setLobbyForming(on: boolean): void;
  /** Leave a running queue (row 28). */
  leaveQueue(): void;
  /** The seat: load the game. */
  seat(outcome: { seat: Extract<LobbyOutcome, { kind: 'seat' }>['seat']; build: string; pv: number }): void;
  /** The seat's game is still loading: stop the load (the seat is not used).
   *  False when no load was running (the game already took the page). */
  abortSeat(): boolean;
  /** Go to a site page (`replace`: in place of this entry). */
  navigate(path: string, replace: boolean): void;
  /** Go back one page (the page the lobby was reached from). */
  back(): void;
}

/** The words for a failed join: the refusal as the Meta API said it, or
 *  today's unreachable line. */
export function joinFailureWords(err: unknown): string {
  return err instanceof MetaError ? err.message : PLAY_DIALOG.unreachable;
}

/** 38 b: to the front page with the Play dialog on Private lobby, the code and
 *  the answer handed over through sessionStorage. */
export function deadInvite(code: string, error: string, flow: LobbyPageFlow): void {
  clearLobby();
  clearLobbyFrom();
  saveInviteFailure({ code, error });
  flow.navigate('/', true);
}

interface PageRun {
  code: string;
  flow: LobbyPageFlow;
  net: LobbyNet;
  atSea: () => Promise<boolean>;
  view: LobbyView;
  session: LobbySession | null;
  unlisten: () => void;
  rejoined: boolean;
  stopped: boolean;
  /** The seat came: the lobby started and its game is loading. */
  seated: boolean;
}

/** Join afresh by code; a refusal is a dead invite. */
async function joinFresh(run: PageRun): Promise<void> {
  if (await run.atSea()) {
    if (!run.stopped) deadInvite(run.code, PLAY_DIALOG.atSea, run.flow);
    return;
  }
  let entry;
  try {
    entry = await run.net.join(run.code, withLobbyBrowser(savedJoinOptions()));
  } catch (err) {
    if (!run.stopped) deadInvite(run.code, joinFailureWords(err), run.flow);
    return;
  }
  if (run.stopped) {
    run.net.leave(entry.ticket);
    return;
  }
  attach(run, openSession(entry, run.code, run.net));
}

function onOutcome(run: PageRun, o: LobbyOutcome): void {
  if (run.stopped) return;
  if (o.kind === 'seat') {
    clearLobbyFrom();
    run.seated = true;
    run.flow.seat({ seat: o.seat, build: o.build, pv: o.pv });
    return;
  }
  if (o.kind === 'left') return;
  const { kind, error } = o.ended;
  if (kind === 'failed') {
    run.view.fail(error !== '' ? error : PLAY_DIALOG.unreachable);
    return;
  }
  if (kind === 'removed') {
    deadInvite(run.code, LOBBY_REFUSAL.removed, run.flow); // no re-join: this browser is banned
    return;
  }
  if (!run.rejoined) {
    run.rejoined = true; // the ticket is unknown (or lost): join afresh, once
    void joinFresh(run);
    return;
  }
  deadInvite(run.code, kind === 'lost' ? PLAY_DIALOG.unreachable : LOBBY_REFUSAL.none, run.flow);
}

function attach(run: PageRun, s: LobbySession): void {
  run.unlisten();
  run.session = s;
  const anchor = makeDeadlineAnchor();
  run.unlisten = s.listen({
    onState: (state) => {
      if (run.stopped) return;
      run.flow.setLobbyForming(state.phase === 'started');
      run.view.paint(lobbyModel(state), anchor(state.countdownEndT ?? 0));
    },
    onOutcome: (o) => onOutcome(run, o),
  });
}

/** Leave: tell the lobby, then the page before (or the front page). */
function leaveLobby(run: PageRun): void {
  run.stopped = true;
  if (run.seated) {
    leaveStarted(run);
    return;
  }
  run.session?.leave();
  clearLobby();
  const back = cameFromSite(run.code);
  clearLobbyFrom();
  if (back) run.flow.back();
  else run.flow.navigate('/', true);
}

/** Leave after the seat came: the load stopped, the berth left (the session
 *  is over, so its ticket is told directly) and the front page. */
function leaveStarted(run: PageRun): void {
  run.flow.abortSeat();
  if (run.session !== null) run.net.leave(run.session.ticket);
  clearLobby();
  clearLobbyFrom();
  run.flow.navigate('/', true);
}

/** The berth for this page: the live session, the stored ticket, or a join. */
function takeBerth(run: PageRun): void {
  const live = currentSession();
  if (live !== null && live.code === run.code) {
    run.rejoined = true; // a fresh session: its end is final
    attach(run, live);
    return;
  }
  const stored = loadLobby();
  if (stored !== null && stored.code === run.code) {
    const asking = run.net.claims?.heldElsewhere([stored.ticket]) ?? null;
    if (asking === null) attach(run, openSession({ ticket: stored.ticket, you: '' }, run.code, run.net));
    else void asking.then((elsewhere) => afterAsk(run, stored.ticket, elsewhere));
    return;
  }
  run.rejoined = true;
  void joinFresh(run);
}

/** The other tabs answered about the stored berth: another tab's copy is
 *  dropped (never left) and this tab joins afresh; else it re-attaches. */
function afterAsk(run: PageRun, ticket: string, elsewhere: boolean): void {
  if (run.stopped) {
    if (!elsewhere) {
      run.net.leave(ticket); // the page was left: so is the lobby
      clearLobby();
    }
    return;
  }
  if (!elsewhere) {
    attach(run, openSession({ ticket, you: '' }, run.code, run.net));
    return;
  }
  clearLobby();
  run.rejoined = true;
  void joinFresh(run);
}

/** The lobby page's starter. `flow` comes from the bar's play flow. */
export function startLobbyPage(
  main: HTMLElement,
  flow: LobbyPageFlow,
  net: LobbyNet = REAL_LOBBY_NET,
  atSea: () => Promise<boolean> = atSeaElsewhere,
): StopPage {
  const code = codeFromPath(location.pathname);
  const els = lobbyEls(main);
  if (code === '' || els === null) {
    deadInvite(code, LOBBY_REFUSAL.none, flow);
    return () => undefined;
  }
  document.title = `${LOBBY_PAGE.title} ${code}${LOBBY_PAGE.titleSuffix}`;
  flow.leaveQueue();
  flow.setInLobby(true);
  const run: PageRun = { code, flow, net, atSea, view: null as unknown as LobbyView, session: null, unlisten: () => undefined, rejoined: false, stopped: false, seated: false };
  run.view = new LobbyView(els, {
    ready: (on) => run.session?.send('/lobby/ready', { ready: on }),
    seed: (text) => run.session?.send('/lobby/seed', { text }),
    fill: (tier) => run.session?.send('/lobby/bot/fill', { tier }),
    add: (slot, tier) => run.session?.send('/lobby/bot/add', { slot, tier }),
    tier: (bot, tier) => run.session?.send('/lobby/bot/tier', { bot, tier }),
    remove: (id) => run.session?.send('/lobby/remove', { id }),
    start: () => run.session?.send('/lobby/start', {}),
    leave: () => leaveLobby(run),
  });
  run.view.showCode(code);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !e.defaultPrevented) leaveLobby(run);
  };
  // The picker's Confirm (amendment 47): the berth re-joins with the new setup.
  const onSetup = (): void => {
    if (!run.stopped && !run.seated) run.session?.refit(withLobbyBrowser(savedJoinOptions()));
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener(SETUP_SAVED, onSetup);
  takeBerth(run);
  return () => {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener(SETUP_SAVED, onSetup);
    run.unlisten();
    run.view.stop();
    flow.setInLobby(false);
    clearLobbyFrom();
    if (!run.stopped) {
      run.stopped = true;
      // Left the page inside the site: left the lobby (while its game loads:
      // the load stopped and the berth told directly, the session being over).
      if (run.seated && run.flow.abortSeat() && run.session !== null) run.net.leave(run.session.ticket);
      run.session?.leave();
    }
  };
}
