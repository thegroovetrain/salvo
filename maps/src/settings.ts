// THE MAP MAKER'S SETTINGS — the ONE place this program reads its environment.
// `parseSettings` is pure (env in, result out) so the tests exercise it without
// touching process.env; `loadSettings` is the boot wrapper that turns a refusal
// into one clear line and a non-zero exit.
//
//   REDIS_URL          REQUIRED: redis:// or rediss:// — the same Redis the game
//                      servers use; the stock and the asks live there

/** The slice of an environment this module reads. */
export type MapsEnv = Readonly<Record<string, string | undefined>>;

export interface MapsSettings {
  redisUrl: string;
}

export type SettingsResult =
  | { ok: true; settings: MapsSettings }
  | { ok: false; error: string };

/** Everything the map maker reads from its environment, read once. Pure. A
 *  refusal never repeats the value: it may carry a password. */
export function parseSettings(env: MapsEnv): SettingsResult {
  const redisUrl = env.REDIS_URL?.trim() ?? '';
  if (redisUrl === '') return { ok: false, error: 'REDIS_URL is required (e.g. redis://localhost:6379)' };
  let url: URL;
  try {
    url = new URL(redisUrl);
  } catch {
    return { ok: false, error: 'REDIS_URL is not a valid URL' };
  }
  if (url.protocol !== 'redis:' && url.protocol !== 'rediss:') {
    return { ok: false, error: 'REDIS_URL must start with redis:// or rediss://' };
  }
  return { ok: true, settings: { redisUrl } };
}

/** The boot wrapper: settings, or one clear line on stderr and exit(1). */
export function loadSettings(env: MapsEnv = process.env): MapsSettings {
  const result = parseSettings(env);
  if (!result.ok) {
    console.error(`error maps.settings ${JSON.stringify({ reason: result.error })}`);
    process.exit(1);
  }
  return result.settings;
}
