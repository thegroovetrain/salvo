// THE META API'S SETTINGS (Story 13.3, AC 13) — the ONE place this program
// reads its environment. `parseSettings` is pure (env in, result out) so the
// tests exercise it without touching process.env; `loadSettings` is the boot
// wrapper that turns a refusal into one clear line and a non-zero exit.
//
//   PORT               the HTTP port (default 2570 — beside the game server's 2567)
//   REDIS_URL          REQUIRED: redis:// or rediss:// — queue, lobbies and the
//                      link to the game servers all live there
//   HC_DEV_KEY         optional: when set, play / queue / lobby requests need it
//                      as `Authorization: Bearer <key>` (door.ts)
//   HC_SOLO_CREATE_LIMIT  the per-IP create throttle's limit per window; 0
//                      turns it off; unset or unreadable = the default
//                      (createThrottle.ts — its own parser, moved with it)
//   HC_QUEUE_JOIN_LIMIT   the queue join's own per-IP limit per window (epic-13
//                      amendment 14 b); the same convention: 0 turns it off,
//                      unset or unreadable = the default
//   HC_PROXY_HOPS      how many proxies in front of this program are OURS (the
//                      platform's edge): Express trusts exactly that many
//                      `X-Forwarded-For` entries, counted from the right.
//                      Default 0 — no proxy: the header is ignored and a
//                      caller's address is its socket's. Never set it higher
//                      than the real number of proxies: every extra hop is one
//                      a client may forge.
//   HC_PORTAL_ORIGIN   optional comma-separated list of EXACT origins allowed
//                      by CORS (scheme://host[:port], no path); unset = none
//   HC_QUEUE_BOT_FILL  the queue's bot-fill switch, kept raw: its parser is the
//                      queue's own (queueFill.ts), which moves here with it
//   HC_REGION          the region this Meta API forms matches in (default "us")
//   HC_SERVER_NAME     its name in the site's server list (the API row);
//                      unset = Render's RENDER_SERVICE_NAME, else none (the
//                      row then reads its fallback) — the game server's rule
//   HC_DEV_OPTIONS     "1" opens the dev-only routes (`/dev/*`) the stack smoke
//                      uses — the game server's own dev-door convention. Never
//                      set on a deployed service.

import { resolveQueueJoinLimit, resolveSoloCreateLimit } from './createThrottle.js';

/** The slice of an environment this module reads. */
export type MetaEnv = Readonly<Record<string, string | undefined>>;

export interface MetaSettings {
  port: number;
  redisUrl: string;
  /** Undefined when unset or blank: the door is open (local dev). */
  devKey: string | undefined;
  /** Exact origins only; empty = no cross-origin browser is allowed. */
  portalOrigins: readonly string[];
  /** Raw HC_QUEUE_BOT_FILL; undefined when unset. */
  queueBotFill: string | undefined;
  region: string;
  /** HC_SERVER_NAME, else RENDER_SERVICE_NAME, else undefined. */
  name: string | undefined;
  /** True only for HC_DEV_OPTIONS=1: the `/dev/*` routes exist. */
  devOptions: boolean;
  /** Admitted creates one address may make per window; 0 = no throttle. */
  soloCreateLimit: number;
  /** Admitted queue joins one address may make per window; 0 = no limit. */
  queueJoinLimit: number;
  /** Trusted proxies in front of this program; 0 = none. */
  proxyHops: number;
}

export type SettingsResult =
  | { ok: true; settings: MetaSettings }
  | { ok: false; error: string };

const DEFAULT_PORT = 2570;
const DEFAULT_REGION = 'us';

/** Trimmed value, or undefined when unset or blank. */
function present(raw: string | undefined): string | undefined {
  const v = raw?.trim();
  return v === undefined || v === '' ? undefined : v;
}

function parsePort(raw: string | undefined): number | string {
  const v = present(raw);
  if (v === undefined) return DEFAULT_PORT;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 65535) return `PORT must be an integer 1-65535, got "${v}"`;
  return n;
}

/** More hops than any real deployment has is a typo, and a dangerous one. */
const MAX_PROXY_HOPS = 8;

function parseProxyHops(raw: string | undefined): number | string {
  const v = present(raw);
  if (v === undefined) return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_PROXY_HOPS) {
    return `HC_PROXY_HOPS must be an integer 0-${MAX_PROXY_HOPS}, got "${v}"`;
  }
  return n;
}

function parseRedisUrl(raw: string | undefined): string | { error: string } {
  const v = present(raw);
  if (v === undefined) return { error: 'REDIS_URL is required (e.g. redis://localhost:6379)' };
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return { error: 'REDIS_URL is not a valid URL' };
  }
  if (url.protocol !== 'redis:' && url.protocol !== 'rediss:') {
    return { error: 'REDIS_URL must start with redis:// or rediss://' };
  }
  return v;
}

/** True when `s` is exactly an origin: what URL.origin would print for it. */
function isExactOrigin(s: string): boolean {
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === s;
  } catch {
    return false;
  }
}

function parseOrigins(raw: string | undefined): string[] | { error: string } {
  const v = present(raw);
  if (v === undefined) return [];
  const list = v.split(',').map((s) => s.trim()).filter((s) => s !== '');
  const bad = list.find((s) => !isExactOrigin(s));
  if (bad !== undefined) {
    return { error: `HC_PORTAL_ORIGIN entries must be exact origins like https://host[:port], got "${bad}"` };
  }
  return [...new Set(list)];
}

/** Everything the Meta API reads from its environment, read once. Pure. */
export function parseSettings(env: MetaEnv): SettingsResult {
  const redisUrl = parseRedisUrl(env.REDIS_URL);
  if (typeof redisUrl !== 'string') return { ok: false, error: redisUrl.error };
  const port = parsePort(env.PORT);
  if (typeof port === 'string') return { ok: false, error: port };
  const portalOrigins = parseOrigins(env.HC_PORTAL_ORIGIN);
  if (!Array.isArray(portalOrigins)) return { ok: false, error: portalOrigins.error };
  const proxyHops = parseProxyHops(env.HC_PROXY_HOPS);
  if (typeof proxyHops === 'string') return { ok: false, error: proxyHops };
  return {
    ok: true,
    settings: {
      port,
      redisUrl,
      devKey: present(env.HC_DEV_KEY),
      portalOrigins,
      queueBotFill: present(env.HC_QUEUE_BOT_FILL),
      region: present(env.HC_REGION) ?? DEFAULT_REGION,
      name: present(env.HC_SERVER_NAME) ?? present(env.RENDER_SERVICE_NAME),
      devOptions: env.HC_DEV_OPTIONS === '1',
      soloCreateLimit: resolveSoloCreateLimit(env.HC_SOLO_CREATE_LIMIT),
      queueJoinLimit: resolveQueueJoinLimit(env.HC_QUEUE_JOIN_LIMIT),
      proxyHops,
    },
  };
}

/** The boot wrapper: settings, or one clear line on stderr and exit(1). */
export function loadSettings(env: MetaEnv = process.env): MetaSettings {
  const result = parseSettings(env);
  if (!result.ok) {
    console.error(`error meta.settings ${JSON.stringify({ reason: result.error })}`);
    process.exit(1);
  }
  return result.settings;
}
