// THE ONE DISTANCE PRINTER (Story 13.7, epic-13 amendment 51; Eric 2026-12-07:
// "All measurements in KM. I don't care if we refer to HM internally but FFS
// no one knows what that means."). Every distance a player reads — a card, a
// tooltip, a guide table, a console readout, a radar ring label, a guide
// sentence's {{km …}} — prints here, in kilometers on the one ruler (shared
// `sim/hm.ts`: 1 km = 10 hm). Two decimals under 1 km, one from 1 km up
// (design-log row 23, ruled "Sure" in amendment 51). hm stays internal
// (`uToHm`, CONFIG, logs).
//
// Pure, no I/O. Imported by the game AND by the build-time guide renderer.

import { uToHm } from '@salvo/shared';

/** The unit suffix every distance row prints (lowercase, the unit register). */
export const KM_UNIT = ' km';

/**
 * A distance in u as kilometer text: two decimals under 1 km (`0.45`), one
 * from 1 km up (`3.8`). Non-finite fails closed to ''.
 */
export function kmText(u: number): string {
  const km = uToHm(u) / 10;
  if (!Number.isFinite(km)) return '';
  const hundredth = Math.round(km * 100) / 100;
  // `+ 0` turns a rounded -0 into 0, so a tiny negative never prints "-0.00".
  if (Math.abs(hundredth) < 1) return (hundredth + 0).toFixed(2);
  return (Math.round(km * 10) / 10 + 0).toFixed(1);
}

/** `text` with its trailing `unit` — or '' when `text` is '' (a non-finite
 *  value fails closed to an EMPTY readout, never a bare unit). */
export function withUnit(text: string, unit: string): string {
  return text === '' ? '' : text + unit;
}

/** A distance in u as kilometer text WITH the unit (`3.8 km`); '' when non-finite. */
export function kmWithUnit(u: number): string {
  return withUnit(kmText(u), KM_UNIT);
}

/**
 * The stat-table fields that ARE distances (u in the sim) and print through
 * `kmText` + `KM_UNIT`: a weapon's reach and a torpedo's run, then every
 * effect radius a card or the console can show.
 */
export const DISTANCE_FIELDS: ReadonlySet<string> = new Set([
  'rangeU',
  'runU',
  'burstRadius',
  'blastRadius',
  'triggerRadius',
  'litRadius',
  'zoneRadius',
  'radius',
]);

/** Is this stat field a distance (printed in km)? */
export function isDistanceField(field: string): boolean {
  return DISTANCE_FIELDS.has(field);
}
