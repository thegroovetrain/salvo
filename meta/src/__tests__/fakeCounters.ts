// An in-memory stand-in for the counters' Redis (countersPort.ts), for the
// tests. Several Meta API copies share ONE of it exactly as they share one
// Redis, and one clock stands in for Redis's own — a test moves it by hand, so
// a window or an expiry passes without a real wait. It keeps the semantics the
// door and the live counts lean on and nothing else of Redis: each method is
// one atomic step over a time-scored set.

import type { CountersPort } from '../countersPort.js';
import type { FakeClock } from './fakeQueue.js';

export class FakeCounters implements CountersPort {
  /** Set to make every call fail, as a Redis outage does. */
  down = false;
  /** key → member → when (the clock's ms). */
  readonly sets = new Map<string, Map<string, number>>();
  /** How many times each method ran — what reached "Redis". */
  admits = 0;
  viewerReads = 0;

  constructor(private readonly clock: FakeClock) {}

  private check(): void {
    if (this.down) throw new Error('redis is down');
  }

  /** The set at `key` with everything at or before `cutoff` forgotten. */
  private trimmed(key: string, cutoff: number): Map<string, number> {
    const set = this.sets.get(key) ?? new Map<string, number>();
    for (const [member, at] of set) if (at <= cutoff) set.delete(member);
    this.sets.set(key, set);
    return set;
  }

  async admit(key: string, limit: number, windowMs: number, member: string): Promise<boolean> {
    this.check();
    this.admits++;
    const set = this.trimmed(key, this.clock.now - windowMs);
    if (set.size >= limit) return false;
    set.set(member, this.clock.now);
    return true;
  }

  async viewers(key: string, seen: readonly string[], ttlMs: number): Promise<number> {
    this.check();
    this.viewerReads++;
    for (const viewer of seen) (this.sets.get(key) ?? this.sets.set(key, new Map()).get(key)!).set(viewer, this.clock.now);
    return this.trimmed(key, this.clock.now - ttlMs).size;
  }

  async forget(key: string, member: string): Promise<void> {
    this.check();
    this.sets.get(key)?.delete(member);
  }

  /** How many members a key holds right now (a test's look inside). */
  size(key: string): number {
    return this.sets.get(key)?.size ?? 0;
  }
}
