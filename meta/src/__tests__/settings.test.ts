import { describe, expect, it } from 'vitest';
import { parseSettings, type MetaEnv, type MetaSettings } from '../settings.js';

const BASE: MetaEnv = { REDIS_URL: 'redis://localhost:6379' };

function ok(env: MetaEnv): MetaSettings {
  const r = parseSettings(env);
  if (!r.ok) throw new Error(`expected ok, got: ${r.error}`);
  return r.settings;
}

function refusal(env: MetaEnv): string {
  const r = parseSettings(env);
  if (r.ok) throw new Error('expected a refusal');
  return r.error;
}

describe('parseSettings — required settings', () => {
  it('refuses to boot without REDIS_URL, and the reason names it', () => {
    for (const v of [undefined, '', '   ']) {
      expect(refusal({ REDIS_URL: v })).toContain('REDIS_URL');
    }
  });

  it('refuses a REDIS_URL that is not a redis URL', () => {
    for (const v of ['localhost:6379', 'http://localhost:6379', 'not a url']) {
      expect(refusal({ REDIS_URL: v })).toContain('REDIS_URL');
    }
  });

  it('accepts redis:// and rediss:// and keeps the URL as given', () => {
    for (const v of ['redis://redis:6379', 'rediss://user:pw@host:6380/0']) {
      expect(ok({ REDIS_URL: v }).redisUrl).toBe(v);
    }
  });
});

describe('parseSettings — PORT', () => {
  it('defaults to a usable port when unset or blank', () => {
    for (const v of [undefined, '']) {
      const { port } = ok({ ...BASE, PORT: v });
      expect(Number.isInteger(port) && port >= 1 && port <= 65535).toBe(true);
    }
  });

  it('takes a valid port as given', () => {
    expect(ok({ ...BASE, PORT: '4321' }).port).toBe(4321);
  });

  it('refuses a port that is not an integer in range, naming PORT', () => {
    for (const v of ['0', '65536', '-1', '12.5', 'abc']) {
      expect(refusal({ ...BASE, PORT: v })).toContain('PORT');
    }
  });
});

describe('parseSettings — HC_PORTAL_ORIGIN (CORS: exact origins only)', () => {
  it('allows no origin when unset', () => {
    expect(ok(BASE).portalOrigins).toEqual([]);
  });

  it('splits a comma list, trims, and drops duplicates and empties', () => {
    const { portalOrigins } = ok({
      ...BASE,
      HC_PORTAL_ORIGIN: ' http://localhost:5173 ,https://a.example.com,, http://localhost:5173',
    });
    expect([...portalOrigins].sort()).toEqual(['http://localhost:5173', 'https://a.example.com']);
  });

  it('refuses anything that is not exactly an origin', () => {
    for (const v of ['https://a.example.com/', 'https://a.example.com/path', '*', 'a.example.com', 'ftp://a.example.com']) {
      expect(refusal({ ...BASE, HC_PORTAL_ORIGIN: v })).toContain('HC_PORTAL_ORIGIN');
    }
  });
});

describe('parseSettings — optional settings', () => {
  it('treats a blank dev key as no key (the door is open)', () => {
    expect(ok({ ...BASE, HC_DEV_KEY: '  ' }).devKey).toBeUndefined();
    expect(ok({ ...BASE, HC_DEV_KEY: 's3cret' }).devKey).toBe('s3cret');
  });

  it('passes the queue bot-fill value through raw for the queue policy to parse', () => {
    expect(ok(BASE).queueBotFill).toBeUndefined();
    expect(ok({ ...BASE, HC_QUEUE_BOT_FILL: '7' }).queueBotFill).toBe('7');
  });

  it('always has a region, and takes the one given', () => {
    expect(ok(BASE).region.length).toBeGreaterThan(0);
    expect(ok({ ...BASE, HC_REGION: 'eu' }).region).toBe('eu');
  });
});
