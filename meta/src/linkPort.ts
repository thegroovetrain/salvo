// THE META API'S END OF THE LINK, AS A PORT (Story 13.3). Everything the
// registry, match forming and results intake do to Redis, named by what it
// means rather than by command — so those three are tested against an
// in-memory stand-in (__tests__/fakeLink.ts) and linkRedis.ts is the only file
// that names the Redis client.

/** One entry read from the results stream. */
export interface ResultEntry {
  /** The stream's own entry id — what an acknowledgement names. */
  entryId: string;
  body: string;
}

export interface MetaLinkPort {
  // --- the registry -----------------------------------------------------------
  /** Every server id that has ever announced and not been forgotten. */
  serverIds(indexKey: string): Promise<string[]>;
  /** The values at `keys`, null where a key is gone (an expired announcement). */
  getMany(keys: string[]): Promise<Array<string | null>>;
  /** Drop `id` from the index — but only if its announcement is really gone
   *  (checked and removed as one step, so a server that just came back is
   *  never forgotten). */
  forgetServer(indexKey: string, serverKey: string, id: string): Promise<void>;

  // --- host this match --------------------------------------------------------
  /** Mark a request as still wanted for `ttlMs` (its deadline). */
  openRequest(openKey: string, ttlMs: number): Promise<void>;
  /** The request is no longer wanted: the asker stopped waiting. */
  closeRequest(openKey: string): Promise<void>;
  /** Push a request onto ONE game server's list, swept after `ttlMs`. */
  pushRequest(listKey: string, json: string, ttlMs: number): Promise<void>;
  /** Block up to `timeoutSec` for the next reply on this copy's list. */
  nextReply(listKey: string, timeoutSec: number): Promise<string | null>;

  // --- results ----------------------------------------------------------------
  /** Create the consumer group (and the stream) if it is not there yet. */
  ensureResultsGroup(streamKey: string, group: string): Promise<void>;
  /** Block up to `blockMs` for entries no copy has taken yet; each entry is
   *  handed to exactly one copy. */
  readResults(streamKey: string, group: string, consumer: string, blockMs: number, count: number): Promise<ResultEntry[]>;
  /** Take over entries another copy took at least `minIdleMs` ago and never
   *  acknowledged. */
  reclaimResults(streamKey: string, group: string, consumer: string, minIdleMs: number, count: number): Promise<ResultEntry[]>;
  ackResult(streamKey: string, group: string, entryId: string): Promise<void>;
  /** Is `key` set? */
  isSeen(key: string): Promise<boolean>;
  /** Set `key` if it is not set. True = this caller was first. */
  markSeen(key: string, ttlMs: number): Promise<boolean>;
  /** Delete `consumer` from the group — only when it holds no unacknowledged
   *  entry (deleting one that does would orphan those for good). True = it
   *  was deleted. */
  dropConsumer(streamKey: string, group: string, consumer: string): Promise<boolean>;

  close(): void;
}
