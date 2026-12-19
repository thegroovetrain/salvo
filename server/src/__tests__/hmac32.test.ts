// `Hmac32` is `createHmac('sha256', key)` read as its first 4 bytes.

import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { HMAC32_MAX_BYTES, Hmac32, hmac32For } from '../game/hmac32.js';

/** Deterministic bytes: a hash of a counter, as many as asked. */
function bytes(tag: string, n: number): Buffer {
  const out: Buffer[] = [];
  for (let i = 0; i * 32 < n; i++) out.push(createHash('sha256').update(`${tag}/${i}`).digest());
  return Buffer.concat(out).subarray(0, n);
}

describe('Hmac32', () => {
  it('equals node\'s HMAC-SHA256 for every message length it takes, under keys shorter than, equal to and longer than a block', () => {
    for (const keyLen of [0, 1, 31, 32, 63, 64, 65, 200]) {
      const key = bytes(`key${keyLen}`, keyLen);
      const h = new Hmac32(key);
      for (let len = HMAC32_MAX_BYTES; len >= 0; len--) {
        for (let k = 0; k < 4; k++) { // the same instance again and again: no call leaks into the next
          const msg = bytes(`m${keyLen}/${len}/${k}`, len);
          msg.forEach((b, i) => h.msg.setUint8(i, b));
          expect(h.first32(len), `key ${keyLen}, message ${len}`).toBe(createHmac('sha256', key).update(msg).digest().readUInt32BE(0));
        }
      }
    }
  });

  it('refuses a message that does not fit, and is made once per key', () => {
    const key = bytes('k', 32);
    expect(() => new Hmac32(key).first32(HMAC32_MAX_BYTES + 1)).toThrow();
    expect(hmac32For(key)).toBe(hmac32For(key));
    expect(hmac32For(Buffer.from(key))).not.toBe(hmac32For(key));
  });
});
