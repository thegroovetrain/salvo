// THE GAME SERVER'S OWN SETTINGS (Story 13.3, AC 16 / AC 17) — the environment
// the link, `/health`, the seat address and CORS read. `parseServerSettings`
// is pure (env in, result out); `loadServerSettings` is the boot wrapper that
// turns a refusal into one clear line and a non-zero exit.
//
//   REDIS_URL          optional. Set = this server joins the link: it announces
//                      itself, hosts matches the Meta API asks for and sends
//                      results. Unset = a stand-alone server (the smokes that
//                      boot their own), no link at all.
//   HC_PUBLIC_ADDRESS  where a browser reaches this server: a bare host[:port],
//                      no scheme. Falls back to Render's RENDER_EXTERNAL_HOSTNAME.
//                      REQUIRED with REDIS_URL — a seat must name its server.
//   HC_CAPACITY        how many matches this server may hold at once: a
//                      positive integer. REQUIRED with REDIS_URL.
//   HC_REGION          the region it serves (default "us").
//   HC_SERVER_NAME     its name in the site's server list; unset = Render's
//                      RENDER_SERVICE_NAME, else the list names it by region.
//   HC_PORTAL_ORIGIN   comma-separated EXACT origins allowed by CORS
//                      (scheme://host[:port]); unset = no cross-origin browser.
//   HC_BUILD           the commit this build came from; else RENDER_GIT_COMMIT,
//                      else "dev".

export type ServerEnv = Readonly<Record<string, string | undefined>>;

/** What the link needs; present only when REDIS_URL is set. */
export interface LinkSettings {
  redisUrl: string;
  capacity: number;
}

export interface ServerSettings {
  /** Bare host[:port] a seat names; undefined on a stand-alone server. */
  publicAddress: string | undefined;
  region: string;
  /** HC_SERVER_NAME, else RENDER_SERVICE_NAME, else undefined: the list then
   *  names it by region. */
  name: string | undefined;
  build: string;
  /** Exact origins only; empty = no cross-origin browser is allowed. */
  portalOrigins: readonly string[];
  link: LinkSettings | undefined;
}

export type ServerSettingsResult =
  | { ok: true; settings: ServerSettings }
  | { ok: false; error: string };

interface Refusal {
  error: string;
}

const DEFAULT_REGION = 'us';
/** host[:port][/path] — never a scheme, a query or credentials. */
const BARE_ADDRESS = /^[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?$/;

/** Trimmed value, or undefined when unset or blank. */
function present(raw: string | undefined): string | undefined {
  const v = raw?.trim();
  return v === undefined || v === '' ? undefined : v;
}

/** The build id from an environment. Pure. */
export function buildId(env: ServerEnv): string {
  return present(env.HC_BUILD) ?? present(env.RENDER_GIT_COMMIT) ?? 'dev';
}

function parseAddress(env: ServerEnv): string | undefined | Refusal {
  const v = present(env.HC_PUBLIC_ADDRESS) ?? present(env.RENDER_EXTERNAL_HOSTNAME);
  if (v === undefined) return undefined;
  if (!BARE_ADDRESS.test(v)) {
    return { error: `HC_PUBLIC_ADDRESS must be a bare host[:port] with no scheme, got "${v}"` };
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

function parseOrigins(raw: string | undefined): string[] | Refusal {
  const v = present(raw);
  if (v === undefined) return [];
  const list = v.split(',').map((s) => s.trim()).filter((s) => s !== '');
  const bad = list.find((s) => !isExactOrigin(s));
  if (bad !== undefined) {
    return { error: `HC_PORTAL_ORIGIN entries must be exact origins like https://host[:port], got "${bad}"` };
  }
  return [...new Set(list)];
}

function parseRedisUrl(v: string): string | Refusal {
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

function parseCapacity(raw: string | undefined): number | Refusal {
  const v = present(raw);
  if (v === undefined) {
    return { error: 'HC_CAPACITY is required with REDIS_URL (how many matches this server may hold)' };
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) return { error: `HC_CAPACITY must be a positive integer, got "${v}"` };
  return n;
}

function parseLink(env: ServerEnv, address: string | undefined): LinkSettings | undefined | Refusal {
  const raw = present(env.REDIS_URL);
  if (raw === undefined) return undefined;
  const redisUrl = parseRedisUrl(raw);
  if (typeof redisUrl !== 'string') return redisUrl;
  if (address === undefined) {
    return {
      error: 'HC_PUBLIC_ADDRESS (or RENDER_EXTERNAL_HOSTNAME) is required with REDIS_URL: a seat must name this server',
    };
  }
  const capacity = parseCapacity(env.HC_CAPACITY);
  if (typeof capacity !== 'number') return capacity;
  return { redisUrl, capacity };
}

function isRefusal(v: unknown): v is Refusal {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'error' in v;
}

/** Everything this file's header lists, read once. Pure. */
export function parseServerSettings(env: ServerEnv): ServerSettingsResult {
  const publicAddress = parseAddress(env);
  if (isRefusal(publicAddress)) return { ok: false, error: publicAddress.error };
  const portalOrigins = parseOrigins(env.HC_PORTAL_ORIGIN);
  if (isRefusal(portalOrigins)) return { ok: false, error: portalOrigins.error };
  const link = parseLink(env, publicAddress);
  if (isRefusal(link)) return { ok: false, error: link.error };
  return {
    ok: true,
    settings: {
      publicAddress,
      region: present(env.HC_REGION) ?? DEFAULT_REGION,
      name: present(env.HC_SERVER_NAME) ?? present(env.RENDER_SERVICE_NAME),
      build: buildId(env),
      portalOrigins,
      link,
    },
  };
}

let loaded: ServerSettings | undefined;

/** The boot wrapper: settings (read once per process), or one clear line on
 *  stderr and exit(1). */
export function loadServerSettings(env: ServerEnv = process.env): ServerSettings {
  if (loaded !== undefined) return loaded;
  const result = parseServerSettings(env);
  if (!result.ok) {
    console.error(`error server.settings ${JSON.stringify({ reason: result.error })}`);
    process.exit(1);
  }
  loaded = result.settings;
  return loaded;
}
