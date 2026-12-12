// THE AD BREAK WAIT (app/adBreakWait.ts; Story 13.5, R8), against a fake ad
// layer: an ad that never starts is given up on after the start wait; one that
// starts is waited for until the break is done. The wait is read from config.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createBreakSignal, waitForAdBreak } from '../app/adBreakWait.js';
import { CLIENT_CONFIG } from '../config.js';

const START_WAIT_MS = CLIENT_CONFIG.ads.breakStartWaitMs;

/** A fake ad layer: the test fires `beforeAd` and `adBreakDone` by hand. */
function fakeAds(): {
  signal: ReturnType<typeof createBreakSignal>;
  request: () => Promise<void>;
  requests: number;
  beforeAd: () => void;
  adBreakDone: () => void;
} {
  const signal = createBreakSignal();
  let done: () => void = () => undefined;
  const ads = {
    signal,
    requests: 0,
    request: () => {
      ads.requests += 1;
      return new Promise<void>((resolve) => (done = resolve));
    },
    beforeAd: () => signal.mark(),
    adBreakDone: () => done(),
  };
  return ads;
}

/** Run the wait and report whether it has resolved. */
function track(wait: Promise<void>): { over: () => boolean } {
  let over = false;
  void wait.then(() => (over = true));
  return { over: () => over };
}

describe('waitForAdBreak', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('asks for the break exactly once, at once', () => {
    const ads = fakeAds();
    void waitForAdBreak({ request: ads.request, started: ads.signal.started, startWaitMs: START_WAIT_MS });
    expect(ads.requests).toBe(1);
  });

  it('beforeAd never fires: the captain goes on when the start wait is over, not before', async () => {
    const ads = fakeAds();
    const wait = track(waitForAdBreak({ request: ads.request, started: ads.signal.started, startWaitMs: START_WAIT_MS }));
    await vi.advanceTimersByTimeAsync(START_WAIT_MS - 1);
    expect(wait.over()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(wait.over()).toBe(true);
  });

  it('adBreakDone before any ad started (not ready / unfilled): the captain goes on at once', async () => {
    const ads = fakeAds();
    const wait = track(waitForAdBreak({ request: ads.request, started: ads.signal.started, startWaitMs: START_WAIT_MS }));
    ads.adBreakDone();
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.over()).toBe(true);
  });

  it('beforeAd fires in time: the wait outlasts the start wait and ends on adBreakDone', async () => {
    const ads = fakeAds();
    const wait = track(waitForAdBreak({ request: ads.request, started: ads.signal.started, startWaitMs: START_WAIT_MS }));
    await vi.advanceTimersByTimeAsync(START_WAIT_MS / 2);
    ads.beforeAd();
    await vi.advanceTimersByTimeAsync(START_WAIT_MS * 10);
    expect(wait.over()).toBe(false);
    ads.adBreakDone();
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.over()).toBe(true);
  });

  it('a request that rejects or throws is over at once', async () => {
    const rejected = track(
      waitForAdBreak({ request: () => Promise.reject(new Error('no fill')), started: () => false, startWaitMs: START_WAIT_MS }),
    );
    const thrown = track(
      waitForAdBreak({
        request: () => {
          throw new Error('sdk exploded');
        },
        started: () => false,
        startWaitMs: START_WAIT_MS,
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(rejected.over()).toBe(true);
    expect(thrown.over()).toBe(true);
  });

  it('a `started` that throws reads as not started', async () => {
    const ads = fakeAds();
    const wait = track(
      waitForAdBreak({
        request: ads.request,
        started: () => {
          throw new Error('exploded');
        },
        startWaitMs: START_WAIT_MS,
      }),
    );
    await vi.advanceTimersByTimeAsync(START_WAIT_MS);
    expect(wait.over()).toBe(true);
  });
});

describe('createBreakSignal', () => {
  it('is off until marked, and off again after a reset', () => {
    const signal = createBreakSignal();
    expect(signal.started()).toBe(false);
    signal.mark();
    expect(signal.started()).toBe(true);
    signal.reset();
    expect(signal.started()).toBe(false);
  });
});
