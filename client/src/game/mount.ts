// THE GAME'S MOUNT ENTRY (Story 13.5, R1): the whole boot of the game client,
// which used to run as a side effect of loading main.ts, as one exported
// function the site calls when a seat arrives — and the `/play/<id>` page calls
// after a reload (main.ts). Emitted at the stable path `/game/<commit>/mount.js`.
//
// Mount owns everything game-side: its page CSS, the theme, analytics, the
// portal/ads seam, the one-tab session lock, the Pixi stage (created ONLY
// here, never before a seat), audio, the connection off the seat, the Back
// guard, and through game/wayOut.ts every way out. The captain's deploy (name,
// hull, Special, horn) was sent by the site with the queue join; the game
// reads only the saved hull, as its first-frame guess.
//
// ONE PAGE, ONE MATCH: every way out is a full navigation, so mount runs at
// most once per page load.

import { analytics } from '../analytics/index.js';
import { createAdsAdapter } from '../ads/adsAdapter.js';
import { isAdsConfigured } from '../ads/adsense.js';
import { startLoop, type LoopCallbacks, type LoopPhase } from '../app/loop.js';
import { acquireSessionLock, releaseSessionLock } from '../app/sessionLock.js';
import { Audio } from '../audio/context.js';
import { inStep, MatchDisbanded, stepFailed } from '../net/boarding.js';
import { arenaFromSeat, resumeConnection, type Connection } from '../net/connection.js';
import { adoptDevKey } from '../net/devKey.js';
import { gameBuilt } from '../net/loaded.js';
import { clearResumeToken, leaveForGood, savePrivateMatch, saveResumeMount } from '../net/resumeToken.js';
import { MOUNT_ERROR, PLAY_PATH_PREFIX, type MountGame, type MountOptions } from '../play/mountContract.js';
import { createNullAdapter } from '../portal/nullAdapter.js';
import type { PortalAdapter } from '../portal/portalAdapter.js';
import { safeAdapter } from '../portal/safeAdapter.js';
import { createStage, type Stage } from '../render/stage.js';
import { hudScale, settings } from '../settings/store.js';
import { hideResults } from '../ui/results.js';
import { canAbandon } from '../ui/settings.js';
import { SettingsWindow } from '../settings/window/index.js';
import { injectTheme, setUiScaleVar } from '../ui/theme.js';
import { hideBanner } from '../util/banner.js';
import { armBackGuard } from './backGuard.js';
import { GAME_DOCUMENT_TITLE, injectGameCss } from './gameCss.js';
import { adoptResumeContext, adoptSeatContext, matchContext } from './matchContext.js';
import { ownMountPath } from './resumeOrFront.js';
import { loadSavedClass } from './savedClass.js';
import { bindResize, bindVisibility, makeCallbacks, reportFrameFailure } from './frameLoop.js';
import type { Game } from './gameTypes.js';
import { publicState } from './ownState.js';
import { buildGame } from './session.js';
import { breakSignal, handBackCollapse, returnToPort } from './wayOut.js';
import { hideWaitingLine, showWaitingLine } from './waitingLine.js';
import { bindWheelZoom } from './zoom.js';

type SeatMount = Extract<MountOptions, { kind: 'seat' }>;
type ResumeMount = Extract<MountOptions, { kind: 'resume' }>;

/**
 * THE SHELL: what a match is assembled on — the Pixi stage, the audio engine,
 * the portal adapter and the settings overlay.
 */
export interface Shell {
  stage: Stage;
  audio: Audio;
  portal: PortalAdapter;
  settingsOverlay: SettingsWindow;
}

/** The live Game, or null before the session starts. The settings overlay is
 *  built before it, so its `inMatch` / `onAbandon` deps read it late. */
let gameRef: Game | null = null;

/** Is the player in a match that can still be ABANDONED? (Gates the overlay's
 *  danger button — see ui/settings.ts canAbandon for the ruled phase set.) */
function inLiveMatch(): boolean {
  const g = gameRef;
  if (g === null) return false;
  return canAbandon(publicState(g).matchPhase ?? 'waiting', g.state.matchOver);
}

/**
 * ABANDON MATCH (amendment 19) — confirmed inside the settings overlay. Leaves
 * through the same way-out chain as RETURN TO PORT (game/wayOut.ts), so the
 * room sees a clean leave, other clients get the roster update, and no
 * reconnect is attempted. Never a page refresh.
 */
function abandonMatch(): void {
  const g = gameRef;
  if (!g) return;
  hideResults(); // an elimination modal must not survive the teardown
  returnToPort(g);
}

/**
 * THE ONE PORTAL CONSTRUCTION SITE (Story 7.4).
 *
 * The real AdSense adapter is built only when a publisher ID was configured at
 * BUILD time. Without one there is no loader in the page and no `ads.txt` on the
 * site, so the null adapter is not a fallback but the honest answer: this build
 * has no ad layer. Either way the result is `safeAdapter`-wrapped, which is what
 * guarantees a misbehaving vendor can never block boot or strand a player.
 *
 * THE AUDIO DUCK IS WIRED BY CALLBACK, both ways: `ads/` never imports the audio
 * module and `audio/` never imports `ads/`. `audioAt` is a getter because the
 * boot ORDER is a portal contract (init → loadingProgress(0) → stage →
 * loadingProgress(1)) and the audio engine is built after the stage; an ad break
 * cannot happen until a match has ended, so it is always resolved by the time
 * either hook can fire. `onBreakStart` is the ad's `beforeAd`, which is also
 * what tells the way out that a requested break really started (R8).
 *
 * `muted` reads the SETTINGS STORE rather than the audio engine because
 * `adConfig({ sound })` is sent during `init()`, before the engine exists.
 */
function buildPortal(audioAt: () => Audio | null): PortalAdapter {
  return safeAdapter(
    isAdsConfigured()
      ? createAdsAdapter({
          muted: () => settings.current.muted,
          onBreakStart: () => {
            breakSignal.mark();
            audioAt()?.duck();
          },
          onBreakEnd: () => audioAt()?.unduck(),
        })
      : createNullAdapter(),
  );
}

/** The settings window (Story 13.6, the same one the site's gear opens): the
 *  in-match ESC surface, and ABANDON MATCH's home. */
function buildSettingsOverlay(stage: Stage, audio: Audio): SettingsWindow {
  return new SettingsWindow({
    store: settings,
    inMatch: inLiveMatch,
    onAbandon: abandonMatch,
    viewportWidth: () => stage.app.screen.width,
    // M with focus inside the window: the chokepoint's own mute (a press during
    // an ad break stays inert, Audio.toggleMute).
    onMuteKey: () => audio.toggleMute(),
    // THE ONLY IN-PRODUCT ANALYTICS DOOR since Story 7.4 deleted the consent
    // card. `null` means no LOCAL override, which the row renders as ON — under
    // Consent Mode ADVANCED the global default grants analytics, so a player who
    // has set nothing is being measured and OFF would be a lie. It has no
    // authority over the three ad signals; those are Google's CMP's.
    consent: {
      granted: () => {
        const state = analytics.consentState();
        return state === 'undecided' ? null : state === 'granted';
      },
      set: (granted) => {
        if (granted) analytics.grantConsent();
        else analytics.denyConsent();
      },
    },
    },
    'match',
  );
}

/**
 * Sound needs a running AudioContext, and a browser only starts one for a page
 * the captain has touched. Mounted off a seat the page HAS been touched (the
 * site's Let's go), so the first ask usually lands; after a reload it has not,
 * so the first key or click in the match asks again.
 */
function unlockAudio(audio: Audio): void {
  void audio.resume();
  const again = (): void => {
    window.removeEventListener('pointerdown', again, true);
    window.removeEventListener('keydown', again, true);
    void audio.resume();
  };
  window.addEventListener('pointerdown', again, true);
  window.addEventListener('keydown', again, true);
}

/**
 * Everything that must be true of the document before anything game-side
 * builds DOM: the dev key is taken off the URL, the game's page CSS and the
 * design tokens are in force, and the analytics tag exists.
 */
function prepareDocument(): HTMLElement {
  // A tester's link carries the dev stack's key in its fragment (`#key=…`):
  // take it and strip it from the address bar before anything else runs, so no
  // later code can read it off the URL or send it anywhere (net/devKey.ts).
  adoptDevKey();
  const app = injectGameCss();
  // Design tokens: the --hc-* CSS custom properties + type registers every
  // overlay resolves its colors/fonts from (Story 1.11).
  injectTheme();
  // The tab reads as the game for the whole match, not as the site page the
  // seat arrived on — the same title the game document itself carries.
  document.title = GAME_DOCUMENT_TITLE;
  // Build the tag and resolve any stored local override before anything can
  // fire a funnel event (Consent Mode ADVANCED, Story 7.4).
  analytics.boot();
  return app;
}

/**
 * Build the shell. The host ad-SDK seam requires init before any
 * loading/gameplay events, so the ordering is encoded here: init →
 * loadingProgress(0) → stage → loadingProgress(1). The null adapter resolves
 * immediately; the safeAdapter wrap guarantees a misbehaving SDK can never
 * block boot. The canvas is NOT put on the page here: until there is a game to
 * draw on it, the page belongs to the waiting line (game/waitingLine.ts).
 */
export async function bootShell(): Promise<Shell> {
  let audioRef: Audio | null = null;
  const portal = buildPortal(() => audioRef);
  await portal.init();
  portal.loadingProgress(0);
  const stage = await createStage();
  portal.loadingProgress(1);
  const audio = new Audio();
  audioRef = audio;
  unlockAudio(audio);
  // Every stored setting is applied at boot and re-applied on every change.
  setUiScaleVar(hudScale(settings.current, stage.app.screen.width, stage.app.screen.height));
  return { stage, audio, portal, settingsOverlay: buildSettingsOverlay(stage, audio) };
}

/** Throw a built stage away (a mount that failed after building one). */
function dropShell(shell: Shell): void {
  try {
    shell.stage.app.destroy({ removeView: true }, { children: true, texture: true });
  } catch (err) {
    console.warn('[game] dropping the stage failed', err);
  }
}

/**
 * THE GAME TAKES THE PAGE on the first frame it has a server frame to draw: the
 * chart before that has no ship and no HUD on it, so the waiting line keeps the
 * page for those few frames. One step, inside the tick that draws: the line and
 * the game are never on the page together, with no empty frame between them.
 */
function takePageWhenReady(app: HTMLElement, stage: Stage, game: Game, cb: LoopCallbacks): LoopCallbacks {
  let taken = false;
  return {
    ...cb,
    render: (alpha, frameDt) => {
      // A captain resumed after sinking has no ship: a spectator's frames count.
      if (!taken && (game.state.phase === 'active' || game.state.spectating)) {
        taken = true;
        hideWaitingLine();
        app.replaceChildren(stage.app.canvas);
      }
      cb.render(alpha, frameDt);
    },
  };
}

/** Turn a completed connection into the live arena session. */
function buildSession(app: HTMLElement, shell: Shell, conn: Connection): Game {
  const { stage } = shell;
  // The chart layer is built inside buildGame — it needs the camera's zoom.
  const game = buildGame(stage, conn, conn.map, shell.audio, loadSavedClass(), shell.portal, shell.settingsOverlay);
  gameRef = game; // the settings overlay's late-bound view of the live match
  // Everything that outlives a frame is collected here and dropped by the
  // collapse hand-back's teardown (game/wayOut.ts endSession).
  game.disposers.push(bindResize(stage, game));
  game.disposers.push(bindVisibility(game));
  // P (netcode debug) and M (mute) ride the keyboard chokepoint — Story 2.1's
  // single-chokepoint rule.
  game.disposers.push(bindWheelZoom(game));
  const callbacks = { ...makeCallbacks(game), onError: (e: unknown, p: LoopPhase) => reportFrameFailure(game, e, p) };
  game.disposers.push(startLoop(stage.app, takePageWhenReady(app, stage, game, callbacks)));
  hideBanner();
  return game;
}

/**
 * Build the session, then tell the server this captain has loaded.
 *
 * SAID ONCE THE LOOP IS ATTACHED, NOT ON ITS FIRST FRAME: a hidden tab draws
 * none, and its captain would hold the whole match's countdown.
 */
function launchSession(app: HTMLElement, shell: Shell, conn: Connection): Game {
  try {
    const game = buildSession(app, shell, conn);
    gameBuilt(conn.room);
    return game;
  } catch (err) {
    leaveForGood(conn.room);
    releaseSessionLock();
    throw stepFailed('building the game', err);
  }
}

/** Why a mount was refused before it started (`Error.message`). */
export const MOUNT_REFUSED = Object.freeze({
  /** Another tab of this browser is in a match (app/sessionLock.ts) — the
   *  contract's code, so the site's loader can tell it apart. */
  sessionBusy: MOUNT_ERROR.sessionBusy,
  /** `mountGame` already ran on this page. */
  alreadyMounted: 'already-mounted',
});

/** Hold a finished connection until the stage is up. The room can still end in
 *  that time, and a stage that fails has no use for it. */
async function heldForStage(conn: Connection, booting: Promise<Shell>): Promise<Connection> {
  try {
    await inStep('waiting for the stage', Promise.race([conn.over, booting]));
    return conn;
  } catch (err) {
    leaveForGood(conn.room);
    throw err;
  }
}

/**
 * Build the shell and make the connection SIDE BY SIDE (a seat is held for a
 * short time only, and the stage waits on fonts), then undo whichever half
 * succeeded if the other did not: the lock is freed, the token cleared, the
 * room left and the stage dropped, and the mount rejects with the reason. A
 * stage that fails, or `given` aborting, also stops the connection, which can
 * otherwise wait half a minute for the server's map.
 */
async function assemble(
  connect: (signal: AbortSignal) => Promise<Connection>,
  given?: AbortSignal,
): Promise<{ shell: Shell; conn: Connection }> {
  const stop = new AbortController();
  const giveUp = (): void => stop.abort();
  given?.addEventListener('abort', giveUp, { once: true });
  const booting = inStep('building the stage', bootShell());
  booting.catch(giveUp);
  const joining = connect(stop.signal).then((conn) => heldForStage(conn, booting));
  const [booted, joined] = await Promise.allSettled([booting, joining]);
  given?.removeEventListener('abort', giveUp);
  if (booted.status === 'fulfilled' && joined.status === 'fulfilled') {
    return { shell: booted.value, conn: joined.value };
  }
  if (booted.status === 'fulfilled') dropShell(booted.value);
  clearResumeToken();
  releaseSessionLock();
  throw (booted.status === 'rejected' ? booted.reason : (joined as PromiseRejectedResult).reason) as Error;
}

/** The game's URL for a match (amendment 38 d) — the site's `playPathOf`. */
function playPathOf(roomId: string): string {
  return `${PLAY_PATH_PREFIX}${encodeURIComponent(roomId)}`;
}

/** A fresh seat from the site: consume it and start the match. */
async function mountSeat(opts: SeatMount): Promise<void> {
  const app = prepareDocument();
  showWaitingLine(app);
  // BACK STAYS IN THE MATCH from the first moment the game runs, not from the
  // launch: a Back pressed while the game was downloading is undone here.
  armBackGuard(playPathOf(opts.seat.roomId));
  // ONE MATCH PER BROWSER (Eric 2026-08-17), claimed here at mount. It fails
  // open on any machinery failure; a refusal means another tab really is at sea.
  if (!(await acquireSessionLock())) throw new Error(MOUNT_REFUSED.sessionBusy);
  adoptSeatContext(opts);
  // BEFORE the connection is assembled — the token is saved during it, and a
  // reload landing then must resume as what this match is: its private flag
  // (a private match's way out) and the build it runs on (this one's
  // `mount.js`, which main.ts imports on the reload). Both ride beside the
  // token and are cleared with it.
  savePrivateMatch(opts.private);
  saveResumeMount(ownMountPath());
  const { shell, conn } = await assemble((signal) => arenaFromSeat(opts.seat, signal));
  launchSession(app, shell, conn);
  // FUNNEL: match_start (Story 7.2, Eric ruling R4 — "room joined + welcome").
  // On the seat path only: a resume is not a match starting.
  matchContext.funnelStartSent = true;
  analytics.matchStart();
}

/** Why a resume stopped without launching (`Error.message`). */
export const RESUME_CANCELLED = 'resume-cancelled';

/**
 * THE REFRESH RESUME (Story 6.7; Story 13.5, R3): a reload of `/play/<id>`
 * puts the captain back in the match the tab's stored token addresses.
 *
 * Every failure REJECTS, with the lock handed back and the token cleared; the
 * page (main.ts) then goes to the front page. A refused session lock is a
 * failure like any other: this tab cannot have the match while another tab of
 * the browser is at sea. `signal` is the page's cap: once it aborts, the resume
 * stops wherever it is, leaves the room it may have joined, forgets the resume
 * keys and launches nothing.
 */
async function mountResume(opts: ResumeMount): Promise<void> {
  const cancelled = (): boolean => opts.signal?.aborted === true;
  const app = prepareDocument();
  showWaitingLine(app); // the reload's page is as black, and as busy synchronizing
  armBackGuard(playPathOf(opts.roomId)); // as mountSeat: from the first moment
  if (!(await acquireSessionLock())) throw new Error(MOUNT_REFUSED.sessionBusy);
  if (cancelled()) {
    clearResumeToken();
    releaseSessionLock();
    throw new Error(RESUME_CANCELLED);
  }
  adoptResumeContext(); // BEFORE the rejoin: a failed resume clears what it reads
  const rejoin = async (signal: AbortSignal): Promise<Connection> => {
    const resumed = await resumeConnection(signal);
    if (resumed === null) throw new Error('no resume token');
    return resumed;
  };
  const { shell, conn } = await assemble(rejoin, opts.signal).catch((err: unknown) => {
    throw cancelled() ? new Error(RESUME_CANCELLED, { cause: err }) : err;
  });
  const game = launchSession(app, shell, conn);
  game.resumeDeathCheck = true; // R7: did our hull sink while we were away?
  game.resumeCueSeed = true; // R13: this match predates us — do not fire its start cue
}

let mounted = false;

/** The mount contract's one export (play/mountContract.ts). Resolves once the
 *  game is running, or once the page is on its way out because the match was
 *  disbanded before it could be; rejects when it could not be started. */
export const mountGame: MountGame = (opts) => {
  if (mounted) return Promise.reject(new Error(MOUNT_REFUSED.alreadyMounted));
  mounted = true;
  const mounting = opts.kind === 'seat' ? mountSeat(opts) : mountResume(opts);
  return mounting.catch((err: unknown) => {
    hideWaitingLine();
    if (!(err instanceof MatchDisbanded)) throw err;
    handBackCollapse(); // the captains queue again, as from a built game
  });
};

/** Adopt a game built outside a match (the dev/perf staged scene) as the live
 *  one, so the settings overlay reads it. */
export function adoptStagedGame(game: Game): void {
  gameRef = game;
}

/** The document half of the boot, for the staged scene (game/stagedScene.ts). */
export function prepareStagedDocument(): HTMLElement {
  return prepareDocument();
}
