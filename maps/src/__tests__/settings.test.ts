import { describe, expect, it } from 'vitest';
import { parseSettings } from '../settings.js';

describe('parseSettings', () => {
  it('refuses to boot without a redis URL, names the setting and never repeats the value', () => {
    for (const v of [undefined, '', '   ', 'localhost:6379', 'http://user:secret@host', 'not a secret url']) {
      const r = parseSettings({ REDIS_URL: v });
      if (r.ok) throw new Error('expected a refusal');
      expect(r.error).toContain('REDIS_URL');
      expect(r.error).not.toContain('secret');
    }
  });

  it('takes redis:// and rediss:// as given', () => {
    for (const v of ['redis://redis:6379', 'rediss://user:pw@host:6380/0']) {
      expect(parseSettings({ REDIS_URL: v })).toEqual({ ok: true, settings: { redisUrl: v } });
    }
  });
});
