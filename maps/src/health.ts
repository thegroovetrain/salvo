// THE HEALTH CHECK of a program with no port (compose files: `node
// dist/health.js`; exit 0 = healthy). The loop restarts the ready list's expiry
// on every pass, so a list whose expiry was restarted just now means the loop
// is turning, its Redis answers and at least one map is ready.

import { Redis } from 'ioredis';
import { MAP_STOCK_KEYS, MAP_STOCK_TIMING } from '@salvo/shared';
import { loadSettings } from './settings.js';

/** Longer than any one map takes, ms. */
const FRESH_MS = 60_000;

const redis = new Redis(loadSettings().redisUrl, { maxRetriesPerRequest: 0, retryStrategy: () => null });
redis.on('error', () => undefined); // the failed command below is the answer
const left = await redis.pttl(MAP_STOCK_KEYS.ready).catch(() => -1);
process.exit(left > MAP_STOCK_TIMING.readyTtlMs - FRESH_MS ? 0 : 1);
