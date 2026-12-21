// What each client has been sent so far, so a frame can leave out what has not
// changed: the crate list's send memo (frames.ts `dropsToSend`) and the binary
// encoder. They describe the same stream, so they live and reset together.

import { FrameEncoder, type FrameMsg } from '@salvo/shared';
import { DropSendLedger, type DropSendMemo } from './frames.js';

/**
 * One per room. THE RULE FOR THE CALLER: a frame built or encoded for a client
 * that did not go out is a hole in its stream — `reset` the client, or every
 * later frame would be read against one it never got.
 */
export class FrameWire {
  private readonly drops = new DropSendLedger();
  private readonly encoders = new Map<string, FrameEncoder>();

  memoFor(clientId: string): DropSendMemo {
    return this.drops.memoFor(clientId);
  }

  encode(clientId: string, frame: FrameMsg): Uint8Array {
    let encoder = this.encoders.get(clientId);
    if (encoder === undefined) this.encoders.set(clientId, (encoder = new FrameEncoder()));
    return encoder.encode(frame);
  }

  /** The client's next frame is a keyframe: everything, the crate list included. */
  reset(clientId: string): void {
    this.drops.reset(clientId);
    this.encoders.get(clientId)?.reset();
  }

  /** The seat is gone. */
  forget(clientId: string): void {
    this.drops.forget(clientId);
    this.encoders.delete(clientId);
  }
}
