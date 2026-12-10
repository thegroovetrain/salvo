// An in-memory stand-in for the line's Redis (linePort.ts), for the tests. The
// fake queue store and the fake lobby store of one stack share ONE of these,
// because the real scripts put a match in line in the same atomic step that
// makes it ready (queueRedis.ts `hold`, lobbyRedis.ts `START`): the order a
// queue batch, a solo and a started lobby became ready in is one order.

import type { LinePort } from '../linePort.js';

export class FakeLine implements LinePort {
  /** Set to make every call fail, as a Redis outage does. */
  down = false;
  private seq = 0;
  /** member → its number in line. */
  private readonly members = new Map<string, number>();

  private check(): void {
    if (this.down) throw new Error('redis is down');
  }

  /** `ZADD NX` with the next number: a member already in line keeps its place.
   *  What the stores' own scripts do; not part of the port. */
  enqueue(member: string): void {
    if (!this.members.has(member)) this.members.set(member, ++this.seq);
  }

  /** `ZREM`, as the stores' own scripts do it. */
  drop(member: string): void {
    this.members.delete(member);
  }

  /** Everything in line, earliest first (the tests). */
  order(): string[] {
    return [...this.members].sort((a, b) => a[1] - b[1]).map(([member]) => member);
  }

  async head(limit: number): Promise<string[]> {
    this.check();
    return this.order().slice(0, limit);
  }

  async remove(member: string): Promise<void> {
    this.check();
    this.members.delete(member);
  }

  async length(): Promise<number> {
    this.check();
    return this.members.size;
  }
}
