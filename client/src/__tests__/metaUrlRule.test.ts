// The build's rule for VITE_META_URL (net/metaUrlRule.ts): present is not
// enough — it must be an absolute http(s) URL, or the build stops.
import { describe, expect, it } from 'vitest';
import { isMetaUrl } from '../net/metaUrlRule.js';

describe('VITE_META_URL', () => {
  it('is accepted as an absolute http or https URL', () => {
    for (const ok of ['http://localhost:2570', 'https://meta.example.test', ' https://meta.example.test/ ']) {
      expect(isMetaUrl(ok), ok).toBe(true);
    }
  });

  it('is refused when missing, blank, schemeless, relative or another scheme', () => {
    for (const bad of [undefined, '', '   ', 'localhost:2570', 'meta.example.test', '/api', 'ws://localhost:2570', 'ftp://x.test', 'http://']) {
      expect(isMetaUrl(bad), String(bad)).toBe(false);
    }
  });
});
