// THE ROSTER'S SHIPS (Eric 2026-12-11, epic-13 amendment 47): each member's
// ship on the right of their berth, in the game's own art at the game's
// default scale — the picker's list-row helpers (`picker/art.ts`), not a copy.
// Its own lazy chunk, loaded by the lobby view once the page starts: the art
// reads CONFIG, which the lobby page's own chunk does not carry.

import { SHIP_CLASS_IDS, type ShipClassId } from '@salvo/shared';
import { gamePxPerU, hullBox, hullSvg } from '../picker/art.js';

export interface BerthArt {
  /** The one box every berth's ship sits in (holds the largest hull). */
  box: { w: number; h: number };
  /** A known class's drawing; '' for anything else (no ship is invented). */
  svg(cls: string): string;
}

function isClass(cls: string): cls is ShipClassId {
  return (SHIP_CLASS_IDS as readonly string[]).includes(cls);
}

/** The berths' ship art for a `viewW` × `viewH` window. */
export function berthArt(viewW: number, viewH: number): BerthArt {
  const pxPerU = gamePxPerU(viewW, viewH);
  return { box: hullBox(pxPerU), svg: (cls) => (isClass(cls) ? hullSvg(cls, pxPerU) : '') };
}
