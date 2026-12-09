// WHAT `VITE_META_URL` MUST BE (Story 13.3, AC 18). The Meta API's address is
// baked into the bundle at build time and every request before a match goes
// to it, so the build (client/vite.config.ts) refuses anything but an absolute
// http(s) URL. Pure; imported by the build config, which is why it is its own
// tiny module.

/** True for an absolute http:// or https:// URL. */
export function isMetaUrl(raw: string | undefined): boolean {
  const v = raw?.trim();
  if (!v) return false;
  try {
    const u = new URL(v);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.host !== '';
  } catch {
    return false;
  }
}
