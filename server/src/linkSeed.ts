// THE HOST'S SEED TEXT (private lobbies, ruling 3) on the game server's trusted
// link path (Story 13.3). The Meta API sends the host's cleaned TEXT in "host
// this match"; it is cleaned again here and travels on, as text, in the arena's
// room-create options under the link ticket (linkHost.ts). Which map the text
// names is the map maker's to work out (`resolveSeedText` over a real
// generation, maps/src/makeMap.ts): a game server generates no map. The same
// text names the same map as it always has.

import { cleanSeedText } from '@salvo/shared';

/** The seed text off a raw link message: cleaned again on arrival (the link is
 *  trusted and every field is still sanitized); '' when absent or not text. */
export function linkSeedText(raw: unknown): string {
  return cleanSeedText(raw) ?? '';
}
