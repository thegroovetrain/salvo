// THE LOBBY'S NUMBERS, IMPORT-FREE (Story 13.5 review fix F5). `CONFIG` in
// `constants.ts` reads these (`CONFIG.lobby.*`, `CONFIG.map.playerCap`), so
// CONFIG still holds them and stays the one place gameplay reads; this module
// exists so the website's eager bundle can take the same values through the
// `@salvo/shared/lobbyRules` subpath WITHOUT the barrel (which would drag the
// sim and CONFIG into Front's main chunk). It imports nothing; edit a value
// here and CONFIG follows.

/** Max clients per arena room, and so the berths in a private lobby (20 → 16
 *  Story 9.8, Eric 2026-10-13; 16 → 12 Eric 2026-12-22, epic-14 amendment 6:
 *  12 divides into duos and trios). `CONFIG.map.playerCap`. */
export const PLAYER_CAP = 12;

/** Private lobbies — Eric rulings 2026-10-02 (cycle 167). */
export const LOBBY_RULES = {
  /** Join code length, A–Z only, case-insensitive (ruling 5). */
  codeLength: 6,
  /** Chars — the host's seed text cap after trim (ruling 3). */
  seedTextMax: 32,
  /** ms — the all-ready countdown before the lobby forms the arena (ruling 1);
   *  the arena's own CONFIG.match.countdown still runs after boarding. */
  countdownMs: 10000,
  /** Berths in a lobby: the arena's player cap. */
  berths: PLAYER_CAP,
} as const;
