// THE LOADING STAGE (the map maker plan, Eric 2026-12-22): a room exists
// before its map does. From its creation until the map arrives (mapSource.ts) a
// room has no World, no Match and no timestep, and this is everything it holds
// instead: the captains who joined meanwhile, IN JOIN ORDER, with the options
// they joined with; which of them have already said their game is built; and
// the seed, once known, that they were told to start building from.
//
// A pending captain is not in the match: no hull, no roster row. One who
// leaves is simply taken off the list. When the map arrives the room admits
// the list in order through the path every join takes (ArenaRoom.admit).
//
// Zero Colyseus: the client type is the room's own.

/** One captain held while the room has no map. */
export interface PendingCaptain<C, O> {
  client: C;
  options: O;
  /** This captain said "my game is built" while still pending. */
  loaded: boolean;
}

export class LoadingStage<C extends { sessionId: string }, O> {
  private pending: Array<PendingCaptain<C, O>> = [];
  /** The seed the pending captains were last told (`MSG.loading`). */
  seed: number | undefined;
  /** The stage is finished — the map was installed, the room gave up on it or
   *  was disposed: whatever the map source says from here on is ignored. */
  over = false;
  /** True only while the room's own onCreate is asking for the map: a failure
   *  then is the create's to throw. */
  creating = false;
  /** What installing the map threw, when it did. */
  failure: { error: unknown } | undefined;
  /** Stop waiting for the map. */
  cancel: () => void = () => undefined;

  /** Hold a captain until the map arrives. */
  hold(client: C, options: O): void {
    this.pending.push({ client, options, loaded: false });
  }

  /** A pending captain left: true when one was taken off the list. */
  remove(sessionId: string): boolean {
    const before = this.pending.length;
    this.pending = this.pending.filter((p) => p.client.sessionId !== sessionId);
    return this.pending.length !== before;
  }

  /** Remember a pending captain's "my game is built". Anyone else's is nothing. */
  markLoaded(sessionId: string): void {
    const held = this.pending.find((p) => p.client.sessionId === sessionId);
    if (held !== undefined) held.loaded = true;
  }

  /** The captains held now, in join order. */
  get captains(): ReadonlyArray<PendingCaptain<C, O>> {
    return this.pending;
  }

  /** Take the whole list, in join order; the stage holds nobody after. */
  drain(): Array<PendingCaptain<C, O>> {
    const all = this.pending;
    this.pending = [];
    return all;
  }
}
