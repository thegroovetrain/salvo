// Story 10.11 (epic-10 amendment 20) — the standard queue's bot-fill switch.
//
// HC_QUEUE_BOT_FILL is a NUMBER OF SECONDS (Eric 2026-11-10): a finite value
// > 0 turns bot fill on with that hold; anything else leaves the queue as it
// was (arm at CONFIG.match.minHumans, CONFIG's hold, no bots). The parser takes
// the env as an argument, so nothing here touches process.env.
//
// MOVED WITH THE SWITCH (Story 13.3): HC_QUEUE_BOT_FILL is the Meta API's
// setting now. How the switch drives a form is queueService.test.ts's.

import { describe, it, expect } from 'vitest';
import { CONFIG } from '@salvo/shared';
import { queueFillSettings } from '../queueFill.js';

const OFF = { botFill: false, armMinimum: CONFIG.match.minHumans, queueTimerMs: CONFIG.match.queueTimerMs };

describe('queueFillSettings — HC_QUEUE_BOT_FILL', () => {
  it('is OFF when unset, with CONFIG’s arm minimum and hold', () => {
    expect(queueFillSettings({})).toEqual(OFF);
  });

  it('is OFF for empty, zero, negative and non-numeric values', () => {
    for (const raw of ['', '  ', '0', '-5', 'abc', 'Infinity', '-Infinity', 'NaN', '1e400']) {
      expect(queueFillSettings({ HC_QUEUE_BOT_FILL: raw }), raw).toEqual(OFF);
    }
  });

  it('a positive number of seconds turns it ON: one captain arms, the hold is that many seconds', () => {
    for (const seconds of [60, 5, 300]) {
      expect(queueFillSettings({ HC_QUEUE_BOT_FILL: String(seconds) })).toEqual({
        botFill: true,
        armMinimum: 1,
        queueTimerMs: seconds * 1000,
      });
    }
  });

  it('accepts a fractional number of seconds', () => {
    expect(queueFillSettings({ HC_QUEUE_BOT_FILL: '2.5' }).queueTimerMs).toBe(2500);
  });

  it('any value above zero is ON, however small — never rounded down to OFF', () => {
    const tiny = queueFillSettings({ HC_QUEUE_BOT_FILL: '0.0004' });
    expect(tiny.botFill).toBe(true);
    expect(tiny.queueTimerMs).toBeGreaterThan(0);
  });

  it('is a production switch — not gated on HC_DEV_OPTIONS', () => {
    for (const dev of [undefined, '0', '1']) {
      expect(queueFillSettings({ HC_QUEUE_BOT_FILL: '60', HC_DEV_OPTIONS: dev }).botFill, String(dev)).toBe(true);
    }
  });
});

