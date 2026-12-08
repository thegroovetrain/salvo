// THE DOOR'S KEY IS COMPARED IN CONSTANT TIME (Story 13.3, AC 7). Its own file
// because it watches node:crypto for the whole module graph: every verdict the
// door gives on a presented key — right, wrong, short or long — must go through
// `timingSafeEqual`, never through `===`.
import { describe, expect, it, vi } from 'vitest';

const watch = vi.hoisted(() => ({ compares: [] as Array<[number, number]> }));

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  return {
    ...real,
    timingSafeEqual: (a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView): boolean => {
      watch.compares.push([a.byteLength, b.byteLength]);
      return real.timingSafeEqual(a, b);
    },
  };
});

const { keyMatches } = await import('../door.js');

describe('the dev key compare', () => {
  it('runs every presented key through timingSafeEqual, over equal-length inputs', () => {
    const key = 'the-real-key';
    const candidates = [key, 'wrong', '', `${key}-and-more`, 'x'.repeat(1000)];
    watch.compares.length = 0;
    const verdicts = candidates.map((c) => keyMatches(c, key));
    expect(verdicts).toEqual([true, false, false, false, false]);
    expect(watch.compares).toHaveLength(candidates.length);
    // Equal lengths whatever was presented: the compare cannot leak the key's
    // length, and timingSafeEqual never throws on a mismatch.
    for (const [a, b] of watch.compares) expect(a).toBe(b);
  });
});
