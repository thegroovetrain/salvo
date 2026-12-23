// FROM THE SEAT TO THE MATCH: the wait between joining a room and having
// everything the game is built from — the welcome and the map.
//
// A room exists before its map does. Its seed arrives early (`MSG.loading`)
// when the server knows it, so the browser builds the map while the server gets
// its own; the welcome follows once the server's is in. The welcome's seed is
// the one that counts: an early map of another seed is thrown away.
//
// The room may end at any moment of this, up to the game being on screen:
// `roomOver` is the one watch on that, and every wait here is raced against it.

import type { Room } from '@colyseus/sdk';
import { MAP_STOCK_TIMING, MSG, type GameMap, type LoadingMsg, type WelcomeMsg } from '@salvo/shared';
import { startMapBuild, type MapBuild } from './mapBuild.js';

/**
 * How long a joined room may take to send its welcome.
 *
 * The server closes a room that has had no map for `giveUpMs`, counted from
 * before the captain boarded, and that close ends the wait at once. This is
 * only for a server that says nothing at all, so it must be the LATER of the
 * two: the 5 s on top are the time the close, or a last-moment welcome, gets to
 * cross a slow connection. It does not depend on `MSG.loading` having arrived:
 * a room with no map yet may not know its seed either.
 */
const WELCOME_TIMEOUT_MS = MAP_STOCK_TIMING.giveUpMs + 5_000;

/** The server disbanded the match (`MSG.requeue`) before the game was built. */
export class MatchDisbanded extends Error {}

/** `err`, saying which step of the start it broke. A disbanded match is an
 *  outcome, not a failure, and stays what it is. */
export function stepFailed(step: string, err: unknown): Error {
  if (err instanceof MatchDisbanded) return err;
  return new Error(`${step} failed: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
}

/** `work`, its failure saying which step it was. */
export async function inStep<T>(step: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (err) {
    throw stepFailed(step, err);
  }
}

/**
 * Rejects when this room can no longer become the captain's match: its socket
 * closed, the server disbanded it, or `signal` gave up on it. Never resolves.
 */
export function roomOver(room: Room, signal?: AbortSignal): Promise<never> {
  const over = new Promise<never>((_, reject) => {
    const abandon = (): void => reject(new Error('the page gave up on it'));
    room.onLeave((code) => reject(new Error(`the connection closed (code ${code})`)));
    room.onMessage(MSG.requeue, () => reject(new MatchDisbanded('the match was disbanded')));
    signal?.addEventListener('abort', abandon, { once: true });
    if (signal?.aborted === true) abandon();
  });
  over.catch(() => undefined); // it may end when nobody is waiting on it
  return over;
}

function welcomeOf(room: Room): Promise<WelcomeMsg> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no welcome in ${WELCOME_TIMEOUT_MS} ms`)), WELCOME_TIMEOUT_MS);
    room.onMessage(MSG.welcome, (msg: WelcomeMsg) => {
      clearTimeout(timer);
      resolve(msg);
    });
    room.onError((code, message) => {
      clearTimeout(timer);
      reject(new Error(`room error ${code}: ${message ?? ''}`));
    });
    room.onLeave(() => clearTimeout(timer)); // roomOver says why
  });
}

/** Wait for the welcome and the map it names. Rejects as soon as the room is
 *  over; no map is left building behind it either way. */
export async function awaitMatch(room: Room, over: Promise<never>): Promise<{ welcome: WelcomeMsg; map: GameMap }> {
  let build = null as MapBuild | null;
  let seedIsFinal = false;
  const buildFor = (seed: number): MapBuild => {
    if (build?.seed === seed) return build;
    build?.cancel();
    build = startMapBuild(seed);
    return build;
  };
  room.onMessage(MSG.loading, (msg: LoadingMsg) => {
    if (!seedIsFinal) buildFor(msg.mapSeed);
  });
  try {
    const welcome = await inStep('waiting for the match', Promise.race([over, welcomeOf(room)]));
    seedIsFinal = true;
    const map = await inStep('building the map', Promise.race([over, buildFor(welcome.mapSeed).map]));
    warnOnOtherRadius(map, welcome);
    return { welcome, map };
  } finally {
    seedIsFinal = true;
    build?.cancel();
  }
}

/** The ocean is one fixed size, so the seed alone gives the server's map. */
function warnOnOtherRadius(map: GameMap, welcome: WelcomeMsg): void {
  if (Math.abs(map.radius - welcome.mapRadius) <= 1e-6) return;
  console.warn(`[net] regenerated map radius ${map.radius} != welcome mapRadius ${welcome.mapRadius}`);
}
