// ONCE-ONLY WORK AND FAN-OUT, AS A PORT (Story 13.3, AC 6; epic-13 amendment
// 13). The two things every pushed surface of the Meta API needs from Redis,
// named by what they mean — the queue uses them today, the lobbies next:
//
//   THE LOCK     work that must happen once across every copy (a queue step, a
//                lobby countdown) is taken under a lock: a key set only if
//                absent, holding a token unique to this taking, with an expiry
//                so a copy that dies holding it frees it. Only the holder's
//                token releases or renews it.
//   THE FAN-OUT  a browser's stream and its POSTs land on DIFFERENT copies (no
//                sticky sessions), so "something changed" is published on a
//                channel every copy listens to. Publish / subscribe delivers
//                to whoever is listening at that instant and to nobody else —
//                so a message is only ever a NUDGE to re-read Redis, never the
//                state itself.
//
// pushRedis.ts speaks this in Redis commands; the tests use an in-memory
// stand-in several copies share (__tests__/fakePush.ts).

import { randomUUID } from 'node:crypto';

export interface PushPort {
  /** Take `key` for `ttlMs` if nobody holds it. True = `owner` holds it now. */
  acquire(key: string, owner: string, ttlMs: number): Promise<boolean>;
  /** Give `key` up — only if `owner` still holds it. True = it was released. */
  release(key: string, owner: string): Promise<boolean>;
  /** Hold `key` for another `ttlMs` — only if `owner` still holds it. */
  renew(key: string, owner: string, ttlMs: number): Promise<boolean>;

  publish(channel: string, message: string): Promise<void>;
  /** Hear every message published on `channel` from now on, from any copy
   *  (this one included). */
  subscribe(channel: string, handler: (message: string) => void): Promise<void>;

  close(): void;
}

export type LockResult<T> = { held: true; value: T } | { held: false };

/**
 * Run `work` only if this caller can take `key`; release it afterwards. The
 * lock is renewed only when `work` asks — `renew()` holds it for another
 * `ttlMs` and answers false once it is no longer this caller's (it expired
 * under a stall, and another copy may hold it now). Work that never renews
 * must fit inside `ttlMs`; any `work` must still be correct if the lock is
 * lost under it (its own writes are compare-and-set). A failed release is
 * harmless — the expiry frees the key.
 */
export async function withLock<T>(
  port: PushPort,
  key: string,
  ttlMs: number,
  work: (renew: () => Promise<boolean>) => Promise<T>,
): Promise<LockResult<T>> {
  const owner = randomUUID();
  if (!(await port.acquire(key, owner, ttlMs))) return { held: false };
  try {
    return { held: true, value: await work(() => port.renew(key, owner, ttlMs)) };
  } finally {
    await port.release(key, owner).catch(() => false);
  }
}
