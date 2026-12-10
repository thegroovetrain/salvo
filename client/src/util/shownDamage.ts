// THE DAMAGE A WEAPON SHOWS (moved out of `render/console/readouts.ts` in
// Story 13.4, unchanged, so the How-to-Play tables — built for the website at
// build time — reach it without the renderer's folder). Pure. The HUD bar's
// view model re-exports both functions, so its importers are unchanged.

import { CONFIG, damageMultiplierFor, weaponPowerFor, type EffectiveStats, type EquipmentId } from '@salvo/shared';

/**
 * Pure: R19 — the DAMAGE a weapon shows, `floor(base × damageMultiplierFor(
 * CONFIG.index.base − power))`: what one hit deals against an ARMOR-100 hull
 * at today's gate. A weapon row passes the ship's POWER plus that weapon's
 * tier POWER (`weaponPowerFor`, epic-11 amendment 17). ×1 at POWER = base; a non-finite input fails to the base
 * multiplier the gate itself fails to (×1), never NaN.
 */
export function shownDamage(base: number, power: number): number {
  const m = damageMultiplierFor(CONFIG.index.base - power);
  const v = Math.floor(base * m);
  return Number.isFinite(v) ? v : 0;
}

/**
 * Pure: the DAMAGE a weapon row shows on this fold — `shownDamage` of the
 * row's own damage at the ship's POWER plus the weapon's tier POWER
 * (`weaponPowerFor`, epic-11 amendment 17), so the printed damage climbs with
 * every tier exactly as the gate's hit does. Undefined for a row with no
 * damage. The battle console and the How-to-Play tables (Story 11.11) both
 * print this one number.
 */
export function shownWeaponDamage(stats: EffectiveStats, target: EquipmentId): number | undefined {
  const row = stats.equipment[target] as unknown as { damage?: unknown; tier?: number };
  if (typeof row.damage !== 'number') return undefined;
  return shownDamage(row.damage, stats.power + weaponPowerFor(row.tier ?? 1));
}
