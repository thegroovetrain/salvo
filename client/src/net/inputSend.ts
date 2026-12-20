// The input's way onto the wire: encoded, then sent as raw bytes.

import type { Room } from '@colyseus/sdk';
import { encodeInput, type InputMsg } from '@salvo/shared';

/**
 * While the socket is down the SDK queues messages to flush on reconnect, and
 * `sendBytes` (0.18.2, unlike `send`) queues a VIEW of its one scratch buffer:
 * the next message overwrites every queued input. So the entry it just queued
 * is swapped for a copy.
 */
export function sendInput(room: Room, type: string, msg: InputMsg): void {
  room.sendBytes(type, encodeInput(msg));
  if (room.connection.isOpen) return;
  const queued = room.reconnection.enqueuedMessages.at(-1);
  if (queued !== undefined) queued.data = queued.data.slice();
}
