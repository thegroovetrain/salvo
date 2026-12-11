// THE WAY OUT OF A MATCH (app/returnToPort.ts; Story 13.5, R8-R10): the chain
// behind RETURN TO PORT and ABANDON MATCH. Structural: what runs, in what
// order, how many times — whatever the room, the marble or the ad layer does.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { makeReturnToPort, LEAVE_TIMEOUT_MS, type ReturnToPortDeps } from '../app/returnToPort.js';
import type { Marble } from '../app/marbleBag.js';

/** A promise that never settles: a dead socket's leave(), or a hanging ad. */
function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

interface Harness {
  deps: ReturnToPortDeps;
  calls: string[];
  navigations: number;
}

/** Build deps + call log for a given marble; every dep is overridable. */
function harness(marble: Marble, over: Partial<ReturnToPortDeps> = {}): Harness {
  const calls: string[] = [];
  const h: Harness = {
    calls,
    navigations: 0,
    deps: {
      drawMarble: () => {
        calls.push('draw');
        return marble;
      },
      adBreak: () => {
        calls.push('adBreak');
        return Promise.resolve();
      },
      leaveRoom: () => {
        calls.push('leave');
        return Promise.resolve();
      },
      navigate: () => {
        calls.push('navigate');
        h.navigations += 1;
      },
      onStart: (m) => calls.push(`start:${m}`),
      ...over,
    },
  };
  return h;
}

const count = (h: Harness, what: string): number => h.calls.filter((c) => c === what).length;

describe('makeReturnToPort: one marble, then exactly one navigation', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('white: draw, teardown, leave, navigate — and the ad layer is never asked', async () => {
    const h = harness('white');
    makeReturnToPort(h.deps)();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.calls).toEqual(['draw', 'start:white', 'leave', 'navigate']);
  });

  it('black: the ad break is asked for after the teardown, and the navigation follows it', async () => {
    const h = harness('black');
    makeReturnToPort(h.deps)();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.calls).toEqual(['draw', 'start:black', 'leave', 'adBreak', 'navigate']);
  });

  it('black: the navigation waits for the ad break even after the room is left', async () => {
    let finishAd: () => void = () => undefined;
    const h = harness('black', {
      adBreak: () => new Promise<void>((resolve) => (finishAd = resolve)),
    });
    makeReturnToPort(h.deps)();
    await vi.advanceTimersByTimeAsync(LEAVE_TIMEOUT_MS * 3);
    expect(h.navigations).toBe(0);
    finishAd();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.navigations).toBe(1);
  });

  it('black: an ad break that rejects or throws does not stop the navigation', async () => {
    const rejected = harness('black', { adBreak: () => Promise.reject(new Error('no fill')) });
    const thrown = harness('black', {
      adBreak: () => {
        throw new Error('sdk exploded');
      },
    });
    makeReturnToPort(rejected.deps)();
    makeReturnToPort(thrown.deps)();
    await vi.advanceTimersByTimeAsync(0);
    expect(rejected.navigations).toBe(1);
    expect(thrown.navigations).toBe(1);
  });

  it('a draw that throws reads as white: no ad, still one navigation', async () => {
    const h = harness('black', {
      drawMarble: () => {
        throw new Error('storage exploded');
      },
    });
    makeReturnToPort(h.deps)();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.calls).toEqual(['start:white', 'leave', 'navigate']);
  });

  it('leave() rejects or throws: swallowed, and the navigation still fires', async () => {
    const rejected = harness('white', { leaveRoom: () => Promise.reject(new Error('socket already closed')) });
    const thrown = harness('white', {
      leaveRoom: () => {
        throw new Error('leave exploded');
      },
    });
    makeReturnToPort(rejected.deps)();
    makeReturnToPort(thrown.deps)();
    await vi.advanceTimersByTimeAsync(0);
    expect(rejected.navigations).toBe(1);
    expect(thrown.navigations).toBe(1);
  });

  it('leave() NEVER settles: the race window ends the wait', async () => {
    const h = harness('white', { leaveRoom: () => never<void>() });
    makeReturnToPort(h.deps)();
    await vi.advanceTimersByTimeAsync(LEAVE_TIMEOUT_MS - 1);
    expect(h.navigations).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.navigations).toBe(1);
  });

  it('honors a custom race window', async () => {
    const h = harness('white', { leaveRoom: () => never<void>(), leaveTimeoutMs: 25 });
    makeReturnToPort(h.deps)();
    await vi.advanceTimersByTimeAsync(24);
    expect(h.navigations).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.navigations).toBe(1);
  });

  it('double activation is a no-op: one draw, one teardown, one leave, one ad, one navigation', async () => {
    const h = harness('black');
    const go = makeReturnToPort(h.deps);
    go();
    go(); // second click / a key right after the click
    await vi.advanceTimersByTimeAsync(0);
    go(); // and again after the chain completed
    await vi.advanceTimersByTimeAsync(0);
    for (const step of ['draw', 'start:black', 'leave', 'adBreak', 'navigate']) expect(count(h, step), step).toBe(1);
  });

  it('latches even while the chain is hung on a dead leave()', async () => {
    const h = harness('black', { leaveRoom: () => never<void>() });
    const go = makeReturnToPort(h.deps);
    go();
    await vi.advanceTimersByTimeAsync(0);
    go(); // mashing RETURN TO PORT while it looks stuck
    go();
    await vi.advanceTimersByTimeAsync(LEAVE_TIMEOUT_MS);
    expect(h.navigations).toBe(1);
    expect(count(h, 'draw')).toBe(1);
    expect(count(h, 'adBreak')).toBe(1);
  });

  it('is per-instance: two factories latch independently', async () => {
    const a = harness('white');
    const b = harness('white');
    makeReturnToPort(a.deps)();
    makeReturnToPort(b.deps)();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.navigations).toBe(1);
    expect(b.navigations).toBe(1);
  });

  it('onStart throws: the chain still runs to exactly one navigation', async () => {
    const h = harness('white', {
      onStart: () => {
        throw new Error('teardown hygiene exploded');
      },
    });
    const go = makeReturnToPort(h.deps);
    expect(() => go()).not.toThrow();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.navigations).toBe(1);
  });

  it('runs without an onStart hook', async () => {
    const h = harness('white', { onStart: undefined });
    makeReturnToPort(h.deps)();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.calls).toEqual(['draw', 'leave', 'navigate']);
  });
});
