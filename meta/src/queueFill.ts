// THE STANDARD QUEUE'S BOT-FILL SWITCH (Story 10.11, epic-10 amendment 20) —
// the ONE parser of HC_QUEUE_BOT_FILL. queue.ts stays pure; the queue and the
// live counts both ask this module, so the queue window and the home screen can
// never disagree about the arm minimum.
//
// MOVED UNCHANGED from the game server's rooms/queueFill.ts (Story 13.3, AC 8):
// the switch is the Meta API's setting now. settings.ts reads the environment
// and keeps the raw string; index.ts hands it here.
//
//   HC_QUEUE_BOT_FILL  a NUMBER OF SECONDS (Eric 2026-11-10): how long the
//                      standard queue holds before it fills the empty seats
//                      with bots. A finite number > 0 turns bot fill ON — one
//                      captain arms, the hold is that many seconds, and the
//                      arena forms filled to CONFIG.map.playerCap. Unset,
//                      empty, 0, negative or non-numeric turns it OFF: the
//                      queue arms at CONFIG.match.minHumans, holds
//                      CONFIG.match.queueTimerMs and seats no bots.
//
// A production switch, set per service on Render — deliberately NOT gated on
// HC_DEV_OPTIONS (a smoke simply boots the Meta API with a small value).
//
// The parser takes the env as an argument, so it never touches process.env
// (settings.ts is the one place this program reads its environment).

import { CONFIG } from '@salvo/shared';

/** The slice of an environment this module reads. */
export type QueueEnv = Readonly<Record<string, string | undefined>>;

/** What the queue (and the live counts) are built from. */
export interface QueueFillSettings {
  /** True: an expiring pool forms an arena filled with bots to the cap. */
  botFill: boolean;
  /** Captains required to ARM the pool: 1 with bot fill, else
   *  CONFIG.match.minHumans (a bot-less arena still needs that many people). */
  armMinimum: number;
  /** ms an armed pool is held before it forms. */
  queueTimerMs: number;
}

/** The bot-fill hold in whole ms, or null when HC_QUEUE_BOT_FILL is off. */
function botFillHoldMs(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') return null;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  // Whole ms (the wire's startsInMs stays an integer), and never rounded down
  // to 0: any value above zero is ON, however small.
  return Math.max(1, Math.round(seconds * 1000));
}

/** Everything the queue reads from its environment, read once. */
export function queueFillSettings(env: QueueEnv): QueueFillSettings {
  const holdMs = botFillHoldMs(env.HC_QUEUE_BOT_FILL);
  if (holdMs === null) {
    return { botFill: false, armMinimum: CONFIG.match.minHumans, queueTimerMs: CONFIG.match.queueTimerMs };
  }
  return { botFill: true, armMinimum: 1, queueTimerMs: holdMs };
}
