// THE PUSH PORT OVER REDIS (Story 13.3) — pushPort.ts spoken in Redis commands.
//
// TWO CONNECTIONS. `commands` is the Meta API's ordinary connection. A
// connection that has subscribed can do nothing else, so `events` is its own:
// ONE per copy, however many channels and however many open streams. ioredis
// re-subscribes by itself after a reconnect; what was published while it was
// away is lost, which is why a message is only ever a nudge (pushPort.ts).

import type { Redis } from 'ioredis';
import type { PushPort } from './pushPort.js';

/** Delete the lock only if this owner's token is still in it. */
const RELEASE_IF_OWNER = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0`;

/** Extend the lock only if this owner's token is still in it. */
const RENEW_IF_OWNER = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('pexpire', KEYS[1], ARGV[2])
end
return 0`;

export interface PushConnections {
  commands: Redis;
  /** Subscribes, and so does nothing else. */
  events: Redis;
}

export function createPushPort(conn: PushConnections): PushPort {
  const { commands, events } = conn;
  const handlers = new Map<string, Array<(message: string) => void>>();
  events.on('message', (channel: string, message: string) => {
    for (const handler of handlers.get(channel) ?? []) handler(message);
  });
  return {
    async acquire(key, owner, ttlMs) {
      return (await commands.set(key, owner, 'PX', ttlMs, 'NX')) === 'OK';
    },
    async release(key, owner) {
      return (await commands.eval(RELEASE_IF_OWNER, 1, key, owner)) === 1;
    },
    async renew(key, owner, ttlMs) {
      return (await commands.eval(RENEW_IF_OWNER, 1, key, owner, String(ttlMs))) === 1;
    },

    async publish(channel, message) {
      await commands.publish(channel, message);
    },
    async subscribe(channel, handler) {
      const list = handlers.get(channel) ?? [];
      list.push(handler);
      handlers.set(channel, list);
      if (list.length === 1) await events.subscribe(channel);
    },

    close() {
      events.disconnect();
    },
  };
}
