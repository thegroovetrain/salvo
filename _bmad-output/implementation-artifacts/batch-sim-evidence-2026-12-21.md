# Batch-sim evidence 2026-12-21 — 12 ships instead of 16

Eric 2026-12-21: *"run a /balance-sim and test what happens if there are 12 players spaced evenly at start instead of 16. See what it does to balance/average match time."*

**Arms**, 96 matches each, on development edc3dc6f (0.20.41, PV 127), no dials tuned, `--shards 6 --base-seed 3000 --extra --roster even --raw`:
- `base16`: `--bots 16`, the shipped spawn ring (16 slots, 0.8 R).
- `even12`: `--bots 12 --spawn-rings 12@0.8`. The flag is required: the shipped lattice always has `playerCap` (16) slots, so `--bots 12` alone leaves four gaps.

**Held the same:** the ocean (R 5000, sized off the cap of 16), islands, storm, supply drops. Both arms use the same 96 map seeds. Neighbor spacing at the start goes from 1,561 u to 2,071 u (radar reach 1,500 u).

**Validity**
- Rosters exactly even; 96/96 resolved in both arms; 0 hulls placed off their slot.
- Quality bars: all pass in `base16`. In `even12`, "afloat bot-ticks in land contact" failed in 1 of 6 shards (1.0 % against < 1 %), the marginal failure seen before.
- The median match ends before 12:00 in both arms, so 12:00 attrition is unmeasurable, not unmet.
- Tier supported: ±10 pp.

## Match time

| arm | mean (95 %) | median | middle half | first sinking (mean) | last two alive together (mean) |
|---|---|---|---|---|---|
| base16 | 684.6 s ± 19 | 682 s | 636–742 s | 120 s | 96 s |
| even12 | 674.0 s ± 21 | 674 s | 589–745 s | 141 s | 108 s |

Mean difference, paired by map seed: −10.7 s ± 27.5. No measurable change. 31 of 96 matches pass 12:00 in both arms.

## Pacing (ships alive, mean; the target is half the field per ring)

| time | base16 | target | even12 | target |
|---|---|---|---|---|
| 4:00 | 11.1 (69 %) | 8 | 8.9 (74 %) | 6 |
| 8:00 | 4.1 (26 %) | 4 | 3.7 (31 %) | 3 |
| 12:00 | 0.6 | unmeasurable | 0.7 | unmeasurable |

Storm deaths: 24 of 1,443 (1.7 %) in base16, 11 of 1,063 (1.0 %) in even12.

## Hull win share (Wilson 95 %)

| arm | Yamato | Bismarck | Warspite | Iowa |
|---|---|---|---|---|
| base16 | 30.2 (22–40) | 24.0 (17–33) | 25.0 (17–35) | 20.8 (14–30) |
| even12 | 22.9 (16–32) | 24.0 (17–33) | **37.5 (28–47)** | 15.6 (10–24) |
| difference, pp | −7.3 [−19.7, +5.2] | 0.0 [−12.1, +12.1] | +12.5 [−0.5, +25.5] | −5.2 [−16.1, +5.7] |

- `base16`: all four consistent with the 23–27 % band.
- `even12`: Warspite is out of the band on the high side. Its rise against `base16` just misses significance, so this is a warning, not a proven effect.

## Loadout

No kind's win rate moved beyond its interval once the higher fair rate (8.3 % at 12, 6.3 % at 16) is allowed for. Kills by source, base16 → even12: burst 54.3 → 51.5 %, torpedo 24.2 → 28.8 %, mine 7.7 → 7.5 %, shell 8.5 → 7.4 %.

## Proposals

None. No dial was tested. The ocean is one fixed size whatever the player count (Eric 2026-12-21, epic-14 amendment 5), so this arm describes a 12-ship lobby as it would ship. Eric's reason for 12: it divides evenly into 6 duos or 4 trios. Team play was not simulated.

**Ruling (Eric 2026-12-22):** *"lets just go ahead and adjust the game to 12 players in solo."* — ACCEPTED (epic-14 amendment 6, 0.20.43).
