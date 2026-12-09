// THE LINE PORT OVER REDIS (Story 13.3; epic-13 amendment 15) — linePort.ts
// spoken in Redis. Three plain commands: the line is put together by the
// queue's and the lobbies' own scripts.

import type { Redis } from 'ioredis';
import { LINE_KEYS, type LinePort } from './linePort.js';

export function createLinePort(commands: Redis): LinePort {
  return {
    head: (limit) => commands.zrange(LINE_KEYS.line, 0, limit - 1),
    async remove(member) {
      await commands.zrem(LINE_KEYS.line, member);
    },
    length: () => commands.zcard(LINE_KEYS.line),
  };
}
