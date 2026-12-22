// "THIS CAPTAIN'S GAME IS BUILT" (`MSG.loaded`): what the server's countdown
// waits for.

import type { Room } from '@colyseus/sdk';
import { MSG } from '@salvo/shared';

/**
 * The game is on the stage and its loop runs: tell the server, and let the SDK
 * reconnect this room from here on (net/connection.ts `outfitArena`).
 *
 * Said again after every in-page reconnect. The server takes a repeat as
 * nothing, and the first one may be lost: it can go out on a socket that has
 * just died, and the SDK keeps only its last ten unsent messages, which half a
 * second of inputs fills. A microtask late, because `onReconnect` fires inside
 * the SDK's JOIN_ROOM handler, before it has acknowledged the join.
 *
 * `room.send` with no payload is safe while the socket is down: unlike
 * `sendBytes` (net/inputSend.ts), it queues a copy.
 */
export function gameBuilt(room: Room): void {
  const say = (): void => room.send(MSG.loaded);
  room.reconnection.enabled = true;
  room.onReconnect(() => queueMicrotask(say));
  say();
}
