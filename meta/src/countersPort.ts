// THE DOOR'S AND THE REGISTER'S COUNTS, AS A PORT (Story 13.3, AC 7 / AC 11).
// Three things the Meta API counts that are not the queue's or a lobby's: how
// many matches an address has started lately (the per-IP create throttle), how
// many times it has joined the queue lately (the join limit — its OWN count,
// epic-13 amendment 14 b), and which tabs are reading the home screen (the
// home-viewer count). All live in
// Redis so that every copy shares ONE count — a browser's requests land on
// whichever copy the platform picks.
//
// Each method is ONE atomic step read off REDIS'S OWN CLOCK (countersRedis.ts
// runs each as a single script), so two copies can never both admit the last
// create of a window, and no two copies' clocks are ever compared. The tests
// use an in-memory stand-in several copies share (__tests__/fakeCounters.ts).

/** The keys. All Meta API-private: no game server reads them. */
export const COUNTER_KEYS = {
  /** ZSET, one per address: member = one admitted create, score = when. */
  createThrottle: (address: string): string => `hc:throttle:create:${address}`,
  /** ZSET, one per address: member = one admitted queue join, score = when. */
  joinThrottle: (address: string): string => `hc:throttle:join:${address}`,
  /** ZSET tab id → when it was last seen (a poll, or its open live stream):
   *  the home-screen viewers. */
  homeViewers: 'hc:liveness:home',
} as const;

export interface CountersPort {
  /**
   * One attempt under `key`: true and RECORDED when fewer than `limit`
   * admits are younger than `windowMs`; false and nothing recorded otherwise.
   * `member` names this admit uniquely. The key expires with its last admit.
   */
  admit(key: string, limit: number, windowMs: number, member: string): Promise<boolean>;

  /**
   * Record every viewer in `seen` (none is fine) as seen now, forget everyone
   * not seen for `ttlMs`, and return how many are left — the viewers just
   * recorded included.
   */
  viewers(key: string, seen: readonly string[], ttlMs: number): Promise<number>;

  /**
   * Forget `member` under `key` at once (a counted live stream that closed:
   * its tab is no longer on the home screen, and may be about to count
   * elsewhere — the queue). Forgetting one that is not there is fine.
   */
  forget(key: string, member: string): Promise<void>;
}
