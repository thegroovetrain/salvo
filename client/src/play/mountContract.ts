/**
 * THE MOUNT CONTRACT (Story 13.5, spec R1/R2/R5/R10/R11) — the one seam between
 * the static site (`client/src/site/**`, no Pixi/Colyseus) and the game build
 * (`client/src/game/mount.ts`, emitted at `/game/<commit>/mount.js`).
 *
 * TYPES AND CONSTANTS ONLY. Both sides import this file; it must never import a
 * value from anything but itself, so the site fence stays clean.
 */
import type { BotDifficulty, LinkSeat, QueueKind } from '@salvo/shared';

/** What the site hands the game. `seat`: a fresh seat from the queue, a solo
 *  create or a lobby; `resume`: the `/play/<id>` page after a reload. */
export type MountOptions =
  | { kind: 'seat'; seat: LinkSeat; private: boolean; returnTo: string; queues: readonly QueuePick[] }
  | { kind: 'resume'; roomId: string; signal?: AbortSignal };

/** The game build's entry module exports exactly this. */
export type MountGame = (opts: MountOptions) => Promise<void>;

/** One queue the captain joined from the Play dialog (R6: a list, Solo today). */
export interface QueuePick {
  /** The queue's kind — what `POST /queue/join` is sent (QUEUE_KIND). */
  kind: QueueKind;
  size: 'solo';
  /** Vs AI only: the bots' tier the captain picked (absent on Casual, and on
   *  a pick stored before tiers — the Meta API then gives Normal). */
  difficulty?: BotDifficulty;
}

/** Why `mountGame` rejected, as its `Error.message` — the ones the site's
 *  loader tells apart. `sessionBusy`: another tab of this browser is at sea
 *  (app/sessionLock.ts); the loader shows the at-sea words, not "unreachable". */
export const MOUNT_ERROR = Object.freeze({
  sessionBusy: 'session-busy',
} as const);

/** The game build's entry file name inside `/game/<commit>/` (R1). */
export const MOUNT_FILE = 'mount.js';

/** The face of the first words the game shows (game/waitingLine.ts), as the font
 *  API asks for one; any size is the same file. No site page uses this weight,
 *  so the site asks for it ahead of a match. */
export const GAME_FIRST_FACE = '400 16px "Geist Mono"';

/** The game's URL during a match: `/play/<roomId>` (amendment 38 d). */
export const PLAY_PATH_PREFIX = '/play/';

/** sessionStorage keys shared by the site and the game (per tab). */
export const PLAY_STORAGE = {
  /** R10: the remembered page (path + search + hash) for the way out. */
  returnTo: 'hullcracker.returnTo',
  /** R11: the game hands a collapse requeue back to the site: JSON QueuePick[]. */
  requeue: 'hullcracker.requeue',
  /** R5: the running queue: JSON { tickets: string[]; picks: QueuePick[]; startedAt: number }. */
  queue: 'hullcracker.queue',
  /** R5: the lobby berth: JSON { code: string; ticket: string }. */
  lobby: 'hullcracker.lobby',
  /** A seat whose game build could not be loaded or mounted: the words the
   *  Play dialog shows on the remembered page (the loader writes, the site's
   *  boot reads and clears). */
  playFailed: 'hullcracker.playFailed',
  /** The page this tab's last way out went to (a dead `/play/<id>` loaded
   *  later goes there): the game's ways out and the site loader's write it. */
  lastReturnTo: 'hullcracker.lastReturnTo',
} as const;
