// THE META API'S REDIS CONNECTIONS (Story 13.3). Everything the Meta API knows
// between requests lives in Redis (AC 6), so this is opened at boot — but a
// Redis outage must never take the process (or `/health`) down with it:
// ioredis reconnects on its own with backoff, and this module only logs the
// transitions — one line when the link drops, one when it is back — so a long
// outage does not flood the log. The URL is never logged (it may carry a
// password).
//
// `role` names what a connection is for in those lines: the ordinary
// `commands` connection, or one of the two that only ever block (linkRedis.ts).

import { Redis } from 'ioredis';
import { logInfo, logWarn } from './log.js';

export function connectRedis(url: string, role = 'commands'): Redis {
  const redis = new Redis(url, {
    // Queue a command while reconnecting rather than fail it at once; a
    // request handler still sees an error if the outage outlasts this.
    maxRetriesPerRequest: 3,
  });
  let down = false;
  redis.on('ready', () => {
    down = false;
    logInfo('meta.redis', { role, state: 'ready' });
  });
  redis.on('error', (err: Error) => {
    if (down) return;
    down = true;
    logWarn('meta.redis', { role, state: 'error', message: err.message });
  });
  return redis;
}
