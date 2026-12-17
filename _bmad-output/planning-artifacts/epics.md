---
stepsCompleted: [1, 2, 3, 4]
inputDocuments:
  - _bmad-output/planning-artifacts/gdds/gdd-Hullcracker.io-2026-07-16/gdd.md
  - _bmad-output/planning-artifacts/gdds/gdd-Hullcracker.io-2026-07-16/epics.md
  - _bmad-output/game-architecture.md
  - _bmad-output/planning-artifacts/ux-designs/ux-Hullcracker.io-2026-07-16/DESIGN.md
  - _bmad-output/planning-artifacts/ux-designs/ux-Hullcracker.io-2026-07-16/EXPERIENCE.md
  - _bmad-output/planning-artifacts/gdds/gdd-Hullcracker.io-2026-07-16/catalog-v3.md
  - _bmad-output/planning-artifacts/gdds/gdd-Hullcracker.io-2026-07-16/decision-log.md
  - _bmad-output/forge/deck-model-v3/forged-idea.md
  - _bmad-output/forge/identity-fork/forged-idea.md
  - _bmad-output/implementation-artifacts/deferred-work.md
  - _bmad-output/planning-artifacts/ux-designs/ux-Hullcracker.io-2026-07-16/.decision-log.md
extensions:
  - name: epics-8-9-the-deck-and-the-account
    started: 2026-09-11
    stepsCompleted: [1, 2, 3, 4]
    scope: append Epic 8 (The Deck) + Epic 9 (The Account); FR41+ / NFR20+ / AR19+ / UX-DR40+; Epic 0-7 text byte-identical (Eric ruling 2026-09-10)
---

# Hullcracker.io - Epic Breakdown

## Overview

This document provides the complete epic and story breakdown for Hullcracker.io, decomposing the requirements from the GDD, UX Design (DESIGN.md + EXPERIENCE.md), and Architecture into implementable stories.

Conflict-resolution notes carried from the source docs (latest decision wins):

- Offers present **4 boon choices** (UX ratification 2026-07-16 supersedes the GDD's earlier "3 upgrades from 3 distinct categories").
- The bot mode is named **"Solo vs AI"** (UX naming supersedes GDD's "Solo vs Bots").
- **Heal-as-upgrade is an open design question** — stories must keep the boon mechanism and ship lifecycle heal-compatible (reversible sinking, `behavior` effect path) without committing either way.
- Numbers throughout are **design targets or prototype reference values, explicitly tunable** (GDD law); acceptance criteria cite them as targets, not contracts.
- **Three-class beta re-scope (2026-07-19, party-mode ratified):** the gunboat is cut; beta roster = Torpedo Boat / Battleship / Mine Layer. TB loadout = torpedo tubes + speed boost (inherited from the cut gunboat); the smoke screen is orphaned to the equipment/boon pool; the Mine Layer's signature ability is OPEN (decoy buoy under rethink; mine mechanics flagged unsettled). Deferred bench: Submarine first, then Carrier; decoy ship and the rest stay banked. (Propagated per `sprint-change-proposal-2026-07-19.md`.)

## Requirements Inventory

### Functional Requirements

**Classes & loadouts (the promise)**

FR1: Three playable classes at beta — Torpedo Boat, Battleship, Mine Layer — each a distinct hull envelope (size, speed, toughness, turning) carrying a fitted loadout. (Gunboat cut 2026-07-19; Submarine → Carrier bench deferred post-playtest.)
FR2: Universal slot grammar on every ship: slot 1 = universal standard gun, slots 2–3 = two class specials (at least one a weapon), slot 4 = extra slot filled mid-match through the upgrade economy.
FR3: The standard gun is identical on every class (short cooldown, basic damage, available most of the time); class differentiation never lives in the gun.
FR4: Class loadouts per GDD: Torpedo Boat = torpedo tubes + speed boost (activated: several seconds of raised speed); Battleship = long-range cannon + star shells; Mine Layer = proximity-fused mines + a signature ability that is OPEN (decoy buoy under rethink, 2026-07-19 — resolved with Eric before Story 1.8). The smoke screen is equipment/boon-pool content, no longer any class's ability.
FR5: Every fitted system implements one Equipment interface (weapon or not) with its own ammo pool and reload/cooldown timer; every timer ticks every tick regardless of selection — switching is tempo, not penalty.
FR6: All weapons fire within real firing arcs; mouse aim is constrained to the selected weapon's arc; per-weapon arc geometry is redesigned for the class era (arcs usable in more situations while rewarding skill).
FR7: Torpedoes outrun every hull at base speed, spawn with real bow clearance plus a brief owner-only grace (never self-hit at base speed), run until they hit something, and are never painted by radar — hydrophones are the torpedo warning.
FR8: Mines arm after a delay, trigger by proximity, and are capped per-player (live-mine cap, oldest evicted) and globally.
FR9: Projectiles, never hitscan: no dispersion (shots go exactly where aimed), no damage falloff, flat single-pool damage (no sectional damage, no crits, no weak points). Gun shells fly to the clicked point or the first obstacle. Precision bonus (bonus damage for striking at the clicked spot, standard gun) is an open design idea to adopt or drop during gun tuning.
FR10: Any deception entity (e.g. the decoy buoy, if the Mine Layer's OPEN signature ability resolves to it) is a real server-side entity whose emitted signals are wire-indistinguishable from a genuine ship's (counter-intel law: lies live on the server). The law binds regardless of which deception feature ships.

**Movement & controls**

FR11: Movement is telegraph-and-helm: 9-detent set-and-forget engine orders plus rudder; per-class acceleration and braking rates; rudder authority reduces below steerage speed.
FR12: Desktop keyboard + mouse only: keyboard for telegraph, weapon-slot selection, and the refit window; mouse for aim-within-arc and click-to-fire. Denied fire or activation (out of arc, no ammo, cooling, empty slot) always gives explicit feedback, never silence.

**Sensors & information (Pillar 1)**

FR13: **[REDUCED TO TWO TIERS 2026-08-21 (Story 7.6) — the third tier is DEFERRED, not cut.]** **Hull microphones / the listening ring were DEFERRED** (Eric ruling 2026-08-04, Story 4-1; re-affirmed 2026-08-21: *"very deferred. sonar might come back in the future, but radar is plenty deep enough"*) and never built. The **shipped** suite is TWO tiers, both scaled off one ruler (the eighths ladder, Story 4.9): a truesight bubble (live, LOS-clear contacts; `CONFIG.vision.sight` = 330 u) and a rotating radar sweep (`CONFIG.vision.radar` = `SIGHT * 2` = 660 u — DERIVED, never a literal) painting decaying phosphor blips, with height-aware terrain shadowing (Story 4.11) and radar wakes (Story 4.12). The bearing-grade audio channel the third tier was to carry is served in shipped play by the **foghorn chevron** (Story 4.5, epic-4 amendment 56 — bound to `F`). The old 220 u / 650 u reference figures are also stale. Original: Universal three-tier sensor suite on every hull: truesight bubble (live, LOS-clear contacts; reference 220 u), rotating radar sweep (reference 650 u / 4 s revolution) painting decaying phosphor blips, and hull microphones (listening ring — bearing-grade audio detection of engines, torpedoes, foghorns).
FR14: Radar blips are class-legible: each blip carries the ship's hull outline (a battleship paints bigger) plus speed and heading; only ships paint on radar; one LOS rule everywhere (observer→point segment must clear all island circles).
FR15: Projectiles materialize at the sight boundary with current position/velocity only — no range-derivable fields on the wire.
FR16: Information-texture signals: fall-of-shot (own splashes visible in fog), the Hit Call (muffled boom + bloom confirming connection, not severity), muzzle flash carries (firing lights the fog beyond truesight), wounded smoke (damaged ships trail smoke above the fog), foghorn emote (one-button broadcast honk heard as a bearing on hull mics; no feed line).
FR17: **[SUPERSEDED 2026-08-21 (Story 7.6) — Eric rulings 2026-08-10, epic-4 amendments 216-227.]** **The bloom clause is STRUCK**: there is no radar paint, bloom, ring, bearing, range or area disclosure of the kill leader, ever, and with it the *"one sanctioned non-sweep radar paint"* exception disappears (the master perception invariant still has exactly SIX declared exceptions). Shipped: the kill leader is disclosed by **IDENTITY ONLY** (`ArenaState.bountyId`) — information every client could already derive from the roster's per-player kill counts — the throne transfers only on a STRICT OVERTAKE of captain-only kills, sinking the holder is worth `CONFIG.bounty.killLevels` (+1) extra, and the player-facing name is **KILL LEADER**. Original: The Bounty: the kill leader periodically blooms on every player's radar at true position (the one sanctioned non-sweep radar paint) and is worth extra XP; the feed announces the active bounty.

**Upgrade economy (Pillar 3)**

FR18: XP leveling: passive tick (~1 level/minute design target) plus kill-only bonuses — opponent kill = 1 level; PvE fleet kills = ¼ / ⅓ / ½ level by tier (common/uncommon/rare). No damage XP.
FR19: Each level banks an upgrade point carrying a pre-rolled offer of 4 boons from distinct categories, rolled at earn-time on a decorrelated RNG stream; offers never reroll and banked offers never expire.
FR20: Boon catalog v1 is Hades-style: qualitative, build-defining boons (not stat multipliers); the 14 legacy stat upgrades are stripped wholesale. Catalog contents are dedicated design work inside E2.
FR21: Any class-specific ability can appear in boon offers (off-class offers fill or replace the extra slot — a Battleship can grow torpedoes); offer weighting for off-class abilities is open tuning.
FR22: The build must be felt: every boon lands with audio, hull visuals, and on-water behavior.
FR23: Spending: hold-SPACE opens the refit window over the running game; keys 1–4 pick from the current offer; spend is server-authoritative (reject/timeout releases the latch, level stays banked).

**The storm (Pillar 4)**

FR24: Phased storm: three ring groups of ~4 minutes with an internal minute rhythm — (1) clear seas, (2) reserved supply-drop slot (no-op at beta), (3) next ring revealed, (4) ring closes — total closure ~12:00; damage-only (reference 4 hp/s); storm never blinds sensors.
FR25: Endgame Guarantee: the final ring diameter = 2 standard truesight diameters, forcing combat while radar still matters.

**World & arena**

FR26: One circular ocean per match, procedurally generated from a seed; both sides rebuild the map deterministically (the map never travels on the wire); islands block LOS, projectiles, and movement.
FR27: Map size scales from the actual roster at countdown; spawns are outer-ring, max-min mutual distance, island-clear.
FR28: Fog banks: inside one, your truesight shrinks and you vanish from others' truesight (radar may still paint you).
FR29: Rare whirlpools: each ocean is secretly northern or southern hemisphere (N = CCW, S = CW spin); a whirlpool's circular current carries hulls (with = faster, against = slower) and rotates heading; exit any side, no suction; the hemisphere is never revealed except through observation.
FR30: Roving PvE drone fleets in every mode, three tiers (common small / uncommon medium / rare large by HP), armed with a basic gun on long cooldown used only in self-defense — they rove, never hunt, and feed XP per FR18.

**Match lifecycle, modes & lobbies**

FR31: Win = last match participant afloat; the win check counts participants only in every mode — PvE ships are never participants, can never win, and never need to die for the win.
FR32: Sinking window: at 0 HP the ship enters a ~5 s reversible sinking state — hull decelerates (ritardando), guns stay live (go down shooting), inputs restricted to fire/aim; lifecycle is alive → sinking → sunk with sinking → alive reserved (future heal). Provisional win semantics: sinking ships stay win-eligible until fully sunk; later sinker wins; same-tick = draw.
FR33: After sinking: omniscient reveal (fog drops, whole map, camera zooms out, nameplates on every ship) → results modal (kills, placement, time afloat, accrued boons + last offer) → RETURN TO PORT; re-queue happens from home.
FR34: Standard BR lobbies: minimum 2 human captains, fill-or-timer, capped at 20, zero bot-fill — bots never masquerade as players. *(superseded in part 2026-10-25 — `sprint-change-proposal-2026-10-25.md`, Story 10.6, epic-10 amendment 1: the standard queue holds 1:00 and bots FILL the roster to a minimum when it fires; "zero bot-fill" is retired; the minimum and the labelling are Eric's at 10.6's spec step)*
FR35: Solo vs AI mode: the lobby fills with AI combatant bots that pick classes and genuinely fight the battle royale; both modes contain PvE fleets; pure quick-play join for both.
FR36: Combat bots consume perception.observe() output only (structurally unable to wallhack), decide via utility AI (hunt/position/strike/evade/storm-avoid), act through the same validated input pipeline as humans, at a staggered ~250 ms observe cadence; PvE drones use a cheaper threat-check tier instead of full observe().
FR37: All non-human ships are driven through the same input pipeline and subject to the same perception rules as human ships — no special code paths.
FR38: Disconnection: the ship keeps simulating under its last input and remains a huntable participant; the player resumes the same ship via token-authenticated reconnection while it is alive/sinking; a sunk ship routes to the post-death flow.

**Epic 8 · The Pool (upgrades v3 + catalog v4; "The Deck" through 8.13) and Epic 9 · The Account — inventory added 2026-09-11, re-cut 2026-09-21**

> *Renumbering note 2026-10-06 (`sprint-change-proposal-2026-10-06.md`): in this inventory "Epic 9" / "E9" means **The Account**, which is now **Epic 10 / E10**; the new **Epic 9 is Tune and Clean**. The dated text below is left as written.*

Latest-wins notes for this block. Sources run 2026-09-03 (deck model v3 folded into the GDD) → 2026-09-09 (catalog v3; account-store architecture amendment) → 2026-09-10 (deck architecture amendment) → 2026-09-10/11 (UX v3 pass, `.decision-log.md` "Corrections owed upstream"). The UX pass is the most recent Eric-ruled source and GOVERNS where it conflicts with the GDD or architecture text; each such correction is named where it lands below:

- The **draw-pile counter is DELETED** (Eric 2026-09-10: *"Nowhere. This is inferrable from level."*) — the GDD's *"Eric: 'Yes'"* and the architecture's `OwnShip.deckLeft` render are superseded; see FR44 and AR56.
- **Results show the FINAL LOADOUT only**; brought / drawn / taken is match-history content (E9). Supersedes GDD E8 story 9 and FR33's "accrued boons + last offer" as applied to v3.
- **ARMOR / SPEED / TURNING / DECK GUN start at Tier I EQUIPPED** (first card reads `I → II`); RADAR SWEEP and RELOAD have no base tier (cards I–V); no ladder gains a Tier VI. Corrects catalog R14's wording.
- **Deck NAMES are allowed**, chosen from a dropdown (Eric 2026-09-11) — REVERSES the forge/GDD "deck names rejected" entry.
- **COPIES are acquired per copy**, not a whole line per token (Eric 2026-09-11) — REVERSES the GDD's "a token unlocks a whole line"; `matchesToCatalog` is now measured over 114 cards, and **starter-deck QUANTITIES are to be re-cut by Eric (OPEN)**.
- **Ship Select and the deckbuilder are ONE screen**; the standalone `/decks` route and the `DECKS` home link are gone.
- **The dev/staging host is ACCOUNT-ONLY (FIRM).** **Anonymous play on PRODUCTION is OPEN — Eric is thinking it through; it must not be re-asked.**
- **Keyboard-only access is OUT OF SCOPE** (*"NO ONE is keyboard-only"*); the Windows Sticky Keys hazard on `Shift` is ACCEPTED and documented.
- Every number the catalog marks `[DRAFT]` is a CONFIG dial the batch-sim harness tunes once bots sail v3 decks — a target, never a contract; **an implementer may not invent a card, a number, a consumable or a mechanic**; every `[DRAFT]` is Eric's to confirm.

**Rulings Eric took 2026-09-11 while confirming this inventory (the step-1 walk):** (1) **NO FRIENDLY FIRE, ever** — your own ordnance never damages your own hull at any speed; the ONE exception is shooting your OWN mines to detonate them early; the "torpedoes outrun every hull" law is therefore RETIRED as a requirement (FR53). (2) The free per-level auto-heal STAYS as currently built, may be removed later (FR47). (3) Heals during the collapse: SETTLED — allowed; the card bound is the guard (FR47). (4) SHIELD BLOCK: a second shield REPLACES; the shooter gets NO tell; the owner sees the recoloured `HULL n/max` number ONLY (FR55, UX-DR46). (5) DECOY BUOY: radar PAINTS it; own torpedoes/missiles PASS THROUGH own decoy; own flak never touches own ordnance (FR55). (6) History shows only the pool cards you DREW (FR66). (7) Aimed-vs-instant consumables are learned from the hover tooltip and How-to-Play ONLY — no glyph (FR46, UX-DR43). (8) A door refusal renders in the QUEUE pop-up (UX-DR71). (9) All working words ratified EXCEPT the player-facing "starter deck", which becomes **`DEFAULT`** (`DEFAULT` deck name, `DEFAULT DECK` column head, `SAIL DEFAULT DECK` button; internal naming unchanged) (UX-DR77). (10) The ghost "MORE CLASSES IN DEVELOPMENT" card is DROPPED (UX-DR60). (11) BARREL's 12 u spacing stays as shipped for now (AR62). (12) **KEY REBINDING IS IN — Epic 9**: saved in localStorage when anonymous, as an account setting when signed in (FR72, UX-DR78). (13) Starter-deck COUNTS: Eric has already re-cut them and holds them; delivered to the implementing agent at the deck-rules story (FR56). (14) `matchesToCatalog`: still no number — Eric: *"It should take a while, but not too long"* (FR65). **Four more, from the party-mode review of the epic list the same day:** (15) **deck legality is checked BEFORE queueing — you cannot enter ANY mode with an illegal deck selected** (the mode buttons refuse on the home screen; the server's door check stays as the backstop, and because Solo vs AI has no queue pop-up, ruling 8's "queue pop-up" is superseded by this) (FR63, UX-DR71). (16) The How-to-Play re-cut (FR71) moves to **Epic 8**, where the features it explains live. (17) Epic 9 CLOSES with a **design & doc reconciliation story** (the Story 7.6 pattern) that writes the UX pass's "corrections owed upstream" back into `gdd.md`, `game-architecture.md` and the ledger (AR63). (18) Wording: Story 8.0 is a FLOOR story with no player-visible change (the Story 0.1 precedent), and Epic 8's "works without an account" is split into "needs nothing from Epic 9" (code) and "anonymous play on production is Eric's open question" (the door).

**RE-CUT 2026-09-21 (Sprint Change Proposal `sprint-change-proposal-2026-09-21.md`, Eric-approved) — LATEST WINS over every entry below.** The entries from FR41 on, AR26 on and UX-DR60 on were written for the deck model; Story 9.11 rewrites them. Until then, read each through these rulings:
- **Decks do not exist** (Stories 8.14+). FR41 (the 40-card deck), FR43 (the match consumable pool), FR56 (the three starter decks), FR63 (deck legality at the door), FR64 (the deck editor), NFR20's deck-state half, AR32 (`loadDeckFor`), AR40's `DeckState`, AR41, AR50 (`BOT_DECKS`), AR52's `CONFIG.deck`, AR54's `deckRejected`, UX-DR64, UX-DR65, UX-DR71, UX-DR75, UX-DR77's `DEFAULT` word — all VOID. `checkDeck`, `DEFAULT_DECKS`, `DEFAULT_OWNED`, `deckId`, the decks table and the deck column never ship (9.5 DELETED).
- **The common pool** (FR44 as re-cut): every line, unlimited copies; anything while any of `Q`/`E`/`R` is empty with at least one weapon guaranteed in the offer; upgrades and consumables only once all three are full; a match-wide tilt `[DRAFT]` makes a line another captain just took less likely for everyone else, never impossible; equal weight otherwise; the held offer never rerolls.
- **Hull identity = envelope + a FIXED class `Shift`** (FR48, AR38's `boost` slot as re-cut): SPEED BOOST on the `torpedoBoat` hull (shipped numbers), INSTANT RELOAD on the `mineLayer` hull `[DRAFT]`, DAMAGE CUT ×0.5 on the `battleship` hull `[DRAFT]`. The three hulls become named ship classes with real designations `[NAME PENDING — Eric]`.
- **The gun is the captain's PICK** (FR45's slot 0, FR52, FR53 as re-cut): deck gun, machine gun or flak gun, chosen at class select, frozen at queue, on any hull; each gun has its own ladder (DECK GUN / TURRET / BARREL stay the deck gun's; MACHINE GUN and FLAK GUN ladders `[DRAFT]`).
- **Cut** (FR53, FR54, FR58, AR46, the FR9 / FR16 / AR5 mapping notes): HORIZONTAL MISSILE, MONITOR GUN, HEAT SEEKING; no `missile` wire kind. Kept: BROADSIDE, STAR SHELLS + DAZZLE + PHOSPHOR, both torpedoes, three mine kinds, SUPERCAV (consumable), DEPTH CHARGE (stub), the five consumables.
- **Unlocks** (FR65, UX-DR63, UX-DR74 as re-cut): lines WHOLE, guns and hulls, one currency, prices `[DRAFT]`; **everything unlocked for everyone** until Eric pares a Default Set from playtest data.
- **Bots** (FR59, AR50): draw from the same pool, pick a gun from `BOT_GUNS [DRAFT]`, use their hull's `Shift`; the harness's `--deck` arms become `--gun`.
- **Records** (FR60, FR66, AR33): hull, gun, cards drawn and taken — never "deck brought", never a pool.

**The deck — model, legality, pool, draw (E8)**

FR41: A captain plays every match on a **deck of exactly 40 authored cards** (`CONFIG.deck.size`; final for launch — the forge's 25–40 band test is DROPPED, Eric 2026-09-03) belonging to one hull **as a LABEL, never a lock** (the catalog is hull-agnostic; nothing is class-locked). Legality has exactly TWO composition rules — exactly 40 cards, and **no more than three lines whose copy 1 fits an equipment slot** (`CONFIG.deck.maxEquipmentLines`) — plus two OWNERSHIP bounds (every card unlocked on the account; a line carries no more copies than its catalog cap). No other constraint exists: a pure gunboat deck and a zero-heal deck are both legal by design. The server checks legality **exactly once, at the door** (the standard queue's `onJoin`; the arena's `onJoin` for Solo vs AI, which has no queue) and freezes the deck there; edits after that apply to the next match. Starter decks are ordinary decks that pass the same rules against a fresh account's unlocks.
FR42: **Card model (A).** A catalog line is `{ id, kind: equipment | ladder | addon | consumable, cap, tiers[] }`. For an equipment line, **copy 1 IS the weapon at base, fitted into an empty weapon slot (tier I is the bare weapon — Eric's standing rule)** and copies 2–5 are authored tier bundles; **copies in the deck = the tier ceiling reachable that match**. Universal ladders are ladders on the same rule; **ARMOR / SPEED / TURNING / DECK GUN start at Tier I EQUIPPED** so the first card reads `I → II` and four copies reach V, while RADAR SWEEP and RELOAD have no base tier (cards I–V); nothing reaches VI (Eric 2026-09-11). **Add-ons** are one-copy cards drawable at any time, holdable AHEAD of the weapon they modify (*"it's a choice"*), targeting an explicit `appliesTo` list of equipment ids (a family by enumeration, never a family enum). The acquisition card and its "taking one burns the rest" rule, the rarity tiers and the rarity-weighted draw, and exclusivity are all RETIRED. The fold is order-independent by construction (pinned: any permutation of a legal pick list yields byte-identical stats).
FR43: **The match consumable pool** (Eric, catalog v3 R4/R44). Every match rolls **10 consumable cards** (`CONFIG.pool.size`) uniformly from the five launch consumables, each line ≤ its cap WITHIN THE POOL alone, on a ROOM-PRIVATE seeded stream (a per-room nonce never derivable from `mapSeed` — the storm-ring pattern), **once at room creation before any seat is taken, at both doors**, so every captain and bot receives the identical 10. The pool is **hidden from everyone** (never on the wire, never in `WelcomeMsg`; players know only that it exists), holds consumables only, and is appended to a deck ONLY AFTER that deck passed legality — a pool can never make a deck legal or illegal and never adds an equipment line. Deck at the door = 40 authored + 10 = 50. The pool reaches persistence only as `MatchRecord.pool` (Eric's metrics) and is logged as a COUNT, never contents. The batch-sim harness rolls the pool per match.
FR44: **Draw and offer.** Each banked level carries a pre-drawn offer of `CONFIG.offer.size` (4) DIFFERENT lines drawn from the player's own 50, **weight = copies remaining in the deck and nothing else** — no rarity weighting, no class weighting, no pity (the 2026-07-30 soft pity is retired). A line already at its cap on the ship is never offered. **A card leaves the deck when taken** — a consumable on pick, a ladder copy when fitted — and one level buys any one card (a heal is a card like any other). Reopening the refit window never rerolls; the countdown mulligan (FR48) is the ONE asserted exception. Exhaustion is legal but should be rare and means maximum power: an empty draw banks the level silently (no `pt`) and logs `deck.exhausted` once per ship. **There is NO draw-pile counter anywhere** — not on the HUD, the chrome bar or the refit window (Eric 2026-09-10; supersedes the GDD's *"Yes"*). The `Tab` offer is otherwise UNTOUCHED: no hand, no second clock, no storefront — merge, lock, sell, refresh, discard and reshuffle are all dead.

**Slots, consumables, heal, the opening (E8)**

FR45: **Slot grammar — one flat nine-slot loadout, identical for every hull at 0:00.** Slot 0 = the **slotless universal deck gun** (permanently selected, keyless); slot 1 = the **Shift boost** (FR49); slots 2–4 = **three GENERIC weapon slots on `Q`/`E`/`R`, EMPTY at 0:00**, each filled by the first EMPTY slot when a weapon line's copy 1 is drawn (no positional mounts, no per-slot arcs — every weapon carries its own fixed arc); slots 5–8 = **four consumable slots on `1`–`4`**. Because a deck holds ≤ 3 equipment lines the weapon slots can never overflow, so there is no "replace which" flow, no swap-out and no sell-back; the carried laws — **swap cheese is a NEVER** and **the slot keeps its clock across replacement** — survive as "fitting a weapon never touches another slot's timer". A weapon slot never empties; class identity leaves the loadout entirely and lives in the hull envelope and the deck's composition. The PvE fleet's `[gun, torpedo, mine]` fit becomes a fixed card list (`FLEET_FIT`: heavy torpedo + naval mines at tier I) applied at spawn through the ordinary card path.
FR46: **Consumables.** Taking a consumable from an offer STOCKS it in a slot (the slot already holding that line, else the first empty consumable slot) and it leaves the deck **on pick, not on use**; a stack is `{ n: copiesHeld }` with `maxAmmo` = the line's cap, and **consumables have NO reload, ever**. With every eligible slot full the card is GREYED in the offer by the same shared `canStock` predicate the server runs, and **the server refuses the pick as a silent no-op** (the card stays in the never-rerolling offer; no instant-use-on-pick; no `denied` view because a fair client cannot reach the case). Slot contents are **server-owned ship state**, so a refresh or reconnect keeps them for free. Two activation shapes on the unchanged Equipment interface: **key-fires** (HULL REPAIR, SHIELD BLOCK, SMOKE SCREEN, CHAFF — the ability channel, no aim) and **key-primes-then-click-fires** (DECOY BUOY — the click channel, the mine's rear arc); which shape a card is, a player learns from the hover tooltip and How-to-Play ONLY — no glyph on the face or slot (Eric 2026-09-11). A depleted slot clears to empty the same tick; consumables obey the existing single sinking-activation gate with no per-consumable policy; **no consumable ships without a bot use rule** (FR59).
FR47: **Heal is a card.** The `5` key, `HEAL_CHOICE` and the permanent DAMAGE CONTROL rail are RETIRED; the heal is the **HULL REPAIR** consumable — the shipped 100 hp effect unchanged (50 instant + 50 pooled at 5 hp/s), **afloat-only** (so a sinking hull can no longer heal and D4's reversibility question is not reopened), cap 5, five copies in every starter to start (harness-tuned per hull; the match pool may add up to five more). Heals are scarcer than today and never renewable: a captain holds at most four stocked and never more than the deck carries (≤ 10 under catalog v3), so **"heals during the collapse" is bounded by construction** — the sudden-death heal-hoard ceiling (NFR6) is re-derived on that bound, and **the long-open question is SETTLED (Eric 2026-09-11): heals stay allowed during the collapse; the card bound is the guard.** The FREE per-level auto-heal shipped at cycle 129 **STAYS AS CURRENTLY BUILT** under `CONFIG.damageControl` (Eric 2026-09-11: *"leave it as is for now"*; *"ultimately this may be removed"*) — described here by what the code on `development` does (10 % of missing hull over 5 s on each level earned); Eric recalls a passive 1 %/s out-of-combat version on dev, which is NOT on `development` at this writing — a discrepancy to check before the story that touches it.
FR48: **The opening.** Every hull spawns with the deck gun and the Shift boost ONLY — nothing from the deck. **Level zero is granted at countdown start** (before `activate()`, to every captain and bot alike) so the first offer opens during the 10 s countdown and may be taken before live or held. The **weighted first draw** (the default, built first) guarantees the level-zero offer contains ≥ 1 ACTIVELY USABLE card — a consumable, or any equipment's tier I — by drawing the first card uniformly among usable cards and the rest from everything else; a legal deck with no usable card (a pure gunboat deck) makes the guarantee vacuous and the draw plain — pinned so nobody "fixes" it into a reroll. **The mulligan is ONE free redraw of the level-zero offer, countdown only** — a spend sentinel (`MULLIGAN_CHOICE`) honoured iff the match is in countdown, the ship has not yet mulliganed and holds an offer; it redraws with the same guarantee and re-queues the offer; a second mulligan or a live-phase mulligan is a silent no-op that leaves the offer byte-identical; FR19's never-reroll pin gains exactly this one asserted exception; bots never redraw. A **pinned-card spawn** (one deck card start-fitted) is a later CONFIG-gated experiment, not a launch feature.

**Movement (E8)**

FR49: **The Shift boost is a universal ability on every hull — no card, no equipment.** A permanent slot (slot 1) on the unchanged Equipment interface, keyed `Shift` as a TAP (keydown edge on either Shift code; OS auto-repeat dropped; a held Shift is one press; the Windows Sticky Keys hazard is ACCEPTED and documented, no mitigation). **+25 % of the hull's LADDER-RAISED max speed (Eric: the SPEED ladder is inside it — a capped Torpedo Boat boosts to 68.75 u/s) for 10 s on a 20 s reload `[DRAFT]`**, the reload taking `cooldownScale` through the one multiply so the RELOAD ladder scopes it. It aims nothing. The card-fitted speed-boost EQUIPMENT and `CONFIG.speedBoost` are DELETED; the boost stays applied outside `EffectiveStats`, so the bots' ring-deadband `max(rated, actual)` reading stands.
FR50: **Wake drafting is a base rule of the shared sim.** Riding inside any OTHER hull's wake gives a small forward-cap lift — the MAX (never the sum) over every other hull's ribbon within `CONFIG.wake.draft.halfWidthU`, own and torpedo ribbons excluded, scaled `lift × maxSpeed`; **`lift` and `halfWidthU` are `[DRAFT]`, Eric's to set, no placeholder** (*"semi-realistic"*). Trails merge; echoes don't — both hulls still paint (not a hide mechanic). The per-tick kinematics fold becomes `boosted → slowed → drafted → hooks` and is asserted byte-identical at both call sites (server `stepShips`, client prediction/replay); the draft rides `OwnShip` as a self-private scalar carrying no position, and the client replays the latest scalar across un-acked ticks. Drafting is FELT with NO HUD readout. Bots receive it passively.

**Catalog v3 content (E8) — Eric's authored document `catalog-v3.md` (2026-09-09) is the build reference: 29 lines / 114 cards — 11 equipment (55), 5 universal ladders (22), 3 deck-gun lines (7), 5 add-ons (5), 5 consumables (25). Its §4 per-line stat sheets are the numbers; this epic builds what it says and never invents a line or a number.**

FR51: **The five universal ladders.** ARMOR cap 4 (+25 max hp per tier, heals the difference on grant → TB 350 / ML 400 / BS 450 at cap); SPEED cap 4 (+2.5 u/s forward max per tier, reverse untouched); **TURNING (new)** cap 4 (+0.05 rad/s flat per tier `[DRAFT]`); RADAR SWEEP cap 5 (+3 rpm per tier to 30 rpm — the 30 rpm clamp stays; **rate, never reach — the eighths ladder stays frozen**); **RELOAD (global)** cap 5 at **−5 % per tier → `cooldownScale` 0.75 at cap** (was −10 %/card to 0.5), whose floor therefore moves 0.1 → 0.75 by construction and whose scope is every equipment reload AND the Shift cooldown. **Composition:** `reload = base × (1 − 0.05 × equipmentTier) × (1 − 0.05 × globalTiers)` — every equipment line steps its OWN reload −5 % per tier as additive 5-point steps (100 → 95 → 90 → 85 → 80 %, never compounding; a line that departs says so), composed BEFORE the global ladder, so a line maxed on both runs at 60 % of base. **Fractional integer steps ACCUMULATE AND FLOOR once at the end** (tubes, barrels, turrets, flares, held mines: `floor(base + step × tiers)`; nothing shows until a whole completes — Eric's standing rule). Both derivations live in `clampStats`; neither is a stat path a card can write.
FR52: **The three deck-gun lines.** DECK GUN cap 4 (+1.25 damage AND −5 % own reload per tier: 15 → 20 dmg, 5 s → 4 s, 3 s under max RELOAD — a REAL tier I step because the gun is always fitted); DECK GUN TURRET cap 1 (pool 1 → 2); DECK GUN BARREL cap 2 (+1 parallel barrel per copy, 1 → 3 shells at 12 u spacing, full damage each). The base gun is unchanged: 360°, 500 u/s, 15 dmg bursting r15 u, 6 contact, range 660 u, 5 s. **The gun's subdeck is three lines because it is never acquirable** — DECK GUN / TURRET / BARREL are ladders, not equipment. *(SUPERSEDED 2026-09-30, Eric, epic-8 amendment 197: DECK GUN TURRET and DECK GUN BARREL are deleted — every upgrade is tiered; the second turret is the CANNON rung to tier III and a second barrel per turret its rung to tier V; FLAK gains a turret at its rungs to III and V.)*
FR53: **The eleven equipment lines** (cap 5 each; tier I = the bare weapon; tiers II–V per catalog §4 — typically −5 % reload, +damage, and a fractional integer step): **LIGHT TORPEDO** (twin sector ±45° about both beams — 90° dead zones fore and aft; 45 u/s, 40 dmg, 1 tube, 25 s, no max range; TB starter); **HEAVY TORPEDO** (bow ±30°, 65 u/s — was 60 — 50 dmg, 1 tube, 30 s; TB starter); **SUPERCAVITATING TORPEDO** (bow ±15°, 195 u/s, 50 dmg, 45 s, a straight-runner that NEVER homes, speed and tubes fixed; unhomed); **NAVAL MINES** (rear ±60° to a 150 u leash, arm 3 s, trigger 32 u / blast 48 u, 55 dmg, pool 2, 15 s; **NO per-player live cap**; blast ×1.1 compounding with trigger = 2/3 blast; ML starter); **CAPTIVE MINES as its own line** (the shipped captive doctrine on the mine chassis on a longer clock: trigger 144 u / blast 32 u, holds one un-upgraded torpedo dealing MINE damage at mine blast radius, cannot be self-detonated, the fish has no max range, pool 1 / 20 s `[DRAFT]`; ML starter); **HORIZONTAL MISSILE** (bow ±50°, 250 u/s, flies FLAT to the click and bursts r20 u there, an en-route hull is a direct hit, range 660 u, **islands BLOCK it**, 1 missile, 30 s; BS starter); **MACHINE GUN** (a held-fire STREAM — click-and-hold; arc bow ±90° ruled; 4 dmg/shell every 0.25 s, 250 u, 6 s of fire per pool, 15 s reload — everything but the arc `[DRAFT]`; direct hits, no burst; TB starter); **FLAK GUN** (360°; one shell AIR-BURSTING at the click in a wide weak blast that hits hulls AND ordnance; 10 dmg r40 u, 660 u, 8 s — base numbers `[DRAFT]`; the brainstorm's SHRAPNEL GUN renamed; ML starter); **MONITOR GUN** (bow ±10°, ARCING — fires OVER islands; 500 u/s, 660 u, 75 dmg, **NO burst** — hits only what is under it at the click; 50 s; BS starter); **BROADSIDE GUN** as shipped (twin sector, 4 → 6 turrets, 15 dmg, 18 s, the 5/8-rung range; unhomed — in no starter); **STAR SHELLS** as shipped (360°, lit r165 u for 10 s, 20 s; BS starter). The AR16 "no torpedo variety" veto is NARROWED to within-a-weapon (Eric 2026-09-03, GDD note 17): three torpedo LINES are legal, and one fit may carry two of them. **FR7's "torpedoes outrun every hull / never self-hit" law is RETIRED as a requirement (Eric 2026-09-11): the game has NO FRIENDLY FIRE — your own ordnance never damages your own hull at any speed, so a Light Torpedo slower than a boosted Torpedo Boat is simply a slow torpedo; the catalog speeds stand and the boost stands.** FLAK's air-burst destroys ENEMY ordnance only (own ordnance is immune, same ruling).
FR54: **The five add-ons** (one copy each; add-ons STACK — exclusivity is gone; variant behaviours are expressly upgrades, never starting kit): **ACOUSTIC HOMING** (0.5 rad/s steer, acquire 120 u, dies at 1300 u; applies to LIGHT AND HEAVY torpedoes, never the Supercavitating; one card homes every torpedo carried; TB starter); **FOULING MINES** (victim ×0.75 both speed caps for 5 s, refresh not stack; NAVAL MINES ONLY — the captive's fish does not foul; ML starter); **HEAT SEEKING** (the acoustic-homing numbers on HORIZONTAL MISSILES; BS starter); **DAZZLE SHELLS** (enemies inside the lit zone: sight ×0.5; never changes the lit radius; BS starter); **PHOSPHOR SHELLS** (5 hp/s burn on non-owner hulls inside 0.8× the lit radius; unlock only). DAZZLE + PHOSPHOR on one flare is buildable.
FR55: **The five consumables** (cap 5 each; no reload; launch content is exactly these five — the 09-04 damage-reduction buff is OUT and no damage-reduction concept exists anywhere): **HULL REPAIR** (FR47; key); **SHIELD BLOCK** (key; absorbs the next 100 hp for 10 s **from EVERY damage source, storm and burn included — Eric**; unused shield expires at 10 s; **a second shield REPLACES rather than stacks (Eric 2026-09-11); the shooter gets NO tell (Eric 2026-09-11) — an absorbed hit still fires their Hit Call and the victim's damage reads 0**; unhomed); **SMOKE SCREEN** (key; a trail laid astern for 5 s, each puff living 30 s and expanding r40 → r60 u at a `[DRAFT]` rate; **blocks SIGHT only — radar unaffected**; a puff hides its occupant, hides everything behind it and blinds an observer inside it, by symmetry rather than by rule; unhomed); **CHAFF** (key; bursts at YOUR OWN position: 10 fake radar returns in r120 u for 15 s, server-generated and wire-indistinguishable from real returns — the jamming machinery reused; the owner never sees them; unhomed); **DECOY BUOY** (key primes, click fires into the mine's rear arc; 50 hp; lasts until destroyed — no lifetime; homing ordnance retargets onto it AND it physically blocks any torpedo or missile, homing or not, which detonates there; clearable by deck gun or flak burst; **radar PAINTS it (Eric 2026-09-11); the owner's own torpedoes and missiles PASS THROUGH the owner's own decoy, and the owner's own flak never destroys the owner's own ordnance (Eric 2026-09-11 — no friendly fire)**; unhomed).
FR56: **The three starter decks** (catalog v3 §1; each exactly 40, exactly three equipment lines, legal against a fresh account): every starter carries HULL REPAIR ×5, DECK GUN ×1, TURRET ×1, BARREL ×2, RADAR SWEEP ×3, RELOAD ×3 plus its own ARMOR/SPEED/TURNING tilt — **Torpedo Boat** LIGHT TORPEDO ×5 · HEAVY TORPEDO ×5 · MACHINE GUN ×5 · ACOUSTIC HOMING ×1 · ARMOR 2 / SPEED 4 / TURNING 3; **Battleship** HORIZONTAL MISSILE ×5 · MONITOR GUN ×5 · STAR SHELLS ×5 · DAZZLE SHELLS ×1 · HEAT SEEKING ×1 · ARMOR 4 / SPEED 2 / TURNING 2; **Mine Layer** NAVAL MINES ×5 · CAPTIVE MINES ×5 · FLAK GUN ×5 · FOULING MINES ×1 · ARMOR 3 / SPEED 3 / TURNING 3. **Unhomed at launch** (unlock or pool only): SUPERCAVITATING TORPEDO, BROADSIDE GUN, PHOSPHOR SHELLS, DECOY BUOY, SHIELD BLOCK, SMOKE SCREEN, CHAFF. **These QUANTITIES have ALREADY been re-cut by Eric (2026-09-11) and he holds the new counts — they are delivered to the implementing agent when the deck-rules story is reached (the Story 7.5 "Eric states the plan" gate); the LINE composition above stands, and the counts printed here are catalog v3's, superseded on delivery.**
FR57: **Mines and deception, re-ruled.** **Shooting ANY mine you can see detonates it** (the owner-only rule widened, Eric 2026-09-04) *(SUPERSEDED 2026-10-01, Eric, epic-8 amendment 200: a mine has 10 hp that only a deck gun's click ON the mine can take — cannon and flak pop it in one, the machine gun in three shells at tier I; a burst merely covering a mine no longer sets it off, nor does any non-deck-gun shell; naval mines alone chain; arming mines pop; a captive mine can be destroyed by gunfire.)* — implemented PERCEPTION-BLIND, since *"you can see"* is descriptive (Eric 2026-09-10); chains resolve the same tick. **No per-player cap and NO room-wide ceiling on mines** (Eric: no ceiling) — `maxLive`, `globalCap` and the oldest-eviction branches are DELETED; a mine exists until triggered or destroyed, absolutely; the only bound is pools × reloads. Own mines ARE hit by own shells (clear your own field). **The RADAR BUOY is DELETED entirely** — equipment, view, gate, its GUN and JAMMING doctrines and its CONFIG; the jamming fake-blip generator survives as CHAFF's. The 2026-08-19 *"nothing fakes a ship contact any more"* claim is RETIRED: CHAFF fakes radar returns and the decoy draws homing ordnance, so FR10's counter-intel law has live cases again.
FR58: **Arcs, flight and denial for the new register.** Three 360° weapons (deck gun, star shells, flak), five bow sectors (HEAVY ±30°, SUPERCAV ±15°, MONITOR ±10°, MISSILE ±50°, MACHINE GUN ±90°), two twin sectors (broadside 60°/side, LIGHT TORPEDO 45°/side — the side containing the click fires, neither = denied), and one rear sector (±60° to a fixed leash) shared by both mine lines and the DECOY BUOY. Denied fire stays authoritative and self-private with a reason (out-of-arc / no-ammo / cooling / blocked placement); an island- or boundary-blocked placement is refused WITHOUT spending the charge. Flight: the missile flies flat and islands block it; the monitor shell arcs over terrain and resolves at the click (shell radius vs hull at the landing point); the machine gun is a stream of direct-hit shells that ends on release, arc exit (ONE out-of-arc denial, then silence), an empty pool, the refit window opening, or the window losing focus, and never resumes without a fresh press. Every fitted system keeps its own pool and timer ticking every tick regardless of selection (FR5 stands). No endure axis: Armor IS HP — no torpedo bulge, no directional armor, no crits, no fire.

**Bots, results, disclosure (E8)**

FR59: **Bots sail decks.** Each of the six profiles carries an **authored 40-card deck in the player format**, legality-checked in a BOOT-TIME test (the suite fails, never a room), seated through the same path as a human and dealt the room's pool. A **TOTAL consumable-tactic table** (five rows; the type refuses a consumable without one) and a tactic per new equipment line (the total `EquipmentTactic` record widened to every new id) so no card can ship without a bot that can spend it; the specific tactic bodies are facilitator proposals `[DRAFT]`. Bot spending drops `HEAL_CHOICE` (healing is HULL REPAIR's tactic), weights LINE ids including consumables, consults `canStock`, and never mulligans by default. **Bots must actually buy equipment lines** — Story 7-5's measured gap (0 of 2,495 offers took an acquisition card; ~12 % of every bot hand dead) must not recur under the new grammar. The harness runs **authored** and **random-legal** deck arms (legal against every cap, pool rolled per match) and pins the bars: starter-vs-veteran win band, two golden decks (torpedo-less TB, pure gunboat), heal-take rate, levels wasted, one-copy appearance rate re-measured at 50. **Balance cycle 1's class numbers are VOID once the Shift boost lands on every hull — rerun before tuning any tier.**
FR60: **Results and the record.** The results modal shows the **FINAL LOADOUT only** — the nine slots as they ended plus the five ship-ladder tiers; BOONS ACCRUED / LAST OFFER are RETIRED (Eric 2026-09-11, which also closes the deferred *"i'll need to think on that"* results-blocks question). **Brought / drawn / taken lives ONLY in match history (E9).** Enemy decks are shown to no player, ever, by any surface. **Every deck in every match is recorded server-side** as a `MatchRecord` (deck brought, cards drawn and taken with `T+` stamps, placement, kills, the whole pool) — E8 emits it; E9's store keeps it; and **`MatchRecord` is NEVER `ResultsMsg`** (a deck field on the broadcast results row would hand every enemy deck to every player).
FR61: **Anonymous and signed-in, match side.** Anonymous = today's game: open the URL, pick a hull, sail its starter deck; nothing is stored. Signing in changes what you KEEP, never what you can DO in a match — same decks, same rules, same doors, and **Epic 8 works in full anonymously on the starter decks**. Unlocks are variety, never power: a starter deck is authored to be viable against a veteran's, and the starter-vs-veteran win band is the measurement. **The dev/staging host is ACCOUNT-ONLY (Eric, FIRM). Anonymous play on PRODUCTION is OPEN — Eric is thinking it through; do not re-ask.**

**The account (E9)**

FR62: **Two states, no guest tier. OAuth only — Google (`openid`) and Discord (`identify`), no email scope on either.** The account holds a provider + an opaque subject id and never an email, name or password; 13+ by the providers' terms, not verified. A signed-in caller completing OAuth with a SECOND provider gets that identity LINKED to the same account (Eric 2026-09-09 — one account, two ways in, never merged by email, never a second account). The session is a JWT `{ id, tokenVersion }` valid 30 days, kept in localStorage across the return-to-port reload; sign-out and deletion bump the token version so every issued token dies at once. Anonymous is a first-class result of verification (`null`), never an error. The password/register/anonymous/forgot endpoints of the auth module are NEVER mounted (pinned by a test on the mounted path set).
FR63: **A deck enters a match only through the server.** Both doors (the standard queue for Standard, the arena for Solo vs AI) verify the Bearer token AFTER the `PROTOCOL_VERSION` gate and the staging gate, then load the deck through ONE shared `loadDeckFor(userId, deckId, hull)` that runs the shared legality function against caps and unlocks and places the 40 line ids in the seat. **The client sends a deck ID, never contents — a client-supplied `deck` key is REJECTED by the option sanitizer at both doors** (`deckOverride` under `HC_DEV_OPTIONS=1` is the sole exception). Anonymous → the hull's starter deck; signed in without a `deckId` → the account's LAST-USED deck for that hull, else the starter; an invalid deck → a refusal with a stable reason (`account.unavailable` / `deck.missing` / `deck.illegal { rule }`), **never a silent substitution**. **The legality check happens BEFORE queueing (Eric 2026-09-11): a captain cannot enter ANY mode — SOLO or SOLO VS AI — with an illegal deck selected.** The client runs the ONE shared legality function against the selected deck on the home screen and refuses the mode buttons while it fails (the reason word beside the deck), so the server's door check is the BACKSTOP for the rare mismatch (a copy revoked or a cap changed since the page loaded); when that backstop fires, the client shows the one-word reason on the home status line — the mode-agnostic channel connection failures already use — and offers **SAIL DEFAULT DECK** as an explicit act.
FR64: **The deck editor is the merged SHIP & DECK screen** (Eric 2026-09-11: Ship Select and the deckbuilder are ONE screen — no `/decks` route, no `DECKS` home link). A signed-in captain keeps **several NAMED decks per hull** (*"fine. Data is cheap"*; names allowed, reversing the forge/GDD rejection; 1–16 characters under the callsign's own filter; visible only to their author — the feed stays name-free), chosen from a dropdown; every account starts with the hull's starter as deck 1 (player-facing name `DEFAULT` — Eric 2026-09-11; "starter" stays the internal word), renameable and deletable, and a hull's LAST deck cannot be deleted (delete confirms). An author decides how many copies of each line to run (*"only taking up to Tier III… might be a planned strategic choice"*). Legality is evaluated client-side by the ONE shared function the server runs at the door (exactly 40 · ≤ 3 equipment lines · caps · owned copies); SAVE is unlit while illegal; CONFIRM SELECTION with unsaved edits saves if legal and otherwise blocks on the legality line. A deck is never a forced choice; the last-used deck per hull is the default.
FR65: **Unlocks and earning.** **COPIES are acquired per copy** (Eric 2026-09-11) — unlocking a line IS buying its copy 1, and every further copy up to the cap is bought individually at a **flat per-copy token price `[DRAFT]`**, in any order; one currency (unlock tokens), no copy packs, no tiered pricing, never bought with money; unlocked IN PLACE from the collection grid (Hearthstone / MTG Arena shape — no armory page). Account level derives from per-match XP (**placement-scaled, discounted in Solo vs AI**) and grants **one token per level**; level and available tokens are DERIVED (`level = f(xp)`, `available = level − tokens_spent`), never stored. Both XP dials derive from ONE intent number — **matches to unlock the launch catalog (`CONFIG.progression.matchesToCatalog`) — OPEN, shipped as a CONFIG dial with NO placeholder, now measured over 114 cards, tuned from live history. Eric's intent 2026-09-11: *"It should take a while, but not too long"* — the tokens/unlocks story proposes a candidate against that sentence for him to confirm; nothing invents it.** All three hulls and their starter decks are unlocked from day one (the starters' cards are the initial unlock list); the unlock surface beyond a starter is every unhomed line plus every line another hull's starter carries. Tokens are the only account currency; XP the only in-match currency. Deck slots may later be rewarded or monetized — a slot is not power; noted, not scoped.
FR66: **Match history.** A player reads back their OWN rows only — deck brought, cards drawn and taken with `T+mm:ss` stamps, placement, kills — cursor-paged, keyed on the caller's user id and never on match id, so **enemy draws are never returned by any route**. The hidden match pool appears only as the pool cards that player DREW (Eric 2026-09-11, closing GDD open note 20a; no post-match reveal). Every deck in every match is stored for Eric's metrics (*"the only way to see how things are performing in live play"*), read through the admin console (FR69). Bots, anonymous captains and mid-match-deleted captains are written with no account reference.
FR67: **Preferences and settings are TWO-STATE, nothing in between** (Eric 2026-09-09). Anonymous: the starter deck only, no progression, no deck editor, and `hullcracker.*` localStorage exactly as today — byte-identical. Signed in: the account profile is the source of truth for callsign, colour preference, last class AND the settings store; the first sign-in of a fresh account SEEDS the profile from local (never wiping a carried callsign), every later sign-in overwrites local, edits while signed in write both, and sign-out leaves local as it was — ONE store with two backends, flipped only by the account module. Settings gains **SIGN OUT** and **DELETE ACCOUNT (with a confirm)**; the binding reference lists the v3 scheme.
FR68: **Self-serve deletion.** An authenticated `DELETE /api/account` runs one transaction — bump the token version FIRST, delete identities, profile, unlocks and progress, set every referencing match-participant row's account reference to NULL — and answers 204; the anonymised match rows are RETAINED (Eric's metrics survive as anonymous rows). Google's and Discord's developer terms expect this path; the privacy paragraph states it.
FR69: **The admin console.** `@colyseus/admin` is mounted at `/admin` in BOTH environments **for Eric only** (*"I DO want @colyseus/admin for ME"*), behind its own login (the bootstrap admin created once, out of band, never by a route) and, on the dev host, behind the staging gate; player accounts never hold an admin role; the account tables are exposed as its `tables`. **Knowing exception:** it stores ONE password hash (Eric's) — the forge's "no own email/password storage" rejection was about players and stands.
FR70: **The privacy policy grows by ONE paragraph on signed-in accounts**, every sentence a claim about shipped behaviour: what is held (provider name + opaque subject id; chosen callsign, colour preference, last class; the settings store; unlocks and progress; per-match rows of own deck, draws and picks with placement and kills), the 30-day session token in localStorage, self-serve deletion leaving match rows with no account reference, that nothing is stored for a player who does not sign in, that the operator's admin console can read these tables, and Google and Discord named as providers. Third-person Hullcracker.io voice throughout; the absence of a named controller IS the standing ruling (cycle 108) and is not reopened here.
FR71: **How-to-Play is re-cut** (EQUIPMENT and UPGRADING) for decks, the nine slots, consumables, `Shift` and the countdown REDRAW — **the ONLY place a new feature is explained; no in-game copy is added unasked, still NO glossary.**
FR72: **Key rebinding (Eric 2026-09-11 — reversing the post-beta deferral in AR17 and UX-DR31).** A player can rebind the fixed v3 keys (helm W/S/A/D, Q/E/R, `Shift`, the belt `1`–`4`, Tab, F, M, zoom) from the Settings overlay; bindings are saved in localStorage when anonymous and as an ACCOUNT setting when signed in, riding the same two-state settings source as everything else in FR67 (seed-from-local on first sign-in, account wins after, edits write both). Defaults are the v3 scheme; a binding conflict is refused, never silently swapped; the binding reference the overlay already shows becomes the editor. Lands in Epic 9; needs a small design pass (UX-DR78).

### NonFunctional Requirements

NFR1: 60 FPS sustained on the reference device — Eric's Intel i7 MacBook — in a fully populated match: 20 contestants plus PvE fleets, in-flight ordnance, and all shipped effects. Frame budget on that device: 16.6 ms = sim ≤ 3 ms + render ≤ 10 ms + headroom ≥ 3.6 ms. **The Chromebook target is RETIRED (Eric, 2026-08-18): no low-end reference device will be acquired, and the reference MacBook's performance is accepted as the bar.** The 4× CPU throttle proxy is retained as a cheap stress check, never as the gate.
NFR2: Cold load → playable in under ~10 s on the reference device over a typical residential connection; no install, no account. Ad, analytics and consent scripts count against this budget and must not block first paint.
NFR3: Authoritative 20 Hz (50 ms) fixed-tick server with client-side prediction (reconcile-and-replay) and ~100 ms snapshot-interpolated contacts; feel intact at ~150 ms residential latency, validated by measurable proxies (hit-registration agreement %, prediction-error bounds) on a simulated-latency harness — never by localhost feel.
NFR4: Structural anti-cheat: everything spatial leaving the server passes the perception boundary — nothing outside sight ∪ this-tick radar paints reaches any client; counter-intel lies are wire-indistinguishable; player intent enters only through validated, finite-checked input messages.
NFR5: Determinism: seeded mulberry32 RNG streams only; no Math.random()/Date.now() in sim code; maps rebuild from seed; the World owns the single server clock (scale-out is more Worlds, never a shared one).
NFR6: Matches complete in **~15:00 start-to-results (the estimate, and the design target)**. **RESTATED 2026-08-21 (Story 7.6; Eric: "~15 minutes is still accurate, that is the estimated game time. The theoretical max is a little over 17 right now I think.").** The original parenthetical ("ring fully closed at ~12:00") is stale: cycle 82's sudden death added a FOURTH ring group, so the ring reaches the 660u endgame radius at 12:00 and then collapses to zero between 15:00 and 16:00 — **full closure is 16:00** (`CONFIG.zone.suddenDeath`, `zoneClosedAtMs` 960000). Past 16:00 the whole map is storm at `stormDps` 4 hp/s with no ramp, so the **structural ceiling is ~17:30**: the game's largest hull (Battleship, 350 hp — maxHp does not scale with boons) sinks ~87 s after full closure. That ceiling bounds the hull, not the match: heals stay spendable while alive and `bankedLevels` is uncapped, so each hoarded level extends the tail ~25 s (`CONFIG.damageControl` = 50 instant + 50 pooled since cycle 122). Termination is still structural — the XP tick funds far less healing than the storm removes — and the measured worst case in the batch-sim harness was ~16:43, because pilots spend levels as they earn them — a cycle-82 measurement, taken before cycle 122 doubled hull HP and heal value in step, so it is indicative rather than current.
NFR7: Desktop browser support: current Chrome, Edge, Firefox, Safari; keyboard + mouse; mobile/touch out of scope.
NFR8: Self-published monetization compliance — a hard launch gate. Google AdSense H5 Games Ads (Ad Placement API) integrated behind the Story 0.4 seam; interstitial at death→return-to-port; display units on the home/port screen and How-to-Play only, ≥150 px clear of the game canvas; no ad surface of any kind during a match. A Google-certified CMP (Google's own free CMP) plus a published privacy policy gate personalized ads in the EEA/UK/Switzerland. **No portal (Poki/CrazyGames) integration ships — Eric, 2026-08-18.** The game must remain fully playable when ad scripts are blocked or fail.
NFR9: Assets are procedural vector linework and synthesized WebAudio tones — no texture, model, or sound-file pipeline. (The constraint's original justification was portal bundle-size limits; with the portal gone it now stands on NFR2's load budget. The constraint survives its reason — it is not relaxed.)
NFR10: Horizontal scale-out as a deploy-time knob: no single-process assumptions; Presence/Driver injectable (memory → Redis as config); never enable Render autoscaling. **Beta posture is a single VERTICALLY scaled game-server instance on Render** (Eric, 2026-08-18); horizontal scale-out stays a knob, explicitly NOT beta work.
NFR11: PROTOCOL_VERSION gates every wire-contract change; Colyseus schema syncs the roster only — all spatial state travels in per-client frames.
NFR12: Sim purity and layering laws: shared/ is pure and side-free; World/Match keep zero Colyseus imports; cyclomatic complexity ≤ 10 (ESLint error); `npm run check` green is the gate for every ship.
NFR13: Accessibility floor (non-negotiable): dual-coding for class/threat/state meaning (one informed waiver: combatant identity is color-first); every audio cue has a visual twin and vice versa; photosensitivity restraint — breathing glows ≥ 2 s cycles, one-shot pulses 80 ms with a 300 ms same-source floor, HP/storm pulses capped at 1.1 Hz, final-10s ring pulse 1 Hz, aggregate ≤ 3 flashes/s per screen region, no full-screen strobes.
NFR14: Persistence is client-side localStorage only (callsign, settings, class/color preference); no accounts, no server player DB at beta; match telemetry is stdout log lines with zero PII.
NFR15: Observability: structured stdout logging with matchId/roomId/tick context (no hot-path logging beyond throttled aggregates); /metrics HTTP route (rooms, players, tick-duration p50/p95/max, message rates); match.end / match.abort telemetry lines instrumenting class pick/win rates and storm deaths; client perf overlay (FPS, frame-time split, RTT, prediction error, entity counts) in dev builds.
NFR16: Error-handling zones: shared sim never throws (validated upstream); server validates-and-drops malformed input silently and contains tick errors at the room boundary (HC_TICK_ERROR_TOLERANCE: 1 dev / 3 public, graceful room disposal on threshold); client loop never dies (banner + auto-reconnect; render errors skip the frame).
NFR17: Nothing debug ships in the production build: client dev tools exist only under import.meta.env.DEV; server dev behavior only under HC_DEV_OPTIONS=1.
NFR18: **SUPERSEDED 2026-12-08 (Eric; epic-13 amendment 12): the app is three separate services — Portal, Meta API / Matchmaking, game servers that only host games. Nothing below that says one deployable, a single process, or an in-process store stands.** **DEFERRED 2026-08-21 (Eric) — NOT SATISFIED FOR BETA, by decision rather than by omission.** Story 7.7 is deferred in full, so beta ships ONE deployable (the existing Render web service serving `client/dist` alongside the arena) carrying ONE version number on the `0.17.X` scheme. The requirement stands as written for whenever the split is revived; see `deferred-work.md` for the revival tripwires. Original text: Two deployables. The client ships as a Render Static Site (client/dist, CDN-served, no Node process) on the apex domain; the game server ships as a Render Web Service running only the Colyseus arena, on a subdomain (ad and analytics identity is per-domain and must not move). shared/ is a build-time library of both and is never deployed independently. Each deployable carries its own version number, cutting `0.1.0` at beta; the game-server URL is build-time client config; the server declares explicit CORS and WebSocket origin allowances. PROTOCOL_VERSION remains the runtime client↔server compatibility gate and is independent of every release version. *(SUPERSEDED IN PART 2026-12-01 — `sprint-change-proposal-2026-11-30.md`: the split is revived as THREE services — a static Portal, a stateless Meta API, game servers per region — in Story 13.3 / 13.4; see `game-architecture.md` § Amendment 2026-12-01.)*
NFR19: Google Analytics 4 with Consent Mode v2, loaded on the static site only and gated by the certified CMP. No PII, ever — consistent with NFR14. Match telemetry remains stdout log lines per NFR15; GA4 measures the site and funnel (home → mode pick → match start → match end → requeue), never gameplay state.

**Epic 8 · Epic 9 — added 2026-09-11**

NFR20: **Deck anti-cheat.** Deck state is a server-private multiset in insertion order, never on the wire; only the four drawn line ids of an offer ride to a client; the match pool's composition never leaves the server (not in any frame, not in `WelcomeMsg`, count-only in the log); **a client never supplies a deck** — the door rejects a `deck` option and accepts only a `deckId` the server resolves (`deckOverride` under `HC_DEV_OPTIONS=1` is the single dev exception); legality is server-checked once at the door; consumable-pick refusal, mulligan eligibility and denial are server rulings; and **`MatchRecord` is never `ResultsMsg`** (pinned: no deck key on the broadcast results row). NFR4 extends to all of it.
NFR21: **The master perception invariant keeps EXACTLY SIX declared exceptions (`sp`, `hc`, `mz`, `sunk`, `sm`, `fh`) through both epics**, and `frames.ts` stays the single spatial chokepoint. CHAFF is a second SOURCE of the existing jamming carve-out, not a new clause (a fake discloses nothing real; the tests' fourth `verifyBlip` arm recomputes fakes from seed + epoch + source). Smoke and decoys are registry pseudo-rows with their own `visible()`/`materialize()`. Two DECLARED disclosure widenings are ledgered so nobody rediscovers them as leaks: the ballistic reveal gains one field `w` (the weapon FAMILY needed to draw it — no range-derivable value, no identity), and the self-private draft scalar tells a client "a wake is under you" even when its layer is island-hidden (own-ship state, no position; kinematics disclose the same one frame later). The account store changes nothing spatial.
NFR22: **Determinism and parity widen to the new sim surfaces.** Wake drafting, the smoke puff's radius curve, the fractional-step floor and the reload composition all live in `shared/` and run identically on both sides at the same 50 ms dt; the kinematics fold `boosted → slowed → drafted → hooks` is asserted byte-identical at both call sites, with a parity pin at `draft = 0` proving the tree is byte-identical to `HEAD`; `effectiveStats(cls, cards)` is permutation-invariant over any legal pick list (pinned); the pool and the mulligan draw on seeded, room-private streams; no `Math.random()` or wall clock anywhere in it (NFR5 stands).
NFR23: **Performance pins owed at build**, under the unchanged NFR1 bar: perception at 20 observers × 200 live smoke puffs inside the 50 ms tick; `checkMineTriggers` + the ordnance target collector at **500 live mines** (no cap of any kind survives — Eric); the machine-gun stream's per-shell muzzle flash measured at the emitter before the 0.25 s cadence is trusted (20 streaming bots ≈ 80 `mz`/s — `flashBudget.ts` caps the render only; if it fails, the fix is the `[DRAFT]` cadence, not the per-shell rule); `/metrics` reports `minesLivePeak`, `smokeLivePeak`, `streamShellsPerTick` and the harness reports the live-mine peak per match. Uncapped mines, undying decoys, smoke puffs and chaff fakes all count against the 60 FPS / 20-hull frame budget.
NFR24: **Privacy and PII for accounts.** The store holds a provider name + opaque subject id, the player's callsign, colour preference, last class, settings, decks (names included), unlocks, progress and own per-match rows — never an email, name or password; no email scope is requested; nothing is stored for a player who does not sign in. **The log's FIRST PII rule:** never log tokens, provider subject ids, callsigns (stored personal data from this epic on) or deck contents — the opaque server-minted `userId` is the only identity a log line may carry; `match.end` stays byte-identical; the writer logs one line per match, never per row; the pool logs a count, never contents. NFR14's "no accounts, no server player DB" clause is SUPERSEDED (see the supersession register); NFR19's no-PII posture for analytics is unchanged.
NFR25: **The account layer never takes the game down** (a fourth error-handling zone beside NFR16's three). The module is absence-gated on `DATABASE_URL` exactly as GA/AdSense are: without it nothing mounts, the database client is never constructed (pinned), the home renders no SIGN IN, and the game is byte-identical to today. With it set but the database unreachable or a migration failing, the process STILL STARTS with the module OFF, logs `account.disabled { reason }` once and reports `account: false` on `/liveness`. **Nothing inside `Room.update()` / `World.step()` may ever await the database** — a query on the tick is a defect in the class of a throw in `shared/`; the match-end write is fire-and-forget through a PORT with an in-process FIFO that retries once and DRAINS on shutdown (Render sends SIGTERM on every deploy — twenty matches ending as the process dies must not lose twenty XP grants); a `NullWriter` is injected when the module is off so rooms carry no `if (accountEnabled)`. HTTP endpoints answer Result-shaped JSON (`{ ok, code, reason }` with stable dot.case codes; the status carries only the class); no stack trace, driver message or SQL ever leaves the process; anonymous joins are untouched by any account failure. The deck adds no error zone: every spend-path refusal is a silent no-op with the offer left byte-identical; `held` joins the finite-checked input set (a non-boolean drops the whole message).
NFR26: **Storage and durability.** Render managed Postgres, one instance per environment (`hullcracker-db`, `hullcracker-dev-db`; smallest paid tier, free tier rejected for staging too), declared under `databases:` in `render.yaml` with `DATABASE_URL` from `fromDatabase` — **the `databases:` entries land in the SAME PR as the code that reads them, never ahead** (the Blueprint auto-syncs on `main` and bills both instances on merge). **Never a persistent disk on either web service** (it disables zero-downtime deploys and drops every live match per push); Render managed backups only. Migrations are checked-in SQL generated by `drizzle-kit` and run at boot — never `"auto"` in production; the unused plugin tables are never wired. Level and available tokens are DERIVED, never stored, so the match-end write is one atomic increment with no read-modify-write race (one account in two browsers is Tuesday). Local dev and the server test suite run the REAL schema on PGlite (`HC_DEV_DB=pglite`) so `npm run check` exercises the real SQL with no Postgres installed. Staging carries its own database and OAuth apps so accounts ARE QA'd on the dev host — deliberately NOT the ads/analytics blind spot.
NFR27: **Ops, secrets and the deploy contract.** New server-side env: `DATABASE_URL` (via `fromDatabase`), `JWT_SECRET`, `SESSION_SECRET`, `HC_OAUTH_GOOGLE_ID/_SECRET`, `HC_OAUTH_DISCORD_ID/_SECRET` (all `sync: false`, one OAuth app per host) and `HC_SITE_ORIGIN` (in the clear — an origin is not a secret; never derived from the `Host` header). **No secret is ever a `VITE_` variable** — `client/.env.*` is not gitignored, which becomes urgent the day OAuth client secrets exist locally; the client learns "accounts exist" only from `/liveness` (`account: true`), never from build config. The six `sync: false` secrets must be set in the Render dashboard **BEFORE the account PR merges to `main`** (an unattended Blueprint sync reports `error` and skips each until set — cycle 127's `HC_STAGING_KEY` observation, now ×7). `@colyseus/database`'s `drizzle-orm` release candidate is pinned to an exact version. `/liveness` is the natural `healthCheckPath` now that a database dependency exists (ledgered, Eric's yes). Sign-in start and deck writes share `soloThrottle.ts`'s per-IP in-memory shape (no Redis). The admin console sits on the public host behind its own login (its "separate hostname" guidance is knowingly not followed at launch; revisit if it ever holds more than one admin).
NFR28: **Versioning and the wire gate.** The game keeps ONE version on the `0.17.X` cycle scheme — the Colyseus 0.18 upgrade is a `0.17.X` cycle, not a `0.1.0` cut; Story 7-7 stays DEFERRED IN FULL and the account store adds no deployable, no CORS and no cross-origin cookie (its Bearer-token API is what lets a future split change nothing here — appended to 7-7's revival brief: option A needs CORS on `/api/*` and `/auth/*`, options B/C need nothing). `PROTOCOL_VERSION` (49 at `HEAD`) bumps for the 0.18 schema encoder and once per wire-changing E8 story (catalog content, `InputMsg.held`, the nine-slot ammo array, the new `OwnShip` fields, the `missile`/`missileU`/`smoke`/`decoys` rows, the reveal's `w`) — **never for the account HTTP API, the harness or the bots**; the account API's contract is its endpoint path set, pinned by test, outside `PROTOCOL_VERSION`; a shared `CONFIG` block bumps PV only when the client READS it (the `CONFIG.fleet` precedent). Framework upgrade and feature never share a PR.
NFR29: **Accessibility scope for v3 surfaces.** **Keyboard-only access is OUT OF SCOPE** (Eric 2026-09-11: *"You need the mouse to target/fire, NO ONE is keyboard-only"*) — no surface (Ship & Deck, card tooltip, OAuth popup) specifies a keyboard-only path, hover-only tooltips stand, and every reviewer finding premised on a keyboard-only player is WAIVED; this is a scope statement, not a floor change — NFR13's dual-coding, twin and photosensitivity laws bind every new surface (wipe + numeral, frame + chip, rung fill + hue, word + dim). **The 9 px floor is RAISED INTO, never excepted** (every sub-9 px v3 register was raised). The Windows Sticky Keys hazard on the `Shift` tap is ACCEPTED and documented in the input-capture rule. **No explanatory wording on a card face or a HUD element** — a stat row or a glyph, never a sentence; explanation is hover-only or How-to-Play.
NFR30: **Load and the no-account promise.** NFR2 stands with one word changed: cold load → playable in under ~10 s with no install and **no account REQUIRED**; sign-in never gates play, never blocks first paint, and its scripts count against the same budget as ads and consent.

### Additional Requirements

**From Architecture — sequencing and platform**

AR1: **SUPERSEDED 2026-12-08 (Eric; epic-13 amendment 12): the app is three separate services — Portal, Meta API / Matchmaking, game servers that only host games. Nothing below that says one deployable, a single process, or an in-process store stands.** Work item #0 (before E1): the Colyseus 0.16 → 0.17 upgrade — epic work builds on the stabilized 0.17 adapter. **The Track-2 hosting move is SUPERSEDED IN PART (Eric, 2026-08-18):** the trigger fired (open beta is the first public link) but the destination changed. The client/site → static hosting half was assigned to Story 7.7 (as a Render Static Site) and is **DEFERRED IN FULL (Eric, 2026-08-21)** — beta ships from the single Render web service, so NEITHER half is executed. The game server → Colyseus Cloud half was already NOT happening — Eric elected to stay on Render and scale vertically, retaining control of his own servers, so Redis-backed Presence/Driver is deferred with it (a single instance needs no shared registry; NFR10's injectability obligation keeps the door open). **Render still cannot host Colyseus horizontal scale-out (no WebSocket sticky sessions), and Render autoscaling must never be enabled.** Note also: matchmaking is NOT a separable service — in Colyseus 0.17 the matchmaker is a library every process shares through Presence/Driver, so the split is two deployables (frontend, backend), never three. The original trigger-based framing follows, retained as history: it happens before the first public/stranger link, at Eric's call — NOT as a prerequisite for epic work. Render remains fine for friends-scale playtests throughout (Eric, 2026-07-17: the game stays playable and hostable-as-is during the whole epic sequence). When the move happens, execute it as one motion so only one new deploy pipeline is ever built. *(SUPERSEDED IN PART 2026-12-01 — `sprint-change-proposal-2026-11-30.md`: Render CAN host Colyseus scale-out as separate services each with its own `publicAddress` sharing one Redis, and matchmaking IS separable (Colyseus 0.18 matchmaker-only mode); still true: a game service never runs more than one instance and is never autoscaled.)*
AR2: 0.17 capabilities to adopt: automatic reconnection (with token-authenticated resume per FR38), QueueRoom matchmaking (D6 — modes are queues; arena logic never forks on mode), transport rate limiting (maxMessagesPerSecond), typed HTTP routes (for /metrics), room.ping() RTT measurement (feeds D1).
AR3: D1 firing under latency: fire commands carry a client timestamp clamped to min(claimed, measured RTT + jitter allowance), hard ceiling 150 ms, never earlier than the previous input; projectiles spawn back-dated along their trajectory (masked by muzzle-flash VFX); hits always resolve against live server state — no victim rewind, ever. Tick stays 20 Hz.
AR4: D2 boon effect model: boons are `{ id, category, effects[] }` in shared CONFIG with exactly two homes — `stat` effects consumed only by effectiveStats(); `slotFill`/`slotReplace` mutating loadout state; `behavior(hookId, params)` executing named hooks implemented once in shared/. Hook purity law: hooks are pure/deterministic and cannot register without sim-parity test coverage.
AR5: D3 signal registry: every spatial signal is one declarative row `{ eventType, visible(), materialize(), counterIntel? }` in server signals.ts; observe() is the only caller; perception invariant tests iterate the registry so a signal cannot exist without coverage; counterIntel rows additionally get wire-indistinguishability tests (payload AND timing — decoys draw from the same RNG/jitter stream as the genuine signal).
AR6: The listening ring is a third perception tier emitting bearing-only events (bearing + sound class; no position, no range-derivable fields), computed in observe().
AR7: Equipment unification: server weapons/ becomes equipment/ — one Equipment interface (id, isWeapon, tick(), activate() → ActivationResult with denial reason) and one registry for guns, torpedoes, mines, smoke, star shells, decoy buoy, speed boost. One-structure law: a ship's loadout IS its equipment runtime (`{ equipmentId, state }` per slot) — no parallel loadout structure. Sinking-state activation is filtered through a single gate (policy value TBD, tied to D4).
AR8: STEP_ORDER as data: world.step() iterates a named step array; new sim steps (sinking deceleration, whirlpool force, PvE roving, bot decisions) are one-line reviewable insertions.
AR9: Ship lifecycle is an explicit shared state machine (lifecycle.ts): `alive | sinking(since) | sunk(at)`, transitions validated in one place, sinking → alive reserved for a future heal; the win predicate in match.ts is one predicate over lifecycle states.
AR10: New shared-sim homes: loadout.ts (slot grammar state), boons.ts (catalog + descriptors), hooks.ts (behavior hook registry), lifecycle.ts, whirlpool.ts; zone.ts evolves to phased rings; map.ts evolves to roster-scaled params + fog banks + whirlpools. Server: signals.ts, ai/ (utility.ts, botDriver.ts, pveFleet.ts), log.ts, metrics.ts, StandardQueueRoom.ts, SoloVsAiQueueRoom.ts. Client: portal/ (adapter + null impl), debug/ (perfOverlay, devTools).
AR11: **RETARGETED (Eric, 2026-08-18): the concrete implementation is Google AdSense H5 Games Ads (Ad Placement API), not Poki/CrazyGames** — `adBreak({type, beforeAd, afterAd, adBreakDone})` fits `requestAdBreak(): Promise<void>` exactly, and the seam's never-throw / always-settle contract is precisely what an ad-blocked integration requires. The interface name is retained deliberately. Original: ad/lifecycle adapter seam installed NOW (not at E7): `PortalAdapter { init, loadingProgress, matchStart, matchEnd, requestAdBreak }` with a null implementation; game code never imports a portal SDK directly; the death→requeue flow routes through requestAdBreak.
AR12: Test harnesses as infrastructure: the drone-lobby batch-sim harness is triple-duty (economy tuning, pre-launch load test, bot-vs-bot AI evaluation scored on kill distributions/match lengths/storm deaths); a simulated-latency harness (~150 ms + jitter + loss) gates feel; sim-parity property tests are mandatory for every new shared-sim feature; perception-invariant extension is per-signal definition of done.
AR13: No event bus anywhere — server systems communicate through the tick's explicit step order and per-tick event arrays; client keeps one-way data flow (net → sim → render); this absence is a decision.
AR14: Dev-only fog-lift (server-side, HC_DEV_OPTIONS-gated) and dev spectate-all camera; the whirlpool hemisphere secret lives in World state, not the map seed.
AR15: Hidden-information placement rules: whirlpool current math lives in shared sim (own-ship prediction needs it); fog-bank truesight modification integrates with perception; the hemisphere is inferable only through observation.

**From GDD — scope guardrails (bind story scope)**

AR16: Compass vetoes for the new armory: no torpedo variety (one torpedo design per fit), no damage-control parties, no sectional damage.
AR17: Backburnered (designed-for, not built): Hunter class, ~4 consumable slots, supply drops (minute-2 rhythm slot reserved as no-op; zero HUD footprint), sonar tier / active ping, medals (GDD "Silly Is Sanctioned" tone item — backburnered per Eric, 2026-07-17 readiness check). Post-beta: teams/pings, ranked, accounts, cosmetics shop, private lobbies, spectate-others, key remapping, premium colors.
AR18: Committed tuning method: batch-simulate XP tick and kill-bonus outcomes with drone lobbies before human playtests.

**From Architecture — the Account Store amendment (2026-09-09, D9–D18, Novel Patterns 6–9) and the Deck amendment (2026-09-10, D2 amended, D19–D31, Novel Patterns 10–13) — added 2026-09-11**

**Sequencing**

AR19: **E9 story 0 is the Colyseus 0.17 → 0.18 upgrade, and it comes FIRST** (Eric 2026-09-09: *"keep everything CURRENT"*; `@colyseus/database` and `@colyseus/admin` exist only on 0.18). Its own PR, `PROTOCOL_VERSION` bumped (the schema encoder changed: Schema 4 → 5 on both sides), a full headless-smoke pass BEFORE any account or deck code lands — a framework upgrade and a feature never share a PR. Pinned targets: `colyseus` 0.18.5, `@colyseus/core` 0.18.12, `@colyseus/schema` 5.0.27 (both sides), `@colyseus/tools` 0.18.3, `@colyseus/sdk` 0.18.2, `@colyseus/auth` 0.18.2, `@colyseus/database` 0.18.3, `@colyseus/admin` 0.18.5, `@colyseus/monitor` 0.18.3, `@colyseus/playground` 0.18.4, `postgres` 3.4.9, `drizzle-kit` 0.31.10; Node stays 22. Measured touchpoints: `setSimulationInterval` → `setTimestep` (one call in `ArenaRoom.ts`), `setMetadata` now REPLACES, `Client#id` is gone, schema field cap 63 (`ArenaState` has 23), `createRouter` survives, `static onAuth(token, options, context)` keeps `context.headers`; ~26 test files import Colyseus APIs. Story 0.1's ledger (PV join gate, JOINING guard, seat-reservation timing, `_enqueuedMessages`) is the checklist of what a Colyseus major must re-verify.
AR20: **Execution order: E9 story 0 → Epic 8 → Epic 9, shipped as the ratified ONE-UNIT release before the traffic push** ("go big or go home"). E8 builds on the 0.18 runtime and plays anonymously on the starter decks; E9 then adds what you keep. The shared modules the E8 mapping borrows from E9 (`deckRules.ts`, the door's `loadDeckFor`, `MatchRecord`) are BUILT in E8 with the starter-deck / null-writer path and CONSUMED by E9 — an ordering fact the story split must state, not assume.
AR21: **The damage gate (D28) and the ordnance target collector (D25) are prerequisites of E8 stories 5, 12, 13 and 15 but belong to none of them**: land them in E8's slot-rework story (which touches `fireControl` anyway) or as an **E8 story 0 — its own PR, no wire change**.

**Topology, storage, data layer (E9)**

AR22: **SUPERSEDED 2026-12-08 (Eric; epic-13 amendment 12): the app is three separate services — Portal, Meta API / Matchmaking, game servers that only host games. Nothing below that says one deployable, a single process, or an in-process store stands.** **The account store is an in-process module `server/src/account/` mounted once in `app.config.ts`, same origin as the game — zero new deployables, no CORS, no cross-origin cookie; Story 7-7 stays deferred in full.** Its `index.ts` exposes exactly two things: `accountEndpoints()` and `createAccountWriter()`. **Nothing under `game/` imports it**; `world.ts` and `match.ts` keep zero persistence imports exactly as they keep zero Colyseus imports; `account/` imports `shared/` and Colyseus and never `game/`. *(SUPERSEDED 2026-12-01 — `sprint-change-proposal-2026-11-30.md`: the account store lives in the Meta API, a separate service; game servers never touch the database and post match results to it.)*
AR23: The module is **absence-gated on `DATABASE_URL`** like GA and AdSense (NFR25); staging gets its own database and OAuth apps so accounts are QA'd on the dev host.
AR24: **Storage:** Render managed Postgres per environment declared in `render.yaml` `databases:` (region `oregon`, smallest paid tier), `DATABASE_URL` via `fromDatabase.property: connectionString`, entries landing in the same PR as their readers; never a persistent disk (NFR26).
AR25: **Data layer:** `@colyseus/database` 0.18 (Drizzle ORM + `postgres` driver); checked-in SQL migrations under `server/drizzle/` generated by `drizzle-kit` and run at boot (never `"auto"` in production); **never `applyRouterDefaults` / the auto-mount** (it spreads the ENTIRE auth endpoint map) — the module builds its router itself; unused plugin tables not wired.
AR26: **Schema** (`server/src/account/schema.ts`): `account_identities (provider, subject) → user_id`; `account_profiles (user_id, callsign, color_pref, last_class, settings jsonb)` — `color_pref` is a PREFERENCE, never the server-assigned wheel index; `decks (id, user_id, hull, name, cards jsonb [{lineId, copies}], updated_at)`; `unlocks` **per copy** (UX 2026-09-11 corrects the per-line shape); `account_progress (user_id, xp, tokens_spent)` with level and available tokens DERIVED; `matches (id, mode, started_at, ended_at, roster_size, winner_class)`; `match_participants (match_id, user_id nullable FK ON DELETE SET NULL, role, class, placement, kills, gun, drawn [{lineId, atMs}], taken [{lineId, atMs}])`; `colyseus_users.email` is NULL for every player permanently.

**Auth and the doors (E9)**

AR27: **Auth is `@colyseus/auth` 0.18, OAuth ONLY, on a CURATED endpoint subset** (userdata + OAuth start + OUR callback): Google `openid`, Discord `identify`, no email scope; `auth-login`, `auth-register`, `auth-anonymous` and forgot/reset/confirm are never mounted — a pin test asserts the mounted path set. **The popup callback is REPLACED by `oauthCallback.ts`, which `postMessage`s to `HC_SITE_ORIGIN`** (CONFIG, one per host, declared in the clear in `render.yaml`, never derived from the `Host` header) rather than `'*'`. Identity is keyed `(provider, subject)` through the module's own `onOAuthProviderCallback` upsert; **a second provider LINKS** (Eric 2026-09-09); the callback must write `anonymous: false` (the module's default is `true` — a trap); JWT payload `{ id, tokenVersion }`, `expiresIn: '30d'`, `revocationCheck` on the token version.
AR28: **Both doors verify the token — Novel Pattern 6 "verify, then load".** The Bearer token rides matchmaking; `StandardQueueRoom` (Standard) and `ArenaRoom` (Solo vs AI) `static onAuth` both call one `verifyToken(headers)` AFTER the PV gate and the staging gate — **the gate ORDER is fixed: cheapest and most disclosing-of-nothing first** — attaching `{ userId }` or `null` (anonymous, never an error). Then `onJoin` at BOTH doors calls the one shared `loadDeckFor(userId, deckId, hull)` (AR36).
AR29: **Card ids are camelCase LINE ids declared in `shared/src/sim/catalog.ts`** (`LINE_IDS`, 29 ids, one per catalog v3 line, with per-line caps); a deck row is `{ lineId, copies }`; store, `deckId` wire, editor and sim all speak `LineId`; display names live only in `client/src/ui/`; adding a line = one id + one cap; a rename = zero store migrations (FLAK GUN was SHRAPNEL GUN a week earlier).
AR30: **Deletion** (D15): `DELETE /api/account`, one transaction, token version bumped FIRST, match-participant rows set to NULL, 204; Settings gains DELETE ACCOUNT with a confirm. **Admin** (D16): `@colyseus/admin` at `/admin` + `/admin-api` in both environments, Eric only, own login, behind the staging gate on dev, bootstrap admin out of band; account tables via its `tables` option. **History** (D16): `GET /api/account/history?cursor=` returns ONLY the caller's `match_participants` rows, keyed on user id never match id.
AR31: **Prefs and settings — Novel Pattern 9, the two-state settings source**: `SettingsSource = 'local' | 'account'`, ONE store with two backends, `net/account.ts` the only module that flips it; anonymous byte-identical to today; signed in seeds-from-local on first sign-in, then account wins, edits write both, sign-out leaves local (Eric 2026-09-09 ruling verbatim in D17).

**The write path (both epics)**

AR32: **A deck enters a match ONLY through `loadDeckFor`** (placement rule 10 — never a client option, never schema, never `WelcomeMsg`): it runs `deckRules.check()` (pure, `shared/`) against caps and unlocks and returns the 40 line ids into the seat reservation; `sanitizeRoomOptions` REJECTS a client `deck` key at both doors and accepts `deckId`; anonymous → starter; signed in without `deckId` → last-used deck for that hull, else starter; invalid → refusal with a stable reason, never silent substitution; module disabled → `account.unavailable` for a token-bearer, silent anonymous for everyone else; `deckOverride` (line ids, `HC_DEV_OPTIONS=1` only, gated like `matchOverride`) is the sole exception to "a client never supplies a deck".
AR33: **`MatchRecord` → `AccountWriter` — Novel Pattern 7, a port with a queue.** At match end the room builds a server-only `MatchRecord` from `World` + `Match` (`game/matchRecord.ts`, including `pool`) and calls `accountWriter.recordMatch(record)` at ONE site (the results hook) — fire-and-forget, never awaited on the tick, logged on failure; the writer is a PORT the room is handed (not pub/sub — no other subscriber may ever exist, so the no-event-bus law is not bent), an in-process FIFO, retry once, `flush()` on shutdown; XP and tokens computed by pure `shared/sim/progression.ts` inside the same transaction as the history rows; bots, anonymous captains and mid-match-deleted captains are written with `user_id = NULL`; a `NullWriter` is injected when the module is off. **`MatchRecord` is NEVER `ResultsMsg`** (pin: no `deck*` key on `ResultsMsg`).
AR34: **Tick law extended and the three sites** (placement rule 9): nothing inside `Room.update()` / `World.step()` awaits the database; the writer is the ONLY runtime path from a room to the store; rooms touch `account/` at exactly three sites — `static onAuth` (verify), `onJoin` (load deck), the results hook (record) — and a fourth site needs an amendment.

**The card model and the fold (E8)**

AR35: **D2 boon effect model AMENDED.** Effect kinds are `stat` / `slotFill` / `doctrine` / `behavior` + NEW **`stock`**; **`slotReplace` is DELETED** (pinned; its two laws become "fitting a weapon never touches another slot's timer"); rarity is gone (`BoonRarity`, `CONFIG.deck.rareWeightBase` / `rareWeightPerDryLevel`, `DeckState.levelsSinceRare`, the `exclusive` validator rule); acquisition is gone (`acquire()`, `isAcquisitionDef`, `consumeAcquisition`, `EQUIPMENT_CATEGORY`, `UNIVERSAL_CATEGORIES`, `buildDeck`'s subdeck walk); **`HOOK_REGISTRY` ships empty and STAYS empty** — drafting and the boost are kinematics steps, not hooks, because a card-carried hook would be removable by a deck. AR4's hook purity law stands with no members.
AR36: **Card model (D19).** A line is `{ id, kind, cap, tiers[] }` with `tiers.length === cap` pinned; tier N is a bundle of D2 kinds; copy 1 of an equipment line = `[{ kind: 'slotFill', equipmentId }]`; add-ons carry `appliesTo: EquipmentId[]` generating one `doctrine` effect per listed equipment (SUPERCAVITATING excluded by not being listed); authored through `weapon()` / `ladder()` / `addon()` / `consumable()` helpers so `catalog.ts` reads like Eric's sheet, the generated bundles frozen and pinned. **Held-ahead add-ons need no mechanism**: a doctrine verb lives on `EffectiveStats`, not on a slot, so ACOUSTIC HOMING taken first is true the tick a torpedo is fitted.
AR37: **The fold is `effectiveStats(cls, cards: LineId[])`** (`OwnShip.boons` renamed `cards`; pick order; one id per copy). Order-independence is a PIN: every v3 stat effect is an `add`, or a `mult` on a path no other line adds to; `validateCatalog` refuses add + mult on one path across lines; a permutation property test asserts byte-identical stats. **Two derivations live in `clampStats`, never card-written**: the equipment reload step (`reloadMs = base × round3(1 − step × (tier − 1)) × cooldownScale` for weapon lines, `× (1 − step × tier)` for the deck gun's real tier I, `step = CONFIG.catalog.reloadStepPerTier` = 0.05, overridable per line) and the fractional-step floor (integer stats accumulate as floats and floor ONCE at the end). `EffectiveStats.equipment` becomes a TOTAL record keyed by `EquipmentId` (11 lines + `gun` + `boost`), each row carrying its `tier`; the three torpedoes are three ids over one shared stat shape; `BOON_STAT_PATHS` is GENERATED from the record; `sightRange`, the `rangeU` family and `mine.triggerRadius` stay DERIVED and off the whitelist; the seven `<equipment>.reloadMs` paths stay whitelisted-but-unwritten. **A card can never address a derived field, reload a consumable, fit a fourth weapon or exceed a cap** (refused at the door by `deckRules` and again by `drawOffer`).

**Loadout, activation, deck state (E8)**

AR38: **Loadout (D20):** one flat nine-slot array with roles `['gun','boost','weapon','weapon','weapon','consumable','consumable','consumable','consumable']` (`SLOT_GUN = 0`, `SLOT_BOOST = 1`, `WEAPON_SLOTS = [2,3,4]`, `CONSUMABLE_SLOTS = [5,6,7,8]`); one `LoadoutSlot { equipmentId, state: { n, reloadMsLeft } }` shape for all nine; `loadoutFor()` returns gun + boost fitted and seven empty, IDENTICAL for every hull (`specialsFor()` deleted); `slotAmmo` wire array length 9; a consumable stack is `{ n: copiesHeld, reloadMsLeft: 0 }` with `maxAmmo` = the line cap, `tick` a no-op, `tickReload` never called; a consumable slot at `n = 0` clears to `equipmentId: null` the same tick; a weapon slot never empties. **Fill rules** both on `applySlotEffect`: `slotFill` takes the first EMPTY weapon slot (cannot fail for a legal deck — property-tested over random legal decks); `stock` takes the slot already holding that line, else the first empty consumable slot, else REFUSES. The client replays `you.cards` through the same function to rebuild `equipmentId` per slot and reads `n` from `ammo` — no new wire field for slot contents. Keys: `Q`/`E`/`R` prime slots 2–4; `1`–`4` with the window CLOSED fire/prime slots 5–8, OPEN take cards (the digit's meaning is the window's state — a client concern); `Digit5 → HEAL_CHOICE` deleted with the sentinel; `Shift` is slot 1's `actSlot`.
AR39: **Consumable activation (D21)** rides the TWO existing input channels split by `isWeapon`: `hullRepair`, `shieldBlock`, `smokeScreen`, `chaff` → `false` (ability channel: `actSeq` + `actSlot ∈ CONSUMABLE_SLOTS`, no aim, no latency compensation); `decoyBuoy` → `true` (click channel, primed by its digit, `input.slot` carries the prime, `arcs.ts` gives it the mine's rear sector). One `activate()` on the unchanged interface decrements `n` and does its work; no new channel, no priming state, reconnect-safe by construction. **Full-row refusal is a SPEND rule**: `spendCard` runs `canStock(loadout, lineId)` BEFORE `consumeCard`; refused = silent server no-op, card stays in the offer, the client greys with the same shared predicate, no `denied` view. **Effect homes:** HULL REPAIR — `spendHeal`'s body moves into `hullRepair.activate` (instant + pooled; `tickRepairs` unchanged; afloat-only); SHIELD BLOCK — `ship.shield = { hpLeft: 100, until }` read by the damage gate; SMOKE SCREEN — D24; CHAFF — a `FakeSource` on the ship; DECOY BUOY — a `decoys` store placed by `dropDecoy`.
AR40: **Deck state, pool, draw, opening (D22).** `DeckState { cards: LineId[] }` server-private, built at the seat: authored 40 → `checkDeck` (exactly `CONFIG.deck.size`, ≤ `maxEquipmentLines` (3) lines whose copy 1 fits, every line ≤ cap, every line owned) → `+ room.pool` → 50, the pool appended ONLY to a deck that passed. **`shared/src/sim/pool.ts` `rollMatchPool(rng, catalog, CONFIG.pool)`** draws `size` (10) consumables uniformly, each ≤ its cap WITHIN THE POOL, on a room-private stream rolled ONCE at room creation (both doors, solo included). **`drawOffer(deck, rng, catalog, opts?)`** keeps its non-consuming shape, draws `CONFIG.offer.size` DIFFERENT lines, weight = copies, a line at cap never offered; `opts.guarantee` (level zero only) draws the first card uniformly among USABLE cards (a consumable, or a line whose next tier is I) and the rest from everything else — vacuous for a deck with no usable card, pinned. **Level zero**: `Match`'s countdown-entry hook calls `grantPoint` for every captain BEFORE `activate()`. **The mulligan** is `SpendMsg.choice === MULLIGAN_CHOICE` (`-2`, beside the retired `-1` in `offers.ts`), honoured iff `phase === 'countdown' ∧ !ship.mulliganed ∧ ship.offer !== null`, redrawing with the same guarantee and re-queuing `pt`; anything else a silent no-op (tests prove a second or live-phase mulligan leaves the offer byte-identical). Exhaustion is the existing degenerate path (empty draw banks silently, no `pt`), logged once as `deck.exhausted`.
AR41: **`OwnShip.deckLeft` — CORRECTION OWED TO THE ARCHITECTURE.** D22 puts `deckLeft` (= `deck.cards.length`) on `OwnShip` as the draw-pile counter's only wire number. The UX pass DELETED the counter (Eric 2026-09-10) and nothing renders it. Under the standing rule that **the wire may carry no finer resolution than the presentation actually consumes** (Story 4.9), a field with no consumer should NOT ride — **PROPOSED: drop `deckLeft` from the wire entirely** (the `deck.exhausted` log line and `/metrics` `deck.exhausted` stay); flagged to `gds-game-architecture`, Eric to confirm.

**Kinematics, occlusion, ordnance, damage (E8)**

AR42: **Wake drafting (D23):** `draftLift(ribbons, x, y, now, cfg)` in `shared/src/sim/wake.ts` = the MAX over every OTHER hull's ribbon (own and torpedo excluded) in `[0, cfg.lift]` within `cfg.halfWidthU`; `CONFIG.wake.draft.{lift, halfWidthU}` are `[DRAFT]` with no placeholder; `draftedKinematics(kin, lift, active)` in new `shared/src/sim/draft.ts` raises the forward cap by `lift × kin.maxSpeed`; the pinned fold `boosted → slowed → drafted → hookKinematics` asserted byte-identical at `world.ts stepShips` and `prediction.ts tickKin`; the server reads ribbons as they stood after LAST tick's `sampleWakes` (one tick old IS the definition, pinned); `OwnShip.draft?: number` self-private, omitted at 0; `prediction.setDraft(you.draft)` replays the latest scalar; parity pin at `draft = 0`; not a registry row, not an exception; bots get it passively.
AR43: **Smoke as a sight occluder (D24 / Novel Pattern 12).** `SmokePuff { id, ownerId, x, y, bornAt, until }` in a new `world.smoke` store; `puffRadius(puff, now)` in new `shared/src/sim/smoke.ts` = `r0 + (r1 − r0) × min(1, age / expandMs)`; NEW `CONFIG.smokeScreen.{r0: 40, r1: 60, lifeMs: 30000, layMs: 5000, puffIntervalMs, expandMs [DRAFT]}` — **the existing `CONFIG.smoke` is WOUNDED smoke and is untouched; the epics text must never conflate the two**; `smokeScreen.activate` stamps `ship.smokeUntil`; new `STEP_ORDER` row `stepSmoke` (after `sampleWakes`, before `applyStorm`). **ONE predicate `sightClear(a, b, islands, puffs, now)`** = `losClear && !puffs.some(segCircleHit(…, puffRadius))` at the SIX call sites of the five sight-tier sensors (`shipSees`, `pointSighted`, `pointDetected`, the `mz` halo, the `sm` halo, the foghorn's one-step muffle); `blipGate` and `buoyGate` untouched BY CONSTRUCTION (they never called `losClear`) — smoke is an island for every sensor but radar, one occlusion rule not two; `ownZoneCovers` gains no smoke term (a lit zone ignores smoke as it ignores islands — pinned, ledgered); a second occluder kind is one more term, never a second predicate. Wire: `SmokeView { id, x, y, t0 }` (no radius; the client runs shared `puffRadius`), a `smoke` pseudo-row visible iff the CENTRE is within `sight + puffRadius` with ISLAND-ONLY LOS or `ownerId === me` (a puff must stay visible from inside another puff), `FrameMsg.smoke?`; bots receive it via `observe()`; cost bound: live puffs ≤ stacks × `layMs / puffIntervalMs`, one `segCircleHit` per (observer, subject, puff).
AR44: **The ordnance target collector (D25 / Novel Pattern 11).** One `hitTargets(mask: TargetKind[])` in `world.ts` (`TargetKind = 'hull' | 'mine' | 'decoy' | 'ordnance'`; `Target { id, kind, poly }` replaces `shell.ts`'s `HullTarget`; memoized per tick per mask; decoys 12 u squares, mines + ordnance small polys); every ordnance row declares its mask in `CONFIG.<ordnance>.hits`: deck gun / machine gun / monitor → `hull | mine | decoy`; FLAK → `hull | mine | decoy | ordnance`; HORIZONTAL MISSILE, all three torpedoes and the captive's fish → `hull | decoy`; `stepShell`'s signature unchanged; `burstVictims` widens to the same kinds; **an ordnance step never enumerates world entities** (placement rule 13). **Outcomes by kind:** `mine` → `detonateMine` at its own position with its own blast, PERCEPTION-BLIND (Eric), chains same tick with a visited set; `decoy` → a shell damages it, a torpedo or missile DETONATES on it; `ordnance` → the struck fish/missile is removed, no boom (ledgered presentation gap); owner immunity for HULLS is absolute (NO FRIENDLY FIRE, Eric 2026-09-11) and own mines ARE hit by own shells (the one deliberate exception); **the owner's own fish PASS THROUGH the owner's own decoy and the owner's own flak never destroys the owner's own ordnance (Eric 2026-09-11 — the D25 `[DRAFT]` non-exempt readings are OVERRULED; one mask/owner check each); homing acquire set = `hitTargets(['hull','decoy'])` minus the owner's hull, `lead.ts` untouched; the monitor's plunging shell = `stepShell` with an `arcing` flag skipping terrain, shell radius vs target at the click; a missile's en-route direct hit uses `CONFIG.missile.contactDamage`. **This rewrite is also where three ledgered `hc`/`sp`/wreck-consumption defects (`deferred-work.md:249, 590, 594`) are decided, not inherited.**
AR45: **The held-fire stream (D26 / Novel Pattern 13).** `InputMsg.held: boolean` — REQUIRED, a LEVEL riding `InputStore.latest` (no intent-queue slots, not rate-capped beyond the message cap); a non-boolean drops the whole message; in `fireControl` after the click pass, if `held ∧ EQUIPMENT[primed].stream ∧ inArc(aim) ∧ n > 0`, `ship.streamAcc += dt` fires one shell per `CONFIG.machineGun.rateMs` at `now` with NO `fireT` and NO D1 back-date; release, arc exit or empty pool stops it; arc exit emits ONE `out-of-arc` denial then silence; `held` with a non-stream prime is ignored (pinned); client `mouse.ts` sets `held` = pointer down inside the primed stream's arc; `ownFire.ts` untouched; no prediction; the ammo model stays round-by-round with ONE optional switch `ammo.refill: 'round' | 'magazine'` RESERVED, not built, unless the `[DRAFT]` numbers demand it. This is the multi-round click-fire weapon Story 2.1's coalescing note said to *"revisit if one ever ships"* (`deferred-work.md:198`).
AR46: **Signals for the new lines (D27).** Wire kinds (`BallisticEvent.k`): `shell` (gun family — deck gun, machine gun, monitor, flak; sight-gated), `torp` (all three torpedoes, one kind, detect-gated, wake paints as today), NEW `missile` (sight-gated) with `missileU` (the `torpU` shape); every new ordnance kind gets its own wire kind and registry rows revealed at the sight boundary with position + velocity only; the reveal gains ONE field `w` (weapon FAMILY needed to draw it). **Gun-shell rules everywhere (Eric):** `sp` for the gun family AND missile AND monitor (never torpedoes); `hc` exactly one per shell resolution (per machine-gun shell, flak shell, missile, monitor shell); **`mz` PER SHELL for every gun-family weapon and the missile INCLUDING THE STREAM** — the broadside's `perShellFlash` opt-out becomes the rule for `stream` equipment while the multi-barrel deck gun's one-click salvo still collapses to one flash (epic-4 amendments 19/20 intact). **CHAFF** is a `FakeSource { x, y, radius, count, until, seed }` on the ship — `scatterJamFakes` generalized into `game/fakes.ts` `scatterFakes(seed, epoch, cx, cy, radius, count)`, emitted through the observer's own `blipGate` + `blipShape`, owner-exempt, epoch-rescattered per sweep; **the fakes must be WATER-FILTERED** (rejection-sampled against island geometry) — the ledgered jamming defect (`deferred-work.md:1434`) carries into chaff and must close here. **DECOY and SMOKE are frame CHANNELS** (`decoys`, `smoke`), not events; the shield is `OwnShip.shield?` and emits nothing.
AR47: **The damage gate (D28 / Novel Pattern 10).** ONE `applyDamage(victim, amount, src: DamageSource, byId)` in `world.ts` replaces the THREE hull-hp writers at `HEAD` (`applyStorm`, `hitShip`, `burnShip` — verified; + decoy contact = four callers); `DamageSource = 'shell' | 'burst' | 'torpedo' | 'missile' | 'mine' | 'burn' | 'storm' | 'contact'`; fixed order inside: shield → hp → assist ledger → sink check → `dmg`; SHIELD BLOCK absorbs there FROM EVERY SOURCE, storm and burn included (Eric); callers emit `hc`/`boom` on the HIT before calling (a fully-absorbed hit still calls); `ship.shield = { hpLeft, until }` expires at `until` or `hpLeft === 0`, a second shield REPLACES (Eric 2026-09-11); `payRepair` is the only hp-INCREASE path and never runs inside the gate; a lint restriction + grep pin assert exactly one `victim.hp -=` in `world.ts` (placement rule 12: *"a `ship.hp -=` outside it is a defect of the same class as a spatial emit outside `frames.ts`"*). Whether `tickRepairs` is gated with damage (it heals in the weapons-safe room today — `deferred-work.md:564`) is decided at this gate.
AR48: **Mines without caps, and the decoy (D29).** `CONFIG.mine.maxLive` (and its stat path), `CONFIG.mine.globalCap`, both eviction branches in `addMine` and the `maxLive` parameter are DELETED; the only bound is pools × reloads (20 hulls × (6 naval + 3 captive) per reload window); perf pin at 500 live mines; the harness reports the live-mine peak. A `decoys` store replaces the buoy store: `DecoyState { id, ownerId, x, y, hp }` dropped by `dropDecoy` into the mine's rear arc, no lifetime; `DecoyView { id, x, y, own, hp? }` with **`hp` present ONLY when `own` (Eric)**, stripped by `materialize()` for everyone else (the `sunk.seen` idiom); a decoy PAINTS on radar (Eric 2026-09-11) via the buoy's footprint path. **The radar buoy is DELETED** — equipment, `BuoyView`, `buoyGate`, the `gun`/`jamming` doctrines, `ownBuoyScopeBlips`, the `src` blip tag, `FrameMsg.buoys`, `CONFIG.radarBuoy`, `radarBuoy.ts`; `scatterJamFakes` survives as CHAFF's generator. The ledgered *"the decoy lays no wake — reopen WITH the decoy rework"* thread (`deferred-work.md:728`) and the 30 s owner-death persistence tell (`:98`) reopen HERE.
AR49: **The Shift boost (D30):** a PERMANENT slot (`boost`, slot 1) through the unchanged interface (`isWeapon: false`, `actSeq` channel, `Shift` → `actSlot: 1`); `boostUntil` remains its only writer; `bonus = CONFIG.boost.factor (0.25 [DRAFT]) × kin.maxSpeed` from POST-FOLD kinematics so the SPEED ladder is inside it (Eric: ladder-raised max — a capped Torpedo Boat boosts to 68.75 u/s); `boost.reloadMs` (20 s `[DRAFT]`) takes `cooldownScale`; the card-fitted speed-boost EQUIPMENT and `CONFIG.speedBoost` deleted; the boost stays outside `EffectiveStats`. **GDD open note 19 is CLOSED (Eric 2026-09-11):** the LIGHT TORPEDO at 45–55 u/s no longer outruns a boosted Torpedo Boat, and that is fine — there is NO FRIENDLY FIRE, so own ordnance can never damage the owner's hull; FR7's outrun law and its pin are RETIRED as requirements (the owner-grace mechanism is subsumed by absolute owner immunity), the catalog speeds stand and the boost stands.
AR50: **Bot decks and consumable tactics (D31).** `ai/decks.ts`: `BOT_DECKS: Record<BotProfileId, LineId[]>` (40 each) legality-checked by `checkDeck` in a BOOT-TIME test; a bot is seated through the same `addShip(deck)` path and receives the room's pool; `ai/consumables.ts`: `CONSUMABLE_TACTICS: Record<ConsumableId, ConsumableTactic>` TOTAL, deep-frozen, `{ want(ctx), solve?(ctx) }` (only the decoy solves a placement); `EQUIPMENT_TACTICS` stays total over the WIDENED `EquipmentId`; `spending.ts` drops `HEAL_CHOICE`, weights LINE ids including consumables, consults `canStock`, mulligan policy never; the harness gains `--deck authored | random-legal` arms (replacing `--bots N`'s implicit fixed fit) with the pool rolled per match; the `pacifist` storm control keeps its gun-only posture as a deck of zero equipment lines (legal by design); `ai/` still never imports `world.js`. The `siege` weight table is re-authored, not ported (it was never retuned for the 5/8-rung broadside — `deferred-work.md:1454`), and the ML tables' dead `buoyGun` override goes with the buoy.

**Cross-cutting (both epics)**

AR51: **Logging.** New dot.case events — `account.signin { provider, userId }`, `account.link`, `account.signout`, `account.delete`, `deck.rejected { userId, code }`, `account.write.ok { matchId, rows }`, `account.write.failed`, `account.disabled { reason }`, `match.pool { matchId, count }` (once per room, count only), `deck.exhausted { matchId, shipId }` (once per ship) — under the PII rule of NFR24.
AR52: **Configuration.** Shared `CONFIG` gains `deck` (`size: 40`, `maxEquipmentLines: 3`), `progression` (placement XP curve, `soloXpFactor`, `matchesToCatalog` — OPEN, no placeholder — and the flat per-copy `tokenPrice [DRAFT]`), `pool` (`size: 10`), `catalog` (`reloadStepPerTier: 0.05`), `wake.draft`, `smokeScreen`, `shield`, `chaff`, `decoy`, and one block per new equipment (`lightTorpedo`, `heavyTorpedo`, `supercavTorpedo` — one torpedo shape — `machineGun` (`rateMs`, `stream: true`), `flak`, `monitor` (`arcing: true`), `missile` (`contactDamage`), `captiveMines`) plus every ordnance row's `hits` mask and `boost.factor`. **`shared/src/sim/catalog.ts` IS the catalog** (29 lines, tiers, caps, `appliesTo`, the three starters, `FLEET_FIT`) and `BOON_CATALOG` in `boons.ts` is deleted; catalog content is wire contract. DELETED: `CONFIG.radarBuoy`, `CONFIG.speedBoost` (as equipment), `CONFIG.mine.maxLive`, `CONFIG.mine.globalCap`, `CONFIG.deck.rareWeightBase` / `rareWeightPerDryLevel`, `HEAL_CHOICE`. `CONFIG.damageControl` SPLITS: the paid heal's two numbers move to `hullRepair`; the FREE per-level auto-heal's fields (`levelMissingPct`, `levelRegenMs`) STAY (GDD note 14 unruled). **Every `[DRAFT]` is a CONFIG dial the harness tunes; none is invented and none is given a value the catalog did not state.**
AR53: **Events and frame channels.** Still no event bus (AR13 reaffirmed). `FrameMsg.buoys` DELETED; `FrameMsg.decoys?` and `FrameMsg.smoke?` added as registry pseudo-rows; `OwnShip` gains `draft?`, `shield?` and renames `boons` → `cards` (and `deckLeft` per AR41's proposal); `InputMsg` gains `held`; `SpendMsg` gains `MULLIGAN_CHOICE` and loses `HEAL_CHOICE`; `PerceptionView.{smoke, decoys}` replace `buoys`. Client-side: one `account` slice in `state.ts` (`{ status: 'anonymous' | 'signedIn', userId?, profile?, decks?, progress? }`) written ONLY by `net/account.ts` from HTTP responses and read by `ui/`; the deck editor is DOM chrome that never touches the sim; one-way flow stands.
AR54: **Observability.** `/metrics` gains `account: { signIns, writeOk, writeFailed, queueDepth, deckRejected }`, `deck: { picks, mulligans, stockRefused, exhausted }` and `world: { minesLivePeak, smokeLivePeak, streamShellsPerTick }`; `/liveness` gains `account: boolean` (the client's only signal to render SIGN IN); `@colyseus/admin` is the read surface for history — an ops console, not a metric.
AR55: **Debug and development tools** (all `HC_DEV_OPTIONS` / dev-gated): `HC_DEV_DB=pglite` (real schema in-process, dev/test only), a `devSignIn` endpoint minting a token for a named local user (never mounted in production), `deckOverride` and its sibling `poolOverride` (line ids) so a headless smoke asserts a deterministic pool, `matchOverride` learning a `mulligan` beat so the countdown path is smoke-testable, the batch-sim `--deck` arms. Setup: `HC_DEV_DB=pglite HC_DEV_OPTIONS=1 npm run dev` (accounts ON locally) vs plain `npm run dev` (accounts OFF, byte-identical); `npx drizzle-kit generate --config server/drizzle.config.ts` after any schema change, SQL committed; E8 adds no new env var, service or package.
AR56: **New homes.** Shared: `sim/catalog.ts` (THE catalog + helpers), `boons.ts` (engine only), `deckRules.ts`, `progression.ts`, `pool.ts`, `draft.ts`, `smoke.ts`, `wake.ts` (+ `draftLift`), `arcs.ts` (+ six arcs: light twin-sector; heavy / supercav / monitor / missile / machine-gun bow sectors; decoy = the mine's rear), `aim.ts` (+ missile burst point, monitor landing point, machine-gun range clamp), `hooks.ts` unchanged and STILL EMPTY. Server: `account/` (`index.ts`, `db.ts`, `schema.ts`, `auth.ts`, `oauthCallback.ts`, `session.ts`, `decks.ts`, `progress.ts`, `history.ts`, `writer.ts`, `deletion.ts`, `endpoints.ts`, `throttle.ts`, `devSignIn.ts`), `drizzle/`, `game/matchRecord.ts`, `game/fakes.ts`, `equipment/index.ts` (a TOTAL registry of 18 rows: gun, boost, lightTorpedo, heavyTorpedo, supercavTorpedo, navalMines, captiveMines, missile, machineGun, flak, monitor, broadside, starShells, hullRepair, shieldBlock, smokeScreen, chaff, decoyBuoy), `torpedoCore.ts` + three torpedo files, `captiveMines.ts`, `missile.ts` / `machineGun.ts` / `flak.ts` / `monitor.ts`, `equipment/consumables/{hullRepair, shieldBlock, smokeScreen, chaff, decoyBuoy}.ts`, `ai/decks.ts`, `ai/consumables.ts`; `radarBuoy.ts` DELETED; `roomOptions.ts` (+ `deckId`, rejects `deck`, `deckOverride`, `poolOverride`); both rooms (+ `verifyToken`, `loadDeckFor`; arena + `MatchRecord → writer`); `app.config.ts` (+ ONE spread of `accountEndpoints()`, the admin mount, the writer to both rooms, shutdown drain); `liveness.ts` / `metrics.ts` additions. Client: `state.ts` (+ account slice), `net/account.ts`, `settings/store.ts` (+ account source), `ui/signIn.ts`, `ui/history.ts`, `ui/settings.ts` (+ SIGN OUT / DELETE ACCOUNT), **the merged Ship & Deck screen (`ui/deckEditor.ts` + `classSelect.ts` MERGE — UX 2026-09-11 corrects the architecture's separate `deckEditor.ts`)**, `render/smokeScreen.ts` (NEW; `render/smoke.ts` stays WOUNDED smoke), `render/decoys.ts` (replaces `buoys.ts`), `hotbar.ts` (9 slots on the bottom-centre bar), `hud.ts` (− DAMAGE CONTROL rail; the HP/helm globes and XP strip per UX-DR40+), `weaponArc.ts` / `aimPreview.ts`, `ui/upgradeMenu.ts` (mulligan, greyed cards, − key 5), `net/snapshots.ts` (+ missile interpolation), `render/projectiles.ts`. No new workspace, no new deployable.
AR57: **Naming.** DB tables/columns snake_case plural with an `account_` prefix on account-owned tables; migrations `NNNN_<slug>.sql`; line ids camelCase = the equipment id; HTTP paths `/api/account/<noun>`, auth at the module's `/auth/*`; error codes dot.case `<domain>.<reason>`; env vars `HC_`-prefixed for ours, the module's own names verbatim (`JWT_SECRET`); consumable modules `equipment/consumables/<id>.ts`; ordnance masks `CONFIG.<ordnance>.hits: TargetKind[]`; frame channels plural nouns matching the registry pseudo-row; spend sentinels `SCREAMING_CHOICE` negative integers in `offers.ts`; tick rows verb-first camelCase in `STEP_ORDER`.
AR58: **Five new placement rules (9–13):** (9) persistence lives in `server/src/account/`, never reaches the sim, three room sites only; (10) a deck enters a match only through `loadDeckFor`; (11) every catalog fact lives in `shared/src/sim/catalog.ts` (display names excepted); (12) hull damage enters through `applyDamage` and nowhere else; (13) an ordnance step never enumerates world entities.

**From the deferred-work ledger — threads E8 and E9 must close, carry, or explicitly park (bind story scope; line refs are into `deferred-work.md`)**

AR59: **Threads E8 CLOSES BY DELETION** (confirm in the story, then stamp the ledger): every radar-buoy thread (`:1409` unmeasured, `:1424` relay along the owner's ray, `:1429` `BuoyView` without hp, `:1449` gun-buoy behaviours); the doctrine-rival ping-pong and rivals-only exhaustion definition (`:302`); the rarity pity inversion at deck 41 (`:1459`) and the drifted rare draw rate (`:459`); the thinned `speedBoost` / `decoyBuoy` subdecks awaiting replacement lines (`:445` — catalog v3 IS the ruling); the exclusive swap-and-refund laundering (`:262`, second half); the smoke-screen deferral (`:262`, first half — smoke returns as a consumable); the refit band's five-pixels-of-slack and overlap pins (`:571`, `:575`, `:244`); the digit-5 ratified binding (`:582`); the `weaponsSmoke.mjs` dead mine phases (`:92`); the "1 of 6 acquisition cards can ever fire" finding (CLAUDE.md cycle 93 — never ledgered, closed here by name).
AR60: **Threads E8 CARRIES** (each must land in a story's ACs or be explicitly parked): the jamming fakes not water-filtered → CHAFF (`:1434`); the owner-exemption and own-shells-intercept-own-buoy readings → DECOY BUOY (`:1419` → `:1861`); the decoy's missing wake and 30 s owner-death tell (`:728`, `:98`); the click-coalescing revisit clause tripped by the machine gun (`:198`); the offer-less terminal level re-derived for 40-card decks + mulligan + the consumable heal (`:982`); the mid-click-kill `hc`/`sp` grammar and same-tick wreck consumption at the collector rewrite (`:590`, `:594`, `:249`); the same-owner mine cascade, which uncapped mines WIDEN (`:496`); the captive fish's no-max-range tripwire if any torpedo line gains a range (`:1444`); the reload-timer proportional rescale rule surviving into tier grants (`:463`); the refit band's physical-vs-CSS scaling defect, which the replacement must not inherit (`:579`); the `isOverlayFocused` convention for any new focusable in-match DOM (`:201`); the ability-FIFO cap and transport-coalescing press swallows under nine slots (`:119`, `:116`); the ACTIVE hotbar state for timed consumables (`:206`); `tickRepairs` un-gated in the weapons-safe room, decided at the damage gate (`:564`); heal observability inside truesight (`:555`) and the heal tone + the 4-7 listening pass for every new cue (`:559`, `:792`); the `encounterSpan.ts` killing-blow bias the v3 balance pass inherits (`:1744`); the "blind-vacuum control is not valid across cycles" method rule (`:1630`); `siege` never retuned (`:1454`) and the ML profile findings (`:1541–1640`); the standing "torpedo speed 60 is FIXED" record, superseded by cycle 122 and v3 and needing a stamp (`:417`); the "i have enough systems" phase ruling, which E8's new lines and smoke satisfy only by citing Eric's 2026-09-10 rulings as the fresh authority (`:1064`).
AR61: **Threads E9 CLOSES OR CARRIES:** `hullcracker.mode` written with no reachable reader — the two-state prefs source must give it a reader or delete it (`:1193`); `LivenessPayload.queue` with no consumer + `parseLiveness` failing the whole payload closed on it — resolve together when `/liveness` gains `account` (`:1359`, `:1369`; a wire ruling); `/liveness` negative cache / client backoff (`:1198`); the cycle-105 inline-`visibility` defect class on `queueModal.ts` and `showHome()` mounting unyielded — every new home ancestor (sign-in row, Ship & Deck) follows the structural pin (`:1374`, `:1379`); the settings ANALYTICS row's EEA truth and the consent-storage fail-open (`:1389`, `:1404`) — not papered over by the settings migration; the half-resume double-fault window and the SDK token-rotation line the 0.18 upgrade may move (`:29`); the reconnect `sunk` catch-up that `MatchRecord` could serve (`:544`); `endedBy: 'lastHumanLeft'` unreachable, revisit before history persists the enum (`:921`); the privacy policy's plain-text links (`:1234`); `client/.env.*` not gitignored (`:1789`); the Story 7-7 revival brief's account-API addendum (`:1817`).
AR62: **Open Eric questions E8/E9 would ANSWER — or must explicitly PARK, never pre-empt. RESOLVED at the 2026-09-11 step-1 walk (stamp the ledger when the stories land):** heals during the collapse — allowed, closed (`:1030`, `:1684`); the results boons/last-offer blocks — closed by the LOADOUT ruling (`:964`); LIGHT TORPEDO vs the boosted hull — closed by NO FRIENDLY FIRE (`:1836`); SHIELD BLOCK replaces + no shooter tell (`:1856`); the decoy paints on radar, own ordnance passes through it, own flak spares own ordnance (`:1861`); the free auto-heal stays as built for now (`:1886`); BARREL's 12 u spacing stays as shipped for now (`:1439`); history shows drawn pool cards only (`:1871`). **STILL OPEN:** sudden death's draw-not-winner tiebreak (`:1030`); heal observability inside truesight (`:555`); the DECOY SHIP expansion class, whose premise the decoy consumable re-supplies (`:1677`); duplicate-equipment fits, now legal by the ≤ 3-lines rule (`:234`); wounded smoke stopping at sink-entry (`:938` — adjacent, exclude explicitly); can a quitter win (`:1212`); live spectate (`:1208`); the D6 steer copy (`:1364`); GPC settings-row copy (`:1779`); `healthCheckPath`, dead prod env vars, `www` DNS, a `dev.hullcracker.io` name (which OAuth redirect URIs make load-bearing), `domains` in `render.yaml`, branch protection (`:1705–1738`); `/admin` on the public host (`:1812`); the results modal reopen path (`:228`); the home scene showing combat (`:994`). **Anonymous play on production and the GDPR named controller appear nowhere in the ledger** — the former is Eric's open question (FR61), the latter's absence IS the ruling (cycle 108).
AR63: **The corrections owed upstream get a home (Eric 2026-09-11, party-mode review).** The UX pass's list — draw-pile counter deleted, results = final LOADOUT, ship ladders start at Tier I equipped, deck names allowed, copies acquired per copy, the `/decks` route gone (Ship Select + deckbuilder merged), the dev host account-only, keyboard-only out of scope, Sticky Keys accepted — plus this run's own (no friendly fire retires the outrun law; `OwnShip.deckLeft` off the wire; the pre-queue legality gate; "starter" → `DEFAULT` in copy; key rebinding in) are RECORDED here but still contradicted by `gdd.md`, `game-architecture.md` and older ledger entries. **Epic 9's final story is a design & doc reconciliation (the Story 7.6 pattern)** that writes every one of them back, stamps the resolved ledger threads named in AR59–AR62, retires the unused `shield-ring` token from DESIGN.md, and updates both tracker files — because the implementing agent reads those documents first, and a retired sentence left standing is a landmine, not laundry.

### UX Design Requirements

**Design tokens & visual identity (DESIGN.md)**

UX-DR1: Implement the ratified token set as the single styling source: surface colors (void/fog-base/panel/panel-deep/card-scrim/hairline), functional colors (phosphor, phosphor-bright, blip-fresh/faded, amber, storm + storm-readout, info, danger, denied, damage/damage-marker), combat-effect colors (splash, muzzle, torpedo, hit-bloom, wounded-smoke), drone greys, and the 20 Regatta player hues — retiring the v0.16 #111111/#232937 surfaces and consolidating the two reds into `denied` (#FF3B3B).
UX-DR2: Typography system: Geist (display/body) + Geist Mono for every label, readout, and stat — uppercase letter-spaced labels, tabular-nums digits everywhere, the documented size ramp; no mono type below 9 px post-scale.
UX-DR3: Shape register: tactical/HUD rectangles are 0-radius sharp ("Afterimage" floating 1px outlines, no filled panels, water shows through); port chrome (DOM) uses 8/12 px radii; activated abilities are marked by a chamfered top-right corner (shape signal, not color).
UX-DR4: Elevation: no drop shadows — glow encodes state (never decoration) and near-opaque dark-glass scrims are the one sanctioned text bed; Z-order world → fog → chart layer (sweep, blips, arcs, listening ring — renders above refit cards) → Pixi HUD → DOM chrome (feed/toasts 900, modals 1000, menu 1100).
UX-DR5: **[EXCLUSIVITY CLAUSE SUPERSEDED 2026-08-21 (Story 7.6) — epic-2 amendment 49, then epic-3 amendment 1.]** The storm's own rendering stands exactly as written. What is retired is the *"purple is never used for anything else"* clause: **purple exclusivity is dead; the binding requirement is ring-edge legibility** (epic-3 amendment 1: *"purple exclusivity is dead; what matters is that players can easily see the edge of the ring against everything else on the water"*). The rule is now scoped to the WATER — don't use purple on the ocean for anything but the storm — with **two ratified carve-outs, both in port/modal chrome rather than on the ocean**: the refit card's `storm-readout` rung III of the loot-tier lineage ramp (live today), and the EXCLUSIVE rarity register that first opened the exception (epic-2 amendment 49, Eric choosing it over the recommended white-hot register with the violation squarely presented) — **that tier is now extinct, deleted with exclusivity at Story 7-5**, so the ladder rung is the only live instance. Anything new that wants purple needs the same explicit call. Original: The storm renders in violet exclusively (#7B2FBE fill + #B06EE8 readout text AND on-water edge stroke — the fill alone fails the 3:1 graphics threshold); purple is never used for anything else.

**Regatta Hoist & silhouettes**

UX-DR6: Personal combatant colors: every human gets a unique hue from the 20-hue wheel, server-assigned match-consistently first-come-first-served at join (color index rides the roster); players pick a preference on home (granted if free; if taken, nearest free hue clockwise, ties seeded-random among free; colors never change mid-match; UI must never imply claiming/locking) (Eric ruling 2026-07-23, Story 1.12 — supersedes match-start fair-random draw); nameplate reveal in the waiting room (contested-hoist toast REJECTED, Eric 2026-07-23).
UX-DR7: **[SUPERSEDED IN PART 2026-08-21 (Story 7.6) on two clauses.]** **(1) The decoy-buoy truth-marker is gone**: the DECOY ROLE was deleted entirely at Story 7-5 (the RADAR BUOY replaced it — flat 330u own radar relaying returns only), so **nothing fakes a ship contact any more** and there is no decoy to render in the firer's hue. Mines and lit zones keep the truth-marker grammar unchanged. **(2) The Variant C / Variant P fork for BLIPS is retired** — Variant P (the phosphor-anonymous build flag) went at cycle 51 with the monochrome return grammar, and Variant C (per-hue blips) at cycle 105: radar returns now take **heatmap band colours by return strength**, never a personal hue, so hue no longer propagates to the scope at all. Hue propagation to own hull, nameplate, own-blip ring and kill-feed names is unchanged, as are the phosphor-functional HUD chrome and greyscale-drone laws. Original: Hull treatment: bright personal hue on the outline, same hue at ~45% value as interior fill; propagation = own hull, nameplate, own-blip ring, radar blips + kill-feed names (Variant C default; Variant P phosphor-anonymous build flag kept for playtest swap) plus ordnance truth-markers (mines, lit zones, decoy buoys) in the FIRER's hue for ALL observers via wire attribution — a deliberate intel grant (Eric ruling 2026-07-23, Story 1.12); ALL HUD chrome stays phosphor-functional; drones always greyscale.
UX-DR8: **[RESERVE NARROWED AND THE OPEN QUESTION CLOSED — Eric ruling 2026-08-21, question gate B1.]** **Reserved, never a combatant hue: amber (~25–52°) and the red family (~345–25°). That is the whole reserve.** The **storm-violet (~266–286°) and phosphor-green (≈132–172°) reservations are RETIRED** (Eric: *"ima be real, i see myself probably expanding the colors and some other shit in the future. Lets maybe just get rid of the 'law' here."*). The cycle-125 wheel ships exactly as generated — **no hue moved** — so `player-green` (149.8°), `player-spring` (164.3°) and `player-jade` (171.6°) now sit inside the old phosphor band and `player-orchid` (270.9°) inside the old storm-violet band. **Recorded honestly: the phosphor reservation existed so a captain's hull could never be mistaken for a radar return, and it is retired BY PREFERENCE, to keep the palette expandable — not because the concern was found to be wrong.** The surviving amber/red reserve is pinned against the live wheel by `client/src/__tests__/tokens.test.ts`. The text clause stands and its open question is **RESOLVED as NO TABLE — decided, not open**: `textSafe(rgb, bg)` (`client/src/util/color.ts:93`) derives the lift ALGORITHMICALLY, returning the hue unchanged when it already clears 4.5:1 against `void` and otherwise lightening toward white in uniform steps until it does. Since the cycle-125 regeneration every hue clears 4.5:1 unaided (min 5.10), so the lift is currently **inert for all twenty**; the mechanism is kept because it is what guarantees the bar.
UX-DR9: Class silhouette language: three genuinely distinct top-down silhouettes (Torpedo Boat knife ~9:1; Battleship broadest/stepped, 124 u; Mine Layer widened aft + transom notch, 88 u) + the legacy chevron reserved for PvE drones (a fourth silhouette no player wears); the silhouette IS the hitbox (accepted; decoupling is the named fallback); geometry consistent everywhere a hull appears.
UX-DR10: Blip rendering: outline-only 1px non-scaling stroke at true heading with an arrowhead heading vector; class blips never below 11 px (Battleship 14, Mine Layer 12, boats 11 floor-clamped); Mine Layer notch cut ~3× deep in the blip path only; ≤ 3 decay ghosts per contact (TTL-based); per-hue luminance floor so dark hues render a lightened variant at blip/ghost scale. **[SUPERSEDED IN PART 2026-08-21 (Story 7.6)]** — the per-hue blip clause is MOOT: radar returns take heatmap band colours by return strength (Story 4.10), never a personal hue, so there is no dark-hue blip to lighten. The stroke, heading-vector, minimum-size and ≤3-ghost clauses stand.

**HUD components (Pixi)**

UX-DR11: **[CONTRADICTED ON ITS KEY MAP 2026-08-21 (Story 7.6)]** — the shipped scheme is `SLOT_KEY_CODES` in `client/src/input/keyboard.ts:77-84`: **the gun is slot 0 and has NO key** (it is the always-selected default), **Q/E are the two class-special slots**, **R is the pickup/extra slot**, and **F is the FOGHORN** (Story 4.5, epic-4 amendment 56; `keyboard.ts:349`), not an offer slot. The state grammar below is unaffected and stands. Original: Hotbar: four 54 px slots in a vertical bottom-left stack, keys Q/E/R/F mapped top-to-bottom (Q gun, E/R specials, F offer slot), with the full documented state grammar — ready weapon / ready ability (+chamfer) / selected (amber outline + inset wash + filled key chip — dual-coded) / cooling (conic perimeter track + seconds) / activated flash (≤ 80 ms) / empty ("— awaiting refit —" dashed) / denied (80 ms red edge pulse + icon flash).
UX-DR12: Hotbar satellites: ammo badge (mono count, top-right overhang, only on systems storing > 1 round), XP rail (3px vertical phosphor fill toward next level, LV tag), banked-level chip (30 px, count, 2.4 s breathing glow decaying to static after ~10 s unspent, re-arming on new bank or Space touch; hidden at zero), "HOLD SPACE TO REFIT" cue line. **[SUPERSEDED 2026-08-21 (Story 7.6) on its Space clauses — Eric ruling D1: Tab is ratified.]** The shipped cue reads **`▲ LEVEL UP — TAB TO REFIT`** (`client/src/ui/upgradeToast.ts:22`, `render/xpRail.ts`), and the chip re-arms on a new bank or a Tab touch. Space is bound-inert (prevented so the page cannot scroll, no action). The ammo badge, XP rail and chip behaviour stand.
UX-DR13: Slot tooltip on hover: name, interaction class, description, and the full accrued-boon list (qualitative Hades-style) — the canonical build-inspection surface; slots compress accrued boons to `◆n` in quick-info.
UX-DR14: **[SUPERSEDED IN PART 2026-08-21 (Story 7.6) — Eric ruling D1.]** The "SPACE is hold-not-toggle (absolute)" clause is **RETIRED**: the ratified binding is **Tab to open/close (a toggle, not a hold)**, `1`–`4` to pick a card and `5` for the DAMAGE CONTROL heal (`HEAL_CHOICE`) — `client/src/input/keyboard.ts`. The four-card / spatial-1–4 / spend-latch / queue-pip / denied-pulse clauses are shipped and STAND, and "while held" reads as "while open". Original: Refit window: SPACE is hold-not-toggle (absolute); four 216 px cards side by side in the below-center band (never occluding listening ring or own hull; never wrapping — 1–4 keys map spatially); pick with 1–4 while held; queue pips + dashed ghost edge show waiting offers; hotbar dims to 38% and Q/E/R/F suspend while open, helm stays live; spend-in-flight latch; server rejection = denied pulse on the card, level stays banked; release or last-spend dismisses.
UX-DR15: Own-vitals cluster (bottom-right): HP rail on the cluster's right side mirroring the XP rail (phosphor ≥ 50% → amber < 50% → damage-marker < 25%; opacity-breathing pulse accelerating ~0.5 Hz → hard cap 1.1 Hz at ≤ 10%; `HULL n/n` mono header) + HDG/KTS readouts (mono 22 px) + rudder track + 9-detent telegraph ladder with shape-coded ordered-vs-actual (hollow rung marker vs solid needle — never color alone) and W/S–A/D key glyphs that fade permanently after the first few successful inputs.
UX-DR16: **[AMENDED 2026-08-21 (Story 7.6) — one register added, one word redefined.]** The shipped register is `n AFLOAT · n KILLS · T+mm:ss · <ring readout> · ☠︎ <NAME>` (`client/src/ui/chromeBar.ts`): the **KILL LEADER register** (Story 4.6) rides at the TAIL, deliberately, as the bar's only OPTIONAL segment — omitted entirely while the throne is vacant rather than printed empty — and it is the first PER-PLAYER HUE the bar has ever carried. And **`AFLOAT` counts PARTICIPANTS, not humans**: every contesting hull including AI captains and bots, the local player included (epic-6 amendment 30, superseding the epic-4 humans-only wording; the KILLS segment beside it deliberately differs, counting ALL of the local player's kills including drones). The ring readout, the 1 Hz amber final-10s pulse and the no-supply-drop clause are unchanged. Original: BR Chrome Bar (top-center): `n AFLOAT · n KILLS · T+mm:ss · RING CLOSES m:ss` in restrained mono; ring readout pulses amber at 1 Hz in the final 10 s; no supply-drop reservation.
UX-DR17: **[FIGURES CORRECTED 2026-08-21 (Story 7.6)]** — shipped capacity is **6 lines / 8000 ms TTL** (`client/src/ui/killFeed.ts:23-24`), set by the Public Register (cycle 45), not 5 lines / 6 s. The same stale figure appeared in Story 1.12's acceptance text below and is corrected in the same pass. Kill feed (top-right, DOM): mono 14 px uppercase, max 6 lines, 8 s TTL, newest on top; vessel names 600-weight in text-safe personal variants, drones grey, connective text secondary; 14-char callsign cap at entry, longer legacy names mid-ellipsize; per-line dark-glass scrim is the sanctioned fallback if feed-vs-blip confusion is confirmed.
UX-DR18: **[DORMANT 2026-08-21 (Story 7.6) — deferred with Story 4-1, Eric 2026-08-04.]** The Listening Ring was never built and this spec is not live guidance; it is retained for whenever sonar returns (Eric, 2026-08-21: *"very deferred. sonar might come back in the future, but radar is plenty deep enough"*). The shipped bearing-grade surface is the **foghorn chevron** (Story 4.5). Original: Listening ring: dashed 48-pip compass rose around own ship (~half truesight radius visually); segments light toward noise with brightness ∝ loudness/closeness — pure intensity grammar, deliberately source-ambiguous (never encodes what, only where and how loud); sight is the confirmation channel; renders on the fog-immune chart layer above refit cards.
UX-DR19: **[SUPERSEDED / STRUCK 2026-08-21 (Story 7.6) — Eric rulings 2026-08-10, epic-4 amendments 216-227.]** **The Bounty Bloom was DELETED end to end**: no radar paint, bloom, ring, bearing, range or area disclosure of the holder, ever. The throne is **IDENTITY ONLY** (`ArenaState.bountyId`), which discloses nothing a client could not already derive from the roster's per-player kill counts. The player-facing name is **KILL LEADER**; the `BOUNTY: ` label is retired. Shipped presentation is three surfaces: a persistent chrome-bar `☠︎ <NAME>` register in the leader's text-safe hue with a static faint glow, a `☠︎` mark riding the leader's name in any feed line (as killer OR victim) with the claim register `☠︎ <NAME> IS THE NEW KILL LEADER`, and a `YOU ARE THE KILL LEADER` toast plus the `bounty` audio cue when the throne lands on you. Original, retained as the record: Bounty bloom visual: an expanding ring (1 px → 3 px, ~2 s decay) in the leader's personal color around their class blip at true position — visually distinct from sweep paints; feed line "BOUNTY: <NAME>" on activation.
UX-DR20: Torpedo/mine on-water rendering: torpedo hull dash + wake astern in {torpedo}; materialization = pale boundary rings at the sighting point so listening-pips → sight reads as one continuous event; mines render in the same register at truesight. **[RUNG CORRECTED 2026-08-21 (Story 7.6) — Story 4.9.]** Mines confirm at the **3/8 DETECT rung** (`pointDetected`, `server/src/game/signals.ts:555` — 247.5u base), **not at truesight**: Eric asked for the mine/torpedo detect gate by name and it is a real combat buff. `pointDetected` is a SIBLING of `pointSighted`, never a narrowing of it — only three call sites moved (mine, the `torp` branch, `torpU`), and **shells did not** (a shell is in the air; a torpedo is a wake just under the surface). The rung is OBSERVER-SCALED. The torpedo hull dash, wake and pale-boundary-ring materialization grammar are unchanged.
UX-DR21: Combat effect grammar: miss splash {splash} expanding ring, muzzle flash {muzzle}, Hit Call bloom {hit-bloom}, sink ring {damage-marker} expanding crimson, wounded smoke {wounded-smoke} (never reads as a drone cluster); no phosphor-adjacent greens for effects (a phosphor-ish splash is a fake blip).
UX-DR22: Nameplates on ALL hulls: callsign in hud-micro register floated above every truesight combatant hull and every revealed ship at the omniscient reveal, in the hue's text-safe variant; drones tagged "DRONE" in drone grey; never on blips or radar paints; fade with truesight resolution.
UX-DR23: Toasts: top-center phosphor mono 16 px, 3 s TTL, max 3 stacked, self-events only (level banked, boon fitted) — never enemy information. (Hoist-fallback toast REJECTED, Eric 2026-07-23.)
UX-DR24: Enemy damage is diegetic only — wounded smoke, no enemy HP bars ever; own damage is HUD-private (HP rail + shake + vignette).

**Port chrome (DOM)**

UX-DR25: Home page over a live ambient CIC canvas (never blank): wordmark (`.io` in phosphor-bright), callsign field (14-char cap), Class Chip (current pick at a glance), Color Hoist (20 swatches + preference caption), amber Primary Button ("SET SAIL" with mode/class sub-line, Enter equivalent, defers to status line while connecting; failures report plainly on the status line), mode pick (Solo · Solo vs AI), How-to-Play link, server status, settings gear. **[SUPERSEDED IN PART 2026-08-21 (Story 7.6) — epic-6 amendments 31 and 50.]** The single `SET SAIL` button plus its mode pick is replaced by a **MODE ROW**, built to take DUO and TRIO as in-line siblings later: **`SOLO`** (the primary — amber outline + glow, never a filled slab; relabelled from `PLAY` by Eric, *"I want the current 'PLAY' button to say 'SOLO' and nothing else"*) over **`SOLO VS AI`** (the second door, the same shape UNLIT in phosphor, taking its non-dominance from the results modal's SPECTATE precedent). **Both mode sub-lines are DELETED** (Eric, amendment 50: *"Just get rid of that text entirely instead of fixing it… it doesn't need to be there"*), which also **retires this row's mode/class sub-line clause and overrides EXPERIENCE.md:67**. Two shipped registers this entry never listed: the **bottom-left liveness register** (`PLAYERS ONLINE` / `LIVE GAMES`, Story 6.6 — rendered only when the `/liveness` read is available, absent rather than zeroed when it is not) and the **version register** on the wordmark (`v<VERSION>`). The Color Hoist has since moved off home — see UX-DR26.
UX-DR26: **[THREE CORRECTIONS 2026-08-21 (Story 7.6).]** **(1) The middle pip row is `ARMOR`, not `TOUGHNESS`** — a COPY ruling only (epic-7 amendment 35, Eric 2026-08-21); the internal key is unchanged, and the change was forced by fit: `TOUGHNESS` measured 96.4px into an 88px cell and overflowed it, while `ARMOR` is 53.6px. **(2) Enter ≡ CONFIRM SELECTION** — the layer carries an explicit CONFIRM SELECTION action in its footer which saves the class and returns to port; arrows and 1–3 move the highlight only, and ESC still closes without change. **(3) This layer is the SOLE home of the Color Hoist** — the duplicate home picker is retired, so UX-DR25's home-mounted Color Hoist has moved here. Everything else stands. Original: Class-select layer: Class Cards (356 px: name+key, silhouette box, SPEED/TOUGHNESS/TURNING pip scales (real values on absolute anchors, Eric 2026-07-24), two special-slot rows keyed Q/E, pick button — no fantasy line, no GUN row (Eric post-merge ruling 2026-07-24); selected = personal-color border/glow) on a horizontal rail with a dashed ghost card ("MORE CLASSES IN DEVELOPMENT") clipped at the edge; keys 1–3/arrows highlight, Enter picks, ESC closes without change; first-run class select pushes no default — three cards, forced meaningful choice, Torpedo Boat pre-focused for keyboard flow (ruled 2026-07-19; closes the old "default Gunboat" proposal).
UX-DR27: Results modal: kills, placement, time afloat, accrued boons + last offer reviewable; **[SUPERSEDED IN PART 2026-08-21 (Story 7.6) — epic-2 amendments 22/23, epic-7 amendment 17.]** The "single action / no dead spectate button" clause is retired: the modal renders **TWO** actions, **SPECTATE** and **RETURN TO PORT**, and **ESC means SPECTATE** (Enter confirms RETURN TO PORT). Spectate is a real destination, not a placeholder, so the clause's actual intent — no dead button — is discharged rather than overruled; ESC from spectate reopens the score screen (epic-7 amendment 17). The **no-re-queue-from-the-modal** clause STANDS and is pinned by test (Eric: you MUST return to the home screen to requeue). Original: single action RETURN TO PORT (amber Primary Button; Enter or ESC) — no re-queue from the modal, no dead spectate button; victory banner phosphor / defeat amber; fullscreen dim behind results only.
UX-DR28: Settings overlay: gear on home AND non-pausing ESC overlay in match (opening mid-fight is the player's risk); doubles as the view-only binding reference; modals never stack.
UX-DR29: **[GLOSSARY CLAUSE STRUCK 2026-08-21 (Story 7.6) — Eric ruling, epic-7 amendment 15 (R1).]** **The shipped How-to-Play page hosts NO boon glossary and never will** — Eric: *"No need for a boon glossary"*, restated when the structure question came back as *"NO FUCKING GLOSSARY. One page."* **Struck, not deferred**, here and in FR39. It was also unbuildable as specified: any hand-copied glossary would have gone stale silently within two stories. The content that clause wanted lives in two places that cannot drift — the **refit card's hover tooltip** (Story 7-5, generated from the catalog) and the page's own **`UPGRADING`** section. Shipped sections are THE OBJECTIVE · STEERING · SHOOTING · EQUIPMENT · UPGRADING (`client/src/how-to-play/copy.ts`); the win condition survives from FR39 because it is stated nowhere else a new player can read. The static-DOM, ESC-returns-home, Solo-vs-AI-as-live-tutorial and coach-mark clauses all stand.
UX-DR30: **[SUPERSEDED 2026-08-21 (Story 7.6) on its waiting-room clause — epic-6 amendments 1/8; and on its disconnect clause — Story 0.2 / Story 6.7 (FR38).]** **The sailable weapons-safe waiting room NO LONGER EXISTS in matched play.** It is replaced by a **frozen held start line**: movement locked, weapons locked, radar off, spawn position disclosed. The sailable, genuinely-firing weapons-safe grammar survives ONLY behind the dev/sandbox door. The disconnect clause is likewise superseded: a disconnected ship keeps simulating under its last input and stays a huntable participant, and the player resumes the SAME ship by token-authenticated reconnection while it is alive or sinking (FR38) — it is not a banner-and-go-home. The countdown and failed-connection clauses stand. Original: Match-flow surfaces: waiting room shows the full live HUD with "AWAITING CAPTAINS n/2" + "WEAPONS SAFE" (weapons genuinely fire, damage suppressed — not a denied state); countdown = "MATCH STARTING" + big center count; disconnect mid-match = banner + return home; failed connection surfaces on the home status line, never a dead screen.

**Input scheme (EXPERIENCE.md — supersedes current bindings)**

UX-DR31: **[CORRECTED 2026-08-21 (Story 7.6)]** — three clauses below are stale against the shipped `client/src/input/keyboard.ts`: the gun is slot 0 with **no key** (Q/E are the class specials, R the pickup/extra slot); refit is **Tab-toggle**, not SPACE-hold, with `1`–`4` picks and `5` for the DAMAGE CONTROL heal, and Space is bound-inert (Eric ruling D1); and the **foghorn is bound to F** (epic-4 amendment 56, `keyboard.ts:349`) — the "specced but unbound (open question)" clause is CLOSED. Everything else here is shipped as written. Original: Fixed v1 bindings: Q/E/R/F slots (weapons switch-to, abilities activate immediately), SPACE-hold refit, 1–4 refit picks (a number key's meaning is evaluated against Space's state at its own keydown; for ~150–200 ms after Space release, number keys resolve as refit-or-nothing — never as a future consumable; closed-window spend behavior dies), W/S telegraph taps (±1 detent, hold does not repeat), A/D rudder hold, Z/X + mouse wheel camera zoom (provisional; fog stays server-authoritative — zoom is never an information exploit), mouse aim/click fire, ESC (closes topmost surface, else opens non-pausing settings), Enter (contextual confirm), M mute; foghorn emote specced but unbound (open question). Key remapping deferred post-beta.
UX-DR32: Input hygiene: every bound key preventDefault-ed at a single keydown chokepoint (including Space page-scroll), contextmenu suppressed on canvas; DOM overlay or focused text input suppresses keyboard from the sim while the sim never pauses (typing "wasd" in the callsign field must not steer); P prediction toggle is dev-build only.
UX-DR33: All key glyphs (slot keys, card picks, helm W/S/A/D) render in one mono key-chip family so the scheme reads as one system.

**Accessibility & settings (committed v1)**

UX-DR34: Settings with localStorage persistence: motion/shake tiers full/reduced/off (reduced also halves flash intensity; overrides every juice rule), UI scale 90/100/125% (125% gated to viewports ≥ 1600 px; scales Pixi HUD + DOM HUD elements, port chrome follows browser zoom; 90% exempts the micro type tier from shrinking below 9 px), colorblind assist (family-distinct palette regrouping the 20 hues into ~8 separated families + boosted blip outlines + raised minimum decayed-blip opacity; acceptance: families distinguishable under simulated deuteranopia at blip scale), master + effects volume, mono-audio toggle, mute (M).
UX-DR35: **[TIER-1 SET CORRECTED 2026-08-21 (Story 7.6).]** **"Pip surges" depends on the Listening Ring, which was DEFERRED (Story 4-1, epic-4 amendment 1) and never built**, so it is not a channel: `render/attention.ts` deliberately records that **nothing may list it as a Tier-1 input until it exists**. The shipped Tier 1 is **denied pulses (ALL of them — the on-water arc/marker pulse AND the per-slot hotbar pulses, the table's "denied pulses" read as the plural it is) plus the HP rail's pulse in its CRIMSON band (< 25%)**. One further clarification from the same module: a Tier-2 channel does NOT hold under another Tier 2 (the hold rule is scoped to Tier 1), while Tier 3 freezes under ANY higher tier — the asymmetry is deliberate. Original: Attention-priority arbitration: Tier 1 threat (pip surges, denied pulses, HP pulse < 25%) always animates; Tier 2 match-state (final-10s ring pulse, storm vignette) holds at lit keyframe while Tier 1 is active; Tier 3 economy (chip breathing, toasts, XP wrap) freezes at dim keyframe while any higher tier is active; only the highest-tier active amber channel pulses.
UX-DR36: **[DELIVERED, WITH TWO CORRECTIONS 2026-08-21 (Story 7.6)]** — the sound map **SHIPPED** as `client/src/audio/twinMap.ts`: `TONE_TWINS` is a `Record<AudioCueId, string>`, so the two-column audio-event ↔ visual-twin table is **exhaustive at the type level** — a new cue cannot compile without its row, which is a stronger guarantee than the requirement asked for. Two figures are stale: the set is **33 tones / 34 audio cues**, not 13 — `ToneId` (`client/src/audio/tones.ts:20-53`) is a 33-member union, and `AudioCueId` is `ToneId | 'foghorn'` (`twinMap.ts:29`), so the **type-level exhaustiveness pin covers 34 cues while the TONE set is 33**. The distinction is load-bearing, not pedantic: the foghorn is a cue with a visual twin but is not a tone — it is not synthesized through the tone system. And **the Listening Ring named here as the mono-audio backstop was DEFERRED and never built** (Eric 2026-08-04, re-affirmed 2026-08-21: *"very deferred. sonar might come back in the future, but radar is plenty deep enough"*), so the shipped bearing surface is the **foghorn chevron**, and the mono-audio backstop is each cue's own visual twin. Original: The audio system's sound-event map (open deliverable) must ship with a two-column audio-event ↔ visual-twin table; no audio event ships without its row; the 13 existing tones are the template; mono-audio users rely on the listening ring as the visual backstop.

**Game feel (carried + added)**

UX-DR37: Carried juice inventory: directional screen shake on own damage (4→16 px by hit size, exponential decay), 130 ms white hull flash on struck contacts (300 ms same-source floor), amber hit spark vs miss splash, crimson sink ring, denied 80 ms pulse, 13-tone WebAudio set — all mute-aware, all governed by the motion setting. **[FIGURE CORRECTED 2026-08-21 (Story 7.6)]** — the WebAudio tone set is now **33 tones**, not 13 (`ToneId`, `client/src/audio/tones.ts:20-53`). The audio system carries **34 cues** in total: `AudioCueId` is `ToneId | 'foghorn'` (`twinMap.ts:29`), and the foghorn is a cue with a visual twin but is not a tone — it is not synthesized through the tone system, so it sits outside the tone set this inventory counts while still being covered by UX-DR36's type-level twin pin. The mute-awareness and motion-governance laws are unchanged.
UX-DR38: Death sequence presentation: ~5 s sinking ritardando (helm accepted but decaying, guns live) → omniscient reveal (fog drops, camera zooms out, nameplates on all; only Enter/click proceeds; BR chrome + kill feed persist, hotbar/XP/chip/vitals/ring die with the hull) → results modal. **[OPEN QUESTION RESOLVED 2026-08-21 (Story 7.6) — Eric ruling 2026-08-13, epic-5 amendment 26, closing UX open question #25.]** The reveal zoom is **NOT EXEMPT** from the motion setting. **Motion scales the DURATION, never the destination**: at `motion: off` the camera SNAPS to the identical whole-map framing on the frame the animation would have started, so nothing about the reveal is lost — only the travel. Three facts decided it: nothing in the game is exempt from `motion` (an exemption here would have been the first of its kind — the two exemptions that DO exist are from the flash budget and from attention tiering, not from `motion`); the setting's own standing law is *"`off` removes motion, never information"*; and exempting it buys nothing.

**Responsive**

UX-DR39: Floor viewport 1366×768; HUD authored at 1920×1080 with corner-anchored anatomy that never rearranges (muscle memory is the contract); canvas fills the window; fog composite rebakes on resize; DOM chrome centers at 1100 px max.


**Epic 8 · Epic 9 — the v3 surfaces (DESIGN.md + EXPERIENCE.md, updated 2026-09-10/11; mocks `hud-composite-3`, `countdown-results-1`, `shipdeck-1`; ~55 Eric rulings in `.decision-log.md`) — added 2026-09-11.** Where the re-rendered mock and the written spine disagree (helm globe 104 vs 132 px; compact tile 138×84 no-scroll vs 130×96 + scroll), the SPINE wins. Every `[ASSUMPTION]` in the docs is a facilitator draft for Eric's redline, not a decision.

**In-match HUD — the bottom-centre bar (E8)**

UX-DR40: **The HUD Bar (Direction B "TRISTRAM", ratified 2026-09-11: *"YES THIS IS PERFECT!"*).** ONE bottom-centre Pixi cluster replaces the bottom-left hotbar stack AND the bottom-right own-vitals cluster; nothing renders bottom-left, nothing on the right edge; the BR chrome bar (top-centre) and kill feed (top-right) are UNCHANGED. 18 px above the viewport floor; ~790 px wide `[ASSUMPTION, follows the grown helm globe]`; gaps 16 px globe↔slots, 8 px slot↔slot. Order left→right: **HP globe · gun slot (keyless) · `Shift` slot · Q E R · framed belt 1–4 · helm globe**, with the **XP strip full-width beneath**. Afterimage register — no shared panel; only the two globes carry their own `rgba(3,6,5,.7)` bed. **The whole bar — slots, belt, XP strip, both globes — dies with the hull at the reveal** (survivor set: chrome bar + kill feed). UI scale applies to it; corner anatomy never rearranges. **Bar occlusion astern is ACCEPTED, not a defect** (~240 px of water directly astern covered only at maximum zoom-in; zoom is the remedy; no rule, no token).
UX-DR41: **Hotbar Slot anatomy and state grammar.** 54×54, 1 px outline `rgba(192,192,192,.28)`, transparent fill, sharp corners, icon in `currentColor` inline vector; **key chip centred BELOW the square** (no label column); **tier numeral 9 px/600 mono bottom-right on the absolute loot ramp, drawn ABOVE the cooldown wipe**. States: Idle silver `.28` · Ready weapon phosphor `.4` outline + 10 px glow · Ready Shift phosphor `.65` + 14 px glow `[ASSUMPTION]` · Selected `{colors.amber}` outline + `0 0 16px` glow + inset wash + filled amber key chip (wash + chip are the channel, hue secondary) · Cooling = the cooldown wipe (UX-DR44) · Held fire (UX-DR52) · Activated flash ≤ 80 ms (`.2` wash, full outline, 22 px bloom) · **Empty: 1 px dashed slate `.45` + `—` glyph, NO words** ("— awaiting refit —" is retired; the empty IS the state) — the 0:00 state of every weapon slot and of a depleted belt slot · Denied 1 px→2 px `{colors.denied}` edge pulse + red icon flash. **The activated-ability CHAMFER is RETIRED** (the 9 px cut token goes; belt framing + key chips carry the weapon/consumable distinction). Reloads tick on every slot regardless of selection.
UX-DR42: **The deck gun is SHOWN, keyless, at the head of the row** — its chip renders as a GHOST that keeps the row's alignment; its 5 s reload wears the cooldown wipe like every other slot; it stays the permanently-selected default. **The `Shift` boost is a hotbar SLOT with a `Shift` key chip** in second position, wearing the ready outline and the cooldown wipe — NOT in the helm globe. **Q/E/R are three GENERIC weapon slots, all EMPTY at 0:00** (the per-class fit is retired), filled by drawing a weapon's tier I; a weapon key primes its slot and the same key reverts to the gun; **firing auto-reverts on RELEASE, never on press**; a weapon key mid-stream switches the prime and ends the stream without a denial; a key on an EMPTY slot is denied (suppressed under the held start line, where the lock wins); a click on any slot is that slot's key; Q/E/R/`Shift` are suspended while the refit window is open.
UX-DR43: **Belt Slot (consumables, keys 1–4).** Four 44×44 squares inside ONE 1 px silver `.2` frame (padding 8/8/6, 6 px gaps) — **the frame + key chips ARE the weapon/consumable distinction**. Stocked = ready-weapon phosphor outline + ammo badge `×n` at −6 px overhang; a second copy of a stocked line increments `×n`. **No cooldown, ever.** Empty and depleted are the SAME dashed state — *"empty is empty"* (Eric), no ghost glyph. HULL REPAIR / SHIELD BLOCK / SMOKE SCREEN / CHAFF fire on their key (one physical press = one use; key repeat fires once `[ASSUMPTION]`); DECOY BUOY primes on its key and fires on click into the mine's rear arc (prime replaced by any other prime; cleared by a click outside the arc `[ASSUMPTION]`). **Ammo Badge v3:** 16 px phosphor digit on `{colors.card-scrim}`, 1 px `rgba(0,255,136,.5)` border, top-right −7 px overhang on weapon slots storing > 1; on a belt slot it is the STOCK COUNT — down on use, up when a card stocks it, never on reload; the machine-gun pool reads as the held-fire floor fill, NOT a badge. Which consumable fires vs primes is learned from the hover tooltip and How-to-Play ONLY — no glyph on the face or the slot (Eric 2026-09-11).
UX-DR44: **Cooldown Wipe on every cooling slot** (gun, Shift, Q E R): a dark conic overlay `rgba(3,6,5,.86)` uncovering CLOCKWISE from 12 o'clock as the reload elapses (transparent = elapsed) over a `rgba(3,6,5,.55)` interior with the icon at 40 %; a large centred seconds numeral 18 px/600 mono tabular with a 6 px black shadow, **in tenths under 2 s**. Direction B's dimmed-refill and the shipped 2 px conic perimeter track + quick-info readout are dropped. Dual-coded (wipe + numeral); tier numeral and ammo badge render ABOVE the wipe; `[ASSUMPTION: progress readouts take no attention tier]`.
UX-DR45: **XP Strip (replaces the XP Rail) + Banked-Level Chip re-seated.** A full-width strip 8 px under the slot row: 4 px tall, phosphor `.06` track, 1 px `rgba(0,255,136,.25)` border, `{colors.phosphor}` fill + 6 px glow, filling left→right toward the next level; `LV n` (11 px/600 mono) at its head — **`LV 0` is a rendered state (the countdown)**; the bank chip + `TAB TO REFIT` cue at its tail. The chip is 24×24 at the strip's TAIL (was 30×30 at the hotbar head): 1 px `rgba(0,255,136,.65)` outline, mono count, 2.4 s breathing glow decaying to static after ~10 s unspent, re-arming on a new bank or Tab; hidden at zero; its FIRST appearance is the countdown; the cue reads **`TAB TO REFIT`** (drops `LEVEL UP —`; the toast twin `▲ LEVEL UP — TAB TO REFIT` is untouched) and is suppressed whenever the bank cannot be acted on. **NO draw-pile counter anywhere** — not on the HUD, the chrome bar or the refit window (Eric 2026-09-10: *"You have a tendency to add info no one needs."*).
UX-DR46: **HP Globe (replaces the HP Rail) + the SHIELD BLOCK owner readout.** A 96 px globe at the LEFT end: 1 px silver `.28` ring over a `rgba(3,6,5,.7)` bed, phosphor `.28` fill rising from the floor with a 1.5 px phosphor waterline, phosphor `.35` outer ring; `HULL 212 /250` mono readout centred (18 px/600 + 10 px). `[ASSUMPTION: the rail's ramp — phosphor ≥ 50 % → amber < 50 % → damage-marker < 25 % — and its pulse (~0.5 Hz below 50 %, hard cap 1.1 Hz at ≤ 10 %, opacity-breathing never strobing) carry to the globe's fill unchanged]`; its crimson-band pulse is the Tier-1 channel the rail's was; the low-HP sting carries. **While shielded the HP register reads hull + shield, allowed PAST max — `HULL 312/250` — in a changed colour** (Eric 2026-09-11; `[ASSUMPTION: {colors.info}; amber and the red family may NOT carry it]`), reverting number and threshold colour on deplete or expire; enemies see nothing. **RULED 2026-09-11: the recoloured NUMBER ONLY — no globe ring, no hull ring** (the `shield-ring` component token is therefore unused and should be retired from DESIGN.md). Whether an absorbed hit plays its own cue + twin for the VICTIM stays `[OPEN — Eric]` (today it fires the shooter's Hit Call and the victim reads 0 damage, so no shake/thud/vignette).
UX-DR47: **Helm Globe (replaces the Telegraph Cluster).** RIGHT end, same ring/bed as the HP globe, grown past 96 px to seat its 9 px registers (`[ASSUMPTION: 132 px]` — the spine wins over the mock's 104). Inside: **HDG** 15 px/600 mono (label 9 px muted), **KTS** 9 px (suffix 9 px muted); the **9-detent telegraph as a TICK ARC over the crown** (±70° at 17.5° steps, silver `.45` ticks, STOP tick at 12 o'clock brighter) with the ORDERED rung a **hollow 7×10 phosphor outline** and ACTUAL speed a **solid amber 2 px needle + arrowhead** (ordered vs actual shape-coded, never colour alone); **rudder track along the floor** (48 px silver hairline, 2×8 amber tick). W/S chips at the crown sides, A/D at the track ends, 9 px mono muted, visible at the start line and fading permanently after the first few successful inputs.
UX-DR48: **Slot Tooltip v3** (236 px, `rgba(10,15,12,.97)`, 1 px silver `.4` border, pointer notch): a weapon slot lists its drawn line + tier, a belt slot its consumable + stock; the `BOONS ACCRUED` divider copy is `[OPEN — Eric]`; it is also the refit card's hover-only explanation panel `[ASSUMPTION: same panel]`. Hover-only stands (keyboard-only is out of scope). **Toast copy:** `card fitted` / `consumable stocked` replace "boon fitted"; self-events only.
UX-DR49: **Retirements the bar carries — delete the machinery, not just the text:** XP Rail → XP Strip; HP Rail → HP Globe; Telegraph Cluster → Helm Globe; **the DAMAGE CONTROL rail, the digit `5` chip and `HEAL_CHOICE`**; the activated-ability chamfer (DESIGN.md Shapes + Do's/Don'ts struck); Composition-2's bottom-left stack. Component tokens RETIRED: `xp-rail`, `hp-rail`, `damage-control-rail`, `telegraph-cluster`, the 9 px chamfer cut. **Audio-visual twins move with them**: `TONE_TWINS` stays exhaustive at the type level over every new cue; E8 re-points rows whose surface it retires (`heal` → HP globe + belt count; `point` → `TAB TO REFIT`; `placeBuoy` → the decoy); a shield absorb/expire cue and twin are `[OPEN — Eric]`. **Attention tiers v3:** Tier 1 = denied pulses + the HP GLOBE pulse in its crimson band; Tier 3 = bank-chip breathing, toasts, XP-STRIP wrap; wipe, held-fire drain and shield ring are progress readouts taking no tier `[ASSUMPTION]`.

**Refit card, refit window, countdown offer (E8)**

UX-DR50: **Refit Card face — FIXED 216×226, FIVE stat rows, NO prose (ratified 2026-09-11: *"Yes, that's the card"*).** 1 px outline, `{colors.panel}` bed, 20 px gaps, no backdrop dim. Anatomy top-down: key chip 22×22 overhanging top-left · **ICON** 40 px outlined box, phosphor · **NAME** 15 px/600 sans uppercase · **TIER** five 14×7 rungs lit to current with the next rung glowing + `II → III` numerals 12 px/600 mono on the absolute loot ramp, **the slot BLANK on consumables and add-ons** · **KIND word** 10 px mono `.2em` (WEAPON · UPGRADE · ADD-ON · CONSUMABLE) · **FIVE fixed 17 px rows `STAT current → next`** (label 9 px mono, value 11 px mono tabular, next value phosphor; one row per affected stat; NAVAL MINES' blast and trigger radii on SEPARATE rows; unused rows blank) · a **fixed 14 px reason-word foot** (blank except e.g. `SLOTS FULL`). **NO activation wording ("KEY FIRES / KEY PRIMES · CLICK FIRES") and NO explanatory clause of any kind on the face** (Eric: *"its WAY TOO MUCH INFO"*) — explanation is HOVER-ONLY. Armed: amber outline + glow, chip/name/icon flip amber. Cards never wrap in the refit row (1–4 map spatially). New glyphs (ARMOR shield plate, ACOUSTIC HOMING torpedo + arcs) stand until an icon pass. **This RE-AIMS epic-4 amendment 47's container-fit law at the card face — which it now satisfies by construction — while the tooltip's escape from it is the point.**
UX-DR51: **Loot-tier colour ramp and the Tier-I base.** I `{phosphor}` · II `{info}` · III `{storm-readout}` · IV `{denied}` · V `{amber}` — ABSOLUTE, never normalised; no token minted; a sixth rung is forbidden. It rides the TIER numeral on the refit card, the deck-card tile, the results LOADOUT block and the hotbar slot's corner numeral. **ARMOR / SPEED / TURNING / DECK GUN start at Tier I EQUIPPED** (first card reads `I → II`; four copies → II–V); RADAR SWEEP and RELOAD have no base tier — cards I–V; every ladder tops at V (Eric 2026-09-11). Numerals as text on `panel` clear 4.5:1 at every rung (III ≈ 5.7, IV ≈ 5.5 — darken neither). The UX-DR5 purple carve-out widens accordingly (still chrome only): rung III now also rides the deck-card, LOADOUT and slot numerals.
UX-DR52: **Refit Card GREYED state, and held fire.** Greyed (the server would refuse the pick): face at opacity `.55`; the reason word in the foot boxed, `{colors.silver}`, full alpha (≥ 4.5:1 `[ASSUMPTION]`); a dashed hollow key chip at full alpha — dual-coded, the word is the non-colour channel; **its digit or click SENDS NOTHING** — no spend, no latch, no denied pulse; the card stays in the offer; greyed BEFORE the press; distinct from the spend-latch dim. **Held fire (MACHINE GUN click-and-HOLD) on the slot:** amber outline + amber fill `rgba(255,184,0,.16)` with a 1 px amber top edge **draining along the slot floor** as the pool empties (drawn only while a stream kind is primed and draining — never from pointer level alone); the stream ends on pointer-up (listened on the window, not the canvas), arc exit (ONE out-of-arc denial then silence), an empty pool, Tab opening, or the window losing focus (which also clears held keys); never resumes on close without a fresh press; the prime reverts to the gun on release.
UX-DR53: **Refit window behaviour v3.** Tab toggles; `1`–`4` pick; `5` unbound. **Placement is BAR-RELATIVE:** row bottom = hud-bar top − 8 px → row top **388 px** at 1366×768 with a 96 px globe (a taller helm globe lifts it equally), **344 px during the countdown** (a 44 px lift seats REDRAW); 216×226 cards, 20 px gaps; **the own-hull keep-out is WAIVED live and countdown — cards may cover a hull** (Eric). **Only the SLOT GROUPS (gun · Shift · Q E R · belt) dim to 38 %; globes, helm and XP strip stay at full.** Combat lockout while open: mouse fire suppressed, a held stream ends, Q/E/R/F suspended, `1`–`4` become card keys so the belt cannot fire; helm stays live. A pick LATCHES; the next offer renders in place; rejection = denied pulse, level stays banked, window stays open. Queue pips (8 px squares filled/hollow) + a dashed ghost edge show waiting offers. **On ANY close (Tab, ESC, last spend) the digits are INERT for a short grace (implementer dial)** so a mashed pick cannot spend a belt slot. Banked offers never expire; never-reroll has ONE exception — the countdown REDRAW. **Digits carry TWO meanings by window state, read at keydown:** OPEN = pick that card (a greyed digit sends nothing); CLOSED = fire that belt slot or prime the decoy; `preventDefault` stands in both.
UX-DR54: **Countdown level-zero offer + REDRAW (the mulligan; ratified as rendered 2026-09-11).** Level ZERO is granted at countdown start and the refit window **AUTO-OPENS on its offer** (an edge on the grant, never re-opened per frame; the weighted first draw guarantees ≥ 1 usable card). **ONE `REDRAW` button** (ratified copy) centred under the lifted row: the Primary Button register (amber outline + glow), 30 px tall, 0 18 px padding, mono 12 px/600 `.18em`, `0 0 18px rgba(255,184,0,.28)` glow, **one hollow 8 px pip beside the word (hollow = unspent)** — one-time. Countdown only — gone when the water goes live; Tab still closes/reopens, taking REDRAW with it; bots never redraw. The countdown tag stays `ALL STATIONS LOCKED`; `LV 0`, an empty strip, bank chip 1, Q E R + belt dashed; the bar reads Gun · Shift · seven dashed squares. **Boarding / held start line v3:** `CAPTAINS BOARDING — n ABOARD` + `ALL STATIONS LOCKED`; the locked weapons are the deck gun, Shift and seven EMPTY slots — nothing from the deck is aboard yet.

**Results, on-water, feel (E8)**

UX-DR55: **Results modal LOADOUT block (replaces BOONS ACCRUED / LAST OFFER; ratified 2026-09-11).** Section head `LOADOUT` (ratified copy); the hud-bar's own slot row **as it ended, at scale .72** (54→39 px squares, belt 44→32) with tier numerals on the absolute ramp in the slot corners and stock counts on badges — no names, the glyph is the name; a depleted consumable (`×0`) reads as plain EMPTY; beneath, one line of the five ship ladders `ARMOR III · SPEED IV · TURNING II · RADAR SWEEP II · RELOAD III` (10 px mono, numerals in ramp colours). Brought / drawn / taken lives ONLY in match history (E9). Modal ≈ 735 px tall at 1366×768 — accepted. Everything else on the modal (SUNK banner, `9TH OF 14`, identity line, three tiles, MATCH LOG, SHIPS YOU SANK, SPECTATE + RETURN TO PORT, no re-queue) stands.
UX-DR56: **Hue and shape rules for the new consumables (Eric 2026-09-11).** **DECOY BUOY in the OWNER's hue** for all observers (the Regatta propagation row extends to it; the deleted radar buoy leaves the row — this REVERSES UX-DR7's "the decoy-buoy truth-marker is gone" clause); 50 hp, undying until destroyed; owner-only hp readout `[OPEN — not mocked]`; **radar PAINTS it (Eric 2026-09-11)** through the buoy's footprint path; `[ASSUMPTION: a hit on a decoy fires no Hit Call — unruled]`. **SMOKE SCREEN** puffs are grey (`{colors.wounded-smoke}` family) and differ from wounded smoke by **SHAPE** — a trail of discrete expanding puffs laid astern (5 s; each r40 → 60 u for 30 s), never a plume off a hull, never by colour; occludes SIGHT only; own puffs always visible to the owner. **CHAFF** is neutral — no on-water effect; its 10 fakes are ordinary phosphor blips the owner never sees; **no "chaff active" HUD readout** — the owner-side twin is only the `×n` decrement. CAPTIVE MINES in the owner's hue like mines. All three torpedo lines share `{colors.torpedo}`; the per-line tell, missile trail, flak air-burst, machine-gun tracer and monitor arcing shell are `[OPEN — icon/effects pass]`.
UX-DR57: **Feel obligations and cold states.** A weapon's tier I landing in an EMPTY slot is the biggest "build must be felt" moment of v3: the square fills, its arc exists, the key means something. Wake drafting is FELT with NO HUD readout. New arcs to draw: LIGHT TORPEDO twin sector; HEAVY / SUPERCAVITATING / MONITOR / MISSILE / MACHINE GUN bow sectors; the decoy takes the mine's rear sector; an empty slot has no arc. An empty weapon or belt slot is a dashed square — the empty IS the state; no placeholder text.

**Cross-cutting legibility (E8/E9)**

UX-DR58: **The 9 px floor holds on every v3 register — RAISED INTO, never excepted** (Eric: *"RAISE THEM"*): HDG/KTS labels in the helm globe, the W/S/A/D chips, the slot tier numerals and the tile pip labels all go to 9 px; the helm globe grows a few px; the 90 % UI-scale exemption for micro type stands.
UX-DR59: **One mono key-chip family across every v3 home**: the ghost gun chip, `Shift`, Q/E/R, the belt's 1–4 (and the same 1–4 on refit cards while Tab is open — one family, two homes), W/S at the helm crown, A/D at the track ends; the `5` chip is retired; F is the foghorn and not a slot. **No explanatory wording on a card face or a HUD element — a stat row or a glyph, never a sentence** (Eric 2026-09-11); new-feature explanation goes to How-to-Play only. The never-wrap law is scoped to the in-match row (the Ship & Deck grid wraps 5-wide and scrolls).

**The merged SHIP & DECK screen (E9)**

UX-DR60: **SHIP & DECK — one DOM layer, one surface (ratified 2026-09-11: *"Yes, build from this"*).** Replaces BOTH the shipped class-select layer (scroll rail, ghost card, class frame retired) AND the interim standalone `/decks` page — no route, no `/decks`, no `DECKS` link. A DOM layer over the dimmed home at the class layer's **1318 px** (not the 1100 chrome width); panes left→right: **class tiles 236 · collection grid 718 · deck column 280**; **CONFIRM SELECTION pinned bottom-right (50 px amber Primary Button)**; header `SELECT CLASS · WHAT WILL YOU SAIL?` with the account chip hard right (30 px). Opened ONLY by the deploy buttons / the Class Chip (`SELECT CLASS` / `CHANGE`). Keys carry over: 1–3 / arrows highlight a tile, **Enter = CONFIRM SELECTION** unless a text field has focus, ESC returns home (closing an open dropdown first). The grid is the only thing that scrolls (accepted at the floor). CONFIRM SELECTION returns to home with the Class Chip updated — its sub-line becomes **class · deck name** `[ASSUMPTION]`; a deck is never a forced choice; first-run `SELECT CLASS` with Torpedo Boat pre-focused stands. The ghost "MORE CLASSES IN DEVELOPMENT" card is DROPPED (Eric 2026-09-11) — three tiles, nothing else; a new class appears as a fourth tile when it exists. The layer, the dropdown and the account chip claim no z rung `[OPEN — the z register is not re-cut]`; feed/toasts 900 · modals 1000 · menu 1100 unchanged.
UX-DR61: **Class Tile (LEFT pane).** 236×158, `{colors.panel-deep}`, 10 px radius, three stacked at 8 px: silhouette (44×126 box, identity-board geometry) · class name 16 px/700 · three pip rows SPEED / ARMOR / TURNING (real values on absolute anchors — TB 4/2/4 · BS 2/4/2 · ML 3/3/3; labels **9 px** mono phosphor in a `[ASSUMPTION: 64 px]` column; 13×5 pips) · a 14 px hue swatch top-right. **No Q/E rows, no deck row, no pick button, no fantasy line, no GUN row.** Selected: personal-hue outline + `0 0 22px` glow, silhouette/name/pips in the hue; unselected: hairline + silver linework; hover `[ASSUMPTION]`. **The Color Hoist sits at the FOOT of the tile column** (`COLOR PREFERENCE:` label, wheel order, never implies locking; `[ASSUMPTION: the mock's 14 px swatches vs the 20 px token]`) — UX-DR26's "sole home" moves here.
UX-DR62: **Collection grid + the compact Deck Card tile (MIDDLE pane; ratified: *"compact grid tile"*).** All 29 lines at once, **5 wide**, 718 px, 17×10 px gaps, scrolling under a 70 px `panel` fade (spine: 638 px tall + scroll). Tile face: glyph (phosphor) · name (9 px) · the copies rail — **nothing else**; sharp corners; `[ASSUMPTION: 130×96 incl. the 28 px rail]`. **Hover/focus: the full five-row 216×226 refit card rises over the tile at 1:1** (`[ASSUMPTION: the slot-tooltip panel register]`), its tier slot reading copies owned (`×5`). **The 0.6-scale refit card in the grid is RETIRED** (every register fell under 9 px). **Locked (zero owned):** glyph + name `{colors.text-muted}` (≥ 4.5:1 on panel), a lock glyph on the rail at FULL alpha (the non-colour channel); unlocked IN PLACE by pressing rung 1 — the rail, not the face, is the control (Hearthstone / MTG Arena shape; no armory page).
UX-DR63: **Copies Rail — the per-copy grammar (RATIFIED 2026-09-11).** 216×28 under a refit-card face (no top border, `{panel-deep}` bed); 130 wide on the tile at 1:1 rungs (3 px gaps, 14 px steppers), each rung in a ≥ 16×12 px hit target `[ASSUMPTION]`; the rail never scales with a face. **One 16×8 rung per copy up to the line's cap** (4 px gaps). States: **HOLLOW** (silver `.42` hairline) = unowned · **SILVER-FILLED** (`.42`) = owned · **PHOSPHOR-LIT** = in deck (fill + hue, never colour alone). **Acquire = PRESS, THEN CONFIRM on the SAME rung:** the first press turns it AMBER (amber edge, `rgba(255,184,0,.22)` fill, 8 px glow; the rail edge amber + 14 px glow) and lights `⬢ n` (14 px/600 mono amber; the price flat `[DRAFT]`, Eric's dial); the second press buys that copy. **Unlocking a line IS buying copy 1** — the 14 px lock glyph marks a ZERO-OWNED line, `⬢ n` appears on the PRESSED hollow rung, bought by the confirming press; no separate lock affordance. One currency; copy packs, tiered pricing and buy-or-earn are DECLINED. A pending rung cancels on ESC or any click elsewhere; an unaffordable rung is inert with its price dimmed. `−`/`+` (20 px outlined steppers; 14 px on the tile; `.28` at a bound) are the IN-DECK steppers: `−` dim at in-deck 0; `+` dim at in-deck = owned, or for an equipment line outside the deck at 3/3.
UX-DR64: **Deck Column (RIGHT pane) + Deck Dropdown (NAMED decks).** 280 px, `{colors.panel}` bed `[ASSUMPTION]`, hairline, `{rounded.lg}`. **Head: the deck dropdown + `✎` rename + `×` delete** (16 px mono muted). Rows 30 px: glyph 16 px phosphor · name 13 px/600 · `×n` tabular. **Legality line `39 / 40 · 3 / 3 EQUIPMENT`** (16 px mono; a failing count in `{colors.denied}`). **SAVE** in the Primary Button register at 44 px, unlit (`.4` alpha, no glow) while illegal, lit on a legal edit; a successful save has no confirmation beyond the line settling (copy unruled). Legality = exactly 40 · ≤ 3 equipment lines · caps · owned copies, evaluated client-side by the ONE shared function the server runs at the door. **The dropdown** has ONE home — the column head: deck name 15 px mono `.12em` + phosphor caret, 30 px, hairline, 6 px radius, `panel-deep` bed; menu on `{colors.panel}`, hairline, `{rounded.md}`, 30 px rows, the selected deck in the personal hue with `✓`. Every account starts with the hull's starter as deck 1, default name **`DEFAULT`** (Eric 2026-09-11; was `STARTER`), renameable and deletable; defaults to the account's **last-used deck for that hull**; `+ NEW DECK` `[OPEN — not mocked; copy DRAFT]`; ESC closes an open menu before it closes the screen. **Names are the player's own labels — visible only to their author (class card, deckbuilder, history); the feed stays name-free.** (Eric: *"I want the player to be able to name their deck slots. Selecting it from a dropdown makes the most sense."*)
UX-DR65: **The Ship & Deck edge-case set (Eric 2026-09-11):** (a) `×` delete asks to confirm and **cannot delete a hull's last deck**; (b) **CONFIRM SELECTION with unsaved edits saves if legal, otherwise blocks on the legality line**; (c) a pending amber rung cancels on ESC or any click elsewhere; (d) an unaffordable rung is inert with its price dimmed; (e) **deck names are 1–16 characters under the callsign's own filter**, and a focused rename field suppresses the layer's keys as any text input does. Edits after queuing apply to the next match; the client sends a deck id, never contents.
UX-DR66: **ANONYMOUS Ship & Deck (RATIFIED: *"Yes, exactly that"*) — the same layout, differing by CAPABILITY, never by layout** (Eric: *"I do NOT like that the anonymous starter deck user gets some minimal fucking bullshit in it."*). ABSENT exactly: the deck dropdown, `✎` rename / `×` delete, SAVE, the `−`/`+` steppers, the lock + `⬢` price, the account chip. The column head reads `DEFAULT DECK` static (18 px mono, no caret; was `STARTER DECK` — Eric 2026-09-11), the starter's rows, `40 / 40 · 3 / 3 EQUIPMENT`; the whole grid is visible with the starter's copies filled and lit and everything else hollow; rails inert. Absence, not disabled.

**Account, home, sign-in, settings, history (E9)**

UX-DR67: **Account Chip and the signed-in home.** The chip reads `LV n · n ⬢` (account level · unlock tokens): 14 px mono `.18em` phosphor, the token glyph in sans `{text-primary}`; 34 px tall (30 px in the Ship & Deck header); hairline border, 6 px radius, `panel-deep` bed; **top-right by the settings gear, signed in ONLY**, and hard right in the Ship & Deck header; updates on sign-in, sign-out and every token spent; absent anonymous; `[ASSUMPTION: opens match history]`. **Signed-in home = today's home + the account chip. Nothing else** (Eric: *"DROP `DECKS` FROM THE UNDERPLAY LINKS"*): decks are reached only through the deploy buttons / the chip; the callsign field is unchanged (shows the stored callsign; local seeds the account on first sign-in, the account wins after); the mode buttons still carry no sub-line; Enter still runs SOLO. **The anonymous/signed-in fork itself — whether production allows anonymous play — is `[OPEN — Eric]`; both home states are specified so the fork is capability, not layout.**
UX-DR68: **Sign-In Row (anonymous home only).** `GOOGLE · DISCORD` buttons in the Primary Button register at 30 px `[ASSUMPTION: seated in the underplay block above PRIVACY]`; **renders ONLY while `/liveness` reports `account: true` — ABSENT otherwise, never disabled**; an OAuth popup (`openid` / `identify`, no email scope); a 30-day localStorage token surviving the return-to-port page load; a popup closed/blocked or a provider error leaves the home anonymous and reports on the home status line in the `denied` register `[ASSUMPTION: copy unruled under THE COPY LAW]`; signed in the row is absent and the chip stands. The provider fork is `[OPEN — Eric]`.
UX-DR69: **Settings overlay v3.** Signed in it gains **SIGN OUT** and **DELETE ACCOUNT (with a confirm)**; the binding reference lists the v3 scheme (Q/E/R generic, `Shift`, 1–4 belt, no `5`); **persistence is TWO-STATE — localStorage anonymous (byte-identical to today) · account-backed signed in** (local seeds the account on first sign-in, the account wins after, edits write both, sign-out leaves local as it was); one store, two backends; modals never stack is untouched. Key remapping stays deferred and needs a fresh reason now that "no accounts" is stale `[OPEN — Eric]`.
UX-DR70: **Match History page** (DOM standard page chrome on the modal bed; `[ASSUMPTION: reached from the account chip; no route/entry ruled]`): **own rows only** — brought / drawn / taken with `T+mm:ss` stamps, placement, kills — cursor-paged; enemy decks never; the hidden match pool appears only as the pool cards you drew (Eric 2026-09-11). Row grammar = the kill-feed line: mono 14 px uppercase, class and callsign in text-safe hues, numbers phosphor, columns `date · class · placement · kills · T+ afloat` `[ASSUMPTION]`; loading draws nothing; empty and failed fetch both render as absence `[ASSUMPTION]`.
UX-DR71: **The pre-queue legality gate, and the door backstop (Eric 2026-09-11, superseding the same day's "queue pop-up" ruling — Solo vs AI has no queue pop-up).** **You cannot queue into ANY mode with an illegal deck selected.** On the home screen the selected deck is checked by the ONE shared legality function; while it fails, BOTH mode buttons are refused (unlit, a `denied` pulse on press, never a dead screen) and the reason shows as **ONE word** in `{typography.label}` + `{colors.denied}` beside the deck on the Class Chip `[ASSUMPTION: chip sub-line]`; opening Ship & Deck shows the same word on the legality line. Anonymous players can never hit this (the default deck is always legal). **The door backstop** — the server refusing a deck that passed at home (a copy revoked, a cap changed): the one-word reason on the **home status line** (the channel connection failures already use, mode-agnostic) with ONE action **`SAIL DEFAULT DECK`** in the Primary Button register; no other copy (THE COPY LAW).
UX-DR72: **Privacy and How-to-Play copy obligations.** One added privacy paragraph on signed-in accounts (FR70's contents; Google and Discord named; deck names as stored user-entered text; third-person Hullcracker.io; copy at E9 dev time). How-to-Play's EQUIPMENT and UPGRADING sections re-cut for decks, the nine slots, consumables, `Shift` and the countdown REDRAW, keys as keycaps in the refit-card chip; new-feature explanation goes HERE, never in-game; still NO glossary.
UX-DR73: **Dev/staging host is ACCOUNT-ONLY — a FIRM access-control ruling whose presentation is not designed** (Eric: *"the dev/testing server should be 100% account only so I can control access."*); it composes with the `HC_STAGING_KEY` gate and the module's "inert without `DATABASE_URL`" posture; flagged to architecture and this epics run. **Keyboard-only access is OUT OF SCOPE** (a scope statement, not a floor change — NFR29): the mouse is mandatory to target and fire; no v3 surface specifies a keyboard-only path; hover-only tooltips stand; every reviewer finding premised on a keyboard-only player is WAIVED.
UX-DR74: **Unlock-economy presentation rules.** Unlock tokens gate COPIES for variety, never power (a starter is viable at the top); earned by play, never bought with money; one `⬢` price per copy `[DRAFT]`; **starter deck quantities: already re-cut by Eric, delivered at the deck-rules story**; token count and account level surface inside the deckbuilder at minimum (the chip).
UX-DR75: **Journey C ("Okafor", signed-in Battleship regular) — every beat a facilitator draft for Eric's redline, each implying UI work:** SIGN IN row → Google popup → home returns with the chip and nothing else changed; `CHANGE` opens Ship & Deck on the last hull; the rung-1 unlock sequence (hollow → amber `⬢ 1` → silver); create a second deck and name it; steppers swap lines; `39 / 40` in denied red until legal; SAVE lights; dropdown pick → CONFIRM SELECTION → the chip reads class + deck name; countdown REDRAW unpressed; SHIELD BLOCK press → `HULL 312/250` in the shielded colour → falls back to phosphor; results LOADOUT with `SHIELD BLOCK ×0` reading empty; history rows with a pool card listed; the account level ticks. Failure paths: door refusal → `SAIL DEFAULT DECK`; popup blocked → anonymous home, status line, SOLO still runs on the starter.
UX-DR76: **Design tokens added/retired in v3 (DESIGN.md `components:`).** ADDED (designed, not built): `hud-bar`, `hp-globe`, `helm-globe`, `belt-slot`, `cooldown-wipe`, `xp-strip`, `redraw-button`, `loadout-block`, `shield-ring`, `deck-card`, `copies-rail`, `deck-column`, `deck-dropdown`, `account-chip`, `lock-price`, `sign-in-row`, `match-history-row`, `door-refusal` (18). EXTENDED: `hotbar-slot` (keys / empty / heldFire / tier), `ammo-badge` (belt count), `bank-chip` (24 px tail, countdown), `refit-card` (226 fixed, rows, foot, greyed, placement), `slot-tooltip`, `class-card` (tile), `class-chip` (sub-line), `color-hoist`, `button-primary`, `modal`, `toast`. RETIRED: `xp-rail`, `hp-rail`, `damage-control-rail`, `telegraph-cluster`, the 9 px chamfer cut. **No colour token minted** — the loot ramp reuses phosphor / info / storm-readout / denied / amber; the shield colour is `[ASSUMPTION: info]`.
UX-DR77: **Working words — RATIFIED 2026-09-11 (Eric):** `SAVE`, `SIGN IN`, `SIGN OUT`, `DELETE ACCOUNT`, `SLOTS FULL`, `+ NEW DECK`, `REDRAW`, `LOADOUT`, `CONFIRM SELECTION`. **One change:** the player-facing word for the built-in deck is **`DEFAULT`**, not `STARTER` — deck 1 is named `DEFAULT`, the anonymous column head reads `DEFAULT DECK`, the refusal button reads `SAIL DEFAULT DECK`; "starter deck" survives only as the internal/design term. Still DRAFT: the sign-in failure line.
UX-DR78: **Key-rebinding editor (NEW, Eric 2026-09-11 — not yet designed).** The Settings overlay's view-only binding reference (UX-DR28) becomes EDITABLE: one row per bindable action in the existing key-chip family, click a chip and press a key to rebind, conflicts refused with a `denied` pulse on the clashing row, a RESET TO DEFAULTS action, live everywhere the chips render (hotbar, refit cards, helm globe, How-to-Play keycaps). Two-state persistence per UX-DR69. Copy and layout are a facilitator sketch for Eric's redline — a `gds-ux` mini-pass or an in-story design gate is owed before it is built.


### v3 Supersession Register (Epics 8–9, 2026-09-11)

The text of FR1–FR38, NFR1–NFR19, AR1–AR18 and UX-DR1–UX-DR39 above is left byte-identical (Eric ruling 2026-09-10: extend in place). Where Epics 8–9 change what an existing entry says, the change is recorded HERE rather than by an in-place stamp, so the pre-v3 inventory reads as the record of what Epics 0–7 built. Each row: the existing id → what v3 does to it → the governing new id.

**Functional**
- FR1 "carrying a fitted loadout" → a hull carries a DECK; the fantasy is what its starter deck delivers → FR41, FR56.
- FR2 slot grammar (gun + 2 specials + 1 economy slot) → SUPERSEDED: slotless deck gun + Shift + three GENERIC weapon slots empty at 0:00 + four consumable slots → FR45.
- FR3 standard gun identical → STANDS, and the gun gains three ladder lines (DECK GUN / TURRET / BARREL) → FR52.
- FR4 class loadouts → SUPERSEDED by the three starter decks; speed boost universal on `Shift`; the broadside leaves the Battleship starter; the radar buoy is DELETED; the smoke screen returns as a consumable → FR49, FR53, FR55, FR56, FR57.
- FR5 Equipment interface → STANDS; consumables have NO reload and ride the same interface → FR46.
- FR6 arcs → re-cut register (three 360°, five bow, two twin, one rear shared by mines + decoy) → FR58.
- FR7 torpedoes outrun every hull / never self-hit → the outrun law is RETIRED as a requirement (Eric 2026-09-11: NO FRIENDLY FIRE — own ordnance never damages own hull, so speed is irrelevant to safety); three torpedo LINES; the hydrophone clause stays deferred → FR53, AR49.
- FR8 mines capped per player and globally → SUPERSEDED: no per-player cap, NO room ceiling; shooting any spotted mine detonates it → FR57.
- FR9 shells fly to the click or first obstacle → EXCEPTIONS: the monitor shell ARCS over islands; the missile flies flat and islands block it; the machine gun streams; the precision bonus is DROPPED (never built, never ruled — cycle 126) → FR53, FR58.
- FR10 deception entity → the law has LIVE CASES again: CHAFF fakes returns; the DECOY BUOY draws homing and blocks ordnance → FR55, FR57.
- FR11 movement → + the universal Shift boost, wake drafting, the TURNING ladder → FR49, FR50, FR51.
- FR12 keyboard scope → + `Shift`, `1`–`4` consumables with the window closed, `5` gone, click-and-hold for the machine gun → FR45, FR58.
- FR14 only ships paint on radar → CHAFF fakes paint; the decoy is a physical entity (radar paint unruled) → FR55, AR48.
- FR16 signal set → per-shell `mz`/`hc`/`sp` for every gun-family weapon incl. the stream; new `missile` kind; the reveal's `w` field → AR46.
- FR18 XP → in-match economy STANDS; a second, ACCOUNT layer of XP (placement-scaled, Solo-vs-AI-discounted) is added → FR65. (Pre-v3 staleness noted: PvE fleet fractions have read ¼ / ½ / ¾ since 2026-08-16.)
- FR19 offers → four DIFFERENT card LINES from the player's own 50, equal weight, no categories, level zero at countdown; never-reroll gains its ONE exception (the mulligan) → FR44, FR48.
- FR20 boon catalog v1 "not stat multipliers" → catalog v3: ladders ARE tiers, add-ons are the nature-changers; rarity and exclusivity extinct → FR42, FR51–FR55.
- FR21 off-class abilities in offers / the extra slot → RETIRED: the catalog is hull-agnostic, decks author contents, the acquisition card is gone → FR41, FR42.
- FR22 the build must be felt → STANDS; tier I landing in an empty slot is v3's biggest moment → UX-DR57.
- FR23 hold-SPACE refit, 1–4 pick → `Tab` toggles; `1`–`4` pick with it open and FIRE consumables with it closed; `5` retired → FR45, UX-DR53.
- FR30 PvE fleet fit → a fixed card list (`FLEET_FIT`) applied at spawn → FR45, AR38.
- FR32 heal reserved for a future sinking → alive → the heal is HULL REPAIR, afloat-only; D4's reversibility is NOT reopened → FR47.
- FR33 results (accrued boons + last offer) → results show the FINAL LOADOUT only; brought/drawn/taken → E9 match history → FR60, FR66.
- FR35 / FR36 bots pick classes, consume `observe()` → bots carry authored 40-card decks + the pool; a total consumable-tactic table → FR59, AR50.
- FR38 reconnection → consumable slot contents ride server-owned ship state, so reconnect keeps them for free → FR46.

**Non-functional**
- NFR2 "no install, no account" → "no account REQUIRED" → NFR30.
- NFR4 anti-cheat → extended to deck state, the pool, the door and `MatchRecord` → NFR20.
- NFR5 determinism → wake drafting / smoke / the fold join the parity surface → NFR22.
- NFR6 the ~15:00 estimate and ~17:30 ceiling → re-derived on the heal bound (≤ 10 heals, ≤ 4 stocked) and ARMOR's 450 hp cap → FR47.
- NFR14 "no accounts, no server player DB at beta" → SUPERSEDED: OAuth accounts, the first persistent store, server-side match history (provider + opaque subject id only) → NFR24, NFR26.
- NFR18 / Story 7-7 deferred → STANDS; the account store adds no deployable and must not pre-empt it; the revival brief gains the account-API CORS line → NFR28.
- NFR19 no PII → extended by the log's first PII rule → NFR24.

**Architecture**
- AR1 "work item #0 = Colyseus 0.16 → 0.17" → a SECOND framework upgrade, 0.17 → 0.18, is E9 story 0; the hosting posture (single Render service, vertical scaling, no Colyseus Cloud, no autoscaling) is REAFFIRMED; D8's "Redis arrives with the Colyseus Cloud move" trigger is STRUCK → AR19, AR22.
- AR2 0.17 capabilities → the platform is 0.18; `@colyseus/auth`, `@colyseus/database`, `@colyseus/admin` are adopted; `setSimulationInterval` → `setTimestep` → AR19.
- AR4 D2 boon model (`{ id, category, effects[] }`, `slotReplace`, `behavior` hooks) → AMENDED: lines with tiers, a `stock` kind, `slotReplace` DELETED, `HOOK_REGISTRY` empty and staying empty → AR35, AR36.
- AR5 signal registry → gains `missile` / `missileU` / `smoke` / `decoy` rows, loses `buoy`; the counter-intel carve-out gains a second SOURCE (chaff) → AR46.
- AR7 equipment registry contents → 18 TOTAL rows; `radarBuoy` and the card-fitted speed boost DELETED → AR56.
- AR8 STEP_ORDER → + `stepSmoke` → AR43.
- AR10 new homes → extended → AR56.
- AR12 harnesses → `--deck authored | random-legal` arms, pool per match, live-mine peak → AR50, NFR23.
- AR13 no event bus → REAFFIRMED; the `AccountWriter` is a PORT with a queue, not a dispatcher → AR33.
- AR14 dev tools → + `deckOverride`, `poolOverride`, `matchOverride.mulligan`, `devSignIn`, `HC_DEV_DB=pglite` → AR55.
- AR16 "no torpedo variety (one torpedo design per fit)" → NARROWED to within-a-weapon (Eric 2026-09-03, GDD note 17): three torpedo LINES are legal and one fit may carry two → FR53.
- AR17 backburnered "~4 consumable slots"; post-beta "accounts" and "key remapping" → SUPERSEDED: four consumable slots are BUILT (E8), accounts SHIP (E9, *"go big or go home"*), and KEY REBINDING ships in E9 (Eric 2026-09-11); the rest of AR17 (Hunter class, supply drops, sonar, medals, teams, ranked, cosmetics, private lobbies, spectate-others, premium colours) stands → FR45, FR62, FR72.
- D7 "no accounts, localStorage only" (architecture) → SUPERSEDED in full by D9–D18 → AR22–AR31.

**UX design**
- UX-DR1 tokens → no colour token minted; 18 component tokens added, 5 retired → UX-DR76.
- UX-DR2 size ramp → the HUD readout moves inside the helm globe (HDG 15/600 · KTS 9); several registers RAISED to the 9 px floor → UX-DR47, UX-DR58.
- UX-DR3 activated-ability chamfer → RETIRED; belt framing + key chips carry the distinction → UX-DR41.
- UX-DR4 Z-order → refit placement is now bar-relative; the Ship & Deck layer, dropdown and account chip claim no rung `[OPEN]` → UX-DR53, UX-DR60.
- UX-DR5 purple carve-out → widens (still chrome only) to the deck-card, LOADOUT and slot numerals → UX-DR51.
- UX-DR6 Color Hoist → moves to the foot of the Ship & Deck tile column → UX-DR61.
- UX-DR7 "the decoy-buoy truth-marker is gone" → REVERSED: the DECOY BUOY renders in the owner's hue; the radar buoy leaves the propagation row → UX-DR56.
- UX-DR11 hotbar (four bottom-left slots, chamfer, conic track, "— awaiting refit —") → SUPERSEDED: nine slots on one bottom-centre bar; the clock-wipe; empty = dashed + `—`; new Stocked / Held-fire states → UX-DR40–UX-DR44.
- UX-DR12 XP rail, 30 px bank chip, cue line → XP strip, 24 px chip at its tail, `TAB TO REFIT` → UX-DR45.
- UX-DR13 slot tooltip → lists drawn line + tier / consumable + stock; also the refit card's hover panel → UX-DR48.
- UX-DR14 refit window (`5` for DAMAGE CONTROL, the below-centre band, own-hull keep-out, whole-hotbar dim) → `5` RETIRED; bar-relative 388/344 px; keep-out WAIVED; slot groups only dim; the digit grace; REDRAW; the greyed state → UX-DR50–UX-DR54.
- UX-DR15 own-vitals cluster (bottom-right) → GONE: HP globe + helm globe on the bar; the telegraph as a tick arc; `HULL n/n` with the shield variant → UX-DR46, UX-DR47.
- UX-DR16 / UX-DR17 / UX-DR22 chrome bar, kill feed, nameplates → UNCHANGED, explicitly retained; the feed stays deck-name-free → UX-DR40, UX-DR64.
- UX-DR20 / UX-DR21 on-water grammar → smoke-screen puffs by SHAPE; chaff no effect; decoy in owner hue; three torpedo lines share `{torpedo}`; new weapon effects `[OPEN]` → UX-DR56.
- UX-DR23 toasts → `card fitted` / `consumable stocked` → UX-DR48.
- UX-DR25 home → signed-in adds the account chip by the gear; anonymous gets the SIGN IN row (absent when accounts are not live); no `DECKS` link; the Class Chip sub-line becomes class · deck name; the anonymous/signed-in fork `[OPEN]` → UX-DR67, UX-DR68.
- UX-DR26 class-select layer → REPLACED by the merged Ship & Deck screen (tiles, grid, deck column; CONFIRM SELECTION pinned; 1318 px) → UX-DR60–UX-DR66.
- UX-DR27 results modal → BOONS ACCRUED / LAST OFFER → the `LOADOUT` block; ~735 px accepted; SPECTATE + RETURN TO PORT and no-re-queue STAND → UX-DR55.
- UX-DR28 settings → + SIGN OUT, DELETE ACCOUNT; two-state persistence; the binding reference becomes an EDITOR → UX-DR69, UX-DR78.
- UX-DR29 How-to-Play → EQUIPMENT + UPGRADING re-cut; still no glossary → UX-DR72.
- UX-DR30 boarding → the locked weapons are the deck gun, Shift and seven empty slots; the countdown hosts the auto-open offer + REDRAW → UX-DR54.
- UX-DR31 / UX-DR32 input → Q/E/R generic + empty; `1`–`4` two meanings; `5` unbound; `Shift` tap (Sticky Keys accepted); machine-gun click-and-hold; decoy prime; revert on release; blur clears the stream; "key remapping deferred post-beta" is REVERSED (Eric 2026-09-11) → UX-DR42, UX-DR52, UX-DR53, FR72, UX-DR78.
- UX-DR33 key-chip family → the ghost gun chip, `Shift`, Q/E/R, 1–4 (two homes), W/S/A/D; `5` retired → UX-DR59.
- UX-DR34 settings persistence / UI scale → two-state persistence; UI scale applies to the bar; keyboard-only OUT OF SCOPE → UX-DR69, UX-DR73, NFR29.
- UX-DR35 attention tiers → Tier 1 = the HP GLOBE's crimson pulse; Tier 3 = XP-STRIP wrap → UX-DR49.
- UX-DR36 / UX-DR37 sound map → twins re-pointed (`heal`, `point`, `placeBuoy`); the shield cue `[OPEN]`; the cue count moves with v3 → UX-DR49.
- UX-DR38 reveal survivor set → the WHOLE bottom bar dies with the hull → UX-DR40.
- UX-DR39 anatomy → bottom-centre bar, nothing bottom-left/right; never-wrap scoped to the in-match row; Ship & Deck at 1318 px → UX-DR40, UX-DR59, UX-DR60.

### FR Coverage Map

FR1: Epic 1 — Three class hull envelopes
FR2: Epic 1 — Universal slot grammar (gun + 2 specials + economy slot)
FR3: Epic 1 — Universal standard gun
FR4: Epic 1 — Class loadouts (specials + abilities per class)
FR5: Epic 1 — Equipment interface, per-system ammo/reload always ticking
FR6: Epic 1 — Real firing arcs, per-weapon arc redesign
FR7: Epic 1 — Torpedo laws (outrun hulls, bow clearance, owner grace, no radar paint)
FR8: Epic 1 — Mine arming, proximity trigger, caps
FR9: Epic 1 — Projectile combat model (no dispersion/falloff, flat damage, precision-bonus decision)
FR10: Epic 1 — Counter-intel wire-indistinguishability (decoy buoy pending the ML signature-ability resolution)
FR11: Epic 1 — Telegraph-and-helm movement per class envelope
FR12: Epic 1 — Keyboard+mouse combat with explicit denied feedback (full new scheme in Epic 2)
FR13: Epic 4 — Sensor suite. **The third (listening) tier is DEFERRED with Story 4-1 (Eric, 2026-08-04); two tiers shipped.**
FR14: Epic 4 — Class-legible radar blips (outline + speed + heading)
FR15: Epic 4 — Projectile materialization at sight boundary
FR16: Epic 4 — Information-texture signals (fall-of-shot, hit call, muzzle carries, wounded smoke, foghorn)
FR17: Epic 4 — The Bounty / **KILL LEADER** (identity-only throne + extra XP; **the bloom was struck** — Story 7.6)
FR18: Epic 2 — XP tick + kill-only bonuses
FR19: Epic 2 — Pre-rolled 4-boon offers, never reroll, never expire
FR20: Epic 2 — Boon catalog v1, legacy upgrades stripped
FR21: Epic 2 — Off-class abilities in offers (extra-slot fill)
FR22: Epic 2 — The build must be felt (audio/visual/behavior per boon)
FR23: Epic 2 — Hold-Space refit window, server-authoritative spend
FR24: Epic 3 — Phased storm (3×4 min ring groups, minute rhythm)
FR25: Epic 3 — Endgame Guarantee ring (2 truesight diameters)
FR26: Epic 5 — Procedural circular ocean, deterministic from seed
FR27: Epic 6 — Roster-scaled map size at countdown [CANCELLED 2026-08-15, Eric ruling — the ocean stays fixed at 2800u; epic-6 amendment 11]; spawn ring rules [shipped]
FR28: Epic 5 — Fog banks
FR29: Epic 5 — Hemisphered whirlpools
FR30: Epic 5 — Roving PvE drone fleets, three tiers
FR31: Epic 6 — Participants-only win check in every mode
FR32: Epic 5 — Reversible sinking window (ritardando, guns live)
FR33: Epic 5 — Omniscient reveal → results → return to port
FR34: Epic 6 — Standard BR lobby rules (min 2, fill-or-timer, cap 20, no bot-fill) *(bot-fill clause superseded 2026-10-25, Story 10.11)*
FR35: Epic 6 — Solo vs AI mode with combat bots
FR36: Epic 6 — Fair combat bots via observe(); PvE threat-check tier
FR37: Epic 6 — All non-human ships through the same input pipeline
FR38: Epic 0 — Token-authenticated reconnection; disconnected ship keeps simulating (UX polish in Epic 6)
FR39: Epic 7 — How to Play page (controls, sensors, storm, classes, boon economy, boon glossary, and the win condition stated explicitly)
FR40: Epic 7 — Interstitial ad break at death→return-to-port, behind the Story 0.4 seam; never interrupts a live match
FR41: Epic 8 — The 40-card authored deck, two legality rules, ownership bounds, frozen at the door
FR42: Epic 8 — Card model (A): lines with tiers, copies = tier ceiling, Tier-I-equipped ship ladders, add-ons by `appliesTo`
FR43: Epic 8 — The hidden 10-card match consumable pool
FR44: Epic 8 — Equal-weight draw, card-leaves-on-take, exhaustion, NO draw-pile counter, the untouched Tab offer
FR45: Epic 8 — Nine-slot loadout: deck gun · Shift · three generic weapon slots · four consumable slots; FLEET_FIT
FR46: Epic 8 — Consumables: stock on pick, no reload, full-row refusal, two activation shapes, server-owned slots
FR47: Epic 8 — Heal is a card (HULL REPAIR); `5` retired; heals in the collapse settled; free auto-heal stays as built
FR48: Epic 8 — The opening: gun-and-Shift spawn, level zero at countdown, weighted first draw, one REDRAW
FR49: Epic 8 — The universal Shift boost (+25 % of the ladder-raised max)
FR50: Epic 8 — Wake drafting as a shared-sim base rule
FR51: Epic 8 — Catalog v3: the five universal ladders and the reload composition rule
FR52: Epic 8 — Catalog v3: the three deck-gun lines
FR53: Epic 8 — Catalog v3: the eleven equipment lines; the outrun law retired (no friendly fire)
FR54: Epic 8 — Catalog v3: the five add-ons
FR55: Epic 8 — Catalog v3: the five consumables (shield replaces / no tell; decoy paints, own ordnance passes through)
FR56: Epic 8 — The three default decks (line composition; counts held by Eric for the deck-rules story)
FR57: Epic 8 — Mines uncapped, shoot-any-spotted-mine, radar buoy deleted, deception has live cases again
FR58: Epic 8 — Arcs, flight and denial for the new register
FR59: Epic 8 — Bots sail authored decks; total consumable tactics; harness arms and pinned bars
FR60: Epic 8 — Results show the final LOADOUT only; MatchRecord emitted, never ResultsMsg
FR61: Epic 8 — Anonymous vs signed-in, match side (Epic 8 works in full anonymously); staging account-only
FR62: Epic 10 (The Account; Epic 9 until 2026-10-06) — Two states, OAuth-only (Google / Discord), opaque identity, second provider links
FR63: Epic 10 (The Account; Epic 9 until 2026-10-06) — Legality checked BEFORE queueing (no mode with an illegal deck); the server door as backstop; deckId never contents; SAIL DEFAULT DECK
FR64: Epic 10 (The Account; Epic 9 until 2026-10-06) — The merged Ship & Deck screen: several named decks per hull, shared legality, DEFAULT deck 1
FR65: Epic 10 (The Account; Epic 9 until 2026-10-06) — Per-copy unlocks with tokens; account level from placement-scaled XP; `matchesToCatalog` open
FR66: Epic 10 (The Account; Epic 9 until 2026-10-06) — Match history: own rows only; drawn pool cards only; every deck recorded for Eric's metrics
FR67: Epic 10 (The Account; Epic 9 until 2026-10-06) — Two-state preferences and settings; SIGN OUT and DELETE ACCOUNT
FR68: Epic 10 (The Account; Epic 9 until 2026-10-06) — Self-serve deletion, anonymised match rows retained
FR69: Epic 10 (The Account; Epic 9 until 2026-10-06) — Eric's admin console (`@colyseus/admin`)
FR70: Epic 10 (The Account; Epic 9 until 2026-10-06) — The privacy-policy paragraph on signed-in accounts
FR71: Epic 8 — How-to-Play re-cut for decks, slots, consumables, Shift, REDRAW (no glossary, no in-game copy) — moved from the account epic (now Epic 10) (Eric 2026-09-11: "where it matters")
FR72: Epic 10 (The Account; Epic 9 until 2026-10-06) — Key rebinding: localStorage anonymous, account setting signed in

Cross-cutting NFRs (NFR1 frame budget, NFR3 latency proxies, NFR4 anti-cheat, NFR5 determinism, NFR11–NFR13, NFR16–NFR17) bind acceptance criteria in every epic; NFR2/NFR8/NFR18/NFR19 concentrate in Epic 7; NFR10/NFR14/NFR15 concentrate in Epic 0.

**Epics 8–9 (added 2026-09-11):** NFR20–NFR23 (deck anti-cheat, the six-exception invariant, parity, perf pins) bind Epic 8; NFR24–NFR28 (PII, the account never takes the game down, storage, secrets, versioning/PV) bind Epic 9; NFR29 (accessibility scope: keyboard-only out of scope, 9 px floor raised into) and NFR30 (no account required) bind both. AR19–AR21 sequence the pair (Story 8.0 = Colyseus 0.18; the damage gate + target collector before Epic 8 stories 5/12/13/15); AR59–AR62 name the ledger threads each epic closes, carries or parks.

## Epic List

Sequence: **Epic 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7** — the epics are numbered in execution order, which follows the GDD's ratified sequence (GDD E6 "Information Texture" is this document's Epic 4; GDD E4 "Living Ocean" is Epic 5; GDD E5 "Honest Lobbies" is Epic 6). Sequence rationale: identity and economy first (the spine everything touches), match shape third, then texture, world, modes, launch.

### Epic 0: Stable Ground (Colyseus 0.17 Foundation)
Players keep their match through a wifi hiccup, and every later epic builds on the stabilized 0.17 room/queue/rate-limit substrate. Colyseus 0.16→0.17 upgrade (work item #0), token-authenticated reconnection semantics, structured logging + /metrics foundation, ad/lifecycle adapter null seam (the `PortalAdapter` interface — a retained NAME, not a portal integration; see AR11 and Story 0.4's reconciliation note). The Track-2 hosting move is explicitly NOT in this epic (trigger-based, Eric's call, per AR1).
**FRs covered:** FR38 · **Also:** AR1, AR2, AR11, NFR10, NFR15, NFR16

### Epic 1: The Armory
Pick any of three classes and the game feels genuinely different at 0:00 — hull envelope, silhouette, personal color, fitted loadout, and the class-select experience.
**FRs covered:** FR1–FR12 · **Also:** AR3 (D1 fire-time compensation — gun behavior lands here, gated by the simulated-latency harness from AR12; muzzle-flash masking is an Epic 4 tie-in), AR5-foundation (signal-registry conversion is an early Epic 1 story: stand up signals.ts, port existing signals as rows, invariant tests iterate the registry from day one — the decoy story builds on it; Epic 4 then only adds rows), AR7, AR16, UX-DR1–UX-DR10, UX-DR25–UX-DR26
**Interregnum note (party-mode ratified 2026-07-17):** between Epic 1 and Epic 2 the legacy 14-upgrade economy limps along on the new classes — new class stat blocks feed effectiveStats(), legacy upgrades keep multiplying them; ugly, functional, deleted in Epic 2. Spend stays enabled.

### Epic 2: The New Economy (+ New Controls)
Level up mid-match and spend on boons that visibly and audibly change your ship, on the new Q/E/R/F + Space-hold control scheme — with the settings overlay and committed accessibility options.
**FRs covered:** FR18–FR23 · **Also:** AR4, AR18, UX-DR11–UX-DR15, UX-DR23, UX-DR31–UX-DR34
**Story-order rule (party-mode ratified 2026-07-17):** controls + settings stories are front-loaded — the input scheme and settings overlay are fully designed (ratified mocks) while the boon catalog is dedicated design work; a catalog stall must never block the ratified control scheme.

### Epic 3: The Ring
A full match has its designed pacing arc: three legible ring groups with a minute rhythm, closing at ~12:00 to the Endgame Guarantee ring.
**FRs covered:** FR24–FR25 · **Also:** UX-DR16

### Epic 4: Information Texture *(GDD E6)*
Fights at radar range are readable, trackable dramas instead of silent HP exchanges: listening ring, hit call, fall-of-shot, muzzle carries, wounded smoke, foghorn, the Bounty, class-legible blips — all through the signal registry.
**FRs covered:** FR13–FR17 · **Also:** AR5 (registry rows — the registry itself lands in Epic 1), AR6, UX-DR18–UX-DR22, UX-DR24, UX-DR35–UX-DR37

### Epic 5: The Living Ocean *(GDD E4)*
The water itself creates stories — fog banks, hemisphered whirlpools, huntable PvE fleets — and dying becomes learning: sinking window, omniscient reveal, results.
**FRs covered:** FR26, FR28–FR30, FR32–FR33 · **Also:** AR8, AR9, AR14, AR15, UX-DR27, UX-DR38

### Epic 6: Honest Lobbies & Modes *(GDD E5)*
Two real modes with honest matches: no bot-fill, min-2 fill-or-timer, cap 20, roster-scaled maps, Solo vs AI with real combat bots, queue-liveness menu, reconnection UX.
**FRs covered:** FR27, FR31, FR34–FR37 · **Also:** AR2 (QueueRooms), UX-DR25 (mode pick + queue liveness)

### Epic 7: Beta Launch Readiness
The beta, self-published: 60 FPS on the reference i7 MacBook, fast cold load, GA4 + a certified CMP + a privacy policy, AdSense H5 Games Ads behind the seam, a How-to-Play page, the upgrade-cards v2 pass, the DESIGN.md real-time-era refresh, ~~split frontend/backend deploys at 0.1.0 / 0.1.0~~ (DEFERRED 2026-08-21 — beta ships one deployable at 0.17.X), and the release gate. Rescoped 2026-08-18 — the portal launch and the Chromebook reference device are retired.
**FRs covered:** FR39, FR40 (hardens NFR1, NFR2, NFR7, NFR8, NFR9, NFR18, NFR19) · **Also:** AR11 (AdSense implementation), AR17, UX-DR29, UX-DR39

**Extension 2026-09-11 — Epics 8 and 9 (Eric-approved structure).** The sequence continues **7 → 8 → 9**, shipped as ONE unit before the traffic push (*"go big or go home"*). Epic 8 is complete on its own and needs nothing from Epic 9: it plays in full anonymously on the default decks, and the pieces Epic 9 later leans on (the shared deck-legality rules, the door's deck loader, the match record) are built in Epic 8 with the default-deck / no-account path. The Colyseus 0.17 → 0.18 framework upgrade — which the architecture wrote as "E9 story 0, sequenced first" — is homed as **Story 8.0** (Eric 2026-09-11), on the Epic 0 / Story 0.1 pattern, so no epic depends on a later one; its own PR, its own PV bump, a full smoke pass, and it lands before any deck code. *(Re-cut 2026-09-21: decks are retired from Story 8.14 on — the legality rules and the deck loader Epic 9 was to lean on never reach it; see `sprint-change-proposal-2026-09-21.md`.)* *(Renumbered 2026-10-06: the account epic is **Epic 10**; **Epic 9 is Tune and Clean**, inserted by `sprint-change-proposal-2026-10-06.md`. The "one unit" release reading above is LEFT STANDING by Eric's ruling of 2026-10-06 — only the renumbering is noted here.)* *(Renumbered again 2026-10-25 — `sprint-change-proposal-2026-10-25.md`: three epics are inserted after Tune and Clean — **Epic 10 The Playtest Pass, Epic 11 The Ledger, Epic 12 The Front Door** — and the account epic is **Epic 13**, text kept whole. Eric 2026-10-24: "not setting up databases, accounts, or auth at all just yet"; the Ledger builds the store half anonymously first.)* *(Renumbered 2026-12-17 — `sprint-change-proposal-2026-12-17.md`: **Epic 14 is Game Servers on Vultr** and the account epic is **Epic 15**, text kept whole.)*

### Epic 8: The Pool *(GDD E8 — upgrades v3 + catalog v4; "The Deck" through 8.13, re-cut 2026-09-21)*
Pick a hull, pick its gun, sail its `Shift`: spawn with the mounted gun and the class ability, redraw the opening offer during the countdown, draw from the one pool every captain shares into `Q`/`E`/`R`, stock and fire consumables on `1`–`4`, heal from a card, read your final loadout in results, and read How-to-Play's re-cut EQUIPMENT and UPGRADING sections — identical rules for humans and bots. **Two separate claims, deliberately kept apart:** Epic 8 NEEDS NOTHING FROM EPIC 9 (every code path runs with no account module: everything unlocked, a null writer); whether the production door admits anonymous players is Eric's open question and is not decided by anything here. Under it: the common pool (every line, unlimited copies, a weapon guaranteed while a slot is open, a match-wide tilt), the gun pick and the three fixed class Shifts, the nine-slot loadout, consumables on the existing Equipment interface, the level-zero opening with one REDRAW, wake drafting, the damage gate and ordnance collector, smoke as a sight occluder, the held-fire stream, chaff's server-side fakes, uncapped mines and the decoy, bots that draw from the same pool, and the catalog's lines as content. Decks (the 40-card authored deck, its legality rules, the hidden match pool) were built in 8.1–8.13 and are retired by 8.14 — see `sprint-change-proposal-2026-09-21.md`. Opens with Story 8.0, the Colyseus 0.18 upgrade — a FLOOR story with no player-visible change, on the Story 0.1 precedent (the "an epic delivers player value" rule reads "…except for floors").
**FRs covered:** FR41–FR61, FR71 · **Also:** NFR20–NFR23, NFR29, AR19–AR21, AR35–AR50, AR52–AR60, UX-DR40–UX-DR59, UX-DR72 (its How-to-Play half)
**Standing constraints:** the `Tab` offer is untouched; the passive XP tick stays the anti-snowball floor; the master perception invariant keeps exactly six exceptions; no friendly fire, ever; never invent a card, a number or a consumable — every `[DRAFT]` is Eric's, and the harness tunes but never re-designs.

### Epic 9: Tune and Clean *(inserted 2026-10-06 — Sprint Change Proposal `sprint-change-proposal-2026-10-06.md`; GDD E9)*
Eric's zero-in epic after The Pool, built in his order — **balance and features FIRST, then the tests**: a steered tuning pass on time-to-kill and escaping combat (hull hp, map size, island proportion, the spawn layout — one outer ring of 12 and one inner ring of 8 instead of one ring of 20 are his named dials), a SPEED BOOST consumable that stacks with the Speedboat's Shift, a neutral HEALING BUOY that heals every hull in its radius, the optional DEPTH CHARGE (its stub line exists since epic-8 amendment 83; mechanism Eric's), then the test-purposefulness audit (every test names the contract it guards or goes), the two smoke flakes fixed, harness and ledger hygiene (the 6-4 bot bars, the deferred-work triage, the 12 dangling follow-up-review flags), and the How-to-Play entries in Eric's copy. Every number is Eric's, ruled at each story's spec step via AskUserQuestion; the spec author never fills one in.
*(Re-cut 2026-10-11 — `sprint-change-proposal-2026-10-11.md`, epic-9 amendments 21–30: SPEED BOOST and HEALING BUOY are CANCELLED; the middle of the epic is now, in Eric's order, 9.2 every consumable on a fixed key (belt retired, HUD option D′), 9.3 the MULTI-SPECTRAL COUNTERMEASURE replacing SMOKE SCREEN + CHAFF, 9.4 the FOULING SHELL replacing FLASH SHELLS, 9.5 ramming and contact damage, 9.6 five tiers on every ship upgrade with HULL POINTS +50 and a PASSIVE HEALING ladder; DEPTH CHARGE is 9.7 and the four cleanup stories are 9.8–9.11 (re-cut again 2026-10-13: 9.8 The Twelfths Ladder and 9.9 Bot Posture Workover inserted; tail 9.10–9.13). The paragraph above is left as written.)*
**FRs covered:** none new — tunes FR1–FR12 (hulls), FR24–FR25 (the ring), FR26 (the map), FR41–FR61 (the pool's lines) in place · **Also:** the project-context Testing Rule (retro 2026-10-06), NFR20–NFR23 (the six-exception invariant is EXTENDED for the buoy, never widened)
**Standing constraints:** guns are balanced by Eric's math, never by sim (2026-10-02); the sim measures attrition and class share only, quick runs ≤ 99 matches and never unprompted; no friendly fire, ever — a neutral buoy heals, it never hurts; new card glyphs are rendered and shown to Eric before commit; a design gap found at review is an AskUserQuestion before the PR, never a ledger entry.

### Epic 10: The Playtest Pass *(inserted 2026-10-25 — `sprint-change-proposal-2026-10-25.md`; GDD E10; **CLOSED 2026-11-12** at the retro, accepted at 0.19.19 — 13 built, 10.14 folded into 11.11, 2 cancelled; `epic-10-retro-2026-11-12.md`)*
Eric's playtest-feedback epic, built in the order he listed his thoughts: four configurable consumable slots on the LOADOUT screen with keys 1–4; a first-minute objective (guarded supply buoys as a source of consumables and XP — design sitting FIRST); the battle UI (XP and level visible, the upgrade offer as a corner card taken by click or hotkey); the offer-composition law (1× ship, 1× weapon, 1× consumable, 1× wildcard rolled type-first, exhausted types fall back); flak with no range dropoff; bots filling the standard queue at 1:00 (FR34 reversed); the machine gun with the steepest dropoff and a tiered HIGH EXPLOSIVE damage-over-time; and the How-to-Play and Record pass re-homed from Epic 9 as the closing story. Every number is Eric's at the spec step. *(2026-10-27 — `sprint-change-proposal-2026-10-27.md`: Story 10.2 The Flash Shell and the Four Buoys added, built straight after 10.1 — FLASH SHELLS returns beside the FOULING SHELL and the DECOY BUOY splits into RADAR / HEALING / SHIELD / SPEED buoys, ten consumable lines to pick four from; 10.1 BUILDS the LOADOUT consumables row, it does not inherit one.)* *(2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6: **RE-CUT around the beacons / battleships / index slice** that the 10.8 design sitting and its forge produced. Six stories added — 10.3 The Index Model (1000 HP, every stat an index around 100, RUDDER, HULL POINTS + passive healing dead, ramming mass = ARMOR, HUD 0–100 %), 10.4 The Four Battleships (Yamato / Bismarck / Warspite / Iowa replace the three classes; per-turret cooldowns, fore/aft arcs, uniform secondaries on right click, the deck-gun pick tabled, Shift the pre-queue pick), 10.5 The Kit Retire and the Three Equipment Slots (consumables dropped; HULL REPAIR `C` + SMOKE `V` cooldowns; torpedo / mine / special shell on `Q` / `E` / `R`), 10.6 The Catalog Under the Index (+20 flat cards, equipment lines), 10.9 Airdrops (156, +1..+5, flavor), 10.12 Bot Posture Under the Four Hulls, 10.13 The Sound Pass (engine sounds, realistic synthesis — tones-only stands); 10.8 is The Radio Beacons (8/4/2, the pot splits, drones retired); 10.7 re-cut to Ship / Equipment / wildcard / wildcard; 10.15 and 10.16 CANCELLED with the deck guns; 10.1 and 10.2 (built) are RETIRED when 10.5 lands. Build order 10.3 → 10.4 → 10.5 → 10.6 → 10.7 → 10.8 → 10.9 → 10.10 → 10.11 → 10.12 → 10.13 → 10.14. Release posture: ONE UNIT — production receives nothing until the whole slice has had its staging pass.)*
**FRs covered:** none new — tunes FR19 / FR41–FR61 (the pool and the offer), FR34 (superseded: bot fill), the gun lines in place · **Also:** NFR20–NFR23 (six exceptions, EXTENDED for the DoT), UX-DR47–UX-DR59 (HUD bar, refit cards — re-cut by 10.1 / 10.10)
**Standing constraints:** every number is Eric's; guns by Eric's math, never by sim; every upgrade tiered (amendment 232); no friendly fire; visual candidates shown to Eric before commit; no in-game copy unasked; a design gap at review is an AskUserQuestion before the PR.

### Epic 11: The Big Ocean *(inserted 2026-11-08 — `sprint-change-proposal-2026-11-08.md`; GDD E11; `brainstorming-session-2026-11-07.md` HARDENED in `forge/big-ocean/forged-idea.md`)*
*"A marine radar simulator that happens to have a naval battle royale attached."* Real REACH on today's 10,000 u board — radar and guns reach about equally far by real ratio (~9,000 / ~8,700 u), clear-day dark is RESOLUTION not range (a contact is an ARC, no fire-control set), real dispersion replaces distance decay, the twelfths ladder and the RANGE row go (five rows, no AIM row), the set gains five real marine knobs (gain, sea clutter, rain clutter, pulse length, range scale — every one a server-side input; gain buys server-made ghosts), a splash is a one-sweep return, weather is a return-strength model built rain-first on the fog field, beacons chart at the midpoint between neighbor pairs, the camera is free with the whole board as its minimum zoom. Bench order: the bench page gate → 11.1 dispersion → 11.2 hectometers and reach → 11.3 the arc → 11.4 the operated set → 11.5 the splash return → 11.6 rain first → 11.7 beacon midpoints → 11.8 the free camera → 11.9 bot posture → 11.10 the weather arms → 11.11 How-to-Play and Record. Epic 10 finishes first on today's ocean; Epic 11 is its own production release.
**FRs covered:** none new — re-cuts FR24–FR28 and the Weapon Systems reach sentences in place; RANGE leaves FR41–FR61's pool · **Also:** NFR1–NFR2 (paint budget measured on staging), NFR20–NFR23 (six exceptions EXTENDED for the arc / ghosts / splash), UX-DR9
**Standing constraints:** every number is Eric's (every forge figure a `[dial]` for the bench page); the client draws nothing it wasn't sent; nothing below the observer's gain leaves the server; a performance verdict comes from staging, never a dev build; visual candidates shown to Eric before commit; no in-game copy unasked; a design gap at review is an AskUserQuestion before the PR.

### Epic 12: The Supply Run *(renamed 2026-11-20 from The Ledger — `sprint-change-proposal-2026-11-20.md`; was Epic 11 until 2026-11-08 — `sprint-change-proposal-2026-11-08.md`, text whole; inserted 2026-10-25 — `sprint-change-proposal-2026-10-25.md`; GDD E12)*
**2026-11-20 — CLOSED; 12.1 / 12.2 FOLDED INTO EPIC 15** (`sprint-change-proposal-2026-11-20.md`; Eric: *"no point building a system that will be replaced as soon as I need actual match history"*): the epic shipped 12.3 The In-Game UI Pass and 12.4 Airdrops and Radio Beacons; the match store is built whole by 15.1 / 15.6 / 15.7 and the readout is Story 14.12. The text below is history.
The match-data store, now, strictly for Eric's trends, balance and bot tuning from real matches: Render managed Postgres per environment behind `@colyseus/database`, absence-gated on `DATABASE_URL`, mounted behind the `AccountWriter` port that already receives a complete `MatchRecord` at every match end; every row anonymous (no callsign, no account column yet); a readout script rendering the harness's report shapes over live matches. *(2026-11-18 — `sprint-change-proposal-2026-11-18.md`: two stories added — Story 12.3 The In-Game UI Pass, a side story (minor tweaks to the radar, ship visuals and zoom / panning; the in-game HUD redesigned), and Story 12.4 Airdrops and Radio Beacons (a change to both, more than visual); build order 12.3 → 12.4 → 12.1 → 12.2.)*
**FRs covered:** none new — the server-side match record half of the GDD's Account progression section, anonymously · **Also:** AR22–AR25 (store half), NFR25–NFR27
**Standing constraints:** the ledger never takes the game down; nothing in a tick awaits it; `world.ts` / `match.ts` keep zero persistence imports; `databases:` lands with the code that reads it, never ahead; PII rule on every log line.

### Epic 13: The Website *(renamed 2026-12-01 from The Front Door — `sprint-change-proposal-2026-11-30.md`; was Epic 12 until 2026-11-08 — `sprint-change-proposal-2026-11-08.md`, text whole; inserted 2026-10-25 — `sprint-change-proposal-2026-10-25.md`; GDD E13)*
H5 Games Ads is approved; the AdSense site review says Google cannot crawl the site and finds no content (every page is an empty document filled by JavaScript; no description on the home, no Open Graph, no robots.txt, no sitemap). *(Re-cut 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; was re-cut 2026-11-24 — `sprint-change-proposal-2026-11-24.md`.)* Every page carries its real text in the HTML (13.1, shipped). The site becomes a website around the game, designed as a whole with the game's entry and exit (the colonist.io model): a static Portal with a one-screen Front, one play slot in the top bar on every page (the Play dialog, a live queue display, the lobby page), the Guide, News, About, Contact, Terms and Privacy, and one settings window *(amended 2026-12-07 — `sprint-change-proposal-2026-12-07.md`: as designed in 13.2; no Latest News on Front; the leaderboard is deferred; was "Home (welcome, Latest News) … Settings and a Leaderboard scaffold")*; the game client loads only when a match is filled. The servers come apart into three services — Portal, a stateless Meta API, and game servers per region sharing one Redis — built as ONE new dev stack (its own account realm) beside today's production, which Eric migrates when he chooses *(amended 2026-12-02 — `sprint-change-proposal-2026-12-02.md`; was "in two environments")*. The site is then carried through publisher approval to the first live interstitial on production.
**FRs covered:** FR39–FR40 (hardens NFR7–NFR9, NFR18–NFR19) · **Also:** AR11, UX-DR29, UX-DR39
**Standing constraints:** design choices are made from rendered options in 13.2, never asked abstractly; the website's tokens and components are `design-artifacts/D-Design-System/` (`tokens.md`), which also covers the windows designed in the WDS pass (settings, ship picker, Play dialog), and DESIGN.md stays the source for the in-match game UI *(amended 2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11; was "DESIGN.md stays the token source")*; each of 13.4–13.7 is built from its design delivery (`design-artifacts/E-Development/deliveries/DD-00N`) and test scenario, its create-story confirms that delivery's "Agent defaults pending Eric" rows with Eric first, and nothing is built from a design Eric has not picked *(added 2026-12-07)*; site pages never load the game; one version of every page; desktop sizes only; no `position:absolute` layout; Render only *(2026-12-17 — `sprint-change-proposal-2026-12-17.md`: the game servers move to Vultr in Epic 14; everything else stays on Render)*; game servers never autoscale (one instance each); game servers never touch the database; services are Docker images built by Render from the repo's Dockerfiles (the Portal is a Static Site); the new dev stack replaces staging in `render.yaml`; this epic does not change the production service *(2026-12-02)*; no visible copy without Eric's words; `PROTOCOL_VERSION` unchanged unless a story finds otherwise. *(2026-12-01; the 2026-11-24 constraints — home look unchanged, staging's gate untouched — are superseded.)* **SERVICE BOUNDARIES (Eric, 2026-12-08; epic-13 amendment 12) — total separation of concerns.** Three services, three separate programs, each its own package, start file and image: (1) the **Web Portal** — a static site, the pages and the game client, no server code; (2) the **Meta API / Matchmaking** — a web app + Redis: the door, the queue, private lobbies, forming a match, choosing the game server, live counts, match results, and (Epic 15) accounts and the database; (3) the **Game servers** — one or more; a game server ONLY hosts games: no queue, no lobby, no public join door, no pages, no database. They are linked through Redis. No service contains another's job; there is no all-in-one / single-process mode and no role switch in a shared codebase. Eric: *"this is JUST THE GAME SERVER. THATS IT. IT HAS NO OTHER CONCERNS."*

### Epic 14: Game Servers on Vultr *(inserted 2026-12-17 — `sprint-change-proposal-2026-12-17.md`; GDD E14)*
Game servers move from Render to Vultr before launch; the Portal, the Meta API and Redis stay on Render. A game server told to stop refuses new games, finishes its current ones and exits, so an update never ends a match. The machines are defined in code (Terraform, `infra/game/`) and updated by a GitHub Actions pipeline, dev first, then production.
**FRs covered:** none new (operations)
**Standing constraints:** an update never ends a running match; old and new versions overlap in two sets of worker slots; one process per container, each with its own name and address; a game server only hosts games (epic-13 amendment 12); no password or key in the repo, and the Vultr key never reaches the pipeline; existing screens kept; `PROTOCOL_VERSION` unchanged; nothing is created on Vultr or changed on Render without Eric.

### Epic 15: The Account *(was Epic 14 until 2026-12-17 — `sprint-change-proposal-2026-12-17.md`, text whole; was Epic 13 until 2026-11-08 — `sprint-change-proposal-2026-11-08.md`, text whole; GDD E15; was Epic 10 from 2026-10-06 to 2026-10-25 — `sprint-change-proposal-2026-10-25.md`, text kept whole; was Epic 9 until 2026-10-06; re-cut 2026-09-21 — no decks)*
Sign in with Google or Discord and keep things — lines, guns and hulls unlocked with tokens earned by playing on the Ship screen, a history of your own matches (hull, gun, cards taken), your key bindings, and a delete-my-account button — while an anonymous captain beside you sails the same rules with everything unlocked. Under it: the first persistent store (Render Postgres behind an absence-gated in-process module), OAuth-only auth verified at both doors, the server-only unlock check at the door and the match-record writer, two-state settings, self-serve deletion, Eric's admin console, the privacy paragraph, and key rebinding. **Closes with a design & doc reconciliation story** (the Story 7.6 pattern, Eric 2026-09-11) that writes the v3 corrections back into `gdd.md`, `game-architecture.md`, the deferred-work ledger and both tracker files, so no implementing agent ever again reads a sentence the rulings retired.
**FRs covered:** FR62–FR70, FR72 · **Also:** NFR24–NFR28, NFR30, AR22–AR34, AR51, AR61, AR63, UX-DR60–UX-DR78 (UX-DR72's privacy half)
**Standing constraints:** store very little (provider + opaque id); signing in never changes what you can do in a match; unlocks are variety, never power; the account layer never takes the game down; Story 7-7 stays deferred and this adds no deployable *(superseded 2026-12-01 — `sprint-change-proposal-2026-11-30.md`: the account layer lives in the Meta API, Epic 13's second service)*; anonymous play on production is Eric's open question and is not pre-empted by any story. *(2026-11-20 — `sprint-change-proposal-2026-11-20.md`: Epic 12's Ledger folds in — 15.1 builds the whole store again, and Story 15.12 Reading the Match Data (was 12.2) gives Eric the harness's balance readouts over every live match, built after 14.7.)*

## Epic 0: Stable Ground (Colyseus 0.17 Foundation)

Players keep their match through a wifi hiccup, and every later epic builds on the stabilized 0.17 room/queue/rate-limit substrate. The Track-2 hosting move is explicitly not in this epic — it is trigger-based ("before the first public/stranger link"), at Eric's call.

### Story 0.1: Colyseus 0.17 Upgrade

As a captain,
I want the game running on Colyseus 0.17 with transport-level input rate limiting,
So that my matches sit on a current, supported networking layer and later features (queues, reconnection) are possible at all.

**Acceptance Criteria:**

**Given** the v0.16 codebase with its thin `ArenaRoom` adapter
**When** server and client are upgraded to Colyseus 0.17.x / colyseus.js 0.17.x
**Then** `npm run check` passes (all workspaces, all tests) and every headless smoke in `server/scripts/` completes over real sockets
**And** `World`/`Match` remain untouched (zero Colyseus imports — the migration is contained to the adapter layer)
**And** `maxMessagesPerSecond` rate limiting is enabled with a CONFIG-declared limit that normal play (including held rudder + rapid fire) never trips
**And** a full local match (join → countdown → live → win) plays end-to-end against the 0.17 server.

### Story 0.2: Reconnect Into Your Own Ship

As a captain on flaky school wifi,
I want a dropped connection to resume into my still-live ship,
So that a hiccup isn't a death sentence and my match survives.

**Acceptance Criteria:**

**Given** a live match in which my client disconnects
**When** the server detects the drop
**Then** my ship keeps being simulated under its last input (telegraph order held — it does not freeze) and remains a visible, huntable participant
**And** the win check still counts it while its lifecycle is alive/sinking (FR38)

**Given** my client reconnects within the grace window
**When** resumption is attempted
**Then** it succeeds only with the 0.17 reconnection token — a guessable or replayable session id can never seize the ship
**And** I resume control of the same ship with state listeners intact

**Given** my ship was sunk while I was away
**When** I reconnect
**Then** I land in the post-death flow (reveal → results), same as any death.

### Story 0.3: Server Operability Baseline

As the operator (Eric),
I want structured logs, a metrics route, and a contained tick-error boundary,
So that when the traffic spike arrives, a dead match is a bug report instead of a shrug.

**Acceptance Criteria:**

**Given** the server is running
**When** any match lifecycle event occurs
**Then** one structured `info` line (`level event {fields}`) with matchId/roomId/tick context goes to stdout — and nothing logs inside per-tick loops except throttled aggregates

**Given** a match ends or aborts
**When** the lifecycle hook fires
**Then** `match.end` carries `{matchId, mode, rosterSize, rosterByClass, durationS, winnerClass, killsByClass, stormDeaths}` and `match.abort` carries `{matchId, reason, tick}` — zero PII

**Given** `World.step()` throws
**When** the room's tick boundary catches it
**Then** the error is logged with context, and at `HC_TICK_ERROR_TOLERANCE` consecutive failures (default 1 dev / 3 public) the room disposes gracefully (players → banner → menu) while the process and other rooms survive

**Given** an operator hits `/metrics`
**Then** it returns room/player counts, tick-duration p50/p95/max, and message rates via a 0.17 typed route.

### Story 0.4: Ad / Lifecycle Adapter Seam (Null Implementation)

> **RECONCILED 2026-08-21 (Story 7.6).** The story is `done` and its completion record stands
> unaltered below. Its purpose clause pointed at a destination that never arrives: **no portal SDK
> lands at Epic 7** (rescope 2026-08-18; Eric: *"I'm controlling my game and servers. no portals."*).
> The seam's real payoff is what actually happened — it **survived a full change of destination
> untouched**, and Google AdSense H5 Games Ads (Ad Placement API) landed behind it at Story 7.4
> with no retrofit. The interface NAME `PortalAdapter` is retained deliberately per AR11 (renaming
> ratified code to match a changed destination is churn); read "portal SDK" below as "third-party
> ad/lifecycle SDK". Title restated from *"Portal Adapter Seam"* for the same reason.

As the future launch engineer,
I want a `PortalAdapter` interface with a null implementation wired through loading and the death→requeue flow now,
So that a third-party ad/lifecycle SDK lands at Epic 7 behind an existing seam instead of a retrofit.

**Acceptance Criteria:**

**Given** the client boots
**When** loading progresses and matches start/end
**Then** all these moments route through the `PortalAdapter` interface (`init`, `loadingProgress`, `matchStart`, `matchEnd`, `requestAdBreak`) backed by `nullAdapter.ts`
**And** the death→requeue flow calls `requestAdBreak()` (a no-op today)
**And** no game code imports any third-party ad/lifecycle SDK directly (there is none to import yet — the seam is the rule).

## Epic 1: The Armory

Pick any of three classes and the game feels genuinely different at 0:00 — hull envelope, silhouette, personal color, fitted loadout, and the class-select experience. Foundations land first: signal registry, equipment interface, hull envelopes, then the gun, D1, three class loadouts, arcs, and visual identity.

### Story 1.1: Signal Registry Foundation

As a captain,
I want every spatial signal I receive to flow through one declarative perception registry,
So that the fog of war can never silently leak — now or in any later epic.

**Acceptance Criteria:**

**Given** the existing perception system (contacts, blips, shell/boom/damage events)
**When** `server/src/game/signals.ts` is introduced with `SignalSpec` rows (`eventType`, `visible()`, `materialize()`, `counterIntel?`) and every existing signal is ported to a row
**Then** `observe()` iterates `SIGNAL_REGISTRY` as the only caller of `visible`/`materialize`, and `frames.ts` remains the sole spatial exit
**And** the perception invariant suite iterates the registry so a signal without a passing invariant case fails CI by construction
**And** all existing perception tests stay green with byte-identical wire output (pure refactor — no behavior change)
**And** adding a future signal requires exactly one registry row plus its test case.

### Story 1.2: Equipment Interface & Loadout Slots

As a captain,
I want my ship's fitted systems unified as slotted equipment,
So that guns, torpedoes, mines, and every future ability share one grammar my loadout is built from.

**Acceptance Criteria:**

**Given** the current `weapons/` systems (gun, torpedo, mine)
**When** they are ported to `equipment/` implementing one `Equipment` interface (`id`, `isWeapon`, `tick()`, `activate() → ActivationResult` with denial reason) and ships gain `loadout` slot state (`{ equipmentId, state }` per slot — the one-structure law, in `shared/src/sim/loadout.ts`)
**Then** all three existing systems fire, reload, and deny exactly as before (existing tests green; `combat.ts` compat re-export retained)
**And** every fitted system's reload/cooldown ticks every tick regardless of selection (FR5)
**And** slot activation routes through a single sinking-activation gate point (a passthrough until Epic 5 introduces the sinking state; policy value stays TBD per D4)
**And** the slot grammar supports 4 slots (gun / special / special / extra) with the extra slot empty-capable (FR2 plumbing — contents arrive in later stories).

### Story 1.3: Three Hull Envelopes

As a captain,
I want three classes with genuinely different hulls — size, speed, toughness, turning,
So that my lobby pick changes how the ship feels the moment I sail.

**Acceptance Criteria:**

**Given** CONFIG's current three prototype classes
**When** Torpedo Boat, Battleship, and Mine Layer envelopes replace them (hull dims per the ratified silhouette board: TB ~9:1 at 100 u, BB 124 u, ML 88 u; per-class speed/accel/braking/turn/HP as design-target values in CONFIG)
**Then** `effectiveStats()` produces a complete stat block for each class and each hull's shared silhouette geometry IS its hitbox (UX-DR9; geometry lives in shared/ so server collision and client render can never disagree)
**And** all three classes are pickable and sailable end-to-end with the existing menu extended minimally (full class-select chrome arrives in Story 1.14)
**And** the legacy 14-upgrade economy keeps functioning against the new class stat blocks (the ratified interregnum — spend stays enabled until Epic 2)
**And** the island-stuck collision bug (GDD playtest finding #64) is fixed and covered by a regression test
**And** kinematics remain shared-sim pure (prediction parity holds at the same 50 ms dt).

### Story 1.4: Universal Standard Gun (carries the precision-bonus decision)

As a captain of any class,
I want the same standard gun on every hull,
So that class identity lives in the specials while I always have a baseline weapon.

**Acceptance Criteria:**

**Given** the three classes of Story 1.3
**When** the universal gun is tuned (short cooldown, basic damage — design-target numbers into CONFIG)
**Then** every class fires the byte-identical gun (FR3) — no per-class gun stats anywhere
**And** shells fly with travel time to the clicked point or first obstacle, with no dispersion and no damage falloff (FR9)
**And** the precision-bonus open idea (bonus damage at the exact clicked spot) is resolved WITH ERIC during this story — adopted with its rule documented in CONFIG, or dropped with the GDD note closed; whether gun-type specials qualify is decided at the same time
**And** damage applies to a single hull pool (flat model — no sections, no crits; AR16).

### Story 1.5: Firing Under Latency (D1) + Latency Harness

As a captain on a 150 ms connection,
I want my shots resolved without an input-delay penalty and without rewind kills,
So that gunnery feels fair at real-world latency and the Narrow Escape is never retroactively undone.

**Acceptance Criteria:**

**Given** a fire command carrying a client timestamp
**When** `inputs.ts` validates it
**Then** the timestamp is clamped to `min(claimed, server-measured RTT + jitter allowance)` via `room.ping()`, never earlier than the previous input, hard ceiling 150 ms — a client claiming more latency than it has gets its measured reality
**And** the projectile spawns back-dated along its trajectory by the validated latency, and hits always resolve against live server state (no victim rewind, ever)
**And** torpedoes/mines follow the same spawn rule

**Given** the new simulated-latency harness (`server/scripts/latencyHarness.mjs`, ~150 ms + jitter + loss)
**When** it drives full matches
**Then** it reports hit-registration agreement % and prediction-error bounds, and those metrics — not localhost feel — are the acceptance gate (NFR3).

### Story 1.6: Torpedo Boat Loadout (carries the boost × torpedo ruling)

As a Torpedo Boat captain,
I want torpedo tubes and a speed boost,
So that I can thread skill-shots through terrain and outrun the answer.

**Acceptance Criteria:**

**Given** the equipment registry
**When** torpedo tubes (special 1) and the speed boost (special 2, activated: several seconds of raised speed — inherited from the cut gunboat, ruled 2026-07-19) are fitted to the Torpedo Boat
**Then** torpedoes obey all FR7 laws (outrun every hull at base speed, real bow clearance, owner-only grace — a self-hit at base speed is impossible, covered by test) and are never painted by radar
**And** the speed boost implements `Equipment` with its own cooldown, applying through `effectiveStats()`/shared hooks so prediction survives the speed change; boost state is visible to the owner (slot cooling state) and produces no wire field revealing it to enemies beyond observed kinematics
**And** the boost × torpedo interaction is resolved WITH ERIC during this story (FR7 guarantees no self-hit at *base* speed only — whether a boosted TB can catch its own fish, and the rule if so, is a design decision), with the ruling covered by test
**And** a solo playtest run confirms the fantasy: tubes + boost + the 9:1 hull play distinctly from every other class.

### Story 1.7: Battleship Loadout

As a Battleship captain,
I want long-range artillery and star shells,
So that I dominate open water from beyond the reply and can light the dark when prey hides.

**Acceptance Criteria:**

**Given** the equipment registry
**When** the long-range cannon (special 1) and star shells (special 2) are fitted to the Battleship
**Then** the cannon out-ranges the standard gun with its own ammo/reload/arc (CONFIG design targets) and shells still obey FR9 flight rules
**And** a star shell fired into fog illuminates a temporary area — ships inside it become visible contacts to the firer's side via a registry row with its own invariant case (never revealing beyond the illuminated zone)
**And** the illumination is time-limited and its area/duration are CONFIG design targets
**And** a solo playtest run confirms the fantasy: long-range artillery + star shells + the fortress hull play distinctly from every other class.

### Story 1.8: Mine Layer Loadout (carries the signature-ability + mine-mechanics decisions)

As a Mine Layer captain,
I want proximity mines and a signature ability worthy of the trapper,
So that I can author traps and lies — and the wire itself can't rat me out.

**Acceptance Criteria:**

**Given** the Mine Layer's signature ability is OPEN (decoy buoy under rethink; candidates banked in the 2026-07-19 session: mine+buoy shared radar signature, sonobuoy) and mine mechanics are themselves flagged unsettled
**When** this story begins
**Then** both are resolved WITH ERIC before implementation, and the GDD notes are closed with the choices

**Given** the equipment registry and the resolved designs
**When** proximity-fused mines (special 1) and the resolved signature ability (special 2) are fitted to the Mine Layer
**Then** mines arm after a delay, trigger by proximity, respect the per-player live cap (oldest evicted) and global cap (FR8), and render at ~truesight per UX-DR20
**And** if the resolution is the decoy buoy: the buoy is a real World entity whose radar paints reuse the genuine blip signal's `materialize` AND draw from the same RNG/jitter stream (temporal indistinguishability); wire-indistinguishability tests prove a serialized decoy blip is identical to a real ship blip field-for-field modulo position (FR10; the registry row is marked `counterIntel`); and shooting a decoy's position produces no Hit Call — interaction is the sanctioned disambiguation oracle (documented as intended counterplay). Any deception alternative binds to the same counter-intel law (FR10)
**And** a solo playtest run confirms the fantasy: mines + the signature ability + the stern-weapon hull play distinctly from every other class.

### Story 1.9: Gunboat Loadout — REMOVED (2026-07-19 re-scope)

The gunboat is cut from the beta roster (party-mode addendum, 2026-07-19, Eric-ratified). Its speed boost migrated to the Torpedo Boat loadout (Story 1.6); the AP-gun form question was deleted with the class. The story number is retired, not reused — later stories keep their numbers so existing cross-references stay valid.

### Story 1.10: Firing Arcs for the Class Era

As a captain,
I want every weapon's firing arc redesigned for its class role,
So that I can use my weapons in more situations while positioning still rewards skill.

**Acceptance Criteria:**

**Given** all seven fitted systems from Stories 1.4–1.8
**When** per-weapon arc geometry is designed (with Eric — arc values are design decisions) and set in CONFIG
**Then** mouse aim is constrained to the selected weapon's real arc, and every arc renders on aim exactly as the weapon fires it
**And** denied fire (out of arc, no ammo, cooling) always produces the explicit denied feedback — never silence (FR12; the full new input scheme lands in Epic 2)
**And** the Mine Layer's stern-facing deployment matches its "the stern is the weapon" silhouette rationale.

### Story 1.11: Design Tokens & Typography

As a captain,
I want the ratified token palette and type system as the single styling source,
So that the game stops wearing prototype colors and every number sits still.

**Acceptance Criteria:**

**Given** DESIGN.md's frontmatter tokens
**When** the token set is implemented as the single styling source (client: CLIENT_CONFIG/CSS custom properties — surfaces, functional colors, combat-effect colors, drone greys, the 20 Regatta hues; both reds consolidated into `denied`)
**Then** no hex value outside the token source remains in client styling code (UX-DR1), and the deprecated #111111/#232937 surfaces are gone
**And** the typography system lands with the tokens: Geist display/body + Geist Mono for every label, readout, and stat — uppercase letter-spaced labels, `tabular-nums` digits, the documented ramp (UX-DR2)
**And** the deliverable is styling-only: no gameplay or wire change rides along (the Regatta system lands next).

### Story 1.12: The Regatta Hoist

As a captain,
I want my personal color flying on my hull and my name colored in the feed,
So that every screen agrees who I am across the whole match.

**Acceptance Criteria:**

**Given** the token set of Story 1.11
**When** the Regatta Hoist system lands
**Then** the server assigns each human a unique hue at match start (preference granted unless contended; contention = fair random draw, losers to nearest free hue) *(assignment clause superseded by Eric ruling 2026-07-23, shipped in 1.12: FCFS at join, nearest-free-clockwise on tie, seeded-random-free — see UX-DR6)*, with the color index riding the roster so every screen agrees (UX-DR6)
**And** hulls render personal hue on the outline with ~45%-value interior fill; drones stay greyscale; HUD chrome stays phosphor-functional (UX-DR7)
**And** amber/red/storm-violet/phosphor-green bands are never assigned as combatant hues, and personal-color-as-text renders via the lightened text-safe variant mechanism at 4.5:1 or better (UX-DR8)
**And** the kill feed restyles to the ratified spec: mono 14 px uppercase top-right, max 6 lines / 8 s TTL (**figures corrected 2026-08-21, Story 7.6** — `killFeed.ts:23-24`, set by the Public Register, cycle 45; was 5 lines / 6 s), vessel names 600-weight in their text-safe personal variants, drones grey, connective text secondary, long legacy names mid-ellipsized (UX-DR17).

### Story 1.13: Class Silhouettes on the Water

As a captain,
I want each class drawn as its ratified silhouette,
So that class reads by shape alone — on my hull, on enemies, and (come Epic 4) on blips.

**Acceptance Criteria:**

**Given** the shared silhouette geometry from Story 1.3
**When** the client renders hulls
**Then** all three classes draw at identity-board geometry in the shared linework language, consistent everywhere a hull appears (water, class card, results)
**And** PvE drones keep the legacy chevron verbatim — a fourth silhouette no player class wears (UX-DR9)
**And** every truesight combatant hull wears its nameplate: callsign in the hud-micro register, personal color as its text-safe variant, drones tagged "DRONE" in drone grey; never on blips or radar paints; fading with truesight resolution (UX-DR22's truesight scope — the reveal scope lands in Story 5.3)
**And** rendered silhouette and server hitbox derive from the same shared geometry (the "silhouette IS the hitbox" contract holds by construction).

### Story 1.14: Home & Class-Select Chrome

As a new player,
I want the home page and class-select layer from the ratified mocks,
So that one glance tells me what I'll sail and SET SAIL is one press away.

**Acceptance Criteria:**

**Given** the ratified home mock (`home-class-picker-1.html`)
**When** the DOM chrome is rebuilt
**Then** home renders over the live ambient CIC canvas with wordmark, callsign field (14-char cap), Class Chip, Color Hoist (20 swatches, preference caption — never implying claim/lock), amber Primary Button with mode/class sub-line, How-to-Play link, server status, settings gear (UX-DR25)
**And** the class-select layer shows the three Class Cards on a horizontal rail (silhouette box, SPEED/TOUGHNESS/TURNING pips with values derived from Story 1.3's CONFIG envelopes — real numbers, not placeholders; Eric wants pips as a balancing aid (resolves UX open question #13), two special-slot rows keyed Q/E) *(card anatomy superseded post-merge 2026-07-24: fantasy line + GUN row REJECTED)* plus the dashed ghost card; keys 1–3/arrows highlight, Enter picks, ESC closes without change (UX-DR26)
**And** first-run class select pushes no default — three cards, forced meaningful choice, with the Torpedo Boat card pre-focused for keyboard flow (ruled 2026-07-19)
**And** connection failure reports plainly on the status line, never a dead screen.

## Epic 2: The New Economy (+ New Controls)

Level up mid-match and spend on boons that visibly and audibly change your ship, on the new Q/E/R/F + Space-hold control scheme — with the settings overlay and committed accessibility options. Story-order rule: controls + settings (2.1–2.4, fully designed) are front-loaded; the design-heavy boon work (2.5–2.10) follows, so a catalog stall can never block the ratified scheme.

### Story 2.1: The New Input Scheme

As a captain,
I want the Q/E/R/F + Space-hold control scheme with clean browser hygiene,
So that my left hand helms, my right hand fights, and no keypress ever betrays me.

**Acceptance Criteria:**

**Given** the current 1/2/3 weapon keys and CTRL spend chord
**When** the fixed v1 bindings replace them
**Then** Q/E/R map to the loadout slots — Q/E = the two class-special slots, R = the pickup/extra slot (inert while empty; what fills it determines how it operates) — with weapons switch-to and abilities activate-immediately, while F is reserved for a future feature, not a slot key (re-ruled by Eric 2026-07-21 during Story 1.6; supersedes the earlier Q/E/R/F four-slots-top-to-bottom mapping), W/S taps step the telegraph ±1 detent (hold does not repeat), A/D holds the rudder, Z/X + wheel zoom the camera, ESC closes the topmost surface (else opens settings), Enter confirms contextually, M mutes (UX-DR31)
**And** SPACE-hold governs the refit window (hold opens, release dismisses — no toggle option exists); while held, Q/E/R/F are suspended and the helm stays live
**And** a number key's meaning is evaluated against Space's state at its own keydown; for ~150–200 ms after Space release, number keys resolve as refit-or-nothing — the closed-window spend behavior is deleted
**And** every bound key is preventDefault-ed at a single keydown chokepoint (including Space page-scroll), contextmenu is suppressed on the canvas, and a focused DOM overlay or text input suppresses keyboard from the sim while the sim never pauses (typing "wasd" in the callsign field steers nothing) (UX-DR32)
**And** all key glyphs render in the one mono key-chip family (UX-DR33).

### Story 2.2: The Hotbar

As a captain,
I want four hotbar slots that show my whole fit at a glance,
So that ready/selected/cooling/denied state is legible mid-knife-fight.

**Acceptance Criteria:**

**Given** the loadout of Epic 1 and the keys of Story 2.1
**When** the bottom-left hotbar renders
**Then** four 54 px Afterimage slots (1px outline, transparent fill, water shows through) stack vertically with key glyphs, name + quick-info labels — and the full state grammar: ready weapon (soft phosphor), ready ability (brighter + chamfer), selected (amber outline + inset wash + filled key chip — dual-coded), cooling (dimmed icon, conic perimeter track, seconds readout), activated flash (one ≤ 80 ms phosphor pop), empty ("— awaiting refit —" dashed), denied (80 ms red edge pulse + icon flash) (UX-DR11)
**And** the ammo badge appears only on systems storing > 1 round, counting down on fire and up on reload (UX-DR12)
**And** the slot tooltip on hover shows name, interaction class, description, and the full accrued-boon list; slots compress accrued boons to `◆n` in quick-info (UX-DR13)
**And** with zero accrued boons the tooltip renders absence — no divider, no placeholder rows (cold states render as absence, not placeholders)
**And** reload progress ticks on every slot regardless of selection.

### Story 2.3: Settings & Accessibility Options

As any player — including colorblind, motion-sensitive, and hard-of-hearing captains,
I want the committed v1 settings persisted locally,
So that the game meets me where I am without an account.

**Acceptance Criteria:**

**Given** the settings surface (gear on home AND non-pausing ESC overlay in match; modals never stack)
**When** settings are changed
**Then** motion/shake (full/reduced/off — reduced halves flash intensity; overrides every juice rule), UI scale (90/100/125%, 125% gated to viewports ≥ 1600 px, scaling Pixi HUD + DOM HUD while port chrome follows browser zoom, no mono type below 9 px post-scale), colorblind assist (family-distinct palette regrouping the 20 hues into ~8 separated families + boosted blip outlines + raised minimum decayed-blip opacity), master/effects volume, mono-audio, and mute all take effect live and persist in localStorage (UX-DR34)
**And** colorblind-assist acceptance: color families distinguishable under simulated deuteranopia at blip scale
**And** the overlay lists all bindings view-only (the scheme's in-match self-documentation) (UX-DR28)
**And** no accessibility setting is reachable only mid-match.

### Story 2.4: Own-Vitals Cluster & Telegraph Restyle

As a captain,
I want my HP, heading, speed, rudder, and telegraph in the ratified Afterimage register,
So that my own state reads in one glance without a cheap panel in sight.

**Acceptance Criteria:**

**Given** the v2 composite mock
**When** the bottom-right cluster renders
**Then** the HP rail climbs the cluster's right side mirroring the XP rail (phosphor ≥ 50% → amber < 50% → damage-marker < 25%; opacity-breathing pulse accelerating from ~0.5 Hz, hard-capped at 1.1 Hz; `HULL n/n` mono header) (UX-DR15)
**And** HDG/KTS render mono 22 px tabular with muted unit suffixes, the rudder track shows the amber position tick, and the 9-detent telegraph ladder shape-codes ordered-vs-actual (hollow rung marker vs solid needle — never color alone)
**And** W/S and A/D key glyphs sit at the gauge extremes and fade permanently after the first few successful inputs
**And** no filled panel appears behind any of it — floating linework only.

### Story 2.5: Boon Effect Engine (Two Homes + Hooks)

As a captain,
I want boon effects applied through exactly two mechanisms,
So that any future catalog — including a heal — works on both sides without prediction desync.

**Acceptance Criteria:**

**Given** `shared/src/sim/boons.ts` (catalog + `BoonEffect` descriptors) and `hooks.ts` (behavior hook registry)
**When** a boon is applied to a ship
**Then** `stat` effects flow only through `effectiveStats()`, `slotFill`/`slotReplace` effects mutate loadout slot state in the one structure, and `behavior(hookId, params)` effects execute named hooks implemented once in shared/ (AR4)
**And** the sim-parity property suite iterates `HOOK_REGISTRY` — a hook cannot be registered without parity coverage (the hook purity law)
**And** test boons exercising all four effect kinds prove the engine end-to-end (catalog contents arrive in Story 2.7)
**And** applying a boon touches no path outside these two homes.

### Story 2.6: XP Tick & Kill Bonuses

As a captain,
I want to level passively every minute and faster through kills,
So that I always grow — and hunting grows me faster.

**Acceptance Criteria:**

**Given** a live match
**When** time passes and kills land
**Then** passive XP accrues at ~1 level/minute (CONFIG design target), an opponent kill grants 1 full level, and PvE tier fractions (¼/⅓/½) are wired as CONFIG hooks (fleets themselves arrive in Epic 5) — damage grants zero XP (FR18)
**And** each level-up banks a point, wraps the XP rail, increments the banked-level chip (breathing 2.4 s, decaying to static after ~10 s, re-arming on new bank or Space touch, hidden at zero), and fires a toast (UX-DR12, UX-DR23)
**And** XP/level/bank state is self-private on the wire (never rides on contacts)
**And** the "1 LEVEL BANKED / HOLD SPACE TO REFIT" cue line appears with the chip.

### Story 2.7: Offers — Roll, Bank, Spend

As a captain,
I want each banked level to carry a pre-rolled 4-boon offer I spend in the refit window,
So that my build grows mid-fight on my schedule, and the offer never lies to me.

**Acceptance Criteria:**

**Given** a level banking
**When** the offer is rolled
**Then** it contains 4 boons from distinct categories, rolled at earn-time on the decorrelated RNG stream — reopening never rerolls, and banked offers never expire (FR19)
**And** holding SPACE shows the four 216 px refit cards in the below-center band (never occluding listening ring or own hull; never wrapping), with queue pips + dashed ghost edge for waiting offers; the hotbar dims to 38% (UX-DR14)
**And** pressing 1–4 while held spends server-authoritatively: the latch dims cards in flight; on reject/timeout the latch releases with the denied pulse and the level stays banked (FR23)
**And** spending the last banked level closes the window; release always closes it
**And** the whole flow works with test boons before the real catalog lands.

### Story 2.8: Boon Catalog v1 (dedicated design work with Eric)

As a captain,
I want a catalog of qualitative, build-defining boons — including every class ability as an off-class offer,
So that my promise grows into a build that's mine, and the legacy stat-stacks die.

**Acceptance Criteria:**

**Given** the boon engine (2.5) and offer flow (2.7)
**When** catalog v1 is designed WITH ERIC (contents are game-design decisions — categories, names, effects, off-class weighting) and implemented as data in `BOON_CATALOG`
**Then** boons are Hades-style qualitative changes (not stat multipliers), every class-specific ability appears in the offer pool filling/replacing the extra slot (FR21) — including the smoke screen, orphaned from the Torpedo Boat as pool content (2026-07-19) — and off-class weighting is a CONFIG tunable; catalog scope covers the three beta kits and follows the GDD's Hades-hammer model (slot-mapped choices, slot-4 equipment logic, variant mutations as upgrades never starting kit; the GDD's stat-vs-qualitative tension is settled during this story)
**And** the 14 legacy stat upgrades are stripped wholesale — the interregnum ends here (FR20)
**And** the heal question stays open: the catalog neither includes nor forecloses a heal (the `behavior` path and reversible lifecycle already accommodate one)
**And** all boon copy is drafted (placeholder copy from mocks is not canon) and the boon glossary content exists for the How-to-Play page (Epic 7 surfaces it).

### Story 2.9: The Build Must Be Felt

As a captain,
I want every boon to land with audio, hull visuals, and on-water behavior,
So that promise + growth is a ship changing — not a spreadsheet.

**Acceptance Criteria:**

**Given** any boon in catalog v1
**When** it is fitted
**Then** it produces an audible cue (WebAudio, mute-aware), a visible hull/slot change, and its behavioral effect on the water (FR22)
**And** the slot tooltip's accrued-boon list reflects it immediately (`◆ Name` + effect line)
**And** a fit-check pass over the full catalog confirms no boon is presentation-silent
**And** enemy builds stay invisible: nothing about another ship's boons rides the wire beyond observable behavior (upgrade events remain self-private).

### Story 2.10: Economy Batch-Sim Harness

As the designer (Eric),
I want drone-lobby batch simulations of the XP economy,
So that tick and kill-bonus tuning is evidence, not vibes — before any human playtest.

**Acceptance Criteria:**

**Given** `server/scripts/batchSim.mjs` (the triple-duty harness's first duty)
**When** it runs headless drone lobbies over the real sim
**Then** it reports level curves, kill-bonus distributions, and time-to-N-boons across match lengths for tunable CONFIG inputs (AR18)
**And** runs are seeded and reproducible (NFR5)
**And** its output directly informs at least one committed tuning pass of FR18's values before the first human playtest
**And** the harness structure leaves clean seams for its later duties (load test, bot-vs-bot evaluation).

## Epic 3: The Ring

A full match has its designed pacing arc: three legible ring groups with a minute rhythm, closing at ~12:00 to the Endgame Guarantee ring.

### Story 3.1: Phased Zone Timeline

As a captain,
I want the storm to close in three legible ring groups instead of one continuous shrink,
So that every match has the designed rhythm: hunt, plan, run, fight.

**Acceptance Criteria:**

**Given** the current single-shrink zone in `shared/src/sim/zone.ts`
**When** the phased timeline replaces it
**Then** three ring groups of ~4 minutes each run the minute rhythm — (1) clear seas, (2) reserved supply-drop slot (a structural no-op with zero HUD footprint), (3) next ring revealed, (4) ring closes — reaching full closure at ~12:00 (all values CONFIG design targets)
**And** the storm deals damage only (reference 4 hp/s) and never blinds any sensor tier (FR24)
**And** the timeline is pure shared sim (both sides compute identical ring state from match clock; zone tests updated)
**And** the batch-sim harness confirms match lengths land inside ~15:00 start-to-results (NFR6).

### Story 3.2: Ring Reveal & Storm Rendering (resolves the storm-edge open question)

As a captain,
I want to see where the next ring will be the minute it's revealed, and unmistakably know when I'm in the storm,
So that "where you must be" is planning pressure, not a surprise.

**Acceptance Criteria:**

**Given** minute 3 of a ring group
**When** the next ring is revealed
**Then** the upcoming ring renders on the water distinctly from the current ring edge, and both are visible through fog at any camera zoom
**And** the storm renders exclusively in the storm violet family — fill at {storm}, on-water edge stroke and text at {storm-readout} brightness (the fill alone fails 3:1); the edge treatment (candidate: dashed stroke) is resolved WITH ERIC here, closing UX open question #7 (UX-DR5)
**And** being in the storm shows the purple vignette pulse (1.1 Hz cap) + "IN STORM" line, obeying the attention-priority tiers as they exist so far
**And** purple appears nowhere else in the game.

### Story 3.3: BR Chrome Bar

As a captain,
I want one restrained top-center line with the match state,
So that afloat count, my kills, match time, and the ring clock never cost me a glance more than they're worth.

**Acceptance Criteria:**

**Given** a live match
**When** the BR Chrome Bar renders top-center
**Then** it reads `n AFLOAT · n KILLS · T+mm:ss · RING CLOSES m:ss` — numbers phosphor tabular, labels muted, no supply-drop reservation (UX-DR16)
**And** the ring readout counts down each closure and pulses amber at exactly 1 Hz in the final 10 s
**And** during reveal phases the readout reflects the phase ("RING REVEALED" register per the mocks' voice)
**And** the bar persists through the omniscient reveal (the ratified survivor set — wired fully in Epic 5).

### Story 3.4: The Endgame Guarantee

As a captain in the endgame,
I want the final ring locked to two truesight diameters,
So that the last fight is forced but the sensor game survives to the final shot.

**Acceptance Criteria:**

**Given** the phased timeline's final ring
**When** its size is computed
**Then** the final diameter = 2 × the standard truesight diameter, derived from CONFIG's truesight value (never an independent constant — if truesight tunes, the endgame follows) (FR25)
**And** at the final ring, radar range still exceeds the ring (blips remain meaningful) and no hull is auto-visible across it (truesight does not cover the whole ring from the center)
**And** a batch-sim run at the final ring confirms matches conclude (no stalemate loop) with the game continuing past 12:00 until a winner emerges.

## Epic 4: Information Texture (GDD E6)

Fights at radar range are readable, trackable dramas instead of silent HP exchanges: listening ring, hit call, fall-of-shot, muzzle carries, wounded smoke, foghorn, the Bounty, class-legible blips — all through the Epic 1 signal registry (each feature = a row + its invariant case). Epic guardrail: information noise must never bury the hunt — closed by the gate story 4.8.

### Story 4.1: The Listening Ring

> **DEFERRED — Eric ruling 2026-08-04, re-affirmed 2026-08-21 (Story 7.6).** *"Very deferred. Sonar
> might come back in the future, but radar is plenty deep enough."* This story was never built; the
> acceptance criteria below are the record of what was specced, **not live guidance**. Consequences
> that landed elsewhere: FR13's third sensor tier is reduced to two, AR6 and UX-DR18 are dormant with
> it, the shipped bearing-grade surface is the **foghorn chevron** (Story 4.5), UX-DR36's mono-audio
> backstop is each cue's own visual twin instead of the ring, and Story 4.8's Tier-1 attention set is
> the low-HP rail pulse + live denied pulse with no listening channel. See
> `implementation-artifacts/bmad-dev-auto-result-4-1-listening-ring-deferred.md`.

As a captain,
I want hull microphones feeding a bearing-only compass rose around my ship,
So that a long torpedo approach is heard before it's seen — if I listen.

**Acceptance Criteria:**

**Given** the perception system
**When** the third sensor tier lands in `observe()`
**Then** listening events carry bearing + sound class ONLY — no position, no range-derivable fields — as a registry row with its invariant case (AR6); engine noise and torpedoes in the water are audible sources
**And** the HUD renders the dashed 48-pip compass rose (~half truesight radius visually) on the fog-immune chart layer, segments lighting toward noise with brightness proportional to loudness/closeness — pure intensity grammar, deliberately source-ambiguous (UX-DR18)
**And** torpedoes are heard from long distance but seen only at truesight, where the materialization treatment (pale boundary rings + wake per UX-DR20) makes pips-to-sight read as one continuous event; radar never paints torpedoes (FR7 holds)
**And** each audible class has its audio twin in the tone system (mute- and mono-aware)
**And** the ring dies with the hull (reveal survivor set).

### Story 4.2: Class-Legible Blips

As a captain,
I want radar blips that carry hull outline, speed, and heading,
So that a paint is a deduction input — what class, going where — not just a dot.

**Acceptance Criteria:**

**Given** the blip signal row
**When** a sweep paints a LOS-clear ship
**Then** the blip carries the ship's class outline, speed, and heading (FR14) — PROTOCOL_VERSION bumped for the wire change
**And** blips render outline-only (1px non-scaling stroke) at true heading with an arrowhead heading vector; class blips never below 11 px (BB 14 / ML 12 / TB 11 floor-clamped); the ML notch cuts ~3x deep in the blip path only (UX-DR10)
**And** decay ghosts cap at 3 or fewer per contact (TTL-based), and per-hue luminance floors lighten dark hues at blip/ghost scale
**And** blips fly personal colors (Variant C) with the Variant P phosphor-anonymous build flag kept; drone blips stay greyscale chevrons
**And** the perception invariants still hold: no blip outside sight or this-tick paints, and the decoy (Story 1.8) automatically carries the new fields indistinguishably.

### Story 4.3: The Gunnery Conversation

As a captain,
I want my fire to speak — splashes where I miss, a boom when I connect, a flash when anyone shoots,
So that every trigger pull makes information for someone.

**Acceptance Criteria:**

**Given** guns firing across the fog
**When** shells land, hit, or leave the muzzle
**Then** fall-of-shot splashes ({splash} expanding rings) render at my misses even in fog — bracket-and-walk fire works (FR16)
**And** the Hit Call (muffled boom + {hit-bloom} bloom) confirms my connection without revealing severity — and shooting a decoy produces none
**And** muzzle flash ({muzzle}) carries beyond truesight — shooting is being seen — masking D1's back-dated projectile spawn (the Epic 1 tie-in)
**And** each lands as its own registry row + invariant case, with projectiles still materializing at the sight boundary with no range-derivable fields (FR15)
**And** all three effects use their token colors — never phosphor-adjacent greens.

### Story 4.4: Wounded Smoke

As a hunter,
I want hurt ships to trail smoke above the fog,
So that damage is trackable prey — while exact HP stays private forever.

**Acceptance Criteria:**

**Given** a damaged ship
**When** its HP falls below the smoke threshold (CONFIG design target)
**Then** it trails {wounded-smoke} smoke visible above the fog as a registry row with its invariant case (FR16)
**And** smoke conveys hurt, never a number — no enemy HP bars exist anywhere (UX-DR24); own damage stays HUD-private
**And** smoke color never reads as a drone cluster (the warmed/darkened token)
**And** smoke respects the motion setting's reduced/off tiers.

### Story 4.5: The Foghorn (binds the key with Eric)

As a captain with feelings,
I want one button that honks,
So that silly is sanctioned — and every honk is a bearing I chose to give away.

**Acceptance Criteria:**

**Given** the unbound foghorn emote (UX open question #20)
**When** this story begins, the key is chosen WITH ERIC and added to the fixed bindings + settings reference
**Then** pressing it broadcasts a honk: every hull in earshot hears it (audio twin) and their listening rings light an arc sweep along the honk's bearing — deliberately loud on the intensity grammar (FR16)
**And** no kill-feed line appears (it's an emote), and no wire field carries more than the listening tier's bearing contract
**And** it is rate-limited so honk-spam can't flood the ring or the audio mix.

### Story 4.6: The Bounty

As the kill leader's next victim,
I want the leader to bloom on everyone's radar and be worth extra XP,
So that the strongest player is the one player who can't hide.

**Acceptance Criteria:**

> **SUPERSEDED 2026-08-21 (Story 7.6) — Eric rulings 2026-08-10, epic-4 amendments 216-227.** The
> story SHIPPED, but **without any position disclosure**: the Bounty Bloom was deleted end to end,
> which strikes FR17's *"sanctioned non-sweep radar paint"* clause and retires UX-DR19. The criteria
> below are the pre-ruling record; the shipped behaviour is stated after each.

**Given** a match with a current kill leader
**When** the throne changes hands on a STRICT OVERTAKE of captain-only kills (a tie never transfers it)
**Then** ~~the leader blooms on every player's radar at true position — an expanding ring (1 to 3 px, ~2 s decay) in their personal color around their class blip, visually distinct from sweep paints (FR17, UX-DR19)~~ — **STRUCK.** Shipped: **identity only**, published as `ArenaState.bountyId`, which discloses nothing a client could not already derive from the roster's per-player kill counts. No paint, bloom, ring, bearing, range or area, ever
**And** ~~it lands as a registry row explicitly marked as the one sanctioned non-sweep radar paint, with its invariant case codifying the exception~~ — **STRUCK.** No seventh declared exception to the master perception invariant was needed; the count still stands at SIX (`sp`, `hc`, `mz`, `sunk`, `sm`, `fh`)
**And** killing the bounty holder grants the extra XP (`CONFIG.bounty.killLevels`, +1) through the Epic 2 `grantXp` pipeline — **shipped as written**
**And** ~~the feed announces "BOUNTY: <NAME>" on activation, and the bloom has its audio twin~~ — **RESTATED.** The player-facing name is **KILL LEADER**; the `BOUNTY: ` label is retired. Shipped: a persistent chrome-bar `☠︎ <NAME>` register in the leader's text-safe hue, a `☠︎` mark riding the leader's name in any feed line (as killer OR victim) with the claim register `☠︎ <NAME> IS THE NEW KILL LEADER`, and a `YOU ARE THE KILL LEADER` toast + the `bounty` audio cue when the throne lands on you. Internal naming (`CONFIG.bounty`, `bountyId`, `bounty.ts`, the `bty` wire key) is deliberately unchanged — this was a copy ruling, not a rename.

### Story 4.7: The Real-Time Sound Map (design work with Eric)

As a captain playing by ear,
I want the full real-time sound design — with every audio event twinned to a visual,
So that audio is a real sensor and no captain is locked out by hearing.

**Acceptance Criteria:**

**Given** the 13 existing tones and Epic 4's new events
**When** the sound map is designed WITH ERIC (audio is a sensor — this is game design; closes UX open question #8)
**Then** the deliverable carries the two-column audio-event to visual-twin table, and no audio event ships without its row (UX-DR36)
**And** the new events land as tones: listening-ring grammar, hit call boom, foghorn, bounty, low-HP sting, and the deferred denied tone — WebAudio only, mute- and mono-aware, respecting effect volume
**And** every tone passes the twin-walk: cover the speakers and the visual carries it; cover the screen region and the tone carries it.

### Story 4.8: Attention Priority & the Readability Gate

As a captain on a busy screen,
I want the HUD's animated channels arbitrated by threat priority,
So that at the climax, amber still means "look here" and the hunt is never buried.

**Acceptance Criteria:**

**Given** all Epic 4 channels plus the HUD's existing animations
**When** multiple channels are active
**Then** Tier 1 (pip surges, denied pulses, HP pulse < 25%) always animates; Tier 2 (final-10s ring pulse, storm vignette) holds at its lit keyframe while Tier 1 is active; Tier 3 (chip breathing, toasts, XP wrap) freezes at its dim keyframe while any higher tier is active; only the highest-tier active amber channel pulses (UX-DR35)
**And** the aggregate photosensitivity budget holds: no element or region exceeds 3 flashes/s regardless of stacked compliant events; same-source flashes share the 300 ms floor (NFR13)
**And** the epic guardrail is verified: a squint-test on a staged worst-case fight (multiple contacts, torpedoes inbound, storm closing, bounty active) confirms threat channels read first — the documented readability check every E6 feature must pass
**And** all Epic 4 effects have been costed against the render budget on the reference device as they landed (per-epic budget DoD).

### Story 4.9: The Eighths Ladder

As a captain,
I want every sensor boundary to sit on one ruler measured from my hull,
So that "how far can I see it" has a single answer I can hold in my head instead of five unrelated numbers.

**Design contract:** amendments 112-118 in `_bmad-output/implementation-artifacts/epic-4-context-amendments.md`, and amendment 113 in particular. Those amendments are the rulings; a spec derives from them and reports any conflict rather than resolving it.

**Acceptance Criteria:**

**Given** `CONFIG.vision`
**When** the ladder lands
**Then** INTEL RANGE is the whole ruler and radar range is its full extent (8/8); every sensor boundary derives as an eighth of it and stays SIGHT-anchored exactly as `radar` and `muzzleFlash` already are — 7/8 = `SIGHT * 1.75` (577.5u), 5/8 = `SIGHT * 1.25` (412.5u), 4/8 = `SIGHT` (330u), 3/8 = `SIGHT * 0.75` (247.5u) *(superseded in part, epic-7 amendment 31, cycle 119: the `intelRange` card that scaled this ruler is deleted — the ladder and its fractions here are unchanged, but radar range is now fixed at base for every player, not player-widenable)*
**And** muzzle-flash carry MOVES from 6/8 to 5/8 (`SIGHT * 1.5` → `SIGHT * 1.25`, 495u → 412.5u), and because amendment 42 deliberately reuses that one constant rather than forking a fourth, WOUNDED SMOKE reach moves with it — this is intended, Eric ruled the band as "muzzle/smoke"
**And** the foghorn's volume tiers, which derive from `max(1.5 * sight, muzzleFlash)` (amendment 53), are re-examined against the new value so an intel build still hears farther and a dazzle still cannot deafen
**And** mines and incoming torpedoes gain their own DETECT range at 3/8 (247.5u), replacing the truesight gate they share today via `pointSighted` in `server/src/game/signals.ts` — Eric's rationale of record is that both weapons need the buff, and a per-weapon `detectRange` stat is a possible future, not this story
**And** SHELLS DO NOT MOVE: they keep materializing at the truesight boundary (a torpedo is a wake just under the surface, a shell is in the air), so this story narrows an existing gate rather than widening a rule
**And** the constraint tests in `shared/src/__tests__/zone.test.ts` are updated to pin the NEW derivations and the full ordering `detect < sight < muzzleFlash < radar`
**And** `PROTOCOL_VERSION` is bumped if and only if a stale client would misrender the change — assessed during the spec, never assumed either way.

### Story 4.10: The Physical Return Model

As a captain,
I want the scope's three colours to fall out of one physical model instead of a lookup table,
So that a strong echo looks strong for a reason, and objects nobody wrote a rule for still paint correctly.

**Design contract:** amendments 105, 106 and 118. Cycle 60 of the radar physics arc (amendment 111).

**Acceptance Criteria:**

**Given** the `return`-grammar heatmap
**When** a paint is stamped
**Then** intensity comes from ONE model — a per-material reflectivity coefficient × a falloff chosen by the target's GEOMETRY (point 1/d⁴, surface 1/d³, volume 1/d²) — and colour stays INTENSITY, never category (amendment 105); the coefficient table in amendment 106 is an explicit handwave and is expected to be tuned, not adopted
**And** the falloff is CALIBRATED so a mid-size hull crosses red→blue at 7/8 intel range (577.5u), with the crossover emerging from the curve — a range threshold branch anywhere in the paint path fails this AC (amendment 118) *(the `intelRange` card that once varied radar range is deleted — epic-7 amendment 31 — so this crossover is now a fixed 577.5u for every player, not a per-build target)*
**And** coastline return strength reads terrain HEIGHT from the cycle-59 raster, so a low mudflat and a steep headland no longer paint identically
**And** surf paints a weak fringe along the seaward face of the coastline polygon — pure client presentation, no server involvement and no wire field, the same posture island returns already hold
**And** sea clutter paints as a weak near-ship haze, its near-field concentration falling out of the surface falloff rather than a hand-placed radius
**And** the storm's closing wall paints as a volume return
**And** it is CLIENT-ONLY: no wire change, no server change, `PROTOCOL_VERSION` unchanged, and the `silhouette` grammar untouched
**And** per-frame cost is measured at both zoom extremes on the reference device and reported, not assumed (the standing rule from amendment 99).

### Story 4.11: Height-Aware Radar Shadows

As a captain,
I want islands to cast real radar shadows whose length depends on how tall they are and how close I am,
So that terrain is something I read and use, not a wall that deletes contacts.

**Design contract:** amendments 102, 104, 107, 114, and the resolution of open amendments 103 and 109. Cycle 61 of the radar physics arc (amendment 111).

**Acceptance Criteria:**

**Given** the cycle-59 height raster and max-height pyramid
**When** shadowing lands
**Then** occlusion stops being binary: `shadowLength = (radarRange² / 4) · (1 − h₀/H) / d₀`, infinite when `h₀ ≥ H`, with `R` and `H` FIXED tuning constants chosen so the horizon lands on intel range — never derived from a map's terrain distribution (amendment 114) *(the `intelRange` card that once widened this horizon is deleted — epic-7 amendment 31 — so the horizon is now fixed at base radar range for every player)*
**And** the formula lives in exactly ONE shared pure function, called by BOTH `server/src/game/signals.ts` and `client/src/render/radarHeatmap.ts`; a second implementation is a desync or a leak, and this is the story's central architectural constraint
**And** the shadow edge is SOFT: a hull is masked from the waterline up, so returns fade through the weakest band rather than cutting at a line (amendment 104)
**And** the shadow RENDERS, and renders as NO DATA rather than as empty water — a wedge drawn as clear sea is a lie that can hide a battleship in a region the player was shown as safe
**And** ships never shadow ships; only terrain occludes, and that behaviour is DESIGNED rather than omitted (amendment 107)
**And** open amendment 103 is RESOLVED — radar range either derives from the horizon or stays a literal — and whichever is chosen, the pin `2RH = radarRange² / 4` is a BUILD-FAILING assertion, because `radarRange` drives `gun.rangeU` / `cannon.rangeU` / `starShells.rangeU` and an unpinned `R` would let a shadow-feel tweak silently rebalance every gun in the game
**And** the server cost is MEASURED, not assumed: at `sweepRpm` 15 the beam advances ~4.5° per tick, so only the swept wedge needs marching (~9 rays per observer per tick at half-degree spacing) and the pyramid exists so open water skips cheaply — budget it on the reference device
**And** the master perception invariant still holds: nothing reaches a client that its sight or this-tick paints have not legitimately revealed.

### Story 4.12: Radar Wakes

As a captain,
I want a ship's wake to paint on my scope,
So that I can find a track with nothing attached to it and work out which way it ran and how long ago.

**Design contract:** amendments 109 and 110. Cycle 62 of the radar physics arc (amendment 111).

**Acceptance Criteria:**

**Given** ships under way
**When** the sweep crosses a wake
**Then** the wake paints as a weak SURFACE return under Story 4.10's model, carrying course and recency but NO identity
**And** open amendment 109's fork is resolved EXPLICITLY, with the choice and its perception consequences recorded — a client-synthesized trail behind paints the client already holds (no wire, no server, and a wake never outlives its ship), versus server-owned wake state with its own lifetime (a genuinely new information channel, a new wire row, and a new perception surface)
**And** if the server-owned option is taken, wake is a declared signal-registry row with its own independently reimplemented invariant case, and nothing on the wire identifies the ship that made it
**And** the on-water wake render is extended per Eric — longer wakes, and displaced water at the hull sides
**And** TORPEDO wakes stay OUT (amendment 110): `CONFIG.torpedo`'s "Never painted by radar" is unchanged by this story, and reversing it is a balance ruling Eric owns separately
**And** the perception invariants still hold.

## Epic 5: The Living Ocean (GDD E4)

The water itself creates stories — fog banks, hemisphered whirlpools, huntable PvE fleets — and dying becomes learning: sinking window, omniscient reveal, results.

### Story 5.1: Lifecycle State Machine & STEP_ORDER Registry

As a captain,
I want ship life-and-death as an explicit reversible state machine inside a data-declared tick order,
So that sinking, healing, whirlpools, and every future sim step have one legible home.

**Acceptance Criteria:**

**Given** the current boolean-ish alive/dead handling
**When** `shared/src/sim/lifecycle.ts` lands
**Then** ship lifecycle is the discriminated union `alive | sinking(since) | sunk(at)` with transitions validated in one place and `sinking -> alive` a reserved legal transition (future heal — never dead code, covered by a transition test) (AR9)
**And** `world.step()` iterates a named `STEP_ORDER` array — steps are data; inserting one is a one-line reviewable edit (AR8)
**And** the win predicate in `match.ts` becomes one predicate over lifecycle states
**And** all existing sim behavior is unchanged (pure refactor; tests green).

### Story 5.2: The Sinking Window (resolves the sinking-activation policy with Eric)

As a sinking captain,
I want five seconds of ritardando with my guns still live,
So that I go down shooting — and maybe take my killer with me.

**Acceptance Criteria:**

**Given** a ship reaching 0 HP
**When** it enters `sinking`
**Then** the hull decelerates to a stop over ~5 s (CONFIG design target) as a STEP_ORDER step; helm inputs are accepted but decay; fire/aim inputs stay live (FR32)
**And** equipment activation routes through the single sinking gate — the policy (which equipment may fire while sinking) is resolved WITH ERIC here, closing the architecture's one TBD
**And** provisional win semantics hold: sinking ships stay win-eligible until fully sunk; if all remaining participants are sinking, the later sinker wins; same-tick mutual destruction = draw (D4 — revisit stays cheap: one predicate)
**And** the crimson sink ring renders and the sinking ship remains fully perceivable (it's still a participant, still a target)
**And** invariant tests cover perception + input validation during sinking.

### Story 5.3: Omniscient Reveal & Results (resolves the reveal-zoom motion exemption)

As a sunk captain,
I want to finally see everything, then read my results and get back to port in two presses,
So that losing converts into learning and the next match is seconds away.

**Acceptance Criteria:**

**Given** my ship fully sinks
**When** the omniscient reveal plays
**Then** fog drops, the camera zooms out to the whole map, and every revealed ship wears its nameplate — extending the truesight nameplates that have lived since Story 1.13 to every hull on the water (UX-DR22's reveal scope)
**And** the reveal HUD survivor set holds: BR Chrome Bar + Kill Feed persist; hotbar, XP rail, chip, own-vitals, and listening ring die with the hull; only Enter/click proceeds (UX-DR38)
**And** whether the reveal zoom is exempt from the motion setting is decided WITH ERIC (closes UX open question #25)
**And** the results modal shows kills, placement, time afloat, and accrued boons + last offer reviewable, with the single amber RETURN TO PORT action (Enter or ESC) — no re-queue here, no dead spectate button (FR33, UX-DR27)
**And** leaving lands on home with SET SAIL one press away, routing through `requestAdBreak()` (the Story 0.4 seam).

### Story 5.4: Fog Banks

As a hunted captain,
I want fog banks that trade my sight for my visibility,
So that blindness bought with blindness is a real tactical purchase.

**Acceptance Criteria:**

**Given** map generation
**When** fog banks are seeded (frequency/size as CONFIG design targets; deterministic from the map seed — FR26 extension)
**Then** inside one, my truesight radius shrinks (CONFIG target) and I vanish from others' truesight — while radar may still paint me (FR28)
**And** the perception change is a visibility-predicate modification with invariant coverage (never a client-side effect)
**And** fog banks render distinctly from the fog-of-war composite so the trade is legible before I enter
**And** own-ship prediction stays correct across the boundary (shared-sim parity).

### Story 5.5: Whirlpools (feel treatment designed with Eric)

As a captain crossing strange water,
I want whirlpools that carry and turn my hull by hemisphere-honest spin,
So that captaining gets more interesting — and the observant learn a secret.

**Acceptance Criteria:**

**Given** a match World
**When** it initializes
**Then** it secretly rolls northern or southern hemisphere (N = CCW, S = CW) — stored in World state, never in the map seed or on the wire (AR14/AR15); whirlpools are rare (CONFIG target) and placed deterministically
**And** `shared/src/sim/whirlpool.ts` implements the current: crossing hulls are carried along the circular flow (with = faster, against = slower) and their heading rotates with the spin; exit from any side; no suction (FR29) — shared math, so own-ship prediction holds while inside
**And** the current applies as a STEP_ORDER step, and touching a whirlpool reveals the hemisphere only through observed motion
**And** the on-water render/feel treatment is designed WITH ERIC (closes UX open question #23) within the token palette
**And** sim-parity property tests cover the whirlpool math.

### Story 5.6: Roving PvE Fleets

As a captain between fights,
I want huntable drone fleets roving the ocean in three tiers,
So that finding prey is part of the sensor game and my XP has a second faucet.

**Acceptance Criteria:**

**Given** a match in any mode
**When** PvE fleets spawn (counts/composition as CONFIG design targets)
**Then** three tiers exist — common small / uncommon medium / rare large, by HP — each worth its FR18 XP fraction through the Epic 2 hooks (FR30)
**And** fleet ships carry a basic gun on a long cooldown fired only in self-defense (the cheap threat-check tier: react to being hit or truesight proximity — never full `observe()`, never hunting) — driven through the same input pipeline as every ship (FR37)
**And** fleets rove the ocean (waypoint drift as a STEP_ORDER step), render as greyscale legacy chevrons at hull and blip scale, and tier reads by size (richer tier language stays an open question — noted, not blocking)
**And** drones are never participants: the win check ignores them entirely (formal multi-mode coverage lands in Epic 6)
**And** the perf budget holds with full fleets present (they're part of the reference scenario).

> **Drone rescale/rebalance (Eric, 2026-07-21, ruled during Story 1.6):** the pinned drone envelopes (small 46 / medium 38 / large 30 — byte-for-byte the retired prototype blocks) predate the 1.6 hull-speed rescale (TB 45 / ML 40 / BS 35), leaving droneSmall the fastest hull afloat. Rescale and rebalance the drone kinematics/HP against the new class envelopes in this story (design targets resolved WITH ERIC; the shipClasses identity test's drone table updates deliberately with it).

## Epic 6: Honest Lobbies & Modes (GDD E5)

Two real modes with honest matches: no bot-fill, min-2 fill-or-timer, cap 20, roster-scaled maps, Solo vs AI with real combat bots, queue-liveness menu, reconnection UX. Architecture stake: Solo vs AI is the launch-day first match for most players — bot quality sits on the retention critical path, never fallback filler.

### Story 6.1: Queue-Based Lobbies

As a captain,
I want honest standard lobbies — minimum two humans, fill-or-timer, never a bot in disguise,
So that a "player" in my match is always a person.

**Acceptance Criteria:**

**Given** the 0.17 substrate
**When** `StandardQueueRoom` lands (D6)
**Then** a match arms at 2 human captains and starts on fill-or-timer (timer as CONFIG design target), capped at 20, with seat reservation into the arena room
**And** zero bot-fill exists in Standard — roving PvE fleets are world content, never roster fill (FR34)
**And** joining is pure quick play: no skill matching, no parties, no ranked
**And** arena logic never forks on mode — the mode is entirely a queue choice
**And** no code path assumes same-process room co-residency (D8 holds through the queue layer).

### Story 6.2: Roster-Scaled Oceans — CANCELLED 2026-08-15

> **CANCELLED by Eric ruling, 2026-08-15** — *"We won't be scaling the map size."* The ocean stays a
> fixed 2800u-radius disc at every roster. FR27's map-size clause closes as won't-do; its spawn-ring
> clause already ships and was verified at the gate (spawn separation stays above radar range at every
> roster size 2-20). The story number is retired, not available for pickup, and reviving it needs a
> fresh ruling. **Note for anyone reading the AC below:** the roster-scaling machinery it describes is
> already fully plumbed and has never done anything — `mapRadius(cap)` is always evaluated at
> `cap == capRef`, so it has only ever returned `baseRadius`. Full record with the measured evidence:
> `epic-6-context-amendments.md` amendments 11-12, and
> `bmad-dev-auto-result-6-2-roster-oceans-questions.md`.

As a captain in a 4-player match,
I want an ocean sized for 4 — not for the 20 who never came,
So that every match density is honest.

**Acceptance Criteria:**

**Given** a lobby reaching countdown
**When** the map seed and generation parameters are derived
**Then** map size scales from the actual roster at countdown (scaling curve as CONFIG design target) — no ghost oceans (FR27)
**And** spawns remain outer-ring, max-min mutual distance, island-clear at every roster size (property test across sizes 2–20)
**And** both sides still rebuild the identical map deterministically from the seed (islands, fog banks, whirlpool placements)
**And** the phased ring timeline (Epic 3) scales coherently with map radius down to the same Endgame Guarantee diameter.

### Story 6.3: The Participants-Only Win Check

As a captain,
I want the win check to count only match participants — in every mode,
So that I never have to exterminate the wildlife to claim my crown.

**Acceptance Criteria:**

**Given** the lifecycle-based win predicate (Story 5.1)
**When** it is formalized across modes
**Then** participants are: human captains (Standard) / the human + AI combatants (Solo vs AI); PvE fleet ships are never participants, can never win, and never need to be destroyed (FR31)
**And** the last participant afloat (per D4's sinking semantics) wins, with tests covering: last human standing among live drones, all-participants-sinking, and the same-tick draw
**And** win/draw results flow correctly into reveal, results modal, and `match.end` telemetry in both modes.

### Story 6.4: Combat-Bot AI

As a solo player,
I want AI opponents that genuinely play the battle royale — and structurally cannot cheat,
So that my first match against bots is a real hunt, not target practice.

**Acceptance Criteria:**

**Given** `server/src/game/ai/` (utility.ts + botDriver.ts)
**When** a combat bot acts
**Then** its ONLY world knowledge is `perception.observe()` output (the same function client frames use — wallhacking is structurally impossible) and its intent enters through the same validated input pipeline (FR36, FR37; D5)
**And** bots observe at a staggered ~250 ms cadence (round-robin across ticks) — a fairness knob, with worst-case cost at or below a full human lobby
**And** utility scoring drives hunt / position / strike / evade / storm-avoid over contacts + blips, and bots use their class loadouts (fire arcs, specials, refit spending)
**And** the `ai/` import boundary is enforced (lint): perception + inputs only, never World internals
**And** bot quality is measured, not felt: the batch-sim harness's third duty — bot-vs-bot evaluation scored on kill distributions, match lengths, storm deaths (AR12).

### Story 6.5: Solo vs AI Mode

As a solo player at launch population zero,
I want a full battle royale against AI captains one click away,
So that there is always a real game — day one, 3 a.m., empty server.

**Acceptance Criteria:**

**Given** `SoloVsAiQueueRoom`
**When** I queue Solo vs AI
**Then** the lobby fills to cap with AI combatants (1 human + 19 bots) who pick classes and personal colors like players and fight the full BR (FR35)
**And** PvE fleets, the storm, the economy, and the win check all run identically to Standard (the arena never knows the mode)
**And** bots read as combatants everywhere (class silhouettes, personal colors, nameplates, kill feed) — only drones are greyscale
**And** the mode completes end-to-end: queue → countdown → live → win/loss → reveal → results, verified by a headless smoke.

### Story 6.6: Mode Select & Queue Liveness

As a player on the home page,
I want to pick my mode and see honest queue vitality,
So that I never sit in a dead queue wondering if the game is broken.

**Acceptance Criteria:**

**Given** the home page (Story 1.14)
**When** modes render
**Then** Solo and Solo vs AI are both offered minimally (mode chrome grows only when more modes exist), the Primary Button sub-line always states the shown mode + class, and the pick persists in localStorage (UX-DR25)
**And** the menu surfaces queue liveness — player counts / wait honesty — and steers toward Solo vs AI when Standard is empty (the D6 dead-queue mitigation)
**And** the waiting room shows "AWAITING CAPTAINS n/2" truthfully with the full weapons-safe HUD (UX-DR30)
**And** fill-or-timer state is visible (the room never lies about why it's waiting).

### Story 6.7: Reconnection UX

As a captain who just dropped,
I want a clear reconnecting experience on both ends,
So that a wifi blip reads as a blip — not a mystery death.

**Acceptance Criteria:**

**Given** the Story 0.2 reconnection mechanics
**When** the full UX lands
**Then** the dropping client shows a "RECONNECTING" banner (status register) with auto-reconnect attempts, and successful resume returns seamlessly to the live HUD
**And** the grace window and abandon-after-timeout (a never-returning captain's ship fights on until sunk or match end) are CONFIG design targets with their semantics tested
**And** a failed reconnect (match over, ship sunk) routes to results or home with a plain explanation — never a dead screen (UX-DR30)
**And** mid-match disconnect of OTHER captains is invisible beyond their ship's behavior (no wire field advertises a disconnected target).

## Epic 7: Beta Launch Readiness

The beta, self-published: our own analytics and ad placements, a How-to-Play page, an upgrade-card rebalance, split frontend/backend deploys with independent versions, and the release gate. Rescoped 2026-08-18 (`sprint-change-proposal-2026-08-18.md`) — the portal launch and the Chromebook reference device are both retired.

Story numbering matches execution order. The split was deliberately LAST (Eric, 2026-08-18) so beta cut clean at `0.1.0` / `0.1.0` — **superseded 2026-08-21: Story 7.7 is DEFERRED IN FULL, the `0.1.0` cut is off, beta ships as `0.17.X`, and Epic 7 closes at Story 7.8.**

**External dependency — not code:** Eric has held an approved AdSense account for many years, so the programme prerequisite is already satisfied. Story 7.4 therefore splits: **display units need only the new site added and verified** on the existing account (plus `ads.txt`), while **the interstitial still needs H5 Games Ads access — a separate application on top of an approved account, subject to partner eligibility.** Add the site and apply as soon as 7.2's privacy policy is live. Every other story is independent of it, and if H5 access lags, beta can launch with display units only and the interstitial can follow as a client-only deploy.

### Story 7.1: Performance & Load Pass

As the operator,
I want the frame budget and the load budget verified on a device that actually exists,
So that beta's performance claim is measured rather than assumed.

**Acceptance Criteria:**

**Given** the reference i7 MacBook (NFR1 as amended — the Chromebook is retired; stamp the exact model/year into the spec so the bar is reproducible)
**When** the reference scenario runs — 20 contestants + full PvE fleets + in-flight ordnance + all shipped effects
**Then** 60 FPS sustains with the frame budget holding (sim ≤ 3 ms, render ≤ 10 ms, headroom ≥ 3.6 ms) (NFR1)
**And** any budget breach is fixed at the offending system (pooling, batching, decay caps) — never by cutting a ratified feature without Eric's sign-off
**And** cold load to interactive home lands under ~10 s including ad, analytics and consent scripts (NFR2), with fonts not blocking first paint
**And** the perf overlay evidence (frame-time split, entity counts) and the load waterfall are captured as the audit record.

**Take the cheap read FIRST.** The whole-frame NFR1 verdict has never been obtained and now carries three epics of unmeasured growth (return heatmap, radar shadows, wakes, chop, a 2800u ocean, up to 63 fleet hulls, 20-hull bot lobbies, the reveal chart). Three consecutive retrospectives asked for a rough early read; the device excuse is now gone.

### Story 7.2: Analytics, Consent & Privacy

As the operator,
I want to know how players find, enter and leave the game — lawfully,
So that beta produces evidence instead of impressions.

**Acceptance Criteria:**

**Given** the live site
**When** analytics lands
**Then** GA4 with Consent Mode v2 measures the funnel (home → mode pick → match start → match end → requeue) and never carries PII or gameplay state (NFR14/NFR19)
**And** a Google-certified CMP (Google's own free CMP) gates personalized ads and analytics storage in the EEA/UK/Switzerland (Eric ruling 2026-08-18)
**And** a privacy policy page is published in standard page chrome and linked from home and How-to-Play
**And** neither analytics nor consent blocks first paint, and both are counted against NFR2's 10 s budget with the measurement recorded
**And** the consent banner is designed to DESIGN.md's register rather than shipped as vendor default — it is the first thing a new player sees.

### Story 7.3: How-to-Play Page

As a brand-new player,
I want one static page that teaches the game,
So that onboarding exists without coach marks cluttering the HUD.

**Acceptance Criteria:**

**Given** the DOM chrome
**When** the How-to-Play page lands (linked from home; ESC/back returns)
**Then** it covers the controls (the fixed bindings in the key-chip family), the three sensor tiers, the storm rhythm, classes + slot grammar, and the boon economy (UX-DR29)
**And** it hosts the boon glossary (Story 2.8's content)
**And** it states the win condition explicitly (FR39) — closing epic-5 amendment 46(c), which found it stated nowhere a new player can read
**And** it positions Solo vs AI as the live tutorial
**And** it carries the privacy-policy link and may carry one display unit (per 7.4)
**And** it renders in standard page chrome at the 1100 px max width, and its copy holds the terse-naval register
**And** it is a beta launch gate, not optional polish — with strangers arriving there is no other onboarding surface.

### Story 7.4: AdSense H5 Games Ads

As the operator,
I want my own ad placements, in the two places this game has room for them,
So that the beta earns without ever interrupting a match.

**Acceptance Criteria:**

**Given** Eric's existing approved AdSense account with the new site added and verified, H5 Games Ads access granted, and the `PortalAdapter` seam (Story 0.4)
**When** the integration lands
**Then** a concrete adapter implements `PortalAdapter` against the Ad Placement API (`adConfig()` + `adBreak()`), and game code still never imports an ad SDK directly
**And** an interstitial fires at death→return-to-port through `requestAdBreak()`, with audio muted for the break and match/UI state intact after (FR40)
**And** display units appear on the home/port screen and How-to-Play only, ≥150 px clear of the game canvas, with no ad surface during a live match (NFR8)
**And** the game remains fully playable with ads blocked, failing, or never resolving — the never-strand-the-player contract is tested, not assumed
**And** ad script cost is measured against NFR2.

### Story 7.5: Upgrade Cards v2

As the designer (Eric),
I want the Battleship's armament replaced, the mines and buoy changed, mutual exclusivity removed, and the affected cards retooled as added verbs,
So that beta launches on a catalog where every card adds something and no card is dead.

**Structure:** Eric holds the plan and delivers it in full when the story is reached (2026-08-18). The story opens with him stating it and does not proceed to implementation until it is stated — an implementer may not invent game mechanics. The forge sessions (`boon-deck-rebalance`, `loadout-equipment-rework`) are IRRELEVANT to this story and must not be mined for direction.

**Rulings already made (Eric, 2026-08-18):**

1. The cannon is REMOVED from the game.
2. The Battleship gets a BROADSIDE BARRAGE in its place.
3. Mutually exclusive upgrades are REMOVED — "at least for now."
4. SOME existing cards are retooled to work as "added verbs" — specifically the formerly-exclusive cards that STAY need retooling, because a card authored as one half of an either/or has to work as a standalone addition. This is retooling, not deletion.

Also in scope from the same scoping message, not yet ruled in detail: changes to mines and to the buoy.

**Structural consequences to carry (verified against the code):** the cannon subdeck (7 cards since cycle 93) plus `acquireCannon` delete; `CannonMode` in stats.ts and `shell.ts:412`'s plunging-fire branch lose their only consumers; deleting AP orphans epic-4 amendment 17's "exactly one `hc` per shell resolution" clause; `loadout.ts:124` and the `bulwark`/`siege` bot profiles change. The broadside is the first non-360° weapon of the class era (gun/cannon/starShells are all `arc: 'full'`), and `ArcShape` has no twin-sector kind — a design call, not an implementer's pick. A salvo multiplies the `mz`/`sp`/`hc` signal surface, uncosted. Exclusivity spans 8 cards / 4 pairs; `mode` is single-valued per weapon, so a surviving pair cannot simply have `exclusiveWith` deleted — which is exactly why ruling 4 says those cards need retooling. `validateBoonDef`/`validateCatalog` enforce `exclusiveWith` symmetry. A deck refill path (doctrine return, `deferred-work.md:972`) disappears, so the terminal empty-deck analysis must be re-derived.

**Acceptance Criteria (once the plan is stated):**

**Given** Eric's stated plan
**Then** the catalog change lands through `effectiveStats()` and `BOON_STAT_PATHS` with no ad-hoc stat derivation, `PROTOCOL_VERSION` bumps (catalog content is wire contract), and the deck/offer tests are updated rather than deleted
**And** a batch-sim evidence pass runs — the cycle-39/2.10 mould — because the last catalog change (cycle 42) shipped explicitly unmeasured and that debt is still ledgered
**And** the already-known dead cards are swept (cycles 93/95: `mineDamage` × `minePropFouling` pick-order dependence, `mineTrigger`'s 5th card ~75% clamped away, at most 1 of 6 acquisition cards can ever fire)
**And** any ratified amendment this supersedes is recorded in `epic-7-context-amendments.md` with its supersession stated.

### Story 7.6: Design & Doc Reconciliation

As the design source of truth's keeper (Eric),
I want DESIGN.md's hex-era passages replaced with the real-time reality and every stale premise reconciled,
So that the next design decision starts from a document that describes the shipped game.

**Acceptance Criteria:**

**Given** the ratified DESIGN.md (2026-07-16)
**When** the refresh pass runs (with Eric — it's the design source of truth)
**Then** remaining hex-grid-era content (cell states, planning/resolution choreography) is replaced or struck; the aesthetic direction carries forward unchanged
**And** open questions resolved during Epics 1–6 (storm edge, island colors if settled, text-safe variant table, whirlpool treatment, foghorn key, sound map) are written back as decisions
**And** the GDD's correction flags (4-card offers, "Solo vs AI" naming, the retired spectate option) are reconciled
**And** the Epic 6 additions are reconciled: UX-DR30's sailable weapons-safe waiting room NO LONGER EXISTS in production (amendments 1/8 — a frozen held start line replaced it; the grammar survives only for the dev/sandbox door); `EXPERIENCE.md:67`'s home sub-line was overridden by Story 6-5; `EXPERIENCE.md:108`'s "absence, not placeholders" was SCOPED rather than followed (amendment 39); amendment 41's copy law and amendment 49's DRAFT reconnect string both want ratification in a copy pass; and EXPERIENCE.md's pre-auto-reconnect disconnect wording is updated to the Story 0.2/6.7 resume flow
**And** every portal and Chromebook reference across DESIGN.md, EXPERIENCE.md, the GDD, the briefs and `game-architecture.md` is reconciled (a ~19-file mechanical sweep), plus CLAUDE.md's versioning ruling and deploy configuration
**And** `gds-workflow-status.yaml`, `sprint-status.yaml` and CLAUDE.md pointers stay accurate.

### Story 7.7: The Frontend/Backend Split + Per-Service Versioning

> **DEFERRED IN FULL — Eric ruling 2026-08-21.** Neither half ships for beta: no cross-origin split, and no per-service versioning (*"I'm just going to keep one version for the game. I can keep separate server/client/shared versions later."*). The game keeps ONE version number on the existing `0.17.X` scheme, and the single Render web service keeps serving `client/dist` alongside the arena. Static asset serving is revisited **when load makes it a problem**, not on a schedule — revival tripwires and the evidence behind the deferral are in `deferred-work.md`. Deferring is cheap because the client-side seam already exists and ships: `client/src/net/connection.ts:232` already resolves the WS endpoint as `VITE_WS_URL` override > dev default `:2567` > same origin, so a future split touches only server/infra, never `shared/` or the wire contract. The story text below is retained verbatim as the revival brief. **Epic 7 now closes at Story 7.8, which remains in scope for beta.**

As the operator,
I want the client and the game server to be two independently deployable, independently versioned services,
So that I can ship an ad tweak without redeploying the arena, and a sim fix without rebuilding the site.

**This is the LAST BUILD STORY** (Eric, 2026-08-18): *"I want the split/versioning to be last, that way I can release beta as 0.1.0/0.1.0 cleanly."* Doing it first would burn version numbers on pre-beta cycles.

**Acceptance Criteria:**

**Given** one Render web service serving both `client/dist` and the Colyseus arena
**When** the split lands
**Then** the client deploys as a Render Static Site and the game server as a Render Web Service running only the arena (`server/src/app.config.ts:66`'s `express.static` is removed)
**And** the client stays on the apex domain and the game server moves to a subdomain — AdSense approval and the GA4 property are per-domain, and both land before this story
**And** the game-server URL is build-time client config, with explicit server-side CORS and WebSocket origin allowances
**And** `client` and `server` each cut `0.1.0` as the beta release version, with `shared` versioned as the library it is; `client/vite.config.ts` sources `__APP_VERSION__` from the client's own `package.json` rather than root
**And** the 0.17.X cycle-counting scheme is retired at this point, with the build-cycle ledger rehomed to `sprint-status.yaml` (this supersedes the ratified "the game stays 0.17.X until all 7 epics complete"; every cycle up to this story still increments it)
**And** `PROTOCOL_VERSION` is untouched and still refuses a mismatched client/server pair — independent versions must never weaken the wire gate, and a test pins that they don't
**And** both services deploy green and a full match runs cross-origin end to end.

### Story 7.8: The Release Gate

As the operator (Eric),
I want a final hardening sweep before the beta link goes out,
So that launch day is boring.

**Acceptance Criteria:**

**Given** the launch candidate build on the split topology
**When** the gate runs
**Then** the game verifies on current Chrome, Edge, Firefox, and Safari, and at the 1366x768 floor viewport (corner anatomy intact, no mono type below 9 px) (NFR7, UX-DR39) — noting the ledgered ≤720p liveness-block collision (`deferred-work.md:1178`), whose stated urgency rested on the now-retired Chromebook target and should be re-derived, not inherited
**And** nothing debug ships: dev tools stripped by `import.meta.env.DEV`, server dev behavior locked behind `HC_DEV_OPTIONS`, `P` toggle absent from prod (NFR17)
**And** `loadTest.mjs` is BUILT — it does not exist. AR12's load-test leg died with epic-5 amendment 41's drone-fill deletion and Story 6-4 rebuilt only the bot-evaluation leg; this is the third epic to assume the capability present, so scope it as construction, not invocation. It then proves the deployed tier survives a connection spike, with `/metrics` confirming tick health under load (AR12, NFR10)
**And** the unauthenticated solo-create cost vector is RULED (`deferred-work.md:1150`) — per-IP create throttle, global concurrent-solo ceiling, or explicit acceptance. **(AMENDED 2026-08-21: Story 7.7 is deferred, so there is no new topology to verify — the gate runs against the SINGLE Render web service, the topology every prior cycle already exercised.)** The original framing follows as history: the 7.7 split makes the game-server origin separately addressable, and because the split lands immediately before this gate, the gate is the FIRST verification the new topology gets
**And** `npm run check` is green, `PROTOCOL_VERSION` is consistent, and the full pipeline (home to queue to match to death to ad break to requeue) passes a manual run on the production service (singular, per the 2026-08-21 deferral of Story 7.7; this read "both production services" when the split was still planned).


## Epic 8: The Pool *(GDD E8 — upgrades v3 + catalog v4)*

Pick a hull and sail its gun and its `Shift`: spawn with the mounted gun and the class ability, redraw the opening offer during the countdown, draw from the one pool every captain shares into `Q`/`E`/`R`, stock and fire consumables on `1`–`4`, heal from a card, read your final loadout in results — identical rules for humans and bots, and every code path runs with no account module at all. Twenty-three stories in build order (Eric-approved 2026-09-11; re-cut from 8.14 on by the 2026-09-21 Sprint Change Proposal — the epic was titled "The Deck" through Story 8.13, and the landed stories' text below still speaks in deck terms where it was written). Re-cut again 2026-09-29 (Eric): a new Story 8.17 — Catalog v3: Star Shells, Broadside, Phosphor, Flash — inserted; old 8.17–8.21 → 8.18–8.22. Standing constraints on every story: **decks do not exist** from 8.14 on — no card is class-locked and no card is brought; hull identity is the envelope and the class `Shift`, the gun is the captain's pick, never the draw; the `Tab` offer is untouched; the passive XP tick stays the anti-snowball floor; the master perception invariant keeps exactly SIX declared exceptions; **NO FRIENDLY FIRE** (own ordnance never damages own hull — the one exception is shooting your own mines early); never invent a card, a number or a consumable — every `[DRAFT]` is Eric's; `PROTOCOL_VERSION` bumps once per wire-changing story and never for the harness or the bots; `npm run check` green is the gate for every landing; every story that changes a fact recorded in `gdd.md` or `game-architecture.md` adds the correction to the list Story 9.11 pays. Structural rules binding every story without being restated: the execution order 8.0 → Epic 8 → Epic 9 as one release (AR20); the file homes (AR56), naming conventions (AR57) and the five new placement rules (AR58).

### Story 8.0: Colyseus 0.18 Upgrade (floor story)

As the operator (Eric),
I want the game running on Colyseus 0.18 before any deck code lands,
So that Epic 8 and the account epic (Epic 10; Epic 9 until 2026-10-06) build on a current runtime and the account modules that exist only on 0.18 are reachable.

**This is a FLOOR story on the Story 0.1 precedent — no player-visible change.** A framework upgrade and a feature never share a PR (AR19).

**Acceptance Criteria:**

**Given** the game on Colyseus 0.17 at `PROTOCOL_VERSION` 49
**When** the upgrade lands as its own PR
**Then** every `@colyseus/*` package on both sides is at the pinned 0.18 target set (`colyseus` 0.18.5, `@colyseus/core` 0.18.12, `@colyseus/schema` 5.0.27, `@colyseus/tools` 0.18.3, `@colyseus/sdk` 0.18.2; `@colyseus/auth`, `database`, `admin`, `monitor`, `playground` added at their 0.18 versions but NOT mounted; `postgres` 3.4.9 and `drizzle-kit` 0.31.10 present; Node stays 22) and the exact pre-release `drizzle-orm` inside `@colyseus/database` is pinned (`deferred-work.md:1797`)
**And** the measured touchpoints are converted: `setSimulationInterval` → `setTimestep` in `ArenaRoom.ts`, `setMetadata`'s replace semantics honoured, every `Client#id` use removed, Schema 4 → 5 on both sides with `ArenaState` under the 63-field cap
**And** `PROTOCOL_VERSION` bumps (the schema encoder changed) and the join gate still refuses a mismatched pair
**And** the Story 0.1 re-verification list runs green — the PV join gate, the JOINING guard, seat-reservation timing, `_enqueuedMessages`, reconnection with a rotated token (`deferred-work.md:29`'s SDK line is re-located and the persistence hook re-checked)
**And** every headless smoke in `server/scripts/*.mjs` passes over real sockets, `npm run check` is green with the ~26 Colyseus-importing test files updated rather than deleted
**And** a full manual match runs on the dev host, and the version stays on the `0.17.X` scheme (NFR28).

### Story 8.1: The Card Model and Catalog Engine

As a captain,
I want cards to be ladder lines with tiers, add-ons that target a weapon family, and consumables that stock,
So that a deck can describe everything catalog v3 says and the engine folds it in the same order for everyone.

**Acceptance Criteria:**

**Given** the shipped boon engine (`boons.ts`, `stats.ts`, `deck.ts`) with rarity, acquisition and the 29 v2 lines
**When** D19 and the amended D2 land
**Then** `shared/src/sim/catalog.ts` exists as THE catalog with `LINE_IDS` (29 camelCase ids, one per catalog v3 line) and per-line caps, each line `{ id, kind: equipment | ladder | addon | consumable, cap, tiers[] }` with `tiers.length === cap` pinned, authored through `weapon()` / `ladder()` / `addon()` / `consumable()` helpers so the file reads like Eric's sheet, the generated bundles frozen and pinned; **line content may be stubbed at base numbers here — Stories 8.12–8.16 fill the tiers** (FR42, AR29, AR36)
**And** copy 1 of an equipment line is `[{ kind: 'slotFill', equipmentId }]` (tier I is the bare weapon); the ship ladders ARMOR / SPEED / TURNING / DECK GUN begin at Tier I EQUIPPED so the first card reads `I → II`, while RADAR SWEEP and RELOAD have no base tier; nothing reaches VI (FR42)
**And** effect kinds are `stat` / `slotFill` / `doctrine` / `behavior` + the new `stock`; `slotReplace` is DELETED (pinned); `BoonRarity`, `CONFIG.deck.rareWeightBase` / `rareWeightPerDryLevel`, `DeckState.levelsSinceRare`, the `exclusive` validator rule, `acquire()`, `isAcquisitionDef`, `consumeAcquisition`, `EQUIPMENT_CATEGORY`, `UNIVERSAL_CATEGORIES`, `buildDeck`'s subdeck walk and `BOON_CATALOG` are DELETED; `HOOK_REGISTRY` ships EMPTY with a pin that it stays empty (AR35)
**And** add-ons carry `appliesTo: EquipmentId[]` and generate one `doctrine` effect per listed equipment; a held-ahead add-on needs no mechanism because the verb lives on `EffectiveStats` (AR36)
**And** the fold is `effectiveStats(cls, cards: LineId[])` (`OwnShip.boons` renamed `cards`, one id per copy); `validateCatalog` refuses add + mult on one path across lines; a permutation property test proves any legal pick order yields byte-identical stats (AR37, NFR22)
**And** `clampStats` owns two derivations no card can write: the equipment reload step (`base × round3(1 − 0.05 × (tier − 1)) × cooldownScale`; the deck gun's real tier I uses `tier`) and the fractional-step floor (integer stats accumulate as floats and floor ONCE at the end); `EffectiveStats.equipment` is a TOTAL record keyed by the widened `EquipmentId` carrying `tier`; `BOON_STAT_PATHS` is GENERATED from it; `sightRange`, the `rangeU` family and `mine.triggerRadius` stay derived and off the whitelist (FR51, AR37)
**And** `PROTOCOL_VERSION` bumps (catalog content and `cards` are wire contract); the deck/offer tests are updated, not deleted.

### Story 8.2: Legal Decks, Default Decks, and the Door

As a captain,
I want to sail a legal 40-card deck that the server checked once when I entered,
So that everyone in the match plays by the same deck rules and nobody can bring a deck the rules refuse.

**Eric gate:** the default decks' COUNTS are Eric's — he has already re-cut them and delivers them when this story opens; the LINE composition in FR56 stands. An implementer may not invent a count.

**Acceptance Criteria:**

**Given** the catalog engine (8.1)
**When** the deck rules land
**Then** `shared/src/sim/deckRules.ts` exposes ONE pure `checkDeck()` enforcing exactly two composition rules — exactly `CONFIG.deck.size` (40) cards, and no more than `CONFIG.deck.maxEquipmentLines` (3) lines whose copy 1 fits an equipment slot — plus the two ownership bounds (every line owned; copies ≤ cap), and nothing else: a pure-gunboat deck and a zero-heal deck both pass (FR41, AR40)
**And** `catalog.ts` carries the three DEFAULT decks (Torpedo Boat / Battleship / Mine Layer) at Eric's delivered counts, each passing `checkDeck` against a fresh account's unlocks (the defaults' cards) — pinned — and `FLEET_FIT` (heavy torpedo + naval mines at tier I) for PvE hulls (FR56, FR45)
**And** ONE shared `loadDeckFor(userId, deckId, hull)` is called at BOTH doors (`StandardQueueRoom.onJoin`, `ArenaRoom.onJoin`) and, with no account module present, always resolves the hull's default deck — so EVERY Epic 8 path runs anonymously and signing in can never change what a captain can do in a match (FR61); it returns the 40 line ids into the seat reservation and the deck is FROZEN there — Solo vs AI has no queue, so its freeze point is the arena's `onJoin` (FR41, FR63, AR32)
**And** `sanitizeRoomOptions` REJECTS any client-supplied `deck` key at both doors and accepts only `deckId` (unused until Epic 10 — the account epic, Epic 9 until 2026-10-06); `deckOverride` (line ids) is honoured ONLY under `HC_DEV_OPTIONS=1`, gated exactly like `matchOverride` (AR32, AR55, NFR20)
**And** `DeckState { cards: LineId[] }` is server-private, built at the seat, never on the wire (AR40)
**And** the room's `pacifist` storm-control posture is expressible as a legal deck of zero equipment lines (AR55)
**And** a test proves a deck of 41, a deck with four equipment lines, and a deck with an unowned line are each refused with a stable `deck.illegal { rule }` reason and never silently substituted.

### Story 8.3: The Draw

As a captain,
I want each level to offer four different cards drawn fairly from what is left in my deck,
So that my build is shaped by what I brought, not by rarity weights or a pity timer.

**Acceptance Criteria:**

**Given** a frozen 40-card `DeckState` (8.2)
**When** the v3 draw lands
**Then** `drawOffer(deck, rng, catalog, opts?)` keeps its non-consuming shape and draws `CONFIG.offer.size` (4) DIFFERENT lines with weight = copies remaining and nothing else — no rarity, no class weight, no pity — and a line already at its cap on the ship is never offered (FR44, AR40)
**And** a card leaves the deck when TAKEN (a ladder copy when fitted; a consumable on pick — Story 8.7 wires the stock path), exactly one card per `consumeCard`; reopening the refit window never rerolls (the FR19 pin stands; Story 8.10 adds its one exception)
**And** exhaustion is the existing degenerate path: an empty draw banks the level silently, queues no `pt`, and logs `deck.exhausted { matchId, shipId }` ONCE per ship; the cycle-80 terminal offer-less level (`deferred-work.md:982`) is re-derived for 40-card decks and its behaviour pinned (FR44, AR51)
**And** **there is NO draw-pile counter anywhere** and **`OwnShip.deckLeft` does NOT ride the wire** (Eric 2026-09-10/11 — a field with no consumer may not ride, per the Story 4.9 rule); `/metrics` gains `deck.exhausted` (FR44, AR41, AR54)
**And** the retired dials are gone end to end with their tests RETIRED rather than adapted: the rarity pity inversion (`deferred-work.md:1459`), the drifted rare draw rate (`:459`), the doctrine-rival ping-pong (`:302`) — each stamped closed by deletion
**And** the `Tab` offer's shape is byte-identical for the client: four card ids, spend by `1`–`4`, no hand, no second clock, no storefront verbs.

### Story 8.4: The Damage Gate and the Ordnance Collector

As a captain,
I want every hit, burst, mine and storm tick to go through one door on the way to my hull, and every shot to find its targets through one finder,
So that the shield, the decoy, uncapped mines and shoot-any-mine can exist without three copies of the same rule.

**No wire change; its own PR (AR21).** Prerequisite of 8.7, 8.13, 8.14, 8.15, 8.16.

**Acceptance Criteria:**

**Given** `world.ts` at `HEAD` with three hull-hp writers (`applyStorm`, `hitShip`, `burnShip`)
**When** D28 and D25 land
**Then** ONE `applyDamage(victim, amount, src: DamageSource, byId)` replaces every hull-hp decrement, with the fixed inner order shield → hp → assist ledger → sink check → `dmg`; `payRepair` stays the only hp-INCREASE path and never runs inside it; a lint restriction + a grep pin assert exactly one `victim.hp -=` in `world.ts` (placement rule 12); `ship.shield` is read here (armed by Story 8.15) and a fully-absorbed hit still calls the gate (AR47)
**And** **NO FRIENDLY FIRE is structural**: `applyDamage` refuses any damage whose source owner is the victim, for every `DamageSource` (Eric 2026-09-11); the pinned exception is that your own SHELLS may detonate your own MINES (below)
**And** ONE `hitTargets(mask: TargetKind[])` collector (`TargetKind = hull | mine | decoy | ordnance`, `Target { id, kind, poly }` replacing `HullTarget`, memoized per tick per mask) is the only way an ordnance step finds anything; every ordnance row declares `CONFIG.<ordnance>.hits`; `stepShell`'s signature is unchanged and `burstVictims` widens to the same kinds; no ordnance step enumerates world entities (placement rule 13, AR44)
**And** **shooting ANY mine you can see detonates it** — a shell or burst over a mine calls `detonateMine` at the mine's own position with its own blast, PERCEPTION-BLIND (Eric: *"you can see"* is descriptive), chains resolving the same tick with a visited set; own mines ARE hit by own shells (FR57, AR44)
**And** **mines have no per-player cap and NO room ceiling**: `CONFIG.mine.maxLive` (and its stat path), `CONFIG.mine.globalCap`, both eviction branches in `addMine` and the `maxLive` parameter are DELETED; a mine exists until triggered or destroyed; a perf pin runs `checkMineTriggers` + the collector at 500 live mines inside the 50 ms tick; the same-owner cascade note (`deferred-work.md:496`) is re-derived under no cap (FR57, AR48, NFR23)
**And** the three ledgered ordnance defects are DECIDED here, not inherited: a burst over a hull an earlier shell of the same click just sank (`:590`), a same-tick shell consumed by an already-sunk wreck (`:594`), and the per-tick hull snapshot staleness (`:249`) — each either fixed in the collector or explicitly pinned as accepted with the reason
**And** `tickRepairs`' behaviour in the weapons-safe room is decided at this gate (`:564`) and pinned; `/metrics` gains `world.minesLivePeak`; the fold is byte-identical to `HEAD` for every existing test (parity by construction — no damage number moves).

### Story 8.5: Nine Slots

As a captain,
I want every hull to start with the same nine empty-or-fixed slots — the deck gun, the boost, three weapon slots and four consumable slots,
So that class identity lives in the hull and the deck, and the loadout can never overflow or need a "replace which" flow.

**Acceptance Criteria:**

**Given** the shipped 4-slot loadout with per-hull fits
**When** D20 lands
**Then** `loadout.ts` is one flat nine-slot array with roles `['gun','boost','weapon','weapon','weapon','consumable','consumable','consumable','consumable']` (`SLOT_GUN = 0`, `SLOT_BOOST = 1`, `WEAPON_SLOTS = [2,3,4]`, `CONSUMABLE_SLOTS = [5,6,7,8]`), one `LoadoutSlot { equipmentId, state: { n, reloadMsLeft } }` shape for all nine; `loadoutFor()` returns gun + boost fitted and seven EMPTY, IDENTICAL for every hull; `specialsFor()` is deleted; the PvE fleet's fit is `FLEET_FIT` applied at spawn through `applyBoon` with `drones.test.ts`'s envelope pins untouched (FR45, AR38)
**And** `slotFill` takes the first EMPTY weapon slot and cannot fail for a legal deck (property-tested over random legal decks); a weapon slot never empties; the two carried laws are asserted as "fitting a weapon never touches another slot's timer" (swap cheese is a NEVER; the slot keeps its clock) (FR45, AR35)
**And** the `slotAmmo` wire array is length 9 and the client rebuilds `equipmentId` per slot by replaying `you.cards` through the same fill function, reading `n` from `ammo` — no new wire field for slot contents (AR38)
**And** keys: `Q`/`E`/`R` prime slots 2–4; a key on an EMPTY slot is denied (suppressed under the held start line, where the lock wins); a weapon key primes, the same key reverts to the gun, firing auto-reverts ON RELEASE never on press; `Shift` is slot 1's ability key (`actSlot: 1`), wired here to the existing boost module on a fixed row (Story 8.9 makes it universal and re-tunes it); the ability-FIFO cap and coalescing notes (`deferred-work.md:119`, `:116`) are re-derived for nine slots (FR45, UX-DR42, AR38)
**And** the hotbar renders nine slots in the CURRENT bottom-left geometry as an interim (Story 8.6 replaces the geometry): the deck gun keyless at the head, the boost with a `Shift` chip, Q/E/R dashed-empty with a `—` glyph and NO words, four dashed belt squares; the "— awaiting refit —" copy is retired (UX-DR41)
**And** the boarding/held start line locks the deck gun, `Shift` and seven EMPTY slots; the reveal survivor set is unchanged pending 8.6 (UX-DR54)
**And** `PROTOCOL_VERSION` bumps (the ammo array widened).

### Story 8.6: The HUD Bar

As a captain,
I want my whole ship's state — hull, engine, slots, belt and XP — in one bottom-centre bar,
So that I read one place in a fight instead of three corners.

**Acceptance Criteria:**

**Given** the nine-slot interim hotbar (8.5) and the shipped bottom-right vitals cluster, XP rail and HP rail
**When** Direction B "TRISTRAM" lands as ratified (Eric 2026-09-11, *"YES THIS IS PERFECT!"*)
**Then** ONE bottom-centre Pixi cluster 18 px above the floor replaces the bottom-left stack and the bottom-right cluster — nothing renders bottom-left or on the right edge — ordered HP globe · gun (ghost chip) · `Shift` · Q E R · framed belt 1–4 · helm globe, XP strip full-width beneath; Afterimage register, only the two globes carry a `rgba(3,6,5,.7)` bed; the BR chrome bar and kill feed are UNCHANGED (UX-DR40)
**And** the Hotbar Slot grammar is exact: 54×54, key chip centred BELOW, tier numeral 9 px/600 mono bottom-right on the absolute loot ramp ABOVE the wipe, the eight states (idle / ready weapon / ready Shift / selected / cooling / held fire / activated ≤ 80 ms / empty dashed `—` / denied); **the activated-ability chamfer is RETIRED** and its 9 px-cut token removed from DESIGN.md (UX-DR41)
**And** the Cooldown Wipe replaces the conic perimeter track on every cooling slot: dark conic `rgba(3,6,5,.86)` uncovering CLOCKWISE from 12 o'clock, interior `.55` with the icon at 40 %, centred 18 px/600 tabular seconds numeral with a 6 px shadow, tenths under 2 s; dual-coded (UX-DR44)
**And** the Belt is four 44×44 squares in ONE 1 px silver `.2` frame (padding 8/8/6, 6 px gaps) — the frame + key chips ARE the weapon/consumable distinction; stocked = phosphor outline + `×n` badge at −6 px; empty and depleted are the same dashed state, *"empty is empty"* (UX-DR43, UX-DR47)
**And** the XP Strip (4 px, phosphor `.06` track, `LV n` at its head with `LV 0` a rendered state, bank chip 24×24 at its TAIL with the `TAB TO REFIT` cue, breathing 2.4 s → static after ~10 s) replaces the XP rail; the HP Globe (96 px, silver `.28` ring, phosphor fill from the floor with a 1.5 px waterline, `HULL n /max` 18 px/600 + 10 px, the rail's colour ramp and 1.1 Hz-capped pulse carried) replaces the HP rail; the Helm Globe (right end, `[ASSUMPTION: 132 px]`, HDG 15 px/600 · KTS 9 px, the 9-detent telegraph as a TICK ARC over the crown with a hollow ordered rung and a solid amber actual needle, rudder track along the floor, W/S and A/D 9 px chips that fade after the first inputs) replaces the telegraph cluster (UX-DR45, UX-DR46, UX-DR47)
**And** every register is at or above the 9 px floor (raised into, never excepted); UI scale applies to the bar; the whole bar dies with the hull at the reveal while chrome bar + kill feed persist; bar occlusion astern is ACCEPTED with no rule and no token; the retired components (`xp-rail`, `hp-rail`, `damage-control-rail` — its retirement completes in 8.8 —, `telegraph-cluster`) are removed from DESIGN.md's `components:` and the added ones (`hud-bar`, `hp-globe`, `helm-globe`, `belt-slot`, `cooldown-wipe`, `xp-strip`) marked BUILT (UX-DR49, UX-DR58, UX-DR76)
**And** the audio twins re-point (`heal` → HP globe + belt count later in 8.8, `point` → `TAB TO REFIT`) with `TONE_TWINS` still exhaustive at the type level; Tier 1 is the HP GLOBE's crimson pulse, Tier 3 the XP-STRIP wrap; the refit band's physical-vs-CSS scaling defect (`deferred-work.md:579`) is NOT inherited — the bar lays out in logical units (UX-DR49)
**And** the hotbar-through-the-sinking-window and camera-hold behaviour (`:955`) is verified by eye on the dev host and recorded. Client-only; no PV change.

### Story 8.7: Consumable Slots and the Refit Card v3

As a captain,
I want to stock a consumable from an offer into a belt slot and fire it with its number key, reading the card I'm choosing from five plain stat rows,
So that consumables are real cards with real slots and the refit card tells me what I get without a paragraph.

**Acceptance Criteria:**

**Given** nine slots (8.5), the damage gate (8.4) and the bar (8.6)
**When** D21 and the refit card v3 land
**Then** `stock` takes the slot already holding that line, else the first empty consumable slot, else REFUSES; a stack is `{ n: copiesHeld, reloadMsLeft: 0 }`, `maxAmmo` = the line cap, `tick` a no-op, `tickReload` never called; **consumables have NO reload, ever**; a slot at `n = 0` clears the same tick; slot contents are server-owned ship state so a refresh or reconnect keeps them for free (FR46, AR38, AR39)
**And** `spendCard` runs the shared `canStock(loadout, lineId)` BEFORE `consumeCard`; a refused pick is a silent server no-op that leaves the offer byte-identical (pinned) and the client greys the card BEFORE the press with the same predicate — dimmed face at `.55`, the reason word `SLOTS FULL` boxed in the foot at full alpha, a dashed hollow key chip; its digit or click SENDS NOTHING (FR46, AR39, UX-DR52)
**And** the key-fires channel is the existing ability channel (`actSeq` + `actSlot ∈ CONSUMABLE_SLOTS`, no aim, no latency compensation) and the key-primes-then-click channel is the existing click channel (`input.slot` carries the prime); one `activate()` on the unchanged interface decrements `n`; consumables obey the single sinking-activation gate with no per-consumable policy; **which shape a card is, a player learns from the hover tooltip and How-to-Play ONLY — no glyph** (Eric 2026-09-11) (FR46, AR39, UX-DR43)
**And** **digits carry TWO meanings by refit-window state, read at keydown**: OPEN = pick that card (a greyed digit sends nothing), CLOSED = fire that belt slot or prime the decoy; on ANY close the digits are INERT for a short grace (an implementer dial) so a mashed pick cannot spend a belt slot; while OPEN only the SLOT GROUPS dim to 38 %, mouse fire is suppressed, a held stream ends, Q/E/R/F/`Shift` suspend and the helm stays live; a pick LATCHES and the next offer renders in place (UX-DR53)
**And** the Refit Card face is FIXED 216×226 with FIVE stat rows and NO prose — key chip · 40 px ICON · NAME · TIER rungs with `II → III` on the absolute loot ramp (slot BLANK on consumables and add-ons) · KIND word (WEAPON · UPGRADE · ADD-ON · CONSUMABLE) · five fixed 17 px `STAT current → next` rows (blast and trigger radii on separate rows) · a fixed 14 px reason-word foot; no activation wording, no explanatory clause; explanation is the hover tooltip (which also lists a weapon slot's line + tier and a belt slot's consumable + stock); the loot ramp I phosphor · II info · III storm-readout · IV denied · V amber is ABSOLUTE; placement is BAR-RELATIVE (row top 388 px at 1366×768 with a 96 px globe) and the own-hull keep-out is WAIVED — cards may cover a hull (UX-DR48, UX-DR50, UX-DR51, UX-DR53)
**And** the `isOverlayFocused` convention (`deferred-work.md:201`) governs every new focusable; toasts read `card fitted` / `consumable stocked`; `PROTOCOL_VERSION` bumps if any wire field moved (the greyed state and `SLOTS FULL` are client-derived — none expected beyond 8.5's).

### Story 8.8: Heal Is a Card

As a captain,
I want healing to be a HULL REPAIR card I stock and fire, not a `5` key I can press whenever I have a level,
So that heals are scarce, finite, and part of my deck.

**Acceptance Criteria:**

**Given** consumable slots (8.7) and the shipped `spendHeal` / `HEAL_CHOICE` / DAMAGE CONTROL rail
**When** the heal becomes a card
**Then** `hullRepair` is the first consumable module (`server/src/game/equipment/consumables/hullRepair.ts`): `spendHeal`'s body moves into `hullRepair.activate` — 50 instant + 50 pooled at 5 hp/s, `tickRepairs` unchanged — **afloat-only**, so a sinking hull can no longer heal and D4's reversibility is not reopened (FR47, AR39)
**And** `HEAL_CHOICE`, `Digit5` and the DAMAGE CONTROL rail are DELETED end to end (client keyboard, `offers.ts`, `hud.ts`, `upgradeMenu.ts`, the `damage-control-rail` token in DESIGN.md, the cycle-47 band pins RETIRED rather than adapted); `CONFIG.damageControl` SPLITS — the paid heal's two numbers move to `CONFIG.hullRepair`, and the FREE per-level auto-heal's fields (`levelMissingPct`, `levelRegenMs`) STAY exactly as built (Eric 2026-09-11: *"leave it as is for now"*), with the story first CHECKING whether `development` carries the per-level 10 %-over-5 s version or a passive 1 %/s out-of-combat version and recording which (FR47, AR52)
**And** HULL REPAIR's card face reads its two numbers as stat rows; the `heal` audio twin re-points to the HP globe fill + belt count decrement; heal observability inside truesight stays as ruled (self-private) and is NOT widened here (`deferred-work.md:555`) (UX-DR49)
**And** heals during the sudden-death collapse stay ALLOWED (Eric 2026-09-11, closing `:1030` / `:1684`); NFR6's ceiling arithmetic is restated on the card bound (≤ 4 stocked, ≤ 10 per deck) and ARMOR's 450 hp cap, and pinned
**And** bots heal through HULL REPAIR's tactic (Story 8.20 owns the tactic table; this story adds the row stub so the total record compiles) and `spending.ts` no longer references `HEAL_CHOICE`
**And** `PROTOCOL_VERSION` bumps (`SpendMsg` loses `HEAL_CHOICE`).

### Story 8.9: The Shift Boost, Universal

As a captain of any hull,
I want a speed boost on `Shift` that no card gives or takes away,
So that every hull has one escape and the card that used to be the boost is gone.

**Acceptance Criteria:**

**Given** slot 1 wired to the boost module (8.5) and the card-fitted `speedBoost` equipment
**When** D30 lands
**Then** the boost is a PERMANENT slot on every hull through the unchanged Equipment interface (`isWeapon: false`, `actSeq` channel, `Shift` → `actSlot: 1`); `bonus = CONFIG.boost.factor (0.25 [DRAFT]) × kin.maxSpeed` from POST-FOLD kinematics so the SPEED ladder is inside it (Eric: ladder-raised max — a capped Torpedo Boat boosts to 68.75 u/s), active 10 s, `boost.reloadMs` 20 s `[DRAFT]` taking `cooldownScale` through the one multiply; `boostUntil` stays its only writer; the boost stays OUTSIDE `EffectiveStats` so the bots' `max(rated, actual)` deadband reading stands (FR49, AR49)
**And** the card-fitted speed-boost EQUIPMENT, its subdeck and `CONFIG.speedBoost` are DELETED; the `--tune` invariant `reloadMs >= durationMs` (`deferred-work.md:1503`) is enforced, not "by design" breakable, now that the boost is everyone's
**And** the `Shift` input is a TAP: keydown edge on either Shift code, OS auto-repeat dropped, a held Shift is one press, `Shift+Tab` still reaches Tab; the Windows Sticky Keys hazard is ACCEPTED and documented in the input-capture rule (UX-DR42, NFR29)
**And** the boost aims nothing; the slot wears the ready outline and the cooldown wipe like every other slot; the `weaponsSmoke.mjs` dead mine phases (`:92`) are rewritten for the new slot layout
**And** FR7's "torpedoes outrun every hull" law is formally RETIRED as a requirement in the tests that pinned it — NO FRIENDLY FIRE (8.4) is the safety property now, and the Light Torpedo's speed (8.13) is not constrained by the boost (Eric 2026-09-11)
**And** `PROTOCOL_VERSION` bumps (`CONFIG.boost` is read by the client's arc/HUD path).

### Story 8.10: The Opening

As a captain,
I want to spawn with just my deck gun and `Shift`, get my first card offer during the countdown, and be allowed one free redraw of it,
So that I have something to DO at 0:00 and the opening never lies to me twice.

**Acceptance Criteria:**

**Given** the draw (8.3), consumable slots (8.7) and the universal boost (8.9)
**When** D22's opening lands
**Then** every hull spawns with the deck gun and the Shift boost ONLY — Q/E/R and the belt empty (FR48)
**And** `Match`'s countdown-entry hook calls `grantPoint` for every captain and bot BEFORE `activate()`, so level ZERO's offer materializes at countdown start and is spendable during the countdown or held (FR48, AR40)
**And** the weighted first draw is the default: `drawOffer`'s `opts.guarantee` (level zero only) draws the first card uniformly among USABLE cards (a consumable, or a line whose next tier is I) and the rest from everything else; a legal deck with no usable card (a pure gunboat deck) makes the guarantee vacuous and the draw plain — pinned so nobody "fixes" it into a reroll (FR48, AR40)
**And** the mulligan is `SpendMsg.choice === MULLIGAN_CHOICE` (`-2`, beside the retired `-1` in `offers.ts`), honoured iff `phase === 'countdown' ∧ !ship.mulliganed ∧ ship.offer !== null`, redrawing with the same guarantee and re-queuing `pt`; a second mulligan or a live-phase mulligan is a silent no-op that leaves the offer byte-identical (tests prove both); FR19's never-reroll pin gains exactly this one asserted exception; bots never redraw (FR48, AR40)
**And** the client: the refit window AUTO-OPENS on the level-zero offer (an edge on the grant, never re-opened per frame), the card row lifts to 344 px to seat ONE `REDRAW` button (ratified copy) in the Primary Button register with one hollow 8 px pip (hollow = unspent), countdown only — gone when the water goes live, Tab still closes/reopens taking REDRAW with it; the bar reads Gun · Shift · seven dashed squares, `LV 0`, an empty strip, bank chip 1; the countdown tag stays `ALL STATIONS LOCKED` (UX-DR54)
**And** `matchOverride` learns a `mulligan` beat so a headless smoke asserts the countdown path (AR55); `/metrics` gains `deck.picks` and `deck.mulligans`; the pinned-card spawn is NOT built (a later CONFIG-gated experiment)
**And** `PROTOCOL_VERSION` bumps (`MULLIGAN_CHOICE` on `SpendMsg`).

### Story 8.11: The Match Consumable Pool

As a captain,
I want every match to quietly deal the same ten random consumables into everyone's deck,
So that some of what I can draw was dealt by the match, not authored by me, and nobody knows which ten.

**Acceptance Criteria:**

**Given** consumables (8.7) and the frozen deck (8.2)
**When** D22's pool lands
**Then** `shared/src/sim/pool.ts` `rollMatchPool(rng, catalog, CONFIG.pool)` draws `CONFIG.pool.size` (10) consumable cards uniformly from the five launch consumable lines, each ≤ its cap WITHIN THE POOL alone, on a ROOM-PRIVATE seeded stream (a per-room nonce never derivable from `mapSeed` — the storm-ring pattern), rolled ONCE at room creation before any seat at BOTH doors, so every captain and bot receives the identical ten (FR43, AR40)
**And** the pool is appended to a deck ONLY AFTER `checkDeck` passed, holds consumables only, and can never make a deck legal or illegal or add an equipment line; deck at the door = 40 + 10 = 50 (FR43)
**And** the pool's composition is HIDDEN: never on the wire, never in `WelcomeMsg`, never in any frame; it reaches persistence only as `MatchRecord.pool` (Story 8.21) and the log only as `match.pool { matchId, count }` — count, never contents (FR43, AR51, NFR20)
**And** `poolOverride` (line ids) joins `deckOverride` under `HC_DEV_OPTIONS=1` so a headless smoke asserts a deterministic pool; the batch-sim harness rolls the pool per match in every arm (AR55)
**And** the one-copy appearance rate and the offer-size math are re-measured at 50 cards and recorded (FR59's pinned bar is set here, measured in 8.20)
**And** no PV change unless a wire field moved (none expected).

### Story 8.12: Catalog v3 — Ladders and the Deck Gun

As a captain,
I want ARMOR, SPEED, TURNING, RADAR SWEEP and RELOAD as ladders, and my deck gun to grow through DECK GUN, TURRET and BARREL cards,
So that my hull and my always-fitted gun improve the way catalog v3 says, tier by tier.

**Acceptance Criteria:**

**Given** the catalog engine (8.1) with stubbed lines
**When** catalog v3 §4's universal ladders and deck-gun lines are filled in
**Then** ARMOR cap 4 (+25 max hp per tier, heals the difference on grant), SPEED cap 4 (+2.5 u/s forward only), **TURNING (new)** cap 4 (+0.05 rad/s flat per tier `[DRAFT]`), RADAR SWEEP cap 5 (+3 rpm per tier to 30, the clamp stays — rate, never reach; the eighths ladder stays frozen), RELOAD (global) cap 5 at −5 % per tier → `cooldownScale` 0.75 at cap with its floor moved 0.1 → 0.75 by construction, scoping every equipment reload AND the Shift cooldown (FR51)
**And** DECK GUN cap 4 (+1.25 damage AND −5 % own reload per tier — a REAL tier I step), DECK GUN TURRET cap 1 (pool 1 → 2), DECK GUN BARREL cap 2 (+1 parallel barrel per copy at 12 u spacing — kept as shipped, Eric 2026-09-11); the base gun is unchanged (FR52)
**And** ARMOR / SPEED / TURNING / DECK GUN start at Tier I EQUIPPED so the first card reads `I → II`; RADAR SWEEP and RELOAD have no base tier (cards I–V); no ladder reaches VI (FR42, UX-DR51)
**And** reload composition is `base × (1 − 0.05 × equipmentTier) × (1 − 0.05 × globalTiers)` with additive 5-point steps, the equipment step BEFORE the global ladder, so a line maxed on both runs at 60 % of base; the cycle-42 proportional in-flight rescale rule (`deferred-work.md:463`) survives into tier grants — pinned (FR51)
**And** every ladder's card face renders its `STAT current → next` rows from the catalog (no hand copy); the results LOADOUT line (8.21) reads these five tiers
**And** `PROTOCOL_VERSION` bumps (catalog content).

### Story 8.13: Catalog v3 — Torpedoes and Mines

As a captain,
I want three torpedo lines, two mine lines, and the add-ons that home torpedoes and foul propellers,
So that a Torpedo Boat and a Mine Layer sail the weapons their default decks promise.

**Acceptance Criteria:**

**Given** the engine (8.1), the collector (8.4) and slots (8.5)
**When** these lines are filled in from catalog v3 §4
**Then** `torpedoCore.ts` + three equipment rows exist — **LIGHT TORPEDO** (twin sector ±45° about both beams, 45 u/s, 40 dmg, 1 tube, 25 s, no max range), **HEAVY TORPEDO** (bow ±30°, 65 u/s, 50 dmg, 1 tube, 30 s), **SUPERCAVITATING TORPEDO** (bow ±15°, 195 u/s, 50 dmg, 45 s, a straight-runner that NEVER homes; speed and tubes fixed) — three ids over one shared stat shape, one `torp` wire kind, detect-gated, wake painting as today; tiers II–V per §4 with the fractional tube step flooring once (FR53, AR46)
**And** the Light Torpedo's speed is NOT constrained by any hull's boosted max — NO FRIENDLY FIRE (8.4) is the safety property; the old outrun pin is gone (FR53); the captive fish's no-max-range tripwire (`deferred-work.md:1444`) is checked against every torpedo line and recorded
**And** **NAVAL MINES** (rear ±60° to a 150 u leash, arm 3 s, trigger 32 / blast 48, 55 dmg, pool 2, 15 s; uncapped per 8.4; blast ×1.1 compounding with trigger = 2/3 blast) and **CAPTIVE MINES as its own line** (trigger 144 / blast 32, holding one un-upgraded torpedo dealing MINE damage at mine blast radius, cannot be self-detonated, fish no max range, pool 1 / 20 s `[DRAFT]`) are two equipment rows; the shipped captive doctrine is removed from the naval line (FR53)
**And** **ACOUSTIC HOMING** (0.5 rad/s, acquire 120 u, dies at 1300 u; `appliesTo: ['lightTorpedo','heavyTorpedo']`, never the Supercavitating; one card homes every torpedo carried) and **FOULING MINES** (×0.75 both speed caps for 5 s, refresh not stack; Naval Mines ONLY) are add-ons; the homing acquire set is `hitTargets(['hull','decoy'])` minus the owner's hull with `lead.ts` untouched (FR54, AR44)
**And** arcs land in `arcs.ts` (light twin-sector; heavy / supercav bow sectors) and the client's arc render and aim preview read the same functions; the straight-runner re-reveal thread (`:675`) is decided or explicitly carried
**And** the Torpedo Boat and Mine Layer default decks (8.2) now resolve to real weapons end to end in a headless smoke; `PROTOCOL_VERSION` bumps (catalog content; `EquipmentId` widened).

### Story 8.14: The Common Pool

As a captain,
I want every level-up to draw from the one pool every captain shares — anything while I still have an empty weapon slot, upgrades and consumables once all three are full,
So that what I sail is what I drew, not what I brought, and no lobby converges on one kit.

**Acceptance Criteria:**

**Given** the draw (8.3), the opening (8.10), the match pool (8.11) and the deck door (8.2)
**When** the pool replaces the deck (Sprint Change Proposal 2026-09-21, Eric-approved)
**Then** decks are GONE: `checkDeck`, `DEFAULT_DECKS`, `DEFAULT_OWNED`, deck ownership, `loadDeckFor` and the `deckId` room option are deleted (the sanitizer treats `deck`/`deckId` as any unknown key); a seat is a hull and a gun and nothing else; `CONFIG.deck` and `CONFIG.pool` are deleted and 8.11's hidden-pool machinery (`rollMatchPool`, `sanitizePool`, the 50-at-queue count) is retired with them; the catalog remains the single hull-agnostic list of lines (Eric: nothing class-locked), minus the lines 8.15 removes
**And** `drawOffer` deals `CONFIG.offer.size` (4, shipped) DIFFERENT lines from the common pool with UNLIMITED copies — a line's only stop is its cap (tier cap, consumable cap 5, add-on cap 1) and the slot rules (`canStock`, a filled weapon slot); **while any of `Q`/`E`/`R` is empty every kind is eligible and at least one card in the offer is an equipment copy 1** (the 8.10 level-zero guarantee now holds at every level with an open slot); **once all three are filled, equipment copy-1 cards are never offered** — only tier cards for held lines, ladders, the mounted gun's ladder, add-ons whose host is held, and consumables; REDRAW at level zero is unchanged
**And** **the match-wide tilt (Eric 2026-09-21):** `CONFIG.offer.tilt` — each time any participant takes copy 1 of a tiered equipment line, that line's draw weight for every OTHER participant is multiplied by `tilt.factor [DRAFT]` down to `tilt.floor [DRAFT]` (never zero: still possible, less likely); whether copies 2+ also tilt is `[DRAFT]`; humans and bots alike; server-private; the held `BoonOffer` never rerolls
**And** **the gun is a PICK, not a hull fact (Eric 2026-09-21):** the seat carries `hull` and `gun` (`deckGun | machineGun | flak`), chosen at class select and frozen at queue like the hull; a missing or unknown `gun` resolves to the deck gun; slot 0 mounts the chosen gun from 0:00; the pool's gun ladder is the ladder OF THE MOUNTED GUN (deck gun keeps DECK GUN / TURRET / BARREL; MACHINE GUN and FLAK GUN get their own authored ladders in 8.15); the stat package and the class `Shift` stay FIXED per hull; **everything is unlocked for everyone** until progression exists (Eric 2026-09-21)
**And** the three hulls become NAMED SHIP CLASSES with real designations (Eric 2026-09-21, shape: `IBK-01 KABUKI CLASS`): all three names are **[NAME PENDING — Eric]**; internal ids `torpedoBoat` / `mineLayer` / `battleship` and the identity test are untouched until the names are settled; no `deck`/`DEFAULT` string survives in client copy
**And** deck tests are deleted, not skipped; a property test pins the open-slot guarantee, the full-slot exclusion, that the tilt is monotone and floored, and that unlimited copies never exceed a cap; the perception suite is unchanged (the draw is self-private); `PROTOCOL_VERSION` bumps once (the seat and the door change).

### Story 8.15: The Gun Pick and the Class Shifts

As a captain,
I want to choose which gun my ship mounts before I sail, and I want my hull's `Shift` to be its own ability,
So that what a hull IS is visible the moment it is picked, and the weapon lines no longer have to carry class identity.

**Acceptance Criteria:**

**Given** 8.14 (the seat carries `gun`), the universal boost (8.9), the held-fire input contract (D26), the shipped deck gun and the `STUB_ROWS`
**When** the gun family and the Shifts land (Sprint Change Proposal 2026-09-21, Eric-approved)
**Then** THREE mountable guns, universal and slotless in slot 0, each a full `Equipment` module under `CONFIG.guns`: the **DECK GUN** as shipped (360°, 500 u/s, one round, 5 s, its ladder unchanged); the **MACHINE GUN**, a held-fire STREAM — `InputMsg.held: boolean` (REQUIRED; a non-boolean drops the whole message; a LEVEL on `InputStore.latest`), `fireControl` fires one shell per `rateMs` at `now` with no `fireT` and no D1 back-date while `held ∧ inArc ∧ n > 0`; release, arc exit (ONE denial then silence), an empty pool, Tab opening or window blur stop it; bow ±90° (ruled); 4 dmg / 0.25 s / 250 u / 6 s per pool / 15 s `[DRAFT — carried from catalog v3; Eric re-tunes it as a mountable gun]`; the Story 2.1 click-coalescing clause (`deferred-work.md:198`) is discharged here; the **FLAK GUN** — 360°, one shell air-bursting at the click in a wide weak blast that hits hulls AND enemy ordnance (own ordnance immune, Eric 2026-09-11; mask `hull | mine | decoy | ordnance`), 10 dmg r40 u, 8 s `[DRAFT]` (FR53, FR58, AR44, AR45)
**And** each gun has its own ladder: DECK GUN / TURRET / BARREL stay the deck gun's (8.12, not re-authored); MACHINE GUN and FLAK GUN each get an authored ladder — steps `[DRAFT — Eric]` — offered only while that gun is mounted; the RELOAD ladder touches all three
**And** HORIZONTAL MISSILE, MONITOR GUN and HEAT SEEKING are DELETED end to end (ids, `STUB_ROWS`, catalog rows, `boonCopy` names, icons, the `arcing` flag idea); no `missile` wire kind is ever added; the catalog header re-states its line and card counts
**And** the class Shifts (`CONFIG.shipClasses.<id>.shift`), one per hull, FIXED (Eric 2026-09-21): **SPEED BOOST** on the `torpedoBoat` hull — the shipped numbers (+25% max speed, 10 s, 25 s cooldown; the GDD's "20 s" is corrected to the shipped value unless Eric re-rules); **INSTANT RELOAD** on the `mineLayer` hull — resets the reload clock of the mounted gun and every fitted `Q`/`E`/`R` weapon to ready, consumables untouched, cooldown `[DRAFT]`; **DAMAGE CUT** on the `battleship` hull — incoming hull damage ×0.5 for `[DRAFT]` s on a `[DRAFT]` cooldown, applied inside the one `applyDamage` gate (8.4), victim-private; the RELOAD ladder's −5%/tier on the Shift cooldown holds for all three; slot 1 stays the Shift slot and its HUD square reads the hull's ability glyph; bots use each through the same input pipeline (tactics in 8.20)
**And** gun-shell signal rules hold for every gun (Eric): `sp` for all three; `hc` exactly one per shell resolution; `mz` PER SHELL including the stream (the deck gun's multi-barrel salvo still collapses to one flash), the stream's `mz` cost MEASURED at 20 streaming bots before the 0.25 s cadence is trusted; the reveal gains ONE field `w` (weapon FAMILY, no range-derivable value, no identity) — a DECLARED disclosure widening, ledgered; the flak burst is a burst like any other; the perception invariant suite iterates the gun rows (a signal cannot exist without coverage) and still counts exactly SIX exceptions (AR46, NFR21, NFR23)
**And** arcs and aim points land in `arcs.ts` / `aim.ts` (machine-gun bow sector and range clamp; flak burst point); the client draws each; the slot's held-fire drain (amber fill along the floor while a stream drains) renders per UX-DR52; the class-select layer shows, per hull, the gun picker (three chips, deck gun preselected) and the Shift ability line — layout per the DESIGN.md flags in the 2026-09-21 proposal §4.5; every hull resolves end to end in a headless smoke with each gun mounted; `PROTOCOL_VERSION` bumps once (`held`, the `gun` seat field, `w`).

### Story 8.16: Catalog v3 — Shield, Chaff, Decoy

As a captain,
I want a shield that eats the next hundred damage, chaff that fills enemy radar with fakes, and a decoy that draws and blocks torpedoes,
So that the three deception-and-defence consumables exist and the radar buoy they replace is gone.

**Acceptance Criteria:**

**Given** the damage gate (8.4), consumables (8.7) and the shipped radar buoy + jamming machinery
**When** these consumables are filled in as ruled (catalog v3 §4 as amended; they are lines in the common pool, 8.14)
**Then** **SHIELD BLOCK** (key-fires) sets `ship.shield = { hpLeft: 100, until: now + 10 s }` read inside `applyDamage` FROM EVERY SOURCE, storm and burn included (Eric); a second shield REPLACES (Eric 2026-09-11); the shooter gets NO tell — their `hc` fires and the victim's `dmg` reads 0 (Eric 2026-09-11); the owner's HP register reads hull + shield PAST max — `HULL 312/250` — in a changed colour `[ASSUMPTION: info]`, reverting on deplete or expire, **NUMBER ONLY** — no globe ring, no hull ring (Eric 2026-09-11; the `shield-ring` token is retired from DESIGN.md); whether an absorbed hit plays a distinct VICTIM cue stays open (FR55, AR47, UX-DR46)
**And** **CHAFF** (key-fires) puts a `FakeSource { x, y, radius: 120, count: 10, until: now + 15 s, seed }` on the ship; `scatterJamFakes` generalizes into `game/fakes.ts` `scatterFakes(seed, epoch, cx, cy, radius, count)`, emitted through the observer's own `blipGate` + `blipShape`, owner-exempt, epoch-rescattered per sweep, and **WATER-FILTERED** (rejection-sampled against island geometry — the ledgered jamming defect `deferred-work.md:1434` closes here); the perception tests' fourth `verifyBlip` arm recomputes fakes from seed + epoch + source; the jamming carve-out gains a second SOURCE, the six exceptions stay six; no on-water effect, no "chaff active" readout — the owner-side twin is the `×n` decrement (FR55, AR46, NFR21, UX-DR56)
**And** **DECOY BUOY** (key primes, click fires into the mine's rear arc, blocked placement refused without spending) drops `DecoyState { id, ownerId, x, y, hp: 50 }` into a `decoys` store with no lifetime; `DecoyView { id, x, y, own, hp? }` with `hp` present ONLY when `own` (stripped by `materialize()` — the `sunk.seen` idiom); **it PAINTS on radar** through the buoy's footprint path (Eric 2026-09-11); enemy homing ordnance retargets onto it and any ENEMY torpedo detonates on it (the missile was cut 2026-09-21); **the owner's own torpedoes PASS THROUGH the owner's own decoy** (Eric 2026-09-11); a shell damages it, gun or flak burst clears it; it renders in the OWNER's hue for all observers; the decoy-wake thread (`:728`) and the owner-death persistence tell (`:98`) are decided here (FR55, FR57, AR48, UX-DR56)
**And** **the RADAR BUOY is DELETED end to end** — equipment, `BuoyView`, `buoyGate`, the `gun` / `jamming` doctrines, `ownBuoyScopeBlips`, the `src` blip tag, `FrameMsg.buoys`, `CONFIG.radarBuoy`, `radarBuoy.ts`, `render/buoys.ts` (→ `render/decoys.ts`), with its four ledgered threads (`:1409`, `:1419`, `:1424`, `:1429`, `:1449`) stamped closed by deletion; `FrameMsg.decoys?` is a registry pseudo-row; `PerceptionView.decoys` replaces `buoys` (FR57, AR48, AR53)
**And** SHIELD absorbs, it does not reduce — the only damage-reduction concept in the game is the Battleship hull's DAMAGE CUT `Shift` (8.15), applied inside the same `applyDamage` gate (its order relative to the shield is `[DRAFT — Eric]`); `PROTOCOL_VERSION` bumps (`OwnShip.shield`, the `decoys` channel, `buoys` gone).

### Story 8.17: Catalog v3 — Star Shells, Broadside, Phosphor, Flash

As a captain,
I want star shells and the broadside to climb tiers like every other weapon, phosphor shells as their own damage-and-burn weapon, and a flash shell I can stock and fire to blind whoever it catches,
So that the last two empty ladders and the last two add-on cards are gone and only star shells reveal.

**Acceptance Criteria:**

**Given** the tier system (8.1), the damage gate (8.4), consumables (8.7) and the shipped star shell, broadside and add-on machinery
**When** these four lines are filled in as ruled (Eric 2026-09-29; catalog v3 R31 / R35 as ruled)
**Then** **STAR SHELLS** is a tiered weapon: tiers II–V each −5 % reload, +2.5 s lit, ×1.1 lit radius, +0.5 flares; the flare deals 10 / 12 / 15 / 17 / 20 damage to every non-owner hull inside the whole lit circle at burst (amendment 39's damageless flare superseded); the lit zone still reveals to the firer and extends every deck gun's reach (amendment 114) *(Damage ladder SUPERSEDED 2026-10-01, amendment 208: star shells now burst 20 / 22 / 25 / 27 / 30 — swapped with phosphor.)*
**And** **BROADSIDE** is a tiered weapon: tiers II–V each −5 % reload, +1 spread rung, +0.5 turret (5 at III, 6 at V); 15 damage per shell at every tier; no separate damage / turret / spread cards
**And** **PHOSPHOR SHELLS** is its own 360° tiered equipment line (a Q/E/R slot): one shell to the click at the radar rung, 20 s reload, bursting for 20 / 22 / 25 / 27 / 30 damage on every non-owner hull inside the whole zone and leaving a BURNING ZONE of r100 u (×1.1 per tier II–V) for 8 / 8 / 9 / 9 / 10 s at 5 / 6 / 7 / 8 / 10 hp/s on every non-owner hull whose centre is inside — a hazard only: drawn for every observer whose radar reaches its centre, revealing nothing and extending no reach; `FrameMsg.burnZones` is a registry pseudo-row with the lit zone's gate; the six exceptions stay six *(Burst ladder SUPERSEDED 2026-10-01, amendment 208: phosphor now bursts 10 / 12 / 15 / 17 / 20 — swapped with star shells; the burn is unchanged.)*
**And** **FLASH SHELLS** (internal id `dazzleShells`) is a belt consumable (cap 5, no reload; key primes, click fires) firing one 360° shell to the radar rung that bursts ONCE in r150 u: every non-friendly hull whose centre is inside is dazzled for 10 s — its sight becomes 1/8 of its intel (radar) range — with no lingering zone, no light, no damage; a second flash extends to the later expiry
**And** the star-shell `phosphor` / `dazzle` verbs, the `LitZoneView` `phos` / `daz` flags and both add-on rows are deleted; no add-on line remains in the catalog; `PROTOCOL_VERSION` bumps (the burn-zone channel, the lit-zone flags, the id kind moves)
**And** bots get minimal interim rows (8.20 owns the table); card faces print every authored tier step; hover copy and the two new glyphs are implementer drafts for Eric.

### Story 8.18: Smoke Screen as a Sight Occluder

As a captain,
I want to lay a trail of smoke that hides me and whatever is behind it from eyes but not from radar,
So that smoke is a real sight tool with one occlusion rule, not a special case per sensor.

**Acceptance Criteria:**

**Given** consumables (8.7) and the five sight-tier sensors
**When** D24 lands
**Then** `SmokePuff { id, ownerId, x, y, bornAt, until }` lives in a new `world.smoke` store; `puffRadius(puff, now)` in new `shared/src/sim/smoke.ts` = `r0 + (r1 − r0) × min(1, age / expandMs)`; NEW `CONFIG.smokeScreen.{r0: 40, r1: 60, lifeMs: 30000, layMs: 5000, puffIntervalMs, expandMs [DRAFT]}` — **the existing `CONFIG.smoke` is WOUNDED smoke and is untouched**; `smokeScreen.activate` (key-fires) stamps `ship.smokeUntil`; a new `STEP_ORDER` row `stepSmoke` (after `sampleWakes`, before `applyStorm`) drops a puff at the stern every interval while laying and expires dead puffs (FR55, AR43)
**And** ONE predicate `sightClear(a, b, islands, puffs, now)` = `losClear(...) && !puffs.some(segCircleHit(...))` replaces `losClear` at exactly the SIX call sites of the five sight-tier sensors (`shipSees`, `pointSighted`, `pointDetected`, the `mz` halo, the `sm` halo, the foghorn's one-step muffle); `blipGate` and `buoyGate`/its successor are untouched BY CONSTRUCTION; `ownZoneCovers` gains no smoke term (a lit zone sees into smoke as it sees past islands — pinned, ledgered); the rule is SYMMETRIC — a puff hides its occupant, hides everything behind it and blinds an observer inside it (AR43)
**And** the wire is `SmokeView { id, x, y, t0 }` with no radius (the client runs shared `puffRadius`), a `smoke` registry pseudo-row visible iff the CENTRE is within `sight + puffRadius` with ISLAND-ONLY LOS or `ownerId === me` (a puff stays visible from inside another puff), `FrameMsg.smoke?`; bots receive it via `observe()` (AR43, AR53)
**And** the perf pin runs perception at 20 observers × 200 live puffs inside the 50 ms tick; `/metrics` gains `world.smokeLivePeak`; live puffs are bounded by stacks × `layMs / puffIntervalMs` (NFR23)
**And** puffs render grey in the `{colors.wounded-smoke}` family and differ from wounded smoke by SHAPE — discrete expanding puffs laid astern, never a plume off a hull; `render/smokeScreen.ts` is NEW and `render/smoke.ts` stays wounded smoke; own puffs are always visible to the owner (UX-DR56)
**And** the invariant suite iterates the `smoke` row and still counts SIX exceptions; `PROTOCOL_VERSION` bumps (the `smoke` channel).

### Story 8.19: Wake Drafting

As a captain,
I want a small speed lift when I ride inside another ship's wake,
So that formation and pursuit have a physical reward, felt in the helm and never announced on the HUD.

**Eric gate:** `CONFIG.wake.draft.lift` and `halfWidthU` are `[DRAFT]` with NO placeholder — Eric sets both when this story opens.

**Acceptance Criteria:**

**Given** the shipped wake sampler and the kinematics fold `boosted → slowed → hooks`
**When** D23 lands
**Then** `draftLift(ribbons, x, y, now, cfg)` in `shared/src/sim/wake.ts` returns the MAX (never the sum) over every OTHER hull's ribbon (own and torpedo ribbons excluded) in `[0, cfg.lift]` within `cfg.halfWidthU`; `draftedKinematics(kin, lift, active)` in new `shared/src/sim/draft.ts` raises the forward cap by `lift × kin.maxSpeed`; the fold becomes `boosted → slowed → drafted → hookKinematics` and is asserted byte-identical at both call sites (`world.ts stepShips`, `prediction.ts tickKin`) (FR50, AR42)
**And** the server reads ribbons as they stood after LAST tick's `sampleWakes` (one tick old IS the definition, pinned); `OwnShip.draft?: number` is self-private and omitted at 0; `prediction.setDraft(you.draft)` replays the latest scalar across un-acked ticks; a parity pin proves the tree is byte-identical to `HEAD` at `draft = 0` (NFR22)
**And** drafting is not a registry row and not a perception exception; the "a wake is under you" scalar disclosure is DECLARED and ledgered (NFR21); trails merge, echoes don't — both hulls still paint; bots get it passively; the harness reports time-in-draft
**And** drafting is FELT with NO HUD readout (UX-DR57); `PROTOCOL_VERSION` bumps (`OwnShip.draft`).

### Story 8.20: Bots Draw from the Pool

As a solo player,
I want the nineteen AI captains to draw from the same pool I do, pick a gun, use their hull's `Shift`, stock and spend consumables sensibly, and be measured on it,
So that Solo vs AI plays the same game I do and the harness can tell whether the catalog is balanced.

**Acceptance Criteria:**

**Given** every prior Epic 8 story
**When** D31 lands (re-cut 2026-09-21: bots sail no decks)
**Then** `BOT_DECKS` and the boot-time `checkDeck` test are DELETED with the deck (8.14); a bot is seated through the same `addShip(hull, gun)` path as a human, its gun from an authored `BOT_GUNS: Record<BotProfileId, GunId>` table `[DRAFT]`, and draws from the same common pool under the same tilt (FR59, AR50)
**And** `ai/consumables.ts` carries `CONSUMABLE_TACTICS: Record<ConsumableId, ConsumableTactic>` — TOTAL, deep-frozen, `{ want(ctx), solve?(ctx) }`, only the decoy solving a placement — and `EQUIPMENT_TACTICS` is total over the NARROWED `EquipmentId` (three guns, no missile, no monitor), so no consumable and no weapon can compile without a bot rule; `ai/shift.ts` carries `SHIFT_TACTICS`, one rule per hull ability (boost / instant reload / damage cut), total over the hull ids; every tactic BODY is a facilitator proposal `[DRAFT]` (FR59, AR50)
**And** `spending.ts` weights LINE ids including consumables, consults `canStock`, never mulligans by default, and **provably buys equipment lines** — the Story 7-5 gap (0 of 2,495 offers took an acquisition; `deferred-work.md:1414`) has a pinned bar that fails if a profile's hand goes dead; the `siege` table is RE-AUTHORED, not ported (`:1454`); the ML tables' dead `buoyGun` override goes with the buoy; temperament still modulates PROACTIVITY ONLY (FR59)
**And** the batch-sim harness gains `--gun authored | random` arms (replacing `--bots N`'s implicit fixed fit; the `--deck` arms never ship), reports the gun mix, the live-mine peak and time-in-draft, and pins the bars: gun-mix win band (replacing starter-vs-veteran), weaponless-at-level-n rate (the open-slot guarantee's measurement), pure gunboat, heal-take rate, levels wasted, and the tilt's effect on line spread across a lobby (FR59, AR50)
**And** **balance cycle 1's class numbers are declared VOID** and a fresh baseline is run before any tier is tuned (Murat's flag, 2026-09-04); the blind-vacuum control is re-run in-cycle (`:1630`); the `encounterSpan.ts` killing-blow bias (`:1744`) is stated in the evidence file; the evidence lands as `batch-sim-evidence-<date>.md` (AR18, FR59)
**And** `ai/` still never imports `world.js` (the ESLint ban and the `observeSpectator` pin hold); no PV change.

### Story 8.21: Results LOADOUT and the Match Record

As a captain,
I want the results screen to show the loadout I ended with, and the server to keep a record of what every captain drew in the match,
So that I see what I built and Eric can see what everyone built — without anyone seeing an enemy's draws.

**Acceptance Criteria:**

**Given** the bar (8.6) and all catalog lines
**When** the results and record land
**Then** the results modal's BOONS ACCRUED / LAST OFFER blocks are RETIRED (their two-line cut taken — `deferred-work.md:964` closed) and replaced by ONE `LOADOUT` block (ratified copy): the hud-bar's slot row as it ended — the mounted gun leading — at scale .72 with tier numerals on the absolute ramp and `×n` stock badges (a depleted consumable reads EMPTY), and beneath it one line of the five ship ladders `ARMOR III · SPEED IV · TURNING II · RADAR SWEEP II · RELOAD III` in ramp colours; modal ≈ 735 px at the floor is accepted; everything else on the modal stands (FR60, UX-DR55)
**And** drawn / taken appears NOWHERE in results (it is Epic 10 match-history content — the account epic, Epic 9 until 2026-10-06); enemy draws are shown to no player by any surface (FR60)
**And** the room builds a server-only `MatchRecord` from `World` + `Match` (`game/matchRecord.ts`: per participant the hull, the gun, cards drawn and taken with `T+` stamps, placement, kills; `MatchEndSummary` — no deck, no pool: neither exists after 8.14) and calls `accountWriter.recordMatch(record)` at ONE site (the results hook), fire-and-forget, never awaited on the tick; the writer is a PORT the room is handed and this story ships the `NullWriter` (Epic 9 plugs in the store); **`MatchRecord` is NEVER `ResultsMsg`** — a pin asserts no `deck*` key on `ResultsMsg` (FR60, AR33, NFR20)
**And** the `endedBy: 'lastHumanLeft'` reachability note (`:921`) is checked before the enum is persisted; no PV change (the record never rides the wire).

### Story 8.22: How-to-Play and Copy Re-cut

As a new player,
I want How-to-Play to describe the game that now exists — the pool draw, the gun pick, the class `Shift`, nine slots, consumables, REDRAW,
So that the only place a feature is explained is not describing the old one.

**Acceptance Criteria:**

**Given** every Epic 8 feature landed
**When** the copy pass runs
**Then** How-to-Play's EQUIPMENT and UPGRADING sections are rewritten for the common pool (anything while a weapon slot is open, upgrades and consumables once all three are full), the gun pick (deck gun, machine gun, flak gun), the three class `Shift` abilities, the class names as settled, the nine slots, consumable stocking and firing (which fire on the key, which prime then click), the level-zero offer and REDRAW, and the win condition survives; keys render as keycaps in the refit-card chip family; **still NO glossary** (Eric: *"NO FUCKING GLOSSARY"*) and no in-game explanatory copy anywhere (FR71, UX-DR59, UX-DR72)
**And** the toasts read `card fitted` / `consumable stocked`; the bank-chip cue reads `TAB TO REFIT`; the `▲ LEVEL UP — TAB TO REFIT` toast twin is untouched (UX-DR45, UX-DR48)
**And** no `deck`, `DEFAULT` or `STARTER` string ships in client copy (UX-DR77 is void — there is no built-in deck to name)
**And** `client/src/__tests__` pins the section set and the absence of a glossary heading, as Story 7.3's tests did; client-only, no PV change.

*(Built 2026-10-01, cycle 161 — epic-8 amendments 204–207. Eric's rulings in-run: the three classes print **SPEEDBOAT · REPEATER · DREADNOUGHT** (204); the toasts stay `◆ <LINE> FITTED` / `◆ <LINE> STOCKED` — the `card fitted` / `consumable stocked` line above is shorthand for 8.7 ruling 14 (205); the page ALSO describes every weapon, in a human voice, never "fish" — "no glossary" was never "no weapon descriptions" (206). SHOOTING is re-cut with the gun pick too, and the Settings key rows that became false are fixed (207).)*


## Epic 9: Tune and Clean *(inserted 2026-10-06 — `sprint-change-proposal-2026-10-06.md`; GDD E9)*

Eric's zero-in epic between The Pool and The Account, in HIS order: the balance and feature stories first, the test audit and the fixes after (*"The tuning pass and new stuff are going to happen before the test audit and other fixes."*). Eight stories *(re-cut 2026-10-11 to eleven by `sprint-change-proposal-2026-10-11.md`: 9.2 Speed Boost and 9.3 Healing Buoy CANCELLED; 9.2 keys, 9.3 countermeasure, 9.4 fouling shell, 9.5 ramming, 9.6 five tiers inserted in Eric's numbered order; the old 9.4–9.8 are 9.7–9.11; re-cut again 2026-10-13 to twelve by `sprint-change-proposal-2026-10-13-twelfths-ladder.md`: 9.8 The Twelfths Ladder inserted after 9.7 Armor, the tail is 9.9–9.12; re-cut 2026-10-23 by `sprint-change-proposal-2026-10-23.md`: 9.17 is the Dependency Sweep, How-to-Play and Record moved out of the epic to the Epic 10 correct-course)*. Standing constraints on every story: **every number is Eric's**, ruled at the story's spec step through AskUserQuestion — the spec author never fills one in and marks any unruled clause as unruled; guns are balanced by Eric's math, never by sim (2026-10-02), and the sim measures attrition and class share only (quick runs ≤ 99 matches, never unprompted); the master perception invariant keeps exactly SIX exceptions and is EXTENDED, never widened, for any new event; no friendly fire, ever; new card glyphs are rendered and shown to Eric before they are committed; new-feature explanations go to How-to-Play only, in Eric's copy; a design gap found at review is an AskUserQuestion before the PR, never a ledger entry. The epic's own rulings live in `epic-9-context-amendments.md`.

### Story 9.1: The Tuning Pass (Eric steers)

*(DONE 2026-10-08 — closed by Eric at cycle 171 / PR #262 after three sessions: cycle 169 the big ocean, 170 the storm ramp + 8,000 wide, 171 mines at sight + the mine circle + captive 120; amendments 2–20. Cycle 169, 2026-10-07: Eric's own harness session first (batch-sim-evidence-2026-10-06.md); shipped the 5,500 u ocean, 10 % land and the literal ring ladder 11000 → 7000 → 4000 → 2000 → 0 for him to test on development; hull hp and the spawn layout untouched; epic-9 amendments 2–9. The "dials" below are the ones he named on 2026-10-06, not a list — amendment 2.)*

As Eric,
I want one story dedicated to time-to-kill and to escaping combat, where I turn the dials live against the staging build,
So that a fight lasts long enough to be a fight and breaking off is a real option.

**Eric's brief (2026-10-06, verbatim):** *"I have my own ideas for some fixes. We simply want to have a story dedicated towards adjusting this, and I will steer it there. Hull HP is one metric to tweak, but I also want to play with the size of the map, the proportion of islands and landmasses, and perhaps even switching from one ring of 20 spawns around the outside, to one outer ring of 12 and one inner ring of 8, just to mix things up."* On escape, the main reason it is too hard today: **too few escape tools** (Story 9.2 is the first new one).

**Acceptance Criteria:**

**Given** the shipped 0.18.33 game and Eric at the helm of this story
**When** the pass runs
**Then** the dials Eric named are reachable as `CONFIG` values or map-generation parameters, each one a single source of truth: the three hulls' `hp` (`CONFIG.shipClasses.*`), the map radius (`CONFIG.map.baseRadius`), the island coverage band (`TERRAIN_PARAMS` cover bounds in `sim/map.ts`), and the spawn layout — today one ring of 20 at `spawnFraction` of the radius; the two-ring layout (outer 12, inner 8) is built only if Eric rules it in, with its radii his numbers
**And** every value Eric changes is recorded in `epic-9-context-amendments.md` as his ruling with the date, and `[DRAFT]` marks anything he has not yet ruled
**And** map generation keeps zero transcendentals and stays byte-identical across engines; any spawn-layout change passes the navigability and coastline-clearance guards in `sim/map.ts` and is covered by the existing property tests
**And** gun numbers are not touched off sim evidence; any gun change is Eric's math, stated as such
**And** `PROTOCOL_VERSION` bumps only where the client reads a changed block; both trackers stamped; How-to-Play's derived stat tables follow `effectiveStats()` with no hand edit.

### Story 9.2: Speed Boost Consumable *(CANCELLED 2026-10-11 — Eric: "Speed Boost and Healing Buoy will not be being added, after all." `sprint-change-proposal-2026-10-11.md`; the original text is in that proposal's predecessor, `sprint-change-proposal-2026-10-06.md` §2.)*

### Story 9.3: Healing Buoy *(CANCELLED 2026-10-11 — same ruling. The 9.2–9.6 numbers below are re-used for the five stories Eric set on 2026-10-11, in his numbered order.)*

### Story 9.2: Every Consumable Has a Key *(inserted 2026-10-11 — `sprint-change-proposal-2026-10-11.md` §4.1)*

*(BUILT 2026-10-11 — cycle 172, 0.18.37, PV 74 → 75; spec-9-2-every-consumable-has-a-key.md; epic-9 amendments 31–37: six keys with CHAFF retired now (3 = SMOKE SCREEN, 4 = FLASH SHELLS until 9.3/9.4), no cap copy, the 9 px floor wins on the strip, LOADOUT shows the full strip, a zero-stock press flashes red, How-to-Play/Settings wording left for 9.11, the live bar judged on staging rather than before commit.)*

As a captain,
I want every consumable kind on its own fixed key, always,
So that I never lose a pick to a full belt and my hands learn one layout.

**Eric (2026-10-11, verbatim):** *"Consumable belt is being phased out. All captains can carry all consumables. Each is tied to a specific number key by default, changeable once keyboard controls are changeable, (for example, HULL REPAIR could be on 1, SHIELD on 2, etc.). This is still limited by the max carry count."* Cap is 5 per kind. HUD direction ruled on sight: option D′ of `ux-designs/…/mockups/hud-consumables-1.html` — *"D is the 'correct' approach imo. Perhaps we also scale up the HP/speed circles a little bit, and scale down the icons, so it looks like a more coherent panel with 'edges' (even if just implied)"* … *"Without the 'hairline panel' outline is perfect."*

**Acceptance Criteria:**

**Given** the nine-slot loadout with four belt slots (8.5, 8.7) and the common pool (8.14)
**When** the story lands
**Then** the four belt slots are gone from the loadout: stock is a per-kind count with cap 5 the ONLY consumable refusal (`atCap`); `beltFull` and the "SLOTS FULL" card treatment are deleted; drone drops stock any legal kind (amendment 226's full-belt branch is moot); bots read per-kind counts
**And** every consumable kind has a fixed default key — `1` HULL REPAIR · `2` SHIELD BLOCK · `3` MULTI-SPECTRAL COUNTERMEASURE · `4` FOULING SHELL · `5` DECOY BUOY · `6` SUPERCAVITATING TORPEDO (the order Eric accepted 2026-10-11; a stub line has no key) — on Digit and Numpad rows; the refit window's digit pick and its close grace cover `1`–`6`; rebinding is out of scope until controls are configurable
**And** the HUD bar is re-laid to D′: globes 124 px, weapon squares 46 px with 24 px icons, an unframed strip of six 34 px squares (16 px icons, 4 px gap) stacked above the weapon row, key chips under every square, stack height equal to the globe so the globes' tangents are the panel's edges, NO drawn panel; a new ZERO-STOCK slot state (fixed kind at 0: dashed edge, icon at .45, no badge); every other slot state, the refit dim, the XP strip and the UI scale untouched; the mock is read literally unless Eric nudges a number at the spec step, and the live bar is shown to him before commit
**And** `hudBarLayout` stays pure and pinned against the mock; `PROTOCOL_VERSION` bumps (loadout shape is wire contract); How-to-Play's consumable section states the keys in Eric's copy at 9.11; both trackers stamped.

### Story 9.3: Multi-Spectral Countermeasure *(inserted 2026-10-11 — proposal §4.2)*

*(BUILT 2026-10-11 — cycle 174, 0.18.39, PV 75 → 76, epic-9 amendments 40–51; the card prints MULTI-SPECTRAL CM (amendment 48); the hover sentence seeds 9.11 (amendment 49); `spec-9-3-multi-spectral-countermeasure.md`.)* *(SESSION 2 BUILT 2026-10-12 — cycle 175, 0.18.40, PV 76 → 77, epic-9 amendments 52–54: after Eric's staging look the cloud is a CLIENT OVERLAY, a spray-painted bitmap like the radar layer, drawn above every other hull and name AND as a phosphor copy above the radar paints — "THIS SMOKE ALSO PAINTS RADAR RETURNS"; the server hides nothing behind it; the "pixels block sight / radar" clauses above are superseded.)* *(SESSION 3 BUILT 2026-10-12 — cycle 176, 0.18.41, PV 77 unchanged, epic-9 amendments 55–56: Eric rejected the session-2 look on staging ("sprayed the spray tool itself … green at ALL times"); the haze is a smoke brush (soft puffs of many sizes and greys, light grey, 8 s fade) matching his reference image, and the radar copy is painted per cell by the beam wedge only; approved by Eric from a rendered time-lapse before the PR.)* *(SESSION 4 BUILT 2026-10-12 — cycle 177, 0.18.42, PV 77 unchanged, epic-9 amendments 57–58: Eric on 0.18.41 "Visually, that is perfect. It's not being read by radar … returns in strength based on how thick the smoke is" — the phosphor copy is deleted and the cloud is a return source for the radar's own heat grid, intensity by thickness.)* *(SESSION 5 BUILT 2026-10-12 — cycle 178, 0.18.43, PV 77 unchanged, epic-9 amendment 59: Eric on 0.18.42 "The smoke is visible outside of 5/8 intel range … I can only infer it from radar returns" — the grey haze is halo-masked to the viewer's 5/8 intel radius, the wounded-smoke rung; beyond it only the radar returns.)* *(SESSION 6 BUILT 2026-10-12 — cycle 179, 0.18.44, PV 77 unchanged, epic-9 amendment 60: Eric "if I can't see it because of an island or any other sight block, don't render it" — the halo mask is a line-of-sight mask; islands cut shadows into the 5/8 disc.)*

As a captain breaking contact,
I want one countermeasure that blinds eyes and radar alike,
So that the cloud I make is the thing hiding me, not a trick of fake echoes.

**Eric (2026-10-11, verbatim):** *"Smoke and Chaff is being merged into one consumable: A Multi-Spectral Countermeasure. Instead of leaving a smoke trail, it should puff out in a wide region at first and grow. Rather than being a translucent circle, i want the smoke effect to be done with pixels. Rather than doing the random ship-like returns, those pixels will actually directly interfere with both vision and radar, until they fully dissipate."* Rulings: *"It blocks the owner's sight, but not radar. Blocking should fade with pixels wrt radar."* Timing starts from chaff's; *"a little bigger initially and a lot bigger as it dissipates."*

**Acceptance Criteria:**

**Given** SMOKE SCREEN (8.18, cycle 156/162 sizes) and CHAFF (8.16) and the 9.2 key row
**When** the line lands
**Then** `smokeScreen` and `chaff` leave `CONSUMABLE_IDS` and the catalog, replaced by one `consumable` line (cap 5) named MULTI-SPECTRAL COUNTERMEASURE on key `3`; `fakes.ts` and the chaff ghosts are deleted; the in-smoke one-eighth sight rule (`inSmokeSightFraction`, `stampInSmoke`) is retired
**And** one press makes ONE cloud centered on the hull (no lay window, no trail) whose pixels are a pure seeded function of `(id, now − t0)` in `shared/src/sim/` — both sides derive identical pixels from the existing `{id,x,y,t0}` wire shape; nothing new leaves the server; the SIX perception exceptions are unchanged
**And** a sight line is blocked when it crosses any living pixel's footprint, for every observer INCLUDING the owner; a radar ray is blocked the same way for every observer EXCEPT the owner; as pixels die and spread, more lines pass — that decay IS the fade; the numbers Eric accepted 2026-10-11 are the CONFIG defaults offered back at the spec step: lifetime 15 s, pixels born inside r 200 u drifting to r 500 u by end of life, per-pixel death times spread over about 6–15 s, footprint about 6 u, a few hundred pixels, with a bounding-circle pre-test ahead of the per-pixel segment test
**And** the client draws the cloud as those same pixels (no disc), in the fog-immune layer, with the chart order of amendment 224(b) kept (radar returns never beneath the cloud); the glyph is shown to Eric before commit
**And** the perception invariants gain the countermeasure's row with an oracle mirror and non-vacuity counters for sight AND radar; bots use it in `disengage` by the 8-20 rule; drone drops can roll it; `PROTOCOL_VERSION` bumps; both trackers stamped.

### Story 9.4: Fouling Shell *(inserted 2026-10-11 — proposal §4.3)*
*(BUILT 2026-10-12 — cycle 180, 0.18.45, PV 77 → 78, epic-9 amendments 61–70; Eric's spec-step rulings: numbers as accepted, OUTLINE inside test, visible like a burn zone, same source never stacks, bots fire in both postures, card copy; the zone reads as its own kind — "murk and net" on the chart, the fouled-prop glyph (amendments 68–69); `spec-9-4-fouling-shell.md`.)* *(SESSION 2 2026-10-12 — cycle 181, 0.18.46, PV 78 unchanged, amendments 71–72: the foul zone is weed squiggles plus the net at the readable strength — the dark murk could not show on the black sea.)*

As a captain,
I want a shell that leaves a patch of water nobody can run through at speed,
So that I can pin a chaser or stall a target — at the cost of fouling myself if I sail into it.

**Eric (2026-10-11):** *"a consumable that can be used to create a region that slows movement, as though anyone in it was hit by a fouling mine. This is either a separate item, or a strict replacement for the Flash/Dazzle Shell."* Ruled: *"lets call it a replacement as they serve the same purpose... engage/disengage."* *"Yes it does slow you."* *"instead of 'strongest slow wins,' lets stack these as they are different sources."* Name FOULING SHELL accepted.

**Acceptance Criteria:**

**Given** FLASH SHELLS (8.17; `dazzleShells`) and the fouling mine's slow (8.13)
**When** the line lands
**Then** `dazzleShells` leaves `CONSUMABLE_IDS` and the catalog, replaced by `foulingShell` (cap 5, key `4`); `CONFIG.flashShells`, `applyFlash` and `dazzledUntil` are deleted on both sides
**And** it fires exactly as FLASH did — one click-aimed ballistic shell to radar range, zero damage, bursts once, hits nothing — and the burst leaves a stationary slow REGION; defaults Eric accepted, offered back at the spec step: r 150 u, 15 s, factor 0.75 inside, the slow lingering 5 s after a hull leaves
**And** every afloat hull inside is slowed, the OWNER included (not damage, so the no-friendly-fire rule does not exempt it — Eric's ruling); slows from different sources STACK multiplicatively through the one `slowedKinematics` fold on both sides (shell × mine), and the predictor mirrors the region
**And** the region is a signal-registry row observed like a mine ring (painted and sighted, its own glyph on the water and on the card, shown to Eric first); invariants extended; `PROTOCOL_VERSION` bumps; bots fire it by the 8-20 rule; both trackers stamped.

### Story 9.5: Ramming and Contact Damage *(inserted 2026-10-11 — proposal §4.4)*
*(BUILT 2026-10-13 — cycle 182, 0.18.47, PV 78 → 79, epic-9 amendments 73–84; Eric's spec-step rulings: dials as accepted, the predictor pushes sighted contacts, damage cut and shield apply, kill feed unchanged, bot ram live [DRAFT], drones avoid only, visual judged on staging, no run, land hit plus grind, wrecks solid; the review-gate ruling (83): a hit latches per charged contact and pressing bleeds; `spec-9-5-ramming-and-contact-damage.md`.)*

As a captain,
I want hull contact to hurt — a full-speed ram as a last-ditch way to sink, a grind as a slow bleed, a grounding as a mistake that costs,
So that keeping my distance and steering clear of land are real decisions.

**Eric (2026-10-11):** *"I would like to add RAMMING and contact hull damage into the game, creating an incentive to stay away from other ships and avoid running aground. Obviously, all bot/drone profiles will need to account for this."* *"this should work fairly realistically, in that flat out ramming an enemy ship at full speed is a last ditch effort to sink it, while grinding up against another ship could deal lesser damage over the duration of contact."* Rulings: **energy law** (damage with speed squared), **mass split** (the lighter hull absorbs more), **mass = effective max hull** (*"Abstracting around only Max Hull would work better"* — length × beam rejected), bots get a **ram disposition** whose trigger is a playtest question.

**Acceptance Criteria:**

**Given** `resolveShipPose` / `applyGroundingDamp` (islands only; hulls pass through each other today) and the bots' island-avoidance terms
**When** the story lands
**Then** hulls are SOLID: a new pure shared resolver pushes overlapping hulls apart as the coast pushes a hull, in `STEP_ORDER` and in the client predictor identically
**And** contact damage follows the model of record: relative velocity split into normal `v_n` and tangential `v_t`; a HIT once per contact when `v_n` exceeds the allowance — `E = ½·μ·v_n²`, `μ = mA·mB/(mA+mB)`, hull A takes `E · mB/(mA+mB) / K`; a GRIND per second while pressed together — `g · v_t · mB/(mA+mB)`; LAND as infinite mass times a softness factor, the quarter-speed cap kept; masses are `effectiveStats().maxHp`; all damage through `applyDamage`, floored to integers; the dials Eric accepted (K from "speedboat head-on speedboat at 90 costs each 200" ≈ 1,266 per hp; g from "speedboat scraping a stopped speedboat at 45 costs each 5/s" ≈ 0.222; allowance 5 u/s; land softness 0.25) live in `CONFIG.ram` and are offered back at the spec step
**And** rams hit PvE drones; a ram that sinks credits the rammer (kill feed, XP by the existing rules); buoys and mines are not rammable; no friendly fire question arises (two hulls, two owners)
**And** EVERY bot personality and the PvE drones gain a hull-avoidance steering term beside island avoidance, drones learn land contact hurts, and a `ram` tactic row exists in the bot table (available disposition; its trigger is `[DRAFT]` for playtesting, never invented); the batch-sim harness reports contact deaths and land-contact damage so the deferred 7.3 % grounding thread (amendment 14) has a cost readout
**And** a contact hit is legible on the client (implementer craft shown to Eric); How-to-Play gets a ramming entry at 9.11; `PROTOCOL_VERSION` bumps where the client reads the block; both trackers stamped.

### Story 9.6: Five Tiers and Passive Healing *(inserted 2026-10-11 — proposal §4.5)*
*(BUILT 2026-10-13 — cycle 183, 0.18.48, PV 79 → 80, epic-9 amendments 90–101; Eric's spec-step rulings: rate 2 %/s +0.6 per card to 5 %, wait 15 → 10 s, id armor → hullPoints printing HULL, tier labels 0 → V, one HEAL row, How-to-Play frozen, defensive bots favor it, shield-absorbed blows leave the clock; review-gate rulings: LOADOUT two rows of three (99), live wait on a mid-idle grant (100); the glyph is the pulse trace (98); `spec-9-6-five-tiers-and-passive-healing.md`.)*

As a captain building a hull,
I want every ship upgrade to climb five tiers, hull by fifties, and my passive healing to be a ladder too,
So that a long match keeps giving me something to buy.

**Eric (2026-10-11):** *"ALL Tiered upgrades will have 5 upgrade tiers in the pool. This means that all of the 'ship upgrades' are considered to start on Tier 0 and go up to Tier V."* *"the extra Hull Points upgrade needs to provide +50 current and max hp."* *"Passive Healing gets a Tiered upgrade. Each tier gives it +0.2% missing health restoration (maxing out at 2% for Tier V)"* and the wait *"could drop to 10 over 5 tiers as well"* — yes. Guns: *"The three deck guns are weapons and by the same logic as all other weapons you start with them at Tier I. Don't get hung up on semantics."*

**Acceptance Criteria:**

**Given** ARMOR +25 × 4, SPEED +2.5 × 4, TURNING +0.05 × 4, RADAR SWEEP and RELOAD × 5, regen 1 %/s after 15 s
**When** the story lands
**Then** HULL POINTS is cap 5 at +50 max hp per rung, healing the gained 50 on grant (as today) — 500 / 550 / 600 at V; SPEED and TURNING are cap 5 at today's step (+12.5 u/s, +0.25 rad/s at V — Eric accepted keep-and-extend); the gun ladders, RADAR SWEEP and RELOAD are untouched
**And** a new universal ladder PASSIVE HEALING (cap 5) folds through `effectiveStats()` into two derived stats — regen rate `0.01 + 0.002 × tier` of missing hp per second and out-of-combat wait `15 − 1 × tier` seconds — read by `tickRegen` on the server and by every client readout (the hard-coded "15 seconds" in `copy.ts` becomes derived); drones still never regen
**And** the `shipClasses` max-hp pins and the NFR6 ceiling test are re-based knowingly with the ruling cited; the catalog and offer invariants cover the new line; its glyph is shown to Eric first; How-to-Play tables derive; `PROTOCOL_VERSION` bumps (catalog content); both trackers stamped.
**And** *(added 2026-10-13, `sprint-change-proposal-2026-10-13.md`)* the catalog **id** `armor` is renamed to `hullPoints` along with the label — Story 9.7 ARMOR claims the `armor` id for the new damage-reduction ladder.

### Story 9.7: Depth Charge *(CANCELLED 2026-10-13 — `sprint-change-proposal-2026-10-13.md`: replaced by ARMOR below. The `depthCharge` stub consumable line stays as epic-8 amendment 83 left it — Eric: "I may bring back the idea of more items later, so we can keep the stub." No key `7` is reserved. Was OPTIONAL — Eric: "Maybe we can add the Depth Charge, idk."; was 9.4 until 2026-10-11.)*

As a captain,
I want the DEPTH CHARGE to do something,
So that the stub line from amendment 83 becomes a card or is cut on purpose.

**Acceptance Criteria:**

**Given** the `depthCharge` stub consumable line (epic-8 amendment 83: *"Depth charge will be a CONSUMABLE. not a line."*; never dealt, no glyph, no key)
**When** this story is opened
**Then** the FIRST step is a design sitting with Eric via AskUserQuestion — what it does, how it is aimed, what it hits, and every number; nothing is built before he rules, and if he cuts the story the line stays a stub and the sprint tracker records `cancelled`
**And** if built: `stub` is cleared, it takes key `7`, it gets a glyph Eric approved on sight, bots fire it by the 8-20 rule, drone drops can roll it, the How-to-Play table derives from the sim, `PROTOCOL_VERSION` bumps, and the no-friendly-fire rule holds (own charges never hurt own hull).

### Story 9.7: Armor *(inserted 2026-10-13 — `sprint-change-proposal-2026-10-13.md` §4.1; lands after 9.6)*

As a captain building a hull,
I want a passive ARMOR ladder that shrinks every hit I take,
So that a tanky build is a real choice beside more hull, and the Dreadnought's Shift stacks on top of it.

**Eric (2026-10-13, verbatim):** *"a new passive Armor tiered upgrade that is distinct from Hull Points … Armor will start at 0 at Tier 0/- and build up to 5 at Tier V … The Damage Multiplier formula is K / (K + Armor). So all incoming damage gets multiplied by that damage multiplier. and that becomes the new damage … Setting K to 5, this means every 5 armor provides 100% more effective HP. The Dreadnought 'Damage Cut' will change to providing 5 temporary armor upon activation thus, it stacks."* Ruled the same day: every source but the storm; blows floor after the multiply, burn/grind ticks keep their fraction (the cut's rules, epic-8 amendments 100–102); DAMAGE CUT = +5 Armor for **10 s** on a 30 s cooldown.

**Acceptance Criteria:**

**Given** 9.6 has landed (HULL POINTS owns the old `armor` id's +hp effect under the id `hullPoints`) and the DAMAGE CUT is a flat ×0.5 for 8 s
**When** the story lands
**Then** ARMOR is a universal ship-upgrade ladder, cap 5, +1 Armor per rung (Tier 0 = 0 … Tier V = 5), in the common pool like SPEED and TURNING
**And** `effectiveStats()` derives `armor` and `damageMultiplier = K / (K + armor)` with `K = CONFIG.armor.k = 5` (Armor 5 → ×0.5 = double effective hull); nothing outside it re-derives the multiplier
**And** the one damage gate multiplies EVERY damage source but the storm — weapon blows, burn ticks, grind and contact — by the victim's multiplier BEFORE the shield absorbs; a whole-hp blow is floored after the multiply, a burn or grind tick keeps its exact fraction; a storm bite lands in full
**And** DAMAGE CUT grants +5 Armor for 10 s on a 30 s cooldown (RELOAD-scaled): the gate reads `armor + 5` while the window is open, so Tier V under the cut is Armor 10 = ×1/3; the flat factor is deleted, not kept beside it
**And** mass for ramming is still effective max hull (amendment 73); ARMOR adds no mass
**And** the catalog and offer invariants cover the line; bots draw it by the 8-20 rule; its glyph is shown to Eric before commit; refit copy and the How-to-Play table derive from the sim; no HUD readout is added
**And** the cut's gate tests re-base to "Armor 5 → ×0.5" with the ruling cited; `PROTOCOL_VERSION` bumps (catalog content); both trackers stamped
**And** the no-friendly-fire rule is unaffected (Armor only ever reduces damage to the hull that holds it)

*(BUILT 2026-10-13 — cycle 184, 0.18.49, PV 80 → 81, epic-9 amendments 110–120; Eric's spec-step rulings: numbers as accepted (K 5, +1 per card, cut +5 for 10 s / 30 s), ARMOR right after HULL, card prints ARMOR 0 → 1, tally reads what landed, seventh SHIP-panel row, LOADOUT 4 + 3, DAMAGE CUT head row ARMOR +5, defensive bots favor it, glyph B the riveted belt; review-gate ruling: a whole blow lands at least 1 hp (119); the multiplier is the exact ratio (120a); `spec-9-7-armor.md`.)*

### Story 9.8: The Twelfths Ladder *(inserted 2026-10-13 — `sprint-change-proposal-2026-10-13-twelfths-ladder.md` §4.1; lands after 9.7; forge record `_bmad-output/forge/realistic-vision-range/forged-idea.md`; BUILT 2026-10-14 — cycle 185, 0.18.50, PV 82; epic-9 amendments 121–137; spec-9-8-the-twelfths-ladder.md)*

As a captain hunting in the dark,
I want radar to reach far beyond my eyes and my guns, with far returns that come and go,
So that an encounter starts with a long approach I can act on instead of a point-blank circle, and I can zoom out to see the whole ring I am fighting in.

**Eric (2026-10-13, verbatim):** *"I really want the feel of hunting around in the dark … I want a lot more radar vision than I do actual vision … I feel like a lot of my battles end up being just within or without vision range, circling each other at what would be very close range in naval terms."* The numbers: *"radar range is now 1500. I can see 500 of it (4/12), and muzzle flash/smoke should go up to 6/12 … lets say its 8/12 - 12/12 for attenuation"*; on the curve: *"The realistic way is the way."*; on guns: *"I don't have an explicit issue with firing at radar ghosts. I think its fun."*; on the camera: *"zoom out to the point that the entire current ring is centered with bit of a margin to any edge of the viewport. And when zoom back in, it zooms back in to my ship."* Ruled the same day (epic-9 amendments 102–109): one story, after Armor; weapon dials default to today's values; twelve foghorn bands; small absolutes stay; innermost zoom = today's close framing.

**Acceptance Criteria:**

**Given** 9.7 has landed and every gun's `rangeU` is still derived from `CONFIG.vision.radar` post-fold (the broadside from `radar × muzzleFlashFactor`)
**When** the story lands, in this order inside one cycle
**Then** FIRST every weapon range is its own `CONFIG.<weapon>.rangeU` dial — deck gun, machine gun, flak, star shells, phosphor and the fouling shell at 660, broadside at 412.5, mines at 150, torpedoes unbounded — with `effectiveStats()` still the one fold and NO range read from the vision block; Eric's real numbers are offered at the spec step and written as his ruling (amendment 105)
**And** THEN the ladder is twelfths of 1,500 u: `SIGHT` 500, `radar = SIGHT × 3`, sight and detection 500 (4/12, `detectFactor` 1), muzzle flash + wounded smoke + haze halo 750 (6/12, `muzzleFlashFactor` 0.5), far-radar fit anchor 1,000 (8/12) `[DRAFT]`; `sightRange = radarRange / 3` in `stats.ts` and `boons.ts`; the shadow law's `K` and `R` re-derive by construction and `radarMastQ` stays 64; no card widens any rung (amendment 103)
**And** from 8/12 outward a sweep increasingly fails to paint a target — a probability-of-detection curve, flat to ~1,250 then a cliff to 1,500, weaker returns dropping out first through the existing reflectivity — decided inside `perception.observe()` so a missed paint never leaves the server; brightness stays on the 1/d⁴ curve, colour stays intensity with no threshold branch; curve parameters are Eric's dials at spec (amendment 104)
**And** the camera's zoom-out limit fits the LIVE storm ring to the short axis with a margin (derived like the reveal's `mapFitMargin`, re-fitting as the ring closes), the zoom-in limit is today's close framing, the default framing is a dial at spec, the radar-diameter `baseZoom` anchor is retired, and the reveal, the wheel gating and "paint recorded zoomed-in appears on zoom-out" are unchanged (amendment 106)
**And** the foghorn discloses twelve 125 u bands with the plateau floor and island step re-read at spec (amendment 107); smoke puff 165, captive ring 120 and mine leash 150 stay absolute, the lit radius keeps `sight / 2` (amendment 108)
**And** bots engage by their own gun's `rangeU`, not by radar range `[DRAFT]`; the wake, countermeasure and fouling gates that read `radarRange` / `sightRange` follow the new rungs by derivation
**And** the client radar lattice (9 u cells) at full scope zoom is costed on the reference device against the 2 ms budget and the number is recorded (deferred-work spec-4-10 entry re-opened or closed by that measurement); the stale "farRadar has no caller" comment in `constants.ts` is corrected (it feeds `HEAT_POINT_REF`)
**And** every ladder, camera and range pin in the tests is re-based citing the amendment, never pinning 1,500 as a literal; the perception invariants keep exactly SIX exceptions; `PROTOCOL_VERSION` bumps (the client reads the vision block); both trackers stamped
**And** no in-game copy is added; the How-to-Play sensor entry and the GDD / EXPERIENCE.md stamps (eighths → twelfths, "two truesight diameters", "radar = sight × 2", the zoom range) are 9.12's

### Story 9.9: Armor Piercing *(inserted 2026-10-14 — `sprint-change-proposal-2026-10-14.md` §4.1; lands after 9.7 Armor and 9.8 have merged; BUILT 2026-10-15 — cycle 190, 0.18.55, PV 84; epic-9 amendments 156–161; spec-9-9-armor-piercing.md)*

As a captain who buys guns,
I want a ladder that gets through an armored hull,
So that Armor is a choice with an answer, and the two ladders meet on one curve a player can reason about.

**Eric (2026-10-14, verbatim):** *"Armor works fine as is. I want to set K to 100. I want each tiered upgrade to provide +20, and I want Damage Cut (we will rename this to Hunker) to provide +100 temporary armor. This will allow for more granularity with respect to balancing. | The Armor Penetration should work like 'Lethality' in League… the target's effective armor is calculated first (Armor − Penetration) and then the damage is multiplied by K / K+E. Armor Penetration starts at 0 and the accompanying Tiered Upgrade provides +20 each. A negative effective armor would, of course, increase the damage taken."* and, on the curve below zero: *"Lets go with the League style equation just like you shared. Its just the opposite curve."* and, on scope: *"Make it simple, apply it to all damage."*

**Acceptance Criteria:**

**Given** 9.7's ARMOR ladder (K = 5, +1 per card, DAMAGE CUT +5 for 10 s) has merged
**When** the story lands
**Then** `CONFIG.armor.k` is 100, the ARMOR ladder is +20 per card (cap 5, Tier V = 100), and DAMAGE CUT is renamed HUNKER (id, card, Shift chip, HUD, How-to-Play pointer; copy Eric's) granting +100 temporary Armor for its unchanged window — every multiplier a hull sees today is reproduced exactly (×0.5 at Tier V; ×0.5 at Tier 0 under Hunker; ×1/3 at Tier V under Hunker)
**And** a new ship ladder ARMOR PIERCING sits right after ARMOR (seat order HULL · ARMOR · ARMOR PIERCING · SPEED · TURNING · RADAR SWEEP · RELOAD · PASSIVE HEALING), cap 5, +20 per card, Tier 0 = 0; its glyph is shown to Eric on a rendered page beside the ARMOR belt before commit; the LOADOUT ladder line's row split is his pick on the same page
**And** the one formula in `sim/stats.ts` takes EFFECTIVE armor `E = victim Armor (ladder + Hunker while open) − attacker Armor Piercing`: `E ≥ 0 → K / (K + E)`, `E < 0 → 2 − K / (K − E)` — exact fractions, smooth through 0, bounded under ×2 (E = −100 → ×1.5); both sides call it, nothing re-derives it
**And** every damage source the attacker owns carries their Armor Piercing — deck guns, broadside, torpedoes, mines, ram and grind, phosphor burn — through the existing server chokepoint (`armorDamage`), which now reads the attacker's stats; the storm stays exempt; PvE drones hold no cards (AP 0); amendment 119's floor-of-one and the exact burn / grind ticks are unchanged
**And** offensive-posture bots favor ARMOR PIERCING the way defensive ones favor ARMOR (amendment 117's rule, mirrored)
**And** the exact-ratio pins (amendment 120(a)) are re-based to K 100 by derivation, a curve test covers synthetic (armor, piercing) pairs including E = −K, the perception invariants keep SIX exceptions, `PROTOCOL_VERSION` bumps (catalog content + `CONFIG.armor` read by the client), `npm run check` is green, both trackers stamped
**And** no in-game copy is added unasked; the HUNKER and ARMOR PIERCING How-to-Play entries are 9.17's, copy Eric's.

### Story 9.10: Fog Banks *(inserted 2026-10-14 — `sprint-change-proposal-2026-10-14.md` §4.2; lands after 9.9; supersedes deferred Story 5.4 and the re-derivation epic-5 amendment 47 owed; BUILT 2026-10-15 — cycle 191, 0.18.56, PV 85; epic-9 amendments 162–171; spec-9-10-fog-banks.md)*

As a captain on a big, dark ocean,
I want rolling banks of fog that my eyes cannot see through,
So that I can break contact or lie in wait, and sailing into one costs me my watch for mines and torpedoes.

**Eric (2026-10-14, verbatim):** *"With fog, I'm basically thinking it is sort of a haze that obscures vision (but not radar), its main function being a sort of light hide/engage/disengage but also to obscure mines to some degree. Sailing into fog would suck for mine and torpedo detection. My guess is that they would be sort of rolling fog banks that shrink and grow throughout the course of the match. It'd range somewhere between 2-8% of the map being fogged up."* · *"Visually it is similar to smoke, but it should still be distinct. Lighter greys maybe."* · *"The fog does not affect radar at all, so nothing is added to or removed from whatever the radar return would be if the fog wasn't there."*

**Acceptance Criteria:**

**Given** sight is a 500 u bubble (4/12) and radar a 1,500 u scope with the 9.8 dropout
**When** the story lands
**Then** fog banks exist as server world state (centre, radius, life), stepped in their own `STEP_ORDER` slot, deterministic from the room seed and the match clock; a bank SPAWNS, GROWS, FADES and a new one forms elsewhere, and the banks inside the live ring cover between 2 % and 8 % of the ring's water at any time (banks outside the ring die); count, size range, lifetime, growth shape and spawn-over-island / spawn-over-hull are Eric's dials at spec
**And** fog is a SIGHT-ONLY haze for every observer, the sailor inside it included: a sight ray pays extra range for every unit of fog it crosses (one dial: sight units lost per unit of fog), so a thin edge shows a little and a deep bank shows nothing; the test is inside `perception.observe()` and so every sight-delivered thing follows by construction — hulls, mines, torpedoes, the countermeasure's sight half, and the VISIBILITY of burn / foul / lit zones (never their effects)
**And** radar is untouched in every path: a hull inside a bank paints exactly as on open water, a bank adds no return and shadows nothing (`dropout`, `radarShadow`, `signals` unchanged); the foghorn and the storm ignore fog; bots are fogged through the same bound `observe` thunk and gain no special knowledge
**And** a bank is seen with the eye only: the client receives the banks that overlap its sight bubble, at the distance it would see smoke or fire, and draws them as a haze distinct from the countermeasure cloud (lighter greys; Eric judges a rendered page before commit); nothing about a bank beyond sight leaves the server; the invariant tests gain a fog case and keep SIX exceptions
**And** the ray march is pure, transcendental-free and bounded by bank count, costed at spec against the tick budget on the 16-captain ocean; `PROTOCOL_VERSION` bumps; `npm run check` green; both trackers stamped; the deferred-work 5.4 pointers and epic-5 amendment 47's owed re-derivation are stamped RESOLVED by this story
**And** no in-game copy is added; the How-to-Play FOG entry is 9.17's, copy Eric's.

### Story 9.11: Alerts on the Water and One Row *(inserted 2026-10-14 — `sprint-change-proposal-2026-10-14.md` §4.3; lands after 9.10)*

As a captain reading the water,
I want mines and hazard zones to shout WARNING instead of whispering whose they are, fire to look like fire, and the HUD bar back on one row,
So that a threat is read in the time it takes to glance at it and the bar stops eating the bottom of the screen.

**Eric (2026-10-14, verbatim):** *"We need to move back to a single row of icons, this just takes up too much vertical space. So revert back to the previous sizing and such. Just make sure there are 6 item slots instead of 4."* · *"Showing mines and hazardous zones in the player's color isn't very helpful. Firstly I want to make all mines placed about 10% larger than they are at present (just the graphic icon marking where they are). I would like mines to show up bright and noticeable. My mines that I have placed should be tinted White. Enemy mines that I have spotted should be tinted Yellow and flash Orange. These should read like alerts. Like, WARNING, MINE!"* · *"Same logic with hazardous zones. Mine should be tinted white, and others should be tinted with a sort of flashing warning orange/yellow."* · *"On the topic of phosphor burn zones, specifically, I'd like to give them a white flame effect on the water, similarly to how the ship on fire effect looks. This instead of the red circle that currently exists."*

**Acceptance Criteria:**

**Given** the 9.2 two-row HUD stack (globes 124), mines and zones in the owner's personal hue, and the burn zone's crimson ember disc
**When** the story lands, every change judged by Eric on a rendered page or staging before commit
**Then** the HUD bar is the 8.6 ONE-ROW geometry (globes 104, the weapon squares and the consumable squares on one line at the 8.6 sizes) with SIX consumable squares where the belt had four; `hudBarLayout` stays pure and is re-pinned; the results LOADOUT twin follows; option D′ (amendment 22) is superseded and DESIGN.md gains a dated stamp
**And** every mine marker's glyph box is 10 % larger; OWN mines are tinted white; ENEMY mines sighted are tinted yellow and flash orange on an integrated, motion-gated phase under the photosensitivity ceiling (presence, position and kind are information and never gated); the dropper's-hue rule (Story 1.12) and the own-dim / enemy-bright split are retired for mines
**And** burn, foul AND lit zones share one ring rule — own ring white, any other's ring flashing warning orange and yellow (same cadence rule as the mines); the firer's identity hue leaves the zone family; the foul zone's weed and net are unchanged
**And** the burn zone's body is WHITE FIRE ON THE WATER built from the hull-on-fire effect's pure core (tongues seeded from the zone id so every observer sees the same fire; extent is information, flicker is motion), white for everyone — ownership reads on the ring alone; the crimson ember disc and its config are deleted
**And** no wire change unless a frame field moves (then `PROTOCOL_VERSION` bumps); `npm run check` green; both trackers stamped; no in-game copy added.

### Story 9.12: The Second Tuning Pass (Eric steers) *(inserted 2026-10-14 — `sprint-change-proposal-2026-10-14.md` §4.4; lands after 9.11)*

As the designer,
I want a second pass on the dials with Armor, Armor Piercing, fog and the twelfths ladder all in,
So that about half the field is gone each ring cycle instead of the fights ending before they start.

**Eric (2026-10-14, verbatim):** *"The game is too killy. In particular, before i tweaked the deck gun range/damage profiles, they scaled from 3 DPS at Tier I to 18ish DPS at Tier V, which is quite honestly absurd! So the balance goals are going to be to make the game a bit less killy, so that we can hit my target numbers of ~50% gone during each ring cycle a bit better."* · *"At story. I'm going to make a whole thing of it."*

**Acceptance Criteria:**

**Given** 9.9–9.11 landed and the 9.8 deck-gun experiment (cannon 12–18, flak 20–52 with rim falloff, MG unchanged) on staging
**When** the story opens
**Then** it opens with Eric's harness session (the 9.1 pattern): he sets every dial — deck-gun damage and reload ladders by HIS math, and whatever else he names — and no gun number is proposed from bot-sim evidence; the sim is used only to measure attrition per ring cycle against the ~50 % target and class share, in quick runs of ≤ 99 matches, never launched unprompted
**And** dev-story then builds exactly his numbers (integers where he gives integers), with the evidence ledger for the cycle beside the earlier `batch-sim-evidence-*.md` files; `PROTOCOL_VERSION` bumps where the client reads a changed block; `npm run check` green; both trackers stamped
**And** no in-game copy is added; stat tables on cards and in How-to-Play are derived and follow.

### Story 9.13: Bot Posture Workover *(inserted 2026-10-13 — epic-9 amendment 126; was 9.9 until 2026-10-14 — `sprint-change-proposal-2026-10-14.md` inserted 9.9–9.12 ahead of it; lands after 9.12 unless Eric swaps the two; the cleanup tail is 9.14–9.17)*

As a captain hunting bots on the big ocean,
I want a bot to decide what to do with a contact it can see on radar but cannot yet shoot,
So that bots close, break off or kite like captains instead of idling at a band that no longer matches their guns.

**Eric (2026-10-13, verbatim):** *"We actually will need bots to get a full workover on their decision making to account for having information outside of their actual ability to engage it and fire. As in, 'do I move in and try to engage?' or 'do i try to get away?' or 'do i try to kite them?' stuff like that."*

**Acceptance Criteria:**

**Given** 9.8 has landed (radar 1,500 u, guns 625–1,250 u by tier, the dropout band 1,000–1,500 u, the stopgap engagement bands as fractions of the mounted gun's `rangeU`, and the miss rule inside the dropout start)
**When** the story opens
**Then** it opens with a design sitting: Eric rules the posture model (engage / disengage / kite and whatever else he names) for a contact between gun reach and radar reach, per profile; no posture, trigger or number is invented by the author
**And** every bot and PvE drone profile is re-cut on that model inside `server/src/game/ai/` (bots never import `world.js`; the whole world is the bound `observe` thunk), the `[DRAFT]` ram trigger of amendment 77 is re-read beside it, and the harness reports what each posture did (engagements opened, broken off, kited) so Eric can read it; the model reads ARMOR PIERCING (9.9) in the offensive favoring and a fog bank (9.10) as a place to break contact or lie in wait (2026-10-14, `sprint-change-proposal-2026-10-14.md` §4.5)
**And** the stopgap bands of 9.8 are retired or re-ruled, the class-share and attrition readouts are taken on the shipped ocean only when Eric asks (never launched unprompted; quick runs ≤ 99 matches), and `npm run check` is green with both trackers stamped
**And** no in-game copy is added.

### Story 9.14: Test Purposefulness Audit *(was 9.5 until 2026-10-11, 9.8 until 2026-10-13, 9.9 until 2026-10-13 second, 9.10 until 2026-10-14)*

As the next developer to change a function,
I want every test in the suite to guard a contract of the thing it tests,
So that a test fails only when the behavior it names is broken, never because a word, a copy string, a clock or a geometry constant moved.

**The rule (project-context.md Testing Rules, written at the Epic 8 retro):** a test asserts a contract of the function under test — never vocabulary, copy strings, wall-clock timing, or geometry standing in for a perf claim.

**Acceptance Criteria:**

**Given** 7,467 tests across shared / server / client plus 266 hook tests at cycle 168
**When** the audit runs
**Then** every test file is read and each test either names the contract it guards (in its title or a one-line comment) or is deleted; the known offenders go first — the word-police test (amendment 211), the fogSmoke tautology (8-0), the 160-tick leader pin (161a), the perf pins that test geometry (176, 223f), the smoke fixtures (224f), the phantom height raster (231l) — and spec 8-16's "2,000 fuzz worlds" claim is corrected to the real count or the count is raised on purpose
**And** an audit record (`test-audit-<date>.md` in implementation-artifacts) lists per workspace: tests before, kept, rewritten, deleted, and the reason class for each deletion; the pinned invariants that protect the architecture (perception exceptions, `applyDamage` as the only hp write, bots never importing `world.js`, map determinism, `effectiveStats()` parity) are named as KEPT contracts
**And** no production code changes in this story (a bug a test exposes is a separate quiet fix or a ledger entry with Eric's call); `npm run check` green; lint complexity unchanged; both trackers stamped.

### Story 9.15: Smoke Flakes Fixed *(was 9.6 until 2026-10-11, 9.9 until 2026-10-13, 9.10 until 2026-10-13 second, 9.11 until 2026-10-14)*

As the person running the gate,
I want matchSmoke and weaponsSmoke to pass or fail on what they claim to test,
So that a flake is never "ledgered as awareness" again (the Epic 7 "flake is P1" agreement).

**Acceptance Criteria:**

**Given** `server/scripts/matchSmoke.mjs` and `weaponsSmoke.mjs` (retries in 8-1/8-2/8-3; pass on run 4 in 8-14; four failures in 8-16 including on the untouched baseline; skipped in 8-17 and 8-18)
**When** the rewrite lands
**Then** each smoke's outcome no longer depends on bot piloting: scripted inputs through `inputs.ts`, `fitOverride` dev options (amendment 65) and fixed seeds drive the scenario, and the assertions name the contract (a shell lands, a hull sinks, a match ends) rather than a bot's choice
**And** three consecutive clean first-try runs on a quiet box are recorded in the spec; the ledger's flake entries are stamped RESOLVED with the run log
**And** the smokes stay dev-option-gated (`HC_DEV_OPTIONS=1`), boot their own server where they already do, and kill only their own PID; both trackers stamped.

### Story 9.16: Harness and Ledger Hygiene *(was 9.7 until 2026-10-11, 9.10 until 2026-10-13, 9.11 until 2026-10-13 second, 9.12 until 2026-10-14)*

As the next agent to open the harness report or the deferred-work ledger,
I want both to say only what is still true,
So that I do not re-derive 168 open threads or read a PASS/FAIL bar that measures a retired rule.

**Acceptance Criteria:**

**Given** `server/scripts/batchsim/botReport.ts`, `deferred-work.md` (168 open entries, 2,848 lines at the retro) and the 12 specs flagged "follow-up review recommended" (8-1, 8-2, 8-4..8-7, 8-10, 8-13..8-16, 8-19)
**When** the hygiene pass lands
**Then** the two 6-4 bot bars are retired from `botReport.ts` (the Epic 7 carry, twice missed) and `batch-sim-evidence-2026-09-30.md`'s re-ask is answered by the removal
**And** every open ledger entry is re-stamped open / RESOLVED (with the closing story or cycle) / MOOT (with the ruling that mooted it), appended in the ledger's own format — old text is never rewritten; the healing-buoy and speed-boost forward pointers are MOOT by the 2026-10-11 proposal
**And** the 12 follow-up-review flags are each either run (a review gate on the story's landed code, findings into the ledger or quiet fixes) or dropped by Eric's ruling, and the spec template loses the flag if he rules it dead
**And** the `shared/src/index.ts` barrel comment that still names `sim/deck.ts` as the engine is corrected; no gameplay change; both trackers stamped.

### Story 9.17: Dependency Sweep *(inserted 2026-10-23 — `sprint-change-proposal-2026-10-23.md`; replaces How-to-Play and Record in this slot, which moves out of Epic 9; lands after 9.16 merges and closes the epic)* — **CANCELLED 2026-10-24** *(Eric, mid-dev: "Lets cancel this entire story. I'm going to end the epic"; epic-9 amendment 217; Epic 9 closed at 9.16 + `epic-9-retro-2026-10-24.md`; the research and one patch commit stay on branch `worktree-create-story-9-17-dep-sweep` for the Epic 10 correct-course)*

As the operator of a public game,
I want every production dependency clean of known advisories and every framework on its current major,
So that Epic 10's database and auth layer is built on current code and no shipped package carries a published hole.

**Eric (2026-10-23, verbatim):** *"We are going to move How to Play until later, I have feedback from my recent playtest that I'd like to iterate on. So, lets just replace 9.17."* · scope: *"Audit fixes + framework currency"* · dial: TypeScript 7.0 in.

**Acceptance Criteria:**

**Given** `npm audit --omit=dev` at 0.18.71 reports 29 advisories (1 critical, 9 high, 4 moderate, 15 low) and `npm outdated` shows the Colyseus family behind on 0.18.x, Vitest split 2.x / 4.x, Vite 6, TypeScript 5.9, PixiJS 8.19
**When** the sweep lands
**Then** `npm audit --omit=dev` reports total 0; never by downgrading — npm's offered fix for the `grant` / `request-oauth` / `uuid` chain is `colyseus@0.15.13` and is refused; an advisory fixable only upstream is ledgered with the upstream issue link, never hidden by an audit exception
**And** frameworks are current, ONE MAJOR PER COMMIT with `npm run check` green after each: the Colyseus family to the latest 0.18.x on official modules only (core, tools, schema, sdk, auth, database, admin, monitor, playground); Vitest unified on one current major across shared, server and client; Vite current; PixiJS current 8.x; TypeScript 7.0 (the native compiler) with typescript-eslint and the Vite transform verified — falling back to the latest 5.9 if the gate cannot go green inside the cycle, with the reason ledgered; ESLint + typescript-eslint current; a major that cannot pass the gate is REVERTED IN FULL and ledgered, never shipped half-way
**And** two dials are Eric's at the spec step: whether the Node runtime moves off 22 (then `render.yaml` + `engines` pin it and `@types/node` follows — live deploy config, only in this PR) and whether express moves to 5 (route-pattern semantics change; every Express route and middleware re-read)
**And** nothing a player can feel: `PROTOCOL_VERSION` unchanged unless a wire type changes; `goldenFrames` byte-identical; both scripted smokes first-try; performance judged on staging after the merge, never locally
**And** the record: a spec with a before/after version table per workspace; one amendment; `CHANGELOG`; `project-context.md` Technology Stack updated to the new versions; the ledger's npm-audit entry stamped RESOLVED; both trackers stamped with one line each; no in-game copy; no gameplay change.

### Story 9.17 (MOVED OUT OF EPIC 9, 2026-10-23): How-to-Play and Record *(was 9.8 until 2026-10-11, 9.11 until 2026-10-13, 9.12 until 2026-10-13 second, 9.13 until 2026-10-14; 9.17 until 2026-10-23 — `sprint-change-proposal-2026-10-23.md`: Eric moved it out of Epic 9 ("move How to Play until later"); the number is re-used by the Dependency Sweep above; the text below is kept whole as the record of what the pass owes and is re-homed at the Epic 10 correct-course; **re-homed 2026-10-25 as Story 10.14 of Epic 10 The Playtest Pass** — `sprint-change-proposal-2026-10-25.md`)*

As a new captain reading How-to-Play,
I want every item in the game described there in Eric's words,
So that nothing I can draw is a mystery.

**Acceptance Criteria:**

**Given** Stories 9.1–9.15 landed
**When** the record closes
**Then** How-to-Play gains an entry for each new item (MULTI-SPECTRAL COUNTERMEASURE, FOULING SHELL, PASSIVE HEALING, ARMOR, ARMOR PIERCING, FOG BANKS, ramming and grounding, the fixed key row; HUNKER replaces DAMAGE CUT in the Battleship entry; a note that mines and zones read white for yours and warning orange-yellow for theirs — 2026-10-14, `sprint-change-proposal-2026-10-14.md` §4.5) with Eric's copy and a derived stat table, and loses SMOKE SCREEN, CHAFF and FLASH SHELLS; the two entries already owed — private lobbies (amendment 235) and drone drops (226g) — land in the same pass, copy Eric's
**And** the GDD's Development Epics table and the mechanics sections 9.1–9.12 changed carry dated supersession stamps, never rewrites (the amendment-89(k) pattern; incl. the fog-bank sentences in the GDD Arena section, FR28 and EXPERIENCE.md's fog reads, K = 5 / +1 / +5 → K = 100 / +20 / +100, DESIGN.md's D′ bar — 2026-10-14; incl. the eighths → twelfths ladder, "two truesight diameters", "radar = sight × 2", the 0.5×–1.5× zoom range and EXPERIENCE.md's ladder lines — 2026-10-13, `sprint-change-proposal-2026-10-13-twelfths-ladder.md`); `catalog-v3.md` gains the new lines and the three retirements as a dated addendum; `game-architecture.md` gains a dated notice for the smoke-occluder and chaff-fakes patterns
**And** `epic-9-context-amendments.md` holds every ruling; the epic-9 retrospective is scheduled; both trackers stamped with one line each; no in-game copy is added unasked.

## Epic 10: The Playtest Pass *(inserted 2026-10-25 — `sprint-change-proposal-2026-10-25.md`; GDD E10; Eric's eight itemized playtest thoughts of 2026-10-25, in HIS order, minus the site item which is Epic 12)*

Eric's playtest-feedback epic after Tune and Clean, built in the order he listed the thoughts: four configurable consumable slots, a first-minute objective (design sitting first), the battle UI (XP seen, the offer in the corner), the offer-composition law, flak without dropoff, bots filling the standard queue at 1:00, the machine gun's dropoff and its High Explosive ladder, and the How-to-Play and Record pass re-homed from Epic 9 as the closing story. Standing constraints on every story: **every number is Eric's**, ruled at the story's spec step through AskUserQuestion — the spec author never fills one in and marks any unruled clause `[unruled]`; guns are balanced by Eric's math, never by sim (2026-10-02), and the sim measures attrition and class share only (quick runs ≤ 99 matches, never unprompted); the master perception invariant keeps exactly SIX exceptions and is EXTENDED, never widened, for any new event; no friendly fire, ever; every upgrade is tiered, never one-off (epic-8 amendment 232); visual candidates are rendered and shown to Eric before they are committed; new-feature explanations go to How-to-Play only, in Eric's copy; a design gap found at review is an AskUserQuestion before the PR, never a ledger entry. The epic's own rulings live in `epic-10-context-amendments.md`.

*(2026-10-27 — `sprint-change-proposal-2026-10-27.md`, amendment 2: **Story 10.2 The Flash Shell and the Four Buoys** is inserted and BUILT SECOND, straight after 10.1 — build order 10.1 → 10.2 (then numbered 10.9) → the rest; the 2026-11-04 renumbering below gives the final numbers. Story 10.1 is corrected the same day: the port LOADOUT screen of amendment 96 is NOT built (the class-select layer is what exists), so 10.1 builds the CONSUMABLES row and its picker.)*

*(2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6: **the epic is RE-CUT around the slice the 10.8 design sitting produced** (`brainstorming-session-2026-11-03.md`, HARDENED in `forge/beacons-battleships-index/forged-idea.md`). Eric 2026-11-04: *"the brainstorm for the first minute objective obviously became much, much bigger. Time to work literally all of it into the plan."* The slice's stories are 10.3–10.6, 10.8, 10.9, 10.12 and 10.13 below (renumbered the same day — see the table); 10.8 is The Radio Beacons; 10.7 is re-cut; 10.15 and 10.16 are CANCELLED; 10.1 and 10.2 are built and RETIRED when 10.5 lands. **Build order: 10.3 → 10.4 → 10.5 → 10.6 → 10.7 → 10.8 → 10.9 → 10.10 → 10.11 → 10.12 → 10.13 → 10.14.** **Release posture: ONE UNIT** — every story its own PR and cycle on `development`; production stays on 0.19.4 until the whole slice has had its staging pass (the Epic 8 + 9 "go big or go home" posture); the version at that release is Eric's call then. Every lock of the forge is restated in amendment 6 so no story author reads the memlog. The order 10 → 11 → 12 → 13 HOLDS.)*

*(RENUMBERED 2026-11-04, same day, Eric: *"Renumber and reorder everything that was done before so that its in the order it was done up to this point, then number the new stories in order after that."* Old → new: 10.1 → 10.1 (built first), 10.9 → **10.2** (built second), 10.10 → **10.3**, 10.11 → **10.4**, 10.12 → **10.5**, 10.13 → **10.6**, 10.4 → **10.7**, 10.2 → **10.8**, 10.14 → **10.9**, 10.3 → **10.10**, 10.6 → **10.11**, 10.15 → **10.12**, 10.16 → **10.13**, 10.8 → **10.14**; the two cancelled gun stories go to the tail — 10.5 → **10.15**, 10.7 → **10.16**. The number sequence 10.1 → 10.14 IS the build order. Every Epic 10 planning artifact, both trackers and the story / spec file names carry the new numbers; code comments, the 2026-10-25 / 10-27 proposals and the epic-9 records keep the old numbers as dated history — read them through this table.)*

### Story 10.1: Four Configurable Consumable Slots *(BUILT 2026-10-28, cycle 207, 0.19.1, PV 92, amendment 3 — **RETIRED when Story 10.5 lands** (2026-11-04, `sprint-change-proposal-2026-11-04.md`): the CONSUMABLES row, the picker, the kit and keys 1–4 go with the consumables; the text below stands as the record of what was built)*

As a captain,
I want to choose the four consumables my ship can carry before I sail,
So that the game only ever offers me the consumables I actually want, on keys 1–4.

**Eric's thought (2026-10-25, verbatim):** *"Go back down to 4 consumable slots, make what each slot holds player-configurable so that the game only gives you those consumables."* **Ruled the same day:** configured on the port **LOADOUT screen** as a CONSUMABLES row in amendment 96's key · value grammar, saved in localStorage like the callsign; **the keys return to 1–4**, one per slot in order. Supersedes Story 9.2's six fixed keys (epic-9 amendments 31–38) for the slot count and the key row.

**Acceptance Criteria:**

**Given** the port class-select layer (`client/src/ui/classSelect.ts`: class cards, SPECIAL, DECK GUN, color hoist — amendment 96's LOADOUT screen is specified but NOT built; corrected 2026-10-27, `sprint-change-proposal-2026-10-27.md`) and the six fixed consumable keys of Story 9.2
**When** the slots land
**Then** the port screen gains a CONSUMABLES row in amendment 96's KEY · VALUE grammar (promoting the class-select layer to the LOADOUT screen as far as that row needs — the layout is a rendered candidate shown to Eric before commit) whose picker modal fills exactly four slots from every non-stub consumable line of the catalog (six at this story, ten once Story 10.2 lands), each line at most once `[unruled]`; the choice persists in localStorage beside the callsign and rides the seat to the server at join (the server validates it in `game/inputs.ts` / the room-options sanitizer — malformed is silently replaced by the default four) (FR41, FR45)
**And** the offer draw (`sim/draw.ts`) deals a consumable line ONLY if it is one of the captain's four; amendment 94 (a consumable is dealt even at cap, greyed) stands unless Eric rules otherwise at the spec step
**And** the HUD's key row shows four slots on `1`–`4` in slot order; the fifth and sixth keys and their squares are retired; the keyboard chokepoint's `preventDefault` set follows
**And** bots receive a default four by the 8-20 rule (same pool, same rules); the default four for a fresh browser is Eric's at the spec step `[unruled]`
**And** `PROTOCOL_VERSION` bumps (the seat carries the loadout); How-to-Play's keys copy is owed to 10.14, not written here.

### Story 10.2: The Flash Shell and the Four Buoys *(inserted 2026-10-27 — `sprint-change-proposal-2026-10-27.md`, amendment 2; BUILT SECOND in the epic, straight after Story 10.1; BUILT 2026-10-29 / 11-03, cycles 208–210, 0.19.2–0.19.4, PV 93–94, amendments 4–5 — **RETIRED when Story 10.5 lands** (2026-11-04, `sprint-change-proposal-2026-11-04.md`): the four buoys are TABLED (brainstorm #62 — maybe later as random map spawns), FLASH SHELLS survives as a special-shell option keeping amendment 5's whiteout, SUPERCAVITATING TORPEDO as a torpedo option (#61); the text below stands as the record of what was built)*

As a captain,
I want more to choose from when I fill my four consumable slots — the Flash Shell back, and a buoy for radar, healing, shield or speed,
So that the four I carry are a real choice and a buoy does more than soak a torpedo.

**Eric's brief (2026-10-27, verbatim):** *"Right now there are six choices, of which the player picks four. Lets add back in the Flash Shell. Lets also split the Buoy into Four varieties... Radar, Healing, Shield, and Speed. All of them will have the same 50 HP stats and will soak up torpedoes/attract homing torpedoes as a preference over ships, but each of them has a different special area effect."* **Ruled the same day** (AskUserQuestion + chat): the FLASH SHELLS that returns is the old one as it was (epic-8 amendment 132), beside the FOULING SHELL; the plain DECOY BUOY is GONE, the four replace it; every buoy has a **750 u** effect radius and **expires 1:00** after it is dropped; *"friendly ships"* = the owner's own ship (no teams). The consumable list becomes ten: HULL REPAIR · SHIELD BLOCK · MULTI-SPECTRAL COUNTERMEASURE · FOULING SHELL · FLASH SHELLS · SUPERCAVITATING TORPEDO · RADAR BUOY · HEALING BUOY · SHIELD BUOY · SPEED BUOY (DEPTH CHARGE stays a stub).

**Acceptance Criteria:**

**Given** the ten-line consumable catalog and Story 10.1's four slots
**When** the lines land
**Then** `flashShells` returns to the catalog as a consumable line (cap 5, click-aimed to the radar rung, zero damage, one r150 u burst: every non-friendly afloat hull inside sees 1/8 of its intel range for 10 s, never stacks, radar untouched, the victim's DAZZLED tell — the numbers re-confirmed by Eric at the spec step) beside `foulingShell`, which is untouched (FR41, FR45)
**And** `decoyBuoy` is RETIRED and `radarBuoy`, `healingBuoy`, `shieldBuoy`, `speedBuoy` take its place: each 50 hp, dropped astern in the mine's rear sector, painted on radar exactly as the decoy was, never hurt by its owner's ordnance, persisting when its owner sinks `[reading]`, **750 u effect radius, 1:00 lifetime**, any torpedo that runs into it detonating there, and **homing torpedoes preferring a buoy over a ship** when both are acquirable (NEW — `acquireNearest` in `shared/src/sim/shell.ts` takes the nearest today; the preference law is confirmed at the spec step)
**And** RADAR BUOY: for its lifetime a second radar for its OWNER — its own rotating sweep centred on the buoy, 750 u range, at the RPM the owner's intel ladder gives the owner's own sweep; its paints reach the owner only, through `perception.observe()` / `signals.ts` like every sensor, islands shadowing it (Eric 2026-08-02); the SIX perception exceptions stay six and the invariant suite is EXTENDED for the new source (NFR20–NFR23)
**And** HEALING BUOY: the owner's ship inside the radius heals **2 % of its MISSING hp per second**, never interrupted by being hit, stacking on top of the built-in passive heal (which still pauses on hit)
**And** SHIELD BUOY: each second the owner's ship is inside the radius it gains **shield worth 1 % of its max hp**; after it leaves the radius or the buoy expires the shield **holds 15 s, then ticks down to zero over another 15 s**; damage eats shield before hull; a cap and the ordering with SHIELD BLOCK `[unruled]`
**And** SPEED BUOY: the owner's ship inside the radius has its **max speed raised 25 %** (through `effectiveStats()`, both sides, so prediction holds); after leaving or expiry the bonus **holds 15 s, then ramps to zero over 15 s**; stacking with the Speedboat's Shift `[reading: stacks — confirm at spec]`
**And** every effect is owner-only (no teams); whether two buoys of one kind stack `[unruled]`; the HUD shows the owner what it needs (buoy shield, buoy speed) in the existing tell grammar and no in-game copy is added unasked; `OwnShip` and the catalog change the wire → `PROTOCOL_VERSION` bumps
**And** bots take and use the five lines by the 8-20 rule (weights Eric's at the spec step); the 10.1 picker lists the ten lines; How-to-Play entries and the GDD / catalog-v3 / DESIGN.md dated stamps (R36, the R1 "RADAR BUOY is gone" bullet, the consumable-strip row) are owed to Story 10.14.

### Story 10.3: The Index Model *(inserted 2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6; FLOOR story of the beacons / battleships / index slice; BUILT FIRST of the re-cut — order 10.3 → 10.4 → 10.5 → 10.6 → 10.7 → 10.8 → 10.9 → 10.10 → 10.11 → 10.12 → 10.13 → 10.14)*

As a captain reading my ship,
I want every hull to show 0–100 % and every stat to be a plain number around 100,
So that I can read toughness, punch and speed on one ruler without ever doing arithmetic.

**Eric's rulings (2026-11-03 brainstorm #4, #40–#45, #67; forge premise 3; forge locks):** every ship has **1000 HP shown as whole-number 0–100 %** — nobody ever sees a raw figure out of 1000, theirs or anyone's, no effective-HP or hits-to-sink readout; **every stat is an index around 100** — ARMOR, POWER (the attacker-side number; "lethality" rejected), RELOAD, ENGINES, **RUDDER** (NEW — turn rate; ENGINES does not include it), INTEL (= radar sweep speed: 100 = 15 RPM, 200 = 30 RPM, linear), RANGE (IS an index, #67); **100 = the average ship = Bismarck** (#43); a real ship is a set of offsets; **equal main-gun DPS across hulls** — a heavy slow hit lives in high POWER + low RELOAD, never in more damage per second (#41; the facilitator's one-rule reading: POWER × RELOAD ≈ 10,000, RELOAD above 100 = faster); **weapons are balanced as a percent of average health per hit** (#4); **toughness = ARMOR, never HP**; effective HP is the hidden truth. Costs accepted (forge): *"we'll rescale everything"* — **HULL POINTS dies** (+50 maxHp per card contradicts 1000 flat, the same reason Shield dies, #64), **passive healing dies** (the 2 %/s out-of-combat regen AND the PASSIVE HEALING ladder — HULL REPAIR becomes the one heal at 10.5), **RELOAD becomes a multiplicative law**, **ramming mass under flat HP = ARMOR** (probably; the 9.5 energy law keeps its shape with the ARMOR index as mass). The 9.9 Armor Piercing gate (victim ARMOR minus attacker POWER through K/(K+E)) already nets an average pair to today's base; a +20 card stays a 17 % step (forge: Cloud's crack dissolved).

**Acceptance Criteria:**

**Given** `CONFIG.shipClasses` (three hulls at 300 / 350 / 300 hp), `effectiveStats()` as the one fold, the HULL POINTS and PASSIVE HEALING ladders, the regen tick, and the 9.5 ramming law reading mass from `effectiveStats().maxHp`
**When** the index model lands
**Then** every hull's `maxHp` is 1000 and every derived stat is an index (ARMOR, POWER, RELOAD, ENGINES, RUDDER, INTEL, RANGE) folded ONCE in `effectiveStats()` from (hull offsets + fitted cards + collected airdrops) — the only place a stat is derived, both sides (FR41, NFR20)
**And** every weapon's damage is re-ruled as a share of 1000 (Eric's numbers at the spec step `[unruled]`); the main-gun law holds equal DPS across hulls; RELOAD is multiplicative; INTEL sets the sweep RPM linearly from 15 at 100; RUDDER sets turn rate and ENGINES does not; RANGE scales the main-gun reach
**And** the HULL POINTS ladder, the PASSIVE HEALING ladder and the out-of-combat regen are REMOVED from the sim and the catalog deal (dated notes in `catalog.ts`); the ramming law reads ARMOR as mass with Eric's calibration re-confirmed at the spec step `[unruled]`
**And** the HP bar, every hp arc, the results screen and the How-to-Play stat table show whole-number percent only; `OwnShip` / contact frames carry percent or 0–1000 — the client never renders a raw figure; the HUD rows are a RENDERED candidate shown to Eric before commit
**And** today's three classes are expressed as index offsets as a SCAFFOLD so the game plays until 10.4 replaces them `[reading — Eric may veto]`; bots sail unchanged through the fold; the harness reports in percent and index
**And** `PROTOCOL_VERSION` bumps (the client reads the stat block); the GDD "Flat damage model" / "Ship classes" sentences and catalog-v3 are stamped at 10.14, not here.

### Story 10.4: The Four Battleships *(inserted 2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6; lands after 10.3; **DESIGN SITTING FIRST** — Eric 2026-11-04: *"The transition to historical ships also will require a design session as these are being modeled on real-world historical battleships, so they need accurate topdown profiles, as well as accurate deck gun placements and arcs."* Before this story is created, a sitting with Eric produces, from real naval drawings, each ship's top-down hull profile at the game's scale, its turret positions and the per-turret arcs its real geometry gives — RENDERED as an artifact for his yes; the sitting's output is the story's spec input for the hull sprites, the radar silhouettes and the arc tables. The sitting may run while 10.3 is built.)*

As a captain at the port,
I want to pick Yamato, Bismarck, HMS Warspite or USS Iowa and fight with her real guns,
So that picking a ship is the real choice and every hull has a rhythm of its own.

**Eric's rulings (2026-11-03 brainstorm #3, #25–#39, #46–#47; forge premise 4; forge locks):** the four historical battleships **REPLACE the three classes** (SPEEDBOAT / REPEATER / DREADNOUGHT retire; Missouri and Dreadnought dropped from the list); **all four are battleships on purpose — the fast-and-fragile verb is GONE**; their stats decide glass-cannon vs beefcake; mixed ship types rejected. **The ship IS the armament** (#26): **the deck-gun pick is TABLED** (#25 — CANNON / MACHINE GUN / FLAK stay in the catalog for reference, never dealt); armaments are tweaked from the REAL loadouts and balanced against each other, deviating from history on purpose for fun (#30, #32). **Turret layout is a gameplay fact** — 3×3 Yamato and Iowa, 4×2 Bismarck and Warspite (#33); **each turret has its own cooldown** (#36); **fore / aft arcs reflecting the real ship's geometry** — broadside brings everything, bow-on the forward turrets (6 on 3×3, 4 on 4×2), stern-on the aft (3 / 4) (#37, forge lock); **the rule is arc, click, reload** — a left click fires the next ready turret whose arc reaches the aim point, no volley picker (#38); **rhythm is the player's** (click fast for a near-instant volley or spread the clicks; not a stat axis). **Secondaries on right mouse**: a UNIFORM machine-gun-type weapon on every hull — shorter range, less damage, can hit hulls, and they **SWEEP MINES** (#39, forge); **mines are hurt by secondaries ONLY, the main battery ignores them** (forge; epic-9 amendments 20 / 200 re-read as "the sweeping weapon"). **Shift becomes the pre-queue pick** in the slot the deck gun occupies today (#31); the list stays **boost / hunker / instant reload** for now (#46); **any ship may take any Shift** (#47; dominant pairs fixed by numbers after staging, never by restricting the pick). **Lasting identity = LAYOUT ONLY** (turret layout, arcs, per-turret rhythm); stats are a head start cards and drops may erase; #35's "four feels" (Yamato slowest / tankiest / hits hardest, Bismarck the hard-to-sink brawler, Warspite the long-range ship, Iowa the fast ship) are restated as layout feels and starting offsets. Rejected standing: turrets as hit zones or any localized damage; aircraft and AA, ever (#29); per-hull secondaries; three ships. Accepted weak point: Bismarck and Warspite share 4×2 with near-identical arcs. **Every number in the brainstorm's ship table is a placeholder for Eric's harness session.**

**Acceptance Criteria:**

**Given** the 10.3 index model with the three classes scaffolded onto it, the single deck gun with one cooldown, and the class-select layer (three class cards, SPECIAL row, DECK GUN chips, COLOR hoist)
**When** the four hulls land
**Then** `CONFIG.shipClasses` holds exactly four hulls — `yamato`, `bismarck`, `warspite`, `iowa` `[ids: reading]` — each a set of index offsets from Bismarck = 100 (Eric's at the spec step `[unruled]`), a turret layout (3×3 or 4×2) and per-turret arcs reflecting the real ship AS THE DESIGN SITTING DREW THEM (top-down profile, turret positions, arcs — Eric-approved before the story exists); the three class ids retire with dated notes (FR8, Pillar 3)
**And** the main battery is per-turret state in shared sim: each turret its own cooldown, a left click fires the NEXT READY turret whose arc reaches the aim point, else nothing; turret state rides the own-ship frame so prediction matches; the harness's gun×tier readouts become hull×layout readouts
**And** secondaries are one uniform weapon on every hull on right click (range, damage, rate Eric's `[unruled]`), hit hulls and are the ONLY thing that hurts a mine (the main battery passes over a mine's marker); `CONFIG.mine.hp` 10 stands
**And** the deck-gun pick leaves the seat and the Shift pick takes its place (join option + sanitizer fail-open to a default `[unruled]`); the SPECIAL row becomes the Shift picker; CANNON / MACHINE GUN / FLAK are never dealt or mounted
**And** the class-select layer shows four ship cards with the Shift pick and the color hoist — a RENDERED candidate shown to Eric before commit; DESIGN.md is read first and the changed rows are stamped
**And** bots sail all four hulls, aim through arcs and fire the next ready turret at minimum (10.12 tunes the rest); `silhouette.ts` radar imprints are re-cut for four battleships; the fleet and weapons smokes stay green
**And** `PROTOCOL_VERSION` bumps; GDD / catalog-v3 / How-to-Play stamps are 10.14's.

### Story 10.5: The Kit Retire and the Three Equipment Slots *(inserted 2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6; lands after 10.4; RETIRES the surfaces Stories 10.1 and 10.2 built)*

As a captain in a fight,
I want a heal and a smoke on two keys I never have to think about, and my torpedo, mine and special shell each on a key of their own,
So that the kit is three choices I made by leveling, not ten buttons to manage.

**Eric's rulings (2026-11-03 brainstorm #27–#28, #51–#55, #57, #60–#64, #68–#70; forge premise 6; forge locks):** **consumables are DROPPED** (#60) — the kit was *"too many buttons to manage, not broken."* **HULL REPAIR (Damage Control) and SMOKE become universal abilities on a cooldown — no stock, no slot** (#60); **HULL REPAIR IS the heal** and **healing stays scarce**: its cooldown is LONG — longer than a typical fight, a minute or more, the exact number Eric's harness — so pressing it early is a real mistake; no passive healing beside it (identity-fork lock 4 stands). **Three equipment slots — torpedo, mine, special shell — start empty, are filled ONLY by level-up cards** (#51, #57: airdrops never hand out a weapon), **ONE kind per slot, chosen once**; a filled slot keeps appearing in offers as tier-ups of the slotted weapon (#54); each slot weapon keeps its own tiered upgrades (#53). **Keys (#68–#70):** `Q` readies the torpedo, `E` the mine, `R` the special shell; **ready-and-click** — a readied weapon fires on the next LEFT click in place of a turret shot; the special shell has its own separate cooldown (#55); `C` = HULL REPAIR, `V` = SMOKE; `Shift` = the Shift ability; **right click fires the secondaries OR cancels a readied Q / E / R** — a readied torpedo blocks the secondaries until cancelled or fired (forge: confirmed as intended). **FLASH SHELLS → a special-shell option** keeping amendment 5's whiteout; **SUPERCAVITATING TORPEDO → a torpedo option**; each with its own upgrade track (#61). **The four buoys (RADAR / HEALING / SHIELD / SPEED, Story 10.2) are TABLED** — maybe back later as random things that spawn on the map (#62); decoys were the buoys and are tabled with them; **SMOKE IS the countermeasure cloud of Story 9.3** (#63 — already the live game; the SMOKE SCREEN line becomes the `V` cooldown); **SHIELD goes** — HUNKER is the equivalent, and temporary HP makes no sense once HP is a flat 1000 with ARMOR as the difference (#64). Rejected: a torpedo-mine-special slot handed to everyone at spawn (#27, superseded by #51).

**Acceptance Criteria:**

**Given** the four-slot kit on keys 1–4 (Story 10.1), the ten consumable lines with their stock and caps (Story 10.2), the DECOY / buoy store, the SHIELD BLOCK channel, and the countermeasure cloud of Story 9.3
**When** the retire lands
**Then** the consumable system is REMOVED — `ConsumableKit`, keys 1–4, the belt squares, the CONSUMABLES row and picker on the class-select layer, consumable stock and caps, `ai/consumables` weights, the buoy store's catalog ids; the SHIELD BLOCK channel and every shield term go; a saved kit in localStorage is ignored
**And** HULL REPAIR and SMOKE are two universal cooldown abilities on `C` and `V` — no stock, no card, no slot; HULL REPAIR heals (amount and the LONG cooldown Eric's at the spec step `[unruled]`) and is the ONLY heal in the game; SMOKE is the 9.3 cloud on a cooldown `[unruled]`; both ride `game/inputs.ts`
**And** three equipment slots — torpedo, mine, special shell — exist on every hull, EMPTY at spawn, each filled once by a card (10.6) with ONE kind per slot for the match; `Q` / `E` / `R` ready a slot's weapon, the next left click fires it in place of a turret shot, right click cancels; a readied torpedo blocks the secondaries; the special shell has its own cooldown; the ready state is self-private on the own-ship frame
**And** FLASH SHELLS keeps amendment 5's whiteout as a special-shell option and SUPERCAVITATING TORPEDO its 8-series rule as a torpedo option; the four buoys, the decoy and SHIELD BLOCK leave the game with dated notes (code kept dormant or deleted is the implementer's call; nothing dealable remains)
**And** what a drone drops between this story and 10.8 (consumables gone, drones not yet) is XP only `[reading — Eric may veto at the spec step]`; the FOULING SHELL's fate (a special-shell option is the reading) and the DEPTH CHARGE stub are 10.6's `[unruled]`
**And** the HUD hotbar is re-cut for Q / E / R + C / V + Shift — a RENDERED candidate shown to Eric before commit; `settings.ts` keys copy follows; bots use the two cooldowns and ready-and-click at minimum (10.12 tunes timing)
**And** `PROTOCOL_VERSION` bumps; How-to-Play, GDD Consumables v3, catalog-v3 and DESIGN.md consumable-strip / loadout-row / buoy rows are stamped at 10.14. *(This story undoes the player-facing surfaces of cycles 207–210 — Stories 10.1 and 10.2, PRs #309–#312 — an accepted cost recorded in the forge.)*

### Story 10.6: The Catalog Under the Index *(inserted 2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6; lands after 10.5; Story 10.7 Offer Composition is built straight after it; BUILT 2026-11-06, cycle 215, 0.19.9, PV 98, epic-10 amendment 12, `spec-10-6-the-catalog-under-the-index.md` — the text below is superseded where amendment 12 rules: no flat +20 on every index (RELOAD, ENGINES and RANGE are +10), no RUDDER, no TEST BOTH dial, no capacity in the tiers, no 5 %-per-tier reload step; the fixed torpedo sectors are gone for launchers)*

As a captain leveling up,
I want every card to be a flat +20 on one index or a weapon for an empty slot,
So that one card means the same thing on every hull and my three slots fill by choice.

**Eric's rulings (2026-11-03 brainstorm #52–#54, #56–#58; forge locks and rejections):** **cards work as they do now** — same offer, same draw, same pool shape (#56); **cards are the ONLY way to fill an empty equipment slot** (#57); **index bumps on cards are FLAT +20 whoever you are; cards are NOT ship-flavored** (#58; rejected: cards that scale with the ship's index; wider offsets; RELOAD out of the index); the ship-upgrade cap of 5 per line stands (epic-9 re-cut). **Does POWER scale torpedo / mine damage? TEST BOTH, keep what feels better** (#52). **Does ARMOR reduce torpedo / mine damage? TEST** — "magic damage" unaffected by armor is not the worst idea; slot weapons keep their own tiered upgrades regardless (#53). The retired lines leave the deal: HULL POINTS and PASSIVE HEALING (10.3), the deck-gun lines (10.4 — kept for reference), every consumable line (10.5).

**Acceptance Criteria:**

**Given** `shared/src/sim/catalog.ts` (29 lines / 114 cards of catalog v3 as amended through Epic 9 and Stories 10.1 / 10.2) and the two-stage draw in `sim/draw.ts`
**When** the catalog lands
**Then** the SHIP UPGRADE kind is one tiered line per index — ARMOR, POWER, RELOAD, ENGINES, RUDDER, INTEL and RANGE `[which of these are dealt is Eric's at the spec step — unruled]` — each card +20 flat on its index, cap 5 per line, identical on every hull (FR41, FR45)
**And** the EQUIPMENT kind holds the torpedo kinds, the mine kinds and the special shells (FLASH SHELLS, and the FOULING SHELL as the reading `[unruled]`; which torpedo and mine kinds survive from catalog v3 is Eric's `[unruled]`); the FIRST card of a kind fills that slot for the match and later cards of the SAME kind are its tier-ups; a different kind for a filled slot is never dealt
**And** HULL POINTS, PASSIVE HEALING, the deck-gun lines and the consumable lines are not dealable (dated notes; the deck-gun lines stay in the file for reference)
**And** POWER-on-equipment and ARMOR-against-equipment are each ONE dev dial (`CONFIG`), both settings built, Eric chooses on staging — the dial's default is his `[unruled]`
**And** bots draw from the same pool by the 8-20 rule; `catalog-v3.md`'s dated addendum, the GDD stamps and How-to-Play are 10.14's; `PROTOCOL_VERSION` bumps (catalog content is wire contract).

### Story 10.7: Offer Composition *(RE-CUT 2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6: consumables die with Story 10.5 and the WEAPON kind becomes EQUIPMENT (torpedo / mine / special-shell fills and tier-ups, Story 10.6); Eric's law is now **1× Ship Upgrade, 1× Equipment, 1× wildcard, 1× wildcard** — two guaranteed kinds and two wildcards rolled type-first, an exhausted type falling back to the others exactly as his 2026-10-25 example shows (rejected: Ship / Equipment / Equipment-or-Ship / wildcard; deciding at 10.6's spec step). Lands straight after 10.6. The 2026-10-25 text below is kept as the record; read "Weapon" as Equipment and strike "Consumable". BUILT 2026-11-06, cycle 216, 0.19.10, PV 99, epic-10 amendment 13, `spec-10-7-offer-composition.md` — the `[unruled]` marks below are ruled there: a wildcard is a 50 / 50 coin, a REDRAW re-rolls everything, a maxed hull's levels each become +1 index point on a random one of ARMOR / POWER / ENGINES / RELOAD / RANGE / INTEL (Eric re-ruled it the same day), and the wire DID change — the own row carries the redraw-used flag for the pip and the bonus points.)*

As a captain leveling up,
I want every offer to hold one ship upgrade, one equipment card and two wildcards,
So that I always have a real choice of kind, and never four of the same thing while others remain.

**Eric's rule (2026-10-25, verbatim):** *"Choices gained on upgrade should always include: 1× Ship Upgrade, 1× Weapon Upgrade, 1× Consumable, 1× Ship Upgrade, Weapon Upgrade, Or Consumable. When you are out of any of those upgrade types, then they should roll the other types."* His worked example: all weapons at Tier V → `1× Ship Upgrade, 1× Ship Upgrade OR Consumable, 1× Consumable, 1× Ship Upgrade OR Consumable`; out of Ship Upgrades too → four Consumables. *"If the pool is unknown (i.e. for the Ship Upgrade, Weapon Upgrade, OR Consumable slot) then roll for the type first and then roll for the item."*

**Acceptance Criteria:**

**Given** the two-stage kind-then-line draw of `sim/draw.ts` (Story 8.14, "a weapon guaranteed while a slot is open")
**When** the composition law lands
**Then** `drawOffer` builds a four-slot TYPE plan first — `[ship, equipment, wildcard, wildcard]` (2026-11-04 re-cut; was `[ship, weapon, consumable, wildcard]`) — then draws one eligible line per slot from that type's pool; a slot whose type has no eligible line widens to the remaining types exactly as Eric's example shows; with nothing but one kind left the offer is four of that kind (never empty while anything is dealable; amendment 94's consumable clause is moot after 10.5) (FR19, FR41)
**And** each wildcard rolls its type first (Ship or Equipment), then its line; the type weights are Eric's at the spec step (`[unruled]`; equal halves is the reading); a REDRAW redraws the lines under the same plan `[unruled]`
**And** the law is one pure shared function both sides can replay; property tests assert the plan invariants (every reachable state yields the ruled kinds; no duplicate line in an offer); the Story 8.14 weapon-guarantee law is retired with a dated note
**And** no wire change (`BoonOffer` stays four line ids) unless the client needs the slot types for the 10.10 cards — then PV bumps.

### Story 10.8: The Radio Beacons *(the First-Minute Objective — designed 2026-11-03 in `brainstorming-session-2026-11-03.md`, HARDENED in `forge/beacons-battleships-index/forged-idea.md`, written into the plan 2026-11-04 by `sprint-change-proposal-2026-11-04.md`, amendment 6; this text REPLACES the "design sitting first" slot heading as the 2026-10-25 ruling said it would; lands after 10.7 in the re-cut order; RETIRES THE DRONES; BUILT 2026-11-07, cycle 217, 0.19.11, PV 100, epic-10 amendment 14, `spec-10-8-the-radio-beacons.md` — where amendment 14 rules the text below is superseded: 3 levels/min for one float minute then a one-minute sink, solid and shootable 1000 HP / ARMOR 100, destroyed = sinks early and pays 2 levels, none at sudden death)*

As a captain in the first minute,
I want to hear a beacon broadcast its position and decide whether to race it, pick another, stalk its edge or let someone else go first,
So that the opening is a read of the other captains, not a wait.

**Eric's thought (2026-10-25, verbatim):** *"Need some kind of objective for players in the first minute. Drones themselves are fairly uninteresting, perhaps some marked supply buoys with guards? This could transition into a source of consumables, experience, etc. Perhaps look into other kinds of pickups on the map."*

**Eric's rulings (2026-11-03 brainstorm #1, #3–#12, #24, #48, #50, #65–#66; forge premises 1–2):** **drones are RETIRED** — Eric's symptom, verbatim gist: *"a lot of ships, can't tell player from drone (intentional, but the map feels busy), still having to hunt them, and they do NOT draw players into conflict with each other effectively"*; they worked as built; they may return as beacon GUARDS if beacons alone are good but boring (a few passive targets also possible) — **test beacons alone first** (#5). **It is a RADIO BEACON, not a crate** (#8): the signal fades, the beacon sinks. **8 / 4 / 2 beacons per ring cycle** (#1; forge: *"beacons build at 8/4/2"*; fewer = 6/4/2 tabled for later); **on the chart for EVERY captain from the cycle's 0:00 because it broadcasts** (#9, #48 — that is the whole telegraph; airdrops are sight-only, beacons are global); **it surfaces at 1:00** — the reserved SUPPLY beat of the four-beat ring rhythm (#3, the walkthrough); **one beacon per zone, no outer ring** (#7 — only the beacon location is telegraphed; if guards return they work on range from the beacon); **signal range 500 u** — the farm zone is a circle of sight-bubble width around the beacon (#11, provisional); **XP straight into the meter, per tick while a hull sits in range; leaving keeps what was banked** (#4, #8); **rate = 2 levels/min when fresh, ticking down as the beacon visibly sinks, reaching zero about when the ring starts closing — 3:00 of the cycle** (#4, #66; the sinking hull IS the timer; late beacons paying more rejected); **THE POT SPLITS** — one tick shared by every hull in range (two get half each, three a third); fighting over it, not fighting, and sharing are all real options (forge, overturning #12 full rate; "only the nearest receives" rejected as king-of-the-hill); **farming is not loud** — no extra paint for a receiving hull (#10); **placed by the fleet-spawn rule** — inside the live ring, clear of land, outside every afloat captain's 1000 u disc, as far from everything afloat and from each other as possible (#24, the drone-fleet anchor rule); **the standoff is fine as is, no nudge rule** (#50); the ring REVEAL at 2:00 is the beacon's natural exit cue (walkthrough). **Radar noise without drones is DEFERRED until this slice is tested** (#65 — options logged: guards-as-noise, a beacon radar return, airdrop blips, or accept that every blip is a captain). **Bots farm beacons** (#23). Open dial (Eric's harness): beacon XP per tick vs the 1 level/min passive drip. **Transport (Eric 2026-11-04):** beacons are global world facts and travel **like the revealed zone rings, through the Colyseus schema** — never through per-client frames; the SIX perception exceptions stay six.

**Acceptance Criteria:**

**Given** the PvE drone fleet (`server/src/game/drones.ts`, `CONFIG.fleet`, `xp.droneTierLevels`, fleet waves and their smokes), the zone's four-beat rhythm with beat 2 reserved (SUPPLY), and the 10.3 index model
**When** the beacons land
**Then** at each ring cycle's 0:00 the server places 8 / 4 / 2 beacons (by ring group) by the fleet-spawn rule and every client learns their positions at once through the schema beside the revealed rings — a dated notice in `game-architecture.md` is owed to 10.14; nothing per-ship rides the schema (AR-schema rule) (FR13, FR19)
**And** each beacon surfaces at the cycle's 1:00 and pays XP per tick into the meter of every afloat hull within 500 u, the tick SPLIT evenly among them; the rate is 2 levels/min fresh and falls linearly `[curve shape: reading]` to zero at the cycle's 3:00, when the beacon is gone; a hull that leaves keeps what it banked; a receiving hull gets no extra paint
**And** the drone fleet is RETIRED: no drones spawn, drone-kill XP and drone drops end, `CONFIG.fleet` / `droneTierLevels` and the fleet smokes go or are re-scripted (amendment 214 shape); `DRONE_HULL_IDS` leave `HULL_IDS` with dated notes; identity-fork lock 6 (noise) is satisfied by the retirement
**And** the beacon is drawn on the chart from 0:00 (the signal) and on the water from 1:00 (the sinking hull) with its 500 u ring — a RENDERED candidate shown to Eric before commit; no in-game copy unasked
**And** bots sail to and farm beacons at minimum (10.12 tunes contest and exit); the harness reports beacon XP per hull and hulls-in-range per beacon per tick; `MatchRecord` carries beacon XP
**And** radar noise without drones is observed on this story's staging pass and recorded, not solved; `PROTOCOL_VERSION` bumps (schema shape); the GDD Enemy Design / Economy stamps are 10.14's.

### Story 10.9: Airdrops *(inserted 2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6; lands after 10.8 The Radio Beacons)*

As a captain on my way somewhere,
I want a crate on my line to be worth a small detour,
So that the ocean has litter worth picking up without ever becoming a chore.

**Eric's rulings (2026-11-03 brainstorm #2, #13–#23, #48–#49; forge premise 5):** the minute pickups are **AIRDROPS** (#13; *"could be airdrops for all I care"*); **count = 2 per minute remaining until the third close ENDS (12:00): 24 at 0:00 → 2 at 11:00, 156 in all**; **uniform scatter, biased away from beacons** (#15); **permanent for the match** (#16); **the stat is random, not tied to where it lands** (#21); **+1..+5 of the stat per drop, random in range** (#22 — averages 3; the "hoarder is a viable style" reading is DROPPED by the forge); **adds straight to the index, no cap** (#18 — airdrop ARMOR sits on the same number the ARMOR card raises); **pickup is sail-over** (#49); **a sunk ship leaves one fixed pickup, perhaps a small bundle of stats** (#14, #20 — wreckage draws a third party late); **drops sit forever; the storm destroys what it closes over** (#19); **airdrops PAINT on radar by their imprint** — a small stationary blip reads as a crate at radar range (forge lock, overriding #48's sight-only chart for the FIND; the radar-noise thread is NOT answered by drops, they are legible); the stat glyph (#17) needs sight `[forge assumption, unruled]`; **bots collect drops** (#23). **Airdrops are FLAVOR** (forge): litter on purpose, taken when on your line, never a route. Rejected: drops worth a card; fewer-bigger-exclusive; drops with a downside; location-taught stats; airdrops handing out a weapon (#57).

**Acceptance Criteria:**

**Given** the 10.3 index model, the 10.8 beacons and the zone's four-beat rhythm
**When** airdrops land
**Then** the server spawns 2 × (minutes remaining to 12:00) airdrops at the match's 0:00 and the same count each minute — 156 in all for the shipped ring ladder — scattered uniformly inside the live ring, clear of land, biased away from every beacon (the bias law Eric's `[unruled]`); each carries one random index stat and a random +1..+5
**And** an afloat hull sailing over a drop collects it: the bonus is added to that hull's index for the rest of the match through the one fold (`effectiveStats()`), uncapped; a sunk hull leaves ONE pickup at its wreck (a bundle — contents Eric's `[unruled]`); a drop the storm closes over is destroyed
**And** a drop is seen through ordinary perception — it paints on radar by a small stationary imprint and is sighted like any contact; the stat glyph shows at sight range `[unruled whether radar range too]`; NO new perception exception — contacts and events come from `perception.observe()`; the invariant suite is EXTENDED for the new contact kind
**And** the chart glyph and the pickup tell are a RENDERED candidate shown to Eric before commit; no in-game copy unasked
**And** bots take a drop on their line (10.12 tunes appetite); the harness reports drops taken per hull and the index spread at end; `MatchRecord` carries drops taken; `PROTOCOL_VERSION` bumps.

### Story 10.10: The Battle UI — XP Seen, the Offer in the Corner

*(2026-11-09, epic-10 amendments 16–17, cycle 218, 0.19.12: BUILT as the FULL in-game UI/UX pass — ship console left, weapons console right (the weapon rows are the buttons), the offer group on the right edge mid-height, Tab+1..4 or a click picks with NO combat lockout, every changing number under a hovered card turns amber with an arrow, every weapon shows its damage against an ARMOR-100 hull; the corner was shown as options and Eric picked; Tab survives only as the pick modifier. Supersedes the `[unruled]` marks below.)*

As a captain mid-fight,
I want to see my XP and level at a glance and take an upgrade without a dialog in my face,
So that leveling up never costs me the fight I'm in.

**Eric's thought (2026-10-25, verbatim):** *"In game UI needs some improvements. XP/levels not really very visible unless you know what you are looking for. Tabbing open a dialog to upgrade can get in the way of fights, need to find a way to incorporate this into the in-game battle UI without getting in the way, so your choice pops up in the corner or something and you just click it (or use the hotkey) when convenient."*

**Acceptance Criteria:**

**Given** the shipped HUD bar, the XP readout and the `Tab` refit window
**When** the battle UI lands
**Then** visual candidates for the XP / level readout and the corner offer are RENDERED (an artifact page from the real HUD modules) and shown to Eric; DESIGN.md is read first and the chosen candidate is reconciled with its tokens before any commit (standing rule)
**And** a pending offer appears as a compact card group in a corner Eric chooses `[unruled]`, each card taken by click or by its hotkey, never blocking the helm or the guns; the group stays until spent, banked levels stack legibly; the countdown REDRAW keeps working
**And** whether `Tab` survives as an alternate open is Eric's at the spec step `[unruled]`; the hotbar, kill feed and alert row keep their attention-priority placement (Story 4.8)
**And** client-only unless a wire field is needed; every register ≥ 9 px; the perception invariant is untouched (offers are self-private already).

### Story 10.11: Bots Fill the Standard Queue at 1:00 *(BUILT 2026-11-10, cycle 222, 0.19.16, PV 101 unchanged, epic-10 amendment 20, `spec-10-11-bots-fill-the-standard-queue-at-1-00.md` — the `[unruled]` marks below are ruled there: fill to the full 16, one captain arms the timer, no bot mark; the whole behavior is the Render switch `HC_QUEUE_BOT_FILL`, a number of seconds, unset or 0 = off)*

As a captain queuing alone,
I want a match to start within a minute whether or not other people showed up,
So that there is always a game.

**Eric's thought (2026-10-25, verbatim):** *"Solo queue goes down to 1:00 lobby time and fills with bots at that time if there aren't enough players, so there is always a game."* **Ruled the same day: yes — the queue holds 1:00 and bots fill the roster up to a minimum.** This REVERSES FR34 / Story 6.1 ("zero bot-fill — bots never masquerade as players"; GDD "No bot-fill in standard lobbies"); the FR carries a dated supersession stamp from this proposal and the GDD sentences are stamped at 10.14.

**Acceptance Criteria:**

**Given** `StandardQueueRoom` (fill-or-timer at `queueTimerMs` 120000, arming at `minHumans` 2) and the Solo vs AI bot roster
**When** bot fill lands
**Then** the standard queue's timer is 1:00 (`queueTimerMs` 60000); when it fires with fewer captains than the roster minimum, the match forms with combat bots filling to that minimum — the minimum, and whether a LONE captain arms the timer, are Eric's at the spec step `[unruled]`
**And** bots are ordinary ships through the input pipeline, drawing from the same pool with the same rules (8-20); the win check counts them as participants as today
**And** whether a bot is labelled as one in the kill feed, roster and results is Eric's at the spec step (the honesty posture of Epic 6, re-ruled) `[unruled]`; the queue-liveness readout on the home never lies about the fill
**And** the lobby and queue smokes are updated as scripted scenarios (amendment 214); `CONFIG.lobby` changes bump PV only where the client reads them.

### Story 10.12: Bot Posture Under the Four Hulls *(BUILT 2026-11-11, cycle 223, 0.19.17, PV 101 unchanged, epic-10 amendment 21, `spec-10-12-bot-posture-under-the-four-hulls.md` — Eric's rulings replace the `[unruled]` marks below: always angle off (not by layout), HULL REPAIR early / late by personality (not "late" for all), the Shift weighted by personality, the beacon contested by personality, `forager` retired; inserted 2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6; lands after 10.11; the closing bot story — every slice story keeps bots functional on what it changes, this one tunes them)*

As a captain in a match with bots,
I want a bot in a Yamato to fight like a Yamato — turning for its arcs, sweeping my mines, farming a beacon and leaving before the ring,
So that bots are worth fighting under the new game.

**Eric's rulings (2026-11-03 brainstorm #23, #59; 2026-11-04 AskUserQuestion: "bots sail in every story + one posture story at the end"):** bots are retooled for the four hulls — arcs, per-turret rhythm, secondaries — an accepted cost (#59); bots collect drops and farm beacons (#23, "of course yes"). Standing: bots are ordinary ships through the input pipeline, a bound `observe` thunk is their whole world, `ai/` never imports `world.js`, the 9.13 posture measures (land contact, storm share, ram deaths) are the yardstick.

**Acceptance Criteria:**

**Given** Stories 10.3–10.11 landed with bots minimally functional on each
**When** the posture pass lands
**Then** a bot turns to bring fresh turrets into arc, chooses broadside vs bow-on by its layout, and paces its clicks by turret readiness; it fires secondaries at hulls in their reach and sweeps a sighted mine with them; it readies and fires its slotted torpedo / mine / special shell by the tactic kit; it presses HULL REPAIR late (the LONG cooldown is a real cost) and SMOKE to break contact; it picks a Shift at seat `[weights unruled]`
**And** a bot sails to a beacon when one is on its side of the ring, farms it, contests or shares by posture, and leaves at the reveal (2:00) when the beacon is on the wrong side; it takes an airdrop on its line and never detours for one (flavor, not a route)
**And** the 9.13 harness measures (land contact, storm share, ram deaths, placement by hull) are reported before and after; every number is Eric's at the spec step `[unruled]`; the fleet / weapons / zone smokes are re-scripted for the four hulls and the beacons
**And** server-only; `PROTOCOL_VERSION` unchanged; the GDD "Enemy Design and AI" stamps are 10.14's.

### Story 10.13: The Sound Pass *(BUILT 2026-11-11 — cycle 224, 0.19.18, PV 102; epic-10 amendment 22; `spec-10-13-the-sound-pass.md`; inserted 2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6(l); lands after 10.12, before 10.14 closes the epic)*

As a captain at the helm,
I want to hear my engines under me and guns, water and hits that sound like the real thing,
So that the ocean sounds like a navy, not a console.

**Eric's rulings (2026-11-04, chat + AskUserQuestion):** *"a sound design pass needs to happen, too. I want engine sounds and more realistic sounds overall."* **Source: SYNTHESIS ONLY, made realistic** — the GDD's "WebAudio tones only, no sound files" rule STANDS (rejected: recorded samples; deciding at the spec step); the pass pushes WebAudio synthesis (noise shaping, filters, layering, modulation) toward realistic engines, guns, water and hits. **Order: after 10.12, before 10.14.** Every sound is Eric's: candidates are AUDITIONED by him (a playable artifact page built from the real `client/src/audio` modules — the audio analog of the rendered-candidate rule) before any cue is committed. The mute toggle, the foghorn-as-sensor mechanic and the "Silly Is Sanctioned" wrapper are untouched.

**Acceptance Criteria:**

**Given** `client/src/audio/` (context, tones, horns, hpSting, deniedCue, twinMap — synthesized cues only) and the four hulls, the turrets, the secondaries, the equipment, the beacons and the airdrops of the slice
**When** the sound pass lands
**Then** every hull has an ENGINE sound synthesized in WebAudio that follows its own throttle and speed (and Shift boost), the own ship audible under the player and other hulls audible by distance within sight `[what the listener hears of enemy engines, and whether sound is ever a sensor beyond sight, is Eric's at the spec step — unruled; the perception invariant is untouched: the client synthesizes from what it already receives]`
**And** the main battery, the secondaries, torpedo launch and run, mine drop, special shells, hits on hull, hull repair, smoke, beacon signal and airdrop pickup each get a realistic synthesized cue, layered and filtered — the cue list and every character choice are Eric's `[unruled]`; the existing cues (foghorn, hp sting, denied, pings) are re-voiced in the same pass only where Eric says so
**And** candidates are auditioned on an artifact page from the real modules and approved by Eric before commit; no sound file ships; NFR2's load budget is untouched; the mute toggle silences everything
**And** client-only; `PROTOCOL_VERSION` unchanged; the GDD "Audio and Music" section is stamped at 10.14 (the tones-only rule stands, "realistic synthesis" added).

### Story 10.14: How-to-Play and Record *(**DEFERRED 2026-11-12 and FOLDED INTO Story 11.11** — Eric, epic-10 retro, epic-10 amendment 24 / epic-11 amendment 2: the text below is kept whole as the list 11.11 owes; Epic 10 closed without it; re-homed from Epic 9 — 2026-10-23, epic-9 amendment 216; the moved-out text under the Epic 9 heading "Story 9.17 (MOVED OUT OF EPIC 9, 2026-10-23)" is the record of what the Epic 9 half owes and is incorporated here by reference)*

As a new captain reading How-to-Play,
I want every item in the game described there in Eric's words,
So that nothing I can draw, carry or meet is a mystery.

**Acceptance Criteria:**

**Given** every live story of the re-cut epic landed (10.3–10.13; 10.1 / 10.2 built then retired; 10.15 / 10.16 cancelled — 2026-11-04)
**When** the record closes
**Then** How-to-Play carries, in Eric's copy, everything the Epic 9 pass owed (the moved-out 9.17 text: MULTI-SPECTRAL COUNTERMEASURE, FOULING SHELL, PASSIVE HEALING, ARMOR, ARMOR PIERCING, FOG BANKS, ramming and grounding, HUNKER, the white-vs-warning note, private lobbies, drone drops; SMOKE SCREEN / CHAFF / FLASH SHELLS removed) PLUS this epic's: the four consumable slots and keys 1–4, the LOADOUT consumables row, FLASH SHELLS returned beside the FOULING SHELL and the four buoys (RADAR / HEALING / SHIELD / SPEED, the DECOY BUOY retired — Story 10.2, 2026-10-27), the offer composition, flak and machine-gun dropoff, HIGH EXPLOSIVE, bot fill at 1:00, and the first-minute objective as designed; with a derived stat table *(2026-11-04 re-cut — `sprint-change-proposal-2026-11-04.md`: the list is now the SLICE's — the four battleships and their layouts, turrets / arcs / arc-click-reload, the secondaries and mine sweeping, the index model and the percent bar (ARMOR · POWER · RELOAD · ENGINES · RUDDER · INTEL · RANGE), the three equipment slots and keys `Q` / `E` / `R` / `C` / `V` / `Shift` / right click, HULL REPAIR and SMOKE as cooldowns, the +20 cards and the offer law, the radio beacons, the airdrops, bot fill at 1:00, the battle UI, the engine and weapon sounds; and the RETIREMENTS — the three classes, the deck-gun pick, every consumable line and keys 1–4, the four buoys and the decoy, SHIELD BLOCK, the drones and their drops, passive healing, HULL POINTS; the flak / MG dropoff and HIGH EXPLOSIVE entries are struck with 10.15 / 10.16)*
**And** the GDD's Development Epics table and every mechanics sentence Epics 9 AND 10 changed carry dated supersession stamps, never rewrites (the amendment-89(k) pattern; incl. everything the moved-out text lists, FR34 / the GDD lobby sentences for bot fill, the six-keys sentences for four slots, the draw law for composition, the attenuation sentences; *2026-11-04:* the Ship classes table and Pillar 3's three-class promise → four battleships, the Weapon Systems deck-gun sentences, Consumables v3, the Flat damage model and "Armor IS HP" lineage → the index model, Enemy Design's drone fleet → beacons, the Economy's drone XP, the success metric "All three classes see real pick rates"); `catalog-v3.md` gains the new lines and retirements as a dated addendum; `game-architecture.md` gains dated notices (smoke occluder, chaff fakes, the per-gun attenuation, the DoT source; *2026-11-04:* the schema sentence gains "and the live beacons", the stat fold's index shape, the two new world objects, the drone fleet retired)
**And** `epic-10-context-amendments.md` holds every ruling; the epic-10 retrospective is scheduled; both trackers stamped with one line each; no in-game copy is added unasked.

### Story 10.15: Flak Takes No Range Dropoff *(was 10.5; moved to the tail at the 2026-11-04 renumbering; CANCELLED 2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6: the deck-gun pick is TABLED by Story 10.4 (brainstorm #25 — CANNON / MACHINE GUN / FLAK stay in the catalog for reference, never dealt); the per-gun attenuation idea is recorded as tabled with the guns. Eric: cancel both. Text below kept as the record.)*

As a flak gunner,
I want my burst to hit as hard at the rim of my range as at the muzzle,
So that a burst shell behaves like a burst shell.

**Eric's rule (2026-10-25, verbatim):** *"Flak, being a burst shell, should suffer no damage dropoff from range."*

**Acceptance Criteria:**

**Given** `CONFIG.gunAttenuation` (one global `fullFrac` 0.5 / `minFactor` 0.5 — epic-9 amendment 187)
**When** the dial lands
**Then** range attenuation becomes a PER-GUN dial (deck gun, machine gun, flak) folded through the one attenuation function; flak's curve is flat (factor 1.0 at every range); the deck gun keeps today's values; the machine gun's values are Story 10.16's
**And** the harness's gun×tier readouts carry the per-gun curve; the How-to-Play stat table is owed to 10.14
**And** shared-only; `PROTOCOL_VERSION` bumps only if the client reads the block.

### Story 10.16: The Machine Gun — Steepest Dropoff, High Explosive on the Ladder *(was 10.7; moved to the tail at the 2026-11-04 renumbering; CANCELLED 2026-11-04 — `sprint-change-proposal-2026-11-04.md`, amendment 6: same reason as 10.15; HIGH EXPLOSIVE on a tiered ladder is recorded as tabled with the guns. Text below kept as the record.)*

As a machine gunner,
I want my light shells to fade hardest with range but set the enemy burning when they land,
So that the gun rewards closing in and keeps up with the other two.

**Eric's thought (2026-10-25, verbatim):** *"Machine guns, being the lightest shell, should suffer the steepest damage dropoff, but probably should get High Explosive stat on its tiered upgrades, that has a scaling chance to apply a scaling damage over time on hit to compensate."*

**Acceptance Criteria:**

**Given** the per-gun attenuation dial (10.15) and the machine gun's tiered upgrade line
**When** HE lands
**Then** the machine gun's attenuation curve is the steepest of the three (values Eric's `[unruled]`); its tiered upgrades gain a HIGH EXPLOSIVE stat — a chance per hit to apply a damage-over-time, chance AND tick damage scaling by tier, duration a dial — every number Eric's at the spec step `[unruled]`; no one-off card (amendment 232)
**And** the DoT is a new damage source through the one damage path: victim-private like every damage, armor applies per Eric's ruling `[unruled]`, never friendly fire, the six-exception invariant EXTENDED for any new event and never widened; whether HE stacks with the FOULING SHELL's zone or the burn zone is Eric's `[unruled]`
**And** the harness reports HE procs and DoT damage per tier; `effectiveStats()` is the only fold; the card face and any glyph are rendered and shown to Eric before commit
**And** `PROTOCOL_VERSION` bumps for any new wire event.

## Epic 11: The Big Ocean *(inserted 2026-11-08 — `sprint-change-proposal-2026-11-08.md`; GDD E11; Eric's 2026-11-07 design sitting `brainstorming-session-2026-11-07.md`, HARDENED in `forge/big-ocean/forged-idea.md`; the Ledger / Front Door / Account shifted to Epics 12 / 13 / 14 with their text whole)*

**The pillar, restated (Eric, forge lock 12):** *"A marine radar simulator that happens to have a naval battle royale attached."* The set works like a real marine radar; realism of the set decides every knob question; the game's goal is fun; **ratios are what is kept, not kilometers.** The board STAYS 10,000 u — the "big ocean" is real REACH on today's ocean: one scale factor (~0.5) maps every real distance onto it, and reaches, optics and torpedo runs are set by real ratio to the board, never by km (forge lock 5). Radar and guns reach about equally far; **clear-day dark is RESOLUTION, not range** — a contact is an ARC, sharp in range and wide in bearing, wider than a salvo pattern at gun reach, and there is no fire-control set (lock 1). Real dispersion replaces distance decay (lock 3); the twelfths ladder and the RANGE row go (#68, #74 — five index rows, no AIM row, lock 2); the set gains five real marine knobs — gain, sea clutter, rain clutter, pulse length, range scale — every one a server-side input, with gain buying server-made ghost returns (locks 7–8); a splash is a one-sweep radar return (lock 9); weather is a return-strength model built rain-first on the existing fog field (lock 10); the camera is free with the whole board as its minimum zoom (lock 11, #23–#24); time compression is explicit (lock 4). Killed: MARPA, the AIM row, beam-width and sector-scan knobs, a km-fixed beacon band, the fleet-anchor beacon rule, the 40–50 km board.

**Sequence and release (Eric 2026-11-08, `sprint-change-proposal-2026-11-08.md`):** Epic 10 FINISHES FIRST on today's ocean (10.9–10.14; its one-unit release posture unchanged); Epic 11 follows and is its **own production release** — every story its own PR and build cycle on `development`, nothing reaching production until the whole ocean has had its staging pass; the version at that release is Eric's call then. 10.12 Bot Posture, 10.13 The Sound Pass and 10.14 How-to-Play are revisited by 11.9 / 11.11 — an accepted cost.

**Build order = the forge's bench order: the Bench Page gate → 11.1 → 11.2 → 11.3 → 11.4 → 11.5 → 11.6 → 11.7 → 11.8 → 11.9 → 11.10 → 11.11.** Standing constraints on every story: **every number is Eric's**, ruled at the story's spec step through AskUserQuestion — the spec author never fills one in and marks any unruled clause `[unruled]`; every forge figure below is a `[dial]` for the bench page and Eric's harness, never a spec; the master perception invariant keeps exactly SIX exceptions and is EXTENDED, never widened, for the arc, the ghosts and the splash; the client draws nothing it wasn't sent; no friendly fire, ever; visual candidates are rendered and shown to Eric before they are committed; new-feature explanations go to How-to-Play only, in Eric's copy (11.11); a design gap found at review is an AskUserQuestion before the PR, never a ledger entry; every story keeps bots functional on what it changes and 11.9 tunes them; a performance claim is measured on staging, never on a Vite dev build or Eric's MacBook. The epic's own rulings live in `epic-11-context-amendments.md`.

**FRs covered:** none new — re-cuts FR24–FR28 (the ring, the map, radar and sight), FR41–FR61 (the pool: RANGE leaves it), the Weapon Systems reach sentences in place · **Also:** NFR1–NFR2 (the client paint budget — measured on staging), NFR20–NFR23 (the six-exception invariant EXTENDED for the arc, the ghosts and the splash), UX-DR9 (the silhouette stays the hitbox at real size)

### The Bench Page *(design GATE before Story 11.1's create-story — the Story 10.4 sitting pattern, epic-10 amendment 7; docs and a throwaway page, no build cycle; may run while Epic 10's tail is built)*

Forge handoff: *"Rendered-math page FIRST (dispersion ellipse + arc paint at 20 km on real seeds, beam-width and ghost-rate dials) for Eric's yes."* A live page built from the REAL shared functions (the esbuild recipe of Story 9.11; the "render the real math live" rule of 2026-10-15): the dispersion ellipse at every range with the two percentages as dials; the arc paint at ~9,000 u on real `generateMap` seeds with beam width and pulse length as dials; the return-strength model under rain with gain and ghost rate as dials. Eric's yes on the page is the spec input of 11.1 (the curve) and 11.3 / 11.4 (the beam, the ghost floor). Every number he sets on the page is recorded in `epic-11-context-amendments.md` and is still re-confirmed at the story's spec step.

### Story 11.1: Real Dispersion *(FLOOR story; lock 3; #33, #39)*

As a captain firing at a contact,
I want my salvo to land in a pattern that grows with range and hits for the same damage anywhere it lands,
So that a long shot is a gamble on the pattern, never a weaker hit.

**Eric's rulings (forge lock 3; #33, #39):** an **ellipse growing linearly with range — ~1 % of range along the shot and ~1/3 of that across** `[dial]`; a **small floor at point blank** so a shell never lands exactly on the click; **flat damage anywhere in the pattern**; **the same function for the secondaries**; **a pure shared function seeded from the match stream**; **the two percentages are `CONFIG` dials**. **Distance decay is RETIRED** (#39: *"real dispersion, secondaries included; distance decay goes"*). Point-blank is a no-miss knife fight, accepted. If clear-day gunnery is too random the dial is this curve, never an index row (lock 2). Bench: *"dispersion cannot wait — arm (b) is meaningless without it."*

**Acceptance Criteria:**

**Given** shells that land exactly on their target today (`shared/src/sim/shell.ts` `stepShell`, `targetX / targetY` set by `fireGunShells` / `turretSalvo` / `makeBallistic`), `CONFIG.gunAttenuation { fullFrac 0.5, minFactor 0.5 }` applied by `attenuation.ts` `rangeAttenuation` in `world.ts`, and the bots' `aimScatterU`
**When** dispersion lands
**Then** `shared/src/sim/dispersion.ts` is one pure function (aim point, range, seed) → landing point: an ellipse whose along-axis grows linearly with range at `CONFIG.dispersion.alongFrac` and whose across-axis is `acrossFrac` of that, with a point-blank floor `[dial — the bench page's numbers, re-confirmed at the spec step]`, seeded from the match stream so the server is authoritative and a seeded test replays it (FR1–FR12 re-cut)
**And** every main-battery turret, every secondary and every shell-type weapon sets its landing point through it; damage inside the pattern is flat — `rangeAttenuation`, `shellAttenuation` and `CONFIG.gunAttenuation` are REMOVED with dated notes (epic-9 amendment 187 superseded)
**And** the bots' `aimScatterU` is folded into or retired by the function `[reading — 11.9 decides the hold rule]`; the harness's gun×tier readouts become hit share by range
**And** `PROTOCOL_VERSION` bumps if the client predicts landing points; the GDD Weapon Systems "distance decay" sentences are stamped at 11.11.

### Story 11.2: The Hectometer Ruler and Real Reach *(lock 4, lock 5; #41, #48, #68, #74, #80)*

As a captain reading my chart,
I want every reach — radar, guns, eyes, torpedoes — to be a real ratio of the board on one ruler in hectometers,
So that the ocean is the same size and everything on it reaches as far as the real thing did.

**Eric's rulings (forge locks 4–5; #41, #48, #68, #74, #80):** **the board STAYS 10,000 u**; **one scale factor (~0.5) maps real distances onto it** — targets `[dial]`: **radar ~9,000 u** (from 1,500), **guns ~8,700 u** (from 1,000–1,250), **hull visible ~4,600 u** (from 500), **class-ID by eye ~3,000 u**; **hulls stay real size** (the one concession); **torpedoes get a range that tiers up** (#41); **the twelfths ladder can go** (#68) and **RANGE is dropped — reach is a weapon fact in hectometers** (#74; lock 2: five rows, the maxed-hull random-row rule rolls five); **RANGE is hectometers** (#48: 250 = 25.0 km) and radar sits on the same ruler; **time compression is explicit** — one factor over real time on every RATE, "knots" a label, the clock 16 min (lock 4); **the ring ladder, `offsetCap` and the reveal beat STAY** (today's tuning sits at the playable limit: worst chase 0.6 R ≈ 2 min × 30 u/s × 85 %); **map gen, height raster and islands UNTOUCHED** (#95: *"islands look right at today's scale"*); **the ring does not change** (#61), **the clock stands** (#31), **spawns stand** (#32). Three states of a contact (#80): smear / sighted silhouette (class-ID tier) / full hull. Bench: *"the zone tests pinning rung ratios against radar / 12 die on purpose when the ladder retires — record it as a ruling, not a failing build."*

**Acceptance Criteria:**

**Given** `SIGHT = 500`, `RUNG = SIGHT × 3 / 12`, `CONFIG.vision { sight, muzzleFlash, farRadar, radar, dropout }`, every weapon `rangeU` written as `RUNG × n`, `stats.ts` `sightRange = radarRange / 3`, the RANGE index (`index.range`, `RANGE_ROWS`, `scaleDeckGunRange`, the +10 card of amendment 12, amendment 13's six-row roll), and the rung-ratio tests
**When** the ruler lands
**Then** every reach is a named hectometer fact in `CONFIG` set by real ratio to the board — radar, main battery, secondaries, sight (hull) and class-ID (a second sight tier), muzzle flash, every shell type, every torpedo kind with a range that tiers up `[dial — every number Eric's at the spec step]`; `RUNG`, the ladder doc comment and the twelfths changelog entries retire with dated notes; the rung-ratio tests (`zone.test.ts`, `dropout.test.ts`, `catalog.test.ts`, `stats.test.ts`, `foghorn.test.ts`, `radarShadow.test.ts`, `radarWire.test.ts`) are deleted or re-expressed as a RULING in `epic-11-context-amendments.md`, never patched to pass (FR24–FR28 re-cut)
**And** the RANGE row leaves the index — five rows ARMOR / POWER / RELOAD / ENGINES / INTEL; its card leaves the deal; the maxed-hull bonus rolls five (amendment 13 superseded in that clause); a hull's main-battery reach is the weapon's fact `[unruled — whether a per-hull offset survives as a weapon fact rather than a row]`
**And** sight has two tiers — a silhouette without class at the class-ID reach, a full hull inside the hull reach — through `perception.observe()` with the six exceptions untouched; the twelfths dropout (`dropout.ts`) is re-expressed in hectometers or replaced by 11.4's strength model `[unruled — decided at this spec step]`
**And** a time-compression factor is NAMED in `CONFIG` and every rate reads through it without changing today's play `[reading — today's rates already embody ~4.2×; naming the factor must not move a number]`; the chart's range rings are hectometers
**And** `CONFIG.map.baseRadius` 5000, `CONFIG.zone`, `TERRAIN_PARAMS`, island generation and the hull polygons are UNTOUCHED; whether 9,000 u radar needs real-height shadows (#60) is Eric's at the spec step `[unruled]`
**And** bots sail unchanged through the fold; the fleet / weapons / zone smokes stay green; `PROTOCOL_VERSION` bumps (the client reads the reach block); the GDD / How-to-Play stamps are 11.11's.

### Story 11.3: The Arc *(lock 1, lock 8 — the beam is a `CONFIG` dial; #4, #5, #30)*

As a captain reading my set,
I want a contact at long range to paint as an arc — sharp in range, wide in bearing — not a dot,
So that knowing WHERE a ship is becomes the skill, even on a clear day.

**Eric's rulings (forge locks 1 and 8; #4, #5, #30; verified against code):** **a contact is an ARC**: sharp in range (pulse length, hundreds of meters), wide in bearing (a ~5–6° beam `[dial]` = ~500 u at 9,000 u), **wider than a salvo pattern at gun reach**; **beam width is a `CONFIG` dial** (Eric: *"keep it tweakable so we can play with it easily"*) — NOT a player knob, and no sector scan (Friday's #15 re-ruled); one fixed wide beam, 15 rpm base, INTEL tunes it. The blip on the wire is ALREADY a fuzzed 9 u cell rect with no id / heading / exact position — **the arc is an extension of `paintCoverage` in `signals.ts`, not a new channel**. **Client paint ∝ range² at a fixed cell (~36× at 9,000 u) — the range-scaled cell is required; MEASURE on staging first; zoom-level lattices (#30) only if the frame demands** (bench: *"two experiments, one number each, measured"*).

**Acceptance Criteria:**

**Given** `signals.ts` `sweptThisTick` / `blipGate` / `paintMask` → `radarRaster.ts` `paintCoverage` (dilation + glint seeded per paint), `GhostPaint { gx, gy, w, h, bits }` on the wire, `CLIENT_CONFIG.blip.heatmap.cellU = radarCellU` 9 and `radarMarch.ts` `rayStep`
**When** the arc lands
**Then** a radar paint is smeared in BEARING about the observer by `CONFIG.vision.beamDeg` `[dial]` and kept sharp in RANGE by a pulse-length term, server-side inside `paintCoverage` / `paintMask`, so the wire still carries only a cell mask and never an exact position; the invariant suite is EXTENDED: a paint's bearing extent never leaks the target's true bearing more tightly than the beam allows; the SIX exceptions stay six (NFR20–NFR23)
**And** the radar cell scales with range on the client (`radarField.ts` / `radarMarch.ts`) so the paint bill stays bounded at 9,000 u; the frame is CAPTURED on staging at full reach (never a Vite dev build, never Eric's MacBook) and recorded; zoom-level lattices (#30) are built ONLY if that capture demands it `[measured, not assumed]`
**And** the phosphor decay and the client-side speckle stay client render math (the server keeps no blip history); a ship's arc repeats in place across sweeps, which 11.4's ghosts will not
**And** bots read the arc center as today's blip `[reading — 11.9 tunes]`; `PROTOCOL_VERSION` bumps only if the mask shape changes; the GDD radar sentences are stamped at 11.11.

### Story 11.4: The Operated Set *(locks 7 and 8; #9, #12, #13, #16, #69; bench: gain is a server-side perception input)*

As a radar operator,
I want gain, sea clutter, rain clutter, pulse length and range scale under my hand, and to pay for turning the gain up with ghosts I have to read through,
So that tuning the set is the skill and nothing I did not earn ever reaches my screen.

**Eric's rulings (forge locks 7–8; #9, #12, #13, #16, #69):** **player knobs, all real marine controls: gain, sea clutter, rain clutter, pulse length, range scale**; **knobs free and instant** (#16 — no dead time, no vulnerability window); **gain = server-made false returns**: above a gain threshold the server adds seeded GHOST returns to that observer's frame, indistinguishable from a one-sweep real return (same arc fuzz, same cell shape); the rate rises with gain and weather; **a ghost never repeats at the same place next sweep, a ship does** — persistence across sweeps is the skill, phosphor memory the tool; **ghosts must sometimes land near real ships** (no "blip with company" tell); **the client draws nothing it wasn't sent** — cosmetic speckle only is client-side; **EVERY knob that shapes what is painted is a server-side input via `inputs.ts`** (Cloud's Friday "gain alone" withdrawn); **the strength model**: a return's strength falls with range and target size, it is painted iff it clears the observer's gain threshold; **bots run one honest radar setting** (#69; knobs open to bots later / RL); range scale = zoom (#30, lock 8). INTEL stays sweep speed (#49); INTEL-as-signal-strength is back pocket (#46), not built.

**Acceptance Criteria:**

**Given** `InputMsg` (seq, throttle, rudder, aim, fireSeq, aimDist, slot, fireT, actSeq, act, hornSeq, held, sec) sanitized in `game/inputs.ts` at 40 msgs / s, `perception.observe()` → `signals.ts` `blipGate` → `frames.ts`, `effectiveStats()` carrying `radarRange` / `sweepRpm`, and 11.3's arc
**When** the set lands
**Then** five knob fields ride `InputMsg` — gain, sea clutter, rain clutter, pulse length, range scale — finite-checked and clamped in `inputs.ts`, stored per observer in `World`, applied in `observe()` and nowhere else; malformed is silently dropped; they take effect on the next sweep with no dead time (FR27–FR28 re-cut)
**And** a return-STRENGTH model in shared sim gives every candidate paint a strength from range and target size `[dial]`; a paint reaches the frame iff strength ≥ the observer's gain threshold — **nothing below the observer's gain ever leaves the server** (a new property-style invariant line); sea clutter raises the floor near the observer, pulse length trades reach for resolving two close ships `[dial — the exact laws are the bench page's, re-confirmed at the spec step]`
**And** GHOSTS: per observer per sweep the server rolls seeded false returns above the gain threshold at a rate rising with gain (and, from 11.6, weather) `[dial]`, each painted with the arc fuzz of a real one-sweep return, never repeating in place, sometimes placed near real ships — a new `SIGNAL_REGISTRY` source through `observe()`, with its own invariant line: **a ghost carries no real position** (NOT a seventh exception)
**And** the knob controls on the HUD are a RENDERED candidate shown to Eric before commit (DESIGN.md read first); range scale IS the camera zoom (11.8); no in-game copy unasked
**And** bots set the five knobs once to one honest setting (`ai/`, no `world.js` import); the harness reports knob settings and ghost counts per hull; `MatchRecord` carries the knob settings at end
**And** `PROTOCOL_VERSION` bumps (five new intents on the wire); the GDD Fog of War / radar sentences are stamped at 11.11.

### Story 11.5: The Splash Return *(lock 9; #7, #84)*

As a captain who just fired,
I want my shells' splashes to paint on radar for one sweep like any return, and my shells themselves to stay things you can only see,
So that the miss is information — for me, and for whoever I was shooting at.

**Eric's rulings (forge lock 9; #7, #84):** **a splash is a one-sweep radar return** — the server plants a short-lived scatterer the size of the water column where a shell lands; any set sweeping it in that window paints it with the same arc fuzz as a ship, no owner, no color; **it never repeats** (reads like a ghost unless you fired); it goes through `observe` like a ship — **a new frame event with its own perception-invariant line, NOT a seventh exception**; **shells in flight stay sight-only** (#84 "shells stay visible in flight" is to SIGHT; fire-control sets tracked shells, ours doesn't); **the miss is information for both sides**. Error ranking at gun reach: arc > lead over ~20 s of flight > pattern — splashes are what sharpen the arc (lock 1).

**Acceptance Criteria:**

**Given** 11.1's landing points, 11.3's arc fuzz, 11.4's strength model and the `SIGNAL_REGISTRY`
**When** the splash return lands
**Then** every shell landing (main battery, secondaries, shell types) plants a scatterer at its landing point with a lifetime `[dial — the water column's hang time]` and a size `[dial]` in `World`; a scatterer is a `SIGNAL_REGISTRY` source painted by any sweep that crosses it in its window, with the arc fuzz and the strength model, no owner and no color on the wire; the invariant suite gains its line (a splash paint reveals landing position only to the arc's precision and never the firer) (NFR20–NFR23)
**And** shells in flight remain SIGHT-ONLY projectiles (materializing at the sight boundary as today) and never paint on radar
**And** the client draws a splash return exactly as it draws any one-sweep return (no special glyph on the radar layer; the chart's splash PEGS are 11.8's and are the firer's own knowledge)
**And** bots may read a splash as a return `[reading — 11.9]`; `PROTOCOL_VERSION` bumps (a new event kind); the GDD stamps are 11.11's.

### Story 11.6: Rain First *(lock 10 — the first weather build; #8, #13, #17, #37, #100)*

As a captain in a rain band,
I want the rain to cut my sight as the fog does today AND to weaken real returns and raise the ghosts on my set, with a rain-clutter knob that trades one for the other,
So that weather is the fog of war on every sensor, not just my eyes.

**Eric's rulings (forge lock 10; #8, #13, #17, #37, #100):** **weather = the return-STRENGTH model's second axis** — strength falls with rain along the path; the ghost rate rises with gain and local clutter; **two axes, light × precipitation; FIRST BUILD = RAIN (day) ONLY**: **the fog field IS the rain** (#37 — the existing fractal density field = rain bands) — sight cut in bands as today + weakened real returns + raised ghost rate inside the bands; **the rain-clutter knob suppresses the band at the cost of weak returns**; **weather is fixed per match** (#17), **the server rolls once at room creation with the map, on the welcome next to `fogSeed`, nothing on the schema; unknown at queue** (#100 provisional → ruled; Murat's #10 answered); clear, night/clear and night/rain are TEST ARMS (11.10). Friday's "three match types" is superseded by the two-axis reading.

**Acceptance Criteria:**

**Given** `shared/src/sim/fog.ts` (sight-only today: `fogDensityAt`, `fogTollAlong`, `fogCutForTarget`), `fogSeed` on `WelcomeMsg`, `fogCut` on the schema, and 11.4's strength model and ghost generator
**When** rain lands
**Then** the strength model gains a rain term integrating `fogDensityAt` along the observer → target path (the same field that cuts sight), so a real return inside or behind a band is weakened and may fall below the observer's gain `[dial]`; the ghost rate rises with the local density at the observer `[dial]`; the rain-clutter knob (11.4) suppresses the band's ghosts at the cost of further weakening real returns in it `[dial — the trade is the bench page's]`
**And** a `weather` roll rides the welcome beside `fogSeed` (server, at room creation; `rollZoneRings`-style seeded) and nothing per-match weather rides the schema; the queue and the home never show it
**And** sight through rain is exactly today's fog toll (epic-9 amendments 162–176 stand); the field's look may be re-cut as RAIN — a rendered candidate shown to Eric first `[unruled]`
**And** bots sail unchanged through it (one honest setting; 11.9 tunes); `PROTOCOL_VERSION` bumps (the welcome grows); the GDD Fog Banks sentences are stamped at 11.11.

### Story 11.7: Beacon Midpoint Placement *(lock 6; #94 re-read; supersedes epic-10 amendment 6(g)'s fleet-spawn placement)*

**2026-11-15 — epic-11 amendment 15 (Eric, before the spec step): BUILT AS RANDOM PLACEMENT, NOT MIDPOINTS.** Each beacon is a random open-water point inside the live ring (edge margin, land, a 500 u captain keep-out — shrunk from 1,000 at review), at least half the placement radius from the other beacons (2,250 / 1,500 / 750 u); counts 7 / 5 / 3. The pairing, midpoint and 30 s nudge below are superseded unbuilt; the fleet-anchor rule is deleted (beacons were its only consumer). Spec: `spec-11-7-beacon-random-placement.md`.

As a captain at the cycle's 0:00,
I want the beacon nearest me to be charted between me and my neighbor, nudged toward where the ring will be,
So that two of us are drawn to the same water and nobody sails from the rim to the middle for it.

**Eric's rulings (forge lock 6; #94 and its forge crack):** Eric's beacon intent is to DRAW players in — ideally two fighting over each beacon per phase, never a long traverse; today's `placeBeacons` → `pickFleetAnchor` max-min from hulls **pushes beacons AWAY from players — the opposite of the intent**. Ruled: **a beacon is charted at the MIDPOINT between two neighboring hulls** (cycle 0 = adjacent spawn pairs → 8 beacons, two players equidistant each; later cycles pair surviving hulls, nearest unpaired neighbor), **then nudged toward the ring center until inside the hypothetical next ring** (same center as the live ring, the next ring's radius) **by at most ONE dial expressed as TIME: 30 s of baseline sailing (~900 u today)** `[dial]`; keeps min beacon spacing and the captain keep-out disc as today; **counts 8/4/2 unchanged**; the "10k band" reading and the fleet-anchor rule are RETIRED for beacons. Accepted weak points: equidistant beacons favor the faster hull (the neighbor-ambush meta is "the game"); a beacon can still end up in the storm after the real ring shifts — the nudge is not a safety promise.

**Acceptance Criteria:**

**Given** `world.ts` `placeBeacons` → `spawn.ts` `pickFleetAnchor` (uniform disc minus `edgeMarginU` 500, max-min from afloat hulls, captain discs denied), `CONFIG.beacons { counts [8, 4, 2], rangeU 500 }`, `CONFIG.zone.ringRadii` and the hypothetical-next-ring reading
**When** the placement lands
**Then** at a cycle's 0:00 the server pairs afloat hulls (cycle 0: adjacent spawn pairs; later: nearest unpaired neighbor, a leftover hull pairing with its nearest `[reading]`), charts each beacon at the pair's midpoint, and nudges it along the line to the live ring's center until it lies inside the hypothetical next ring (next radius about the live center) — moving it at most `CONFIG.beacons.nudgeSeconds × baseline speed` `[dial: 30 s]`; min spacing, `edgeMarginU`, land avoidance and the 1000 u captain disc hold as today; when the ring is too small for the count the count falls as today (FR13, FR19)
**And** `pickFleetAnchor` stays for spawns and leaves `placeBeacons` with a dated note; epic-10 amendment 6(g)'s "placed by the fleet-spawn rule" and brainstorm-11-03 #24 / #50 are superseded with dated notes
**And** the harness reports distance-to-nearest-hull per beacon at placement and hulls-in-range per beacon per tick (before / after); bots farm as today
**And** server-only; `PROTOCOL_VERSION` unchanged (the schema shape is the same); the GDD Economy sentence is stamped at 11.11.

### Story 11.8: The Free Camera *(lock 11; #23–#26, #30)*

As a captain at a 9,000 u set,
I want to pan and zoom anywhere on the chart, see the whole board at once, always find my own hull and my held contacts, and read my own salvo history as pegs,
So that the map is the only instrument I need.

**Eric's rulings (forge lock 11; #23–#26, #30):** **free camera** — pan anywhere, zoom anywhere, one key snaps home; **no scope, no first-person, no vision subsystem; the map is the only instrument** (#23); **markers hold screen size when zoomed out** — own hull and held contacts always findable (#24); **lead lives in your head** — no fire-control solution (#25; MARPA killed); **splash pegs** — every salvo leaves a fading mark on the chart (#26; forge build order step 6); **zoom IS the range scale** (#30; the radar overlay stops at the set's range); **min zoom = the whole board at once** — the chart shows everything the client already knows (islands, ring, beacons, own paint); **phone is NOT a target platform**. Ideas NOT ruled and NOT built here: fire-where-you-look (#29), follow a contact (#27), the range ring on the chart (#28), hull-down marks (#22).

**Acceptance Criteria:**

**Given** `client/src/render/camera.ts` (`userZoomLimits`, `intelFitSpanU`, `ringFitSpanU`, the intel zoom waypoint of amendment 208), `CLIENT_CONFIG.zoom { closeSpanU 880, defaultSpanU 1320 }` and the per-module zoom compensation (`strokeWorldWidth` in `zone.ts` / `map.ts` / `beacons.ts` / `stage.ts` / `spectate.ts`)
**When** the camera lands
**Then** the camera pans and zooms freely with the whole board as the minimum zoom and today's close span as the maximum `[dial]`; one key snaps home to own ship; the reveal / intel waypoints of Stories 9.8 / 200 survive as waypoints, not limits `[reading]`; range scale (11.4) and zoom are one control
**And** one screen-size rule holds for own hull, held contacts, beacons, mines and markers at every zoom (a rendered candidate shown to Eric first; DESIGN.md read first and its rows stamped)
**And** every salvo the captain fires leaves a fading peg at its landing point on the chart (own knowledge, from the own-ship fire events; never another captain's) `[look: rendered candidate; fade time a dial]`
**And** camera tests use MOVING ships (amendment 208); client-only unless a wire field is needed; the perception invariant is untouched; every register ≥ 9 px; no in-game copy unasked.

### Story 11.9: Bot Posture on the Big Ocean *(#62–#64, #69; the closing bot story — every earlier story keeps bots functional, this one tunes them; revisits 10.12)*

As a captain in a match with bots,
I want a bot to read its set like a player — trusting a return that repeats, holding fire until the pattern gives it a real chance, never sniping across the board,
So that bots are worth fighting at 9,000 u.

**Eric's rulings (forge; #62–#64, #69):** **bots run one honest radar setting** (#69; knobs open to bots later / RL); **bots need the persistence read** (a return that repeats across sweeps is a ship; a ghost is not) and **a hit-probability hold fraction** — the hold-band reading of `CONFIG.bots.gunBand` becomes a hit-probability fraction from the dispersion function (#63: *"bots don't snipe"*); bots see ghosts too (accepted). Standing: bots are ordinary ships through the input pipeline, a bound `observe` thunk is their whole world, `ai/` never imports `world.js`, the 9.13 posture measures (land contact, storm share, ram deaths, placement by hull) are the yardstick. #64 (turn toward the flash bearing) is an idea, not a ruling.

**Acceptance Criteria:**

**Given** Stories 11.1–11.8 landed with bots minimally functional on each, `ai/doctrine.ts` `gunBand` / `holdFireAboveU`, `ai/battery.ts`, `ai/tacticKit.ts` `scatterOffset` / `aimPoint` / `shotReaches`, and 10.12's posture
**When** the posture pass lands
**Then** a bot holds its main battery until the dispersion function gives at least a hit-probability fraction `[dial — Eric's at the spec step]` against the arc it reads, never firing at full reach on a single return; it treats a return that repeats in place across sweeps as a ship and a one-sweep return as noise or a splash; it keeps one honest knob setting through the match
**And** the 9.13 harness measures are reported before and after on the new reach, plus hit share by range and shots at ghosts; every number is Eric's at the spec step `[unruled]`; the fleet / weapons / zone smokes are re-scripted for the new reaches
**And** server-only; `PROTOCOL_VERSION` unchanged; the GDD "Enemy Design and AI" stamps are 11.11's.

### Story 11.10: The Weather Arms *(lock 10's test arms; #17–#19, #85–#86; the night dial)*

As a captain queuing for a match,
I want the match to sometimes be clear, sometimes night, sometimes night and rain — and never to know which until I am on the water,
So that weather decides what sees, and the clear day is the hard match.

**Eric's rulings (forge lock 10; #17–#19, #85–#86; bench):** after rain-day works, the TEST ARMS: **clear**, **night / clear**, **night / rain**; **night optics ≈ today's 500 u sight** (moonlit battleship spotting 2–5 km real × the board factor); clear optics = 11.2's hull / class-ID reaches; **night light sources both work** (#19) — star shells stay, your muzzle flash gives you away; emergent (#85–#86): night shells arrive unseen, flashes are the warning, flash bearing with no range; **the night target's dial is the SIZE of the flash at ~20 km** (Samus: dread-with-agency if the flash reads with a bearing, boredom if it's a pixel) — parked until this story. Clear day may be a turkey shoot (a 20 km gun on a 22 km pond at 0:00) — **the dial is the ghost floor at zero gain**, untested. Which arms SHIP, and the roll's weights, are Eric's on staging `[unruled]`.

**Acceptance Criteria:**

**Given** 11.6's `weather` roll (rain / day only) and the strength model, 11.2's sight tiers, the star shells and the muzzle-flash tell
**When** the arms land
**Then** the weather roll carries two axes — light (day / night) × precipitation (clear / rain) — with each arm playable on staging through a dev room option under `HC_DEV_OPTIONS=1` (amendment 214 shape) and production rolling by weights Eric sets `[unruled]`; night sets the sight reaches to the night optics `[dial]` and the star shells / muzzle-flash tells keep working; clear runs the rain term at zero
**And** the ghost floor at zero gain `[dial]` is what keeps a clear day from being a turkey shoot — judged on staging against the clear arm; the flash's rendered size at long reach is a rendered candidate shown to Eric (the night dial)
**And** bots sail every arm with one honest setting; the harness reports attrition and placement per arm (quick runs ≤ 99 matches, never unprompted); `PROTOCOL_VERSION` bumps only if the welcome shape changes; the GDD stamps are 11.11's.

### Story 11.11: How-to-Play and Record *(closes the epic; revisits 10.13 / 10.14 for the new reach; **2026-11-12 — epic-10 retro, epic-11 amendment 2: OWNS Story 10.14 WHOLE** — 10.14 was deferred and folded in, so its acceptance criteria, kept under its own heading, are part of this story and are written once for the big ocean)*

As a new captain reading How-to-Play,
I want the set, its knobs, the arc, the ghosts, the splashes, the pattern and the weather described in Eric's words,
So that nothing I can tune, read or shoot at is a mystery.

**Acceptance Criteria:**

**Given** Stories 11.1–11.10 landed
**When** the record closes
**Then** How-to-Play carries, in Eric's copy, the big ocean: the pillar sentence, the five knobs and what each costs, the arc and the persistence read, ghosts, the splash return, dispersion and the pattern, hectometers and the real reaches, rain and the arms, the free camera and the pegs; and the RETIREMENTS — the twelfths ladder, distance decay, the RANGE row; 10.14's text written for today's reach is re-cut where the numbers moved and 10.13's cues are re-auditioned where a reach changed what the player hears `[Eric's at the spec step]`
**And** the GDD's Development Epics table and every mechanics sentence Epic 11 changed carry dated supersession stamps, never rewrites (the amendment-89(k) pattern: Weapon Systems reach / decay sentences, Arena and Level Design radar / sight / fog sentences, the twelfths ladder stamps of Epic 9, the Economy's beacon placement, Enemy Design, the Fog of War pillar); `game-architecture.md` gains dated notices (the five knob inputs, the strength model and ghosts as a signal source, the splash event, the weather seat on the welcome, the camera as the range scale); DESIGN.md / EXPERIENCE.md rows the camera and knob candidates changed are stamped
**And** `epic-11-context-amendments.md` holds every ruling incl. the bench page's numbers and the retired-tests ruling; the epic-11 retrospective is scheduled; both trackers stamped with one line each; no in-game copy is added unasked.

## Epic 12: The Supply Run *(renamed 2026-11-20 from The Ledger — `sprint-change-proposal-2026-11-20.md`; was Epic 11 until 2026-11-08 — `sprint-change-proposal-2026-11-08.md`, text whole; inserted 2026-10-25 — `sprint-change-proposal-2026-10-25.md`; GDD E12)*

**2026-11-20 — CLOSED; 12.1 / 12.2 FOLDED INTO EPIC 15** (`sprint-change-proposal-2026-11-20.md`; Eric: *"no point building a system that will be replaced as soon as I need actual match history"*): the epic shipped 12.3 The In-Game UI Pass and 12.4 Airdrops and Radio Beacons; the match store is built whole by 15.1 / 15.6 / 15.7 and the readout is Story 14.12. The text below is history.

The match-data store Eric asked for *"strictly for collecting match data right now so I can see trends, balance, and tune bots from games that include human players."* The server already builds a complete server-only `MatchRecord` at every finished match and hands it to a `NullWriter`; this epic mounts the first persistent store behind it and a script that reads it back in the harness's report shapes. Every row is anonymous — no account column exists yet (Epic 15 adds it), and the callsign is dropped at the writer (Eric 2026-10-25). Standing constraints: **the ledger never takes the game down** (absence-gated on `DATABASE_URL`; nothing in a tick ever awaits it; a failed write is a log line and a metric); `game/world.ts` and `game/match.ts` keep zero persistence imports; `render.yaml` `databases:` entries land in the same PR as the code that reads them, never ahead (AR24); every log line obeys the PII rule (NFR24); a dependency lands in the story that mounts it (project-context, 2026-10-24).
**FRs covered:** none new — delivers the "every deck in every match server-side for Eric's own metrics" half of the GDD's Account progression section (now "every loadout"), anonymously · **Also:** AR22–AR25 (store half only), NFR25–NFR27

### Story 12.1: ~~The Match Ledger (floor story)~~ — FOLDED INTO EPIC 15 2026-11-20

*(Store, writer and tables are built by 15.1 / 15.6 / 15.7; clause map in `sprint-change-proposal-2026-11-20.md` §2. Original text kept below for history.)*

As the operator (Eric),
I want every finished match written to a database the game never depends on,
So that I can see trends, balance and bot behaviour from real matches with people in them.

**This is a FLOOR story on the Story 0.1 / 8.0 precedent — no player-visible change.** Data layer RULED 2026-10-25: Render managed Postgres + `@colyseus/database` (Drizzle + `postgres`, present in `server/package.json` since 8.0 and mounted HERE for the first time).

**Acceptance Criteria:**

**Given** `MatchRecord` / `buildMatchRecord` (`server/src/game/matchRecord.ts`) and the `AccountWriter` port with its `NullWriter` (`server/src/game/accountWriter.ts`)
**When** the ledger lands
**Then** `server/src/ledger/` is an in-process module mounted once in `app.config.ts`; `createAccountWriter()` returns the real writer when `DATABASE_URL` is set and the `NullWriter` otherwise — the game is byte-identical without the URL; with it set but the database unreachable or a migration failing, the process STILL STARTS with the writer OFF and logs `ledger.disabled { reason }` once (AR23 posture, NFR25)
**And** storage is Render managed Postgres per environment (`hullcracker-db`, `hullcracker-dev-db`; region `oregon`; smallest paid tier) under `databases:` in `render.yaml` with `DATABASE_URL` via `fromDatabase.property: connectionString`, landing in THIS PR; no persistent disk on either web service; Render managed backups only (AR24, NFR26)
**And** tables `matches`, `match_participants`, `match_hands` mirror `MatchRecord` (match id, mode, PV, game version, ended-at, activation, duration, end cause, outcome, winner; per participant an opaque participant id, role, hull, gun, placement, kills, PvE kills, damage dealt, final cards, banked levels; per hand dealt-at, offered, taken, taken-at, redrawn) with **no callsign and no account column** (`userId` stays `null` in the record; the column is Epic 15's); migrations are checked-in SQL under `server/drizzle/` generated by `drizzle-kit` and run at boot — never `"auto"`; the Colyseus auth / plugin tables are NOT wired; `drizzle-orm`'s pin is exact (AR25)
**And** the writer is an in-process FIFO, retry once, `flush()` on SIGTERM (a Render redeploy must not lose the matches in flight); nothing on the tick ever awaits it; bots and humans are written alike (role tells them apart)
**And** local dev and the server test suite run the REAL schema on PGlite (`HC_DEV_DB=pglite`) so `npm run check` exercises the real SQL with no Postgres installed; plain `npm run dev` is ledger-OFF (AR55, NFR26)
**And** `/metrics` gains `ledger.writeOk / writeFailed / queueDepth`; the log gains `ledger.write.ok { matchId, rows }` / `ledger.write.failed` under the PII rule; the privacy policy (`policyCopy.ts`) gains ONE sentence that match results (hull, gun, placement, cards) are stored server-side with no name attached; the staging host gets its own database so the writer is QA'd there; `PROTOCOL_VERSION` does NOT bump.

### Story 12.2: ~~Reading the Ledger~~ — MOVED TO STORY 15.12 2026-11-20

*(Text carried whole to Story 15.12 Reading the Match Data. Original kept below for history.)*

As the operator (Eric),
I want the balance readouts I already know from the batch-sim harness, over the real matches in the ledger,
So that I tune from what people actually did.

**Acceptance Criteria:**

**Given** the ledger (12.1) and the harness's report modules (`server/scripts/harness/` — class share, gun × tier, placement, pool readouts, bot readouts)
**When** the readout lands
**Then** `server/scripts/ledgerReport.mjs` reads the store (`DATABASE_URL` or `HC_DEV_DB=pglite`) and renders the harness's existing shapes over live matches — win and placement share by hull and by gun, hands offered vs taken by line, consumable use, humans vs bots, match duration and end cause — filterable by game version, date range and mode; text output in the harness's register, no web UI, no admin console (that is 13.7)
**And** the report functions are pure over plain rows (unit-tested on fixtures); the script is documented beside the balance-sim how-to; nothing runs unprompted
**And** no code under `game/` changes; no PV change.

### Story 12.3: The In-Game UI Pass *(side story — inserted 2026-11-18, `sprint-change-proposal-2026-11-18.md`, epic-12 amendment 1; built FIRST, before 12.1; DESIGN SITTING FIRST)*

As a captain,
I want the radar, the ships, the camera and the HUD to look and feel right,
So that the battle reads cleanly.

Eric, 2026-11-18, verbatim: *"Minor tweaks to the radar, ship visuals, and zoom/panning. Redesign of in-game HUD (again, as I am unhappy with it even though its getting close). Also a change to airdrops and radio beacons."*

**Before this story is created, a sitting with Eric lists each tweak** — what changes on the radar, the ship visuals, zoom / panning and the HUD. The airdrop / radio beacon half of his list is Story 12.4. Every item below is `[unruled]` until he names it. Visual candidates are rendered to an artifact for his yes before any is committed; the HUD redesign is rendered as options from the real HUD code, he picks.

**Acceptance Criteria:**

**Given** Eric's sitting list
**When** the story lands
**Then** each radar tweak he lists is built as he rules it `[unruled]`
**And** each ship-visual tweak he lists is built as he rules it `[unruled]`
**And** each zoom / panning tweak he lists is built as he rules it `[unruled]`
**And** the in-game HUD is redesigned to the candidate he picks `[unruled]`, and DESIGN.md is updated to it in the same PR
**And** no in-game copy is added unasked; readable values stay ≥ 13 px at 1080p.

### Story 12.4: Airdrops and Radio Beacons *(inserted 2026-11-18, `sprint-change-proposal-2026-11-18.md`, epic-12 amendment 1; split from 12.3 by Eric — "more than just visual"; built after 12.3, before 12.1; DESIGN SITTING FIRST)*

As a captain,
I want the airdrops and the radio beacons to work the way Eric means them to,
So that they play the way he intends.

Eric, 2026-11-18, verbatim: *"Also a change to airdrops and radio beacons."* / *"12.4 for the airdrop/radio beacon changes, as those are more than just visual."*

**Before this story is created, a sitting with Eric names the change** — to the airdrops (Story 10.9, epic-10 amendment 18) and to the radio beacons (Story 10.8, epic-10 amendment 14; 11.7 placement, epic-11 amendment 15). Every item below is `[unruled]` until he names it; every number is his. Any visual part is rendered for his yes before it is committed.

**Acceptance Criteria:**

**Given** Eric's sitting ruling
**When** the story lands
**Then** the airdrop change is built as he rules it `[unruled]`
**And** the radio beacon change is built as he rules it `[unruled]`
**And** the sim change lives in `shared` and `CONFIG`; a wire or client-read CONFIG change bumps PROTOCOL_VERSION; any new spatial event goes through perception with its invariant line (no seventh exception)
**And** bots stay functional on what the change touches
**And** the GDD is stamped with only what he ruled; How-to-Play copy is Eric's
**And** no in-game copy is added unasked.

## Epic 13: The Website *(renamed 2026-12-01 from The Front Door — `sprint-change-proposal-2026-11-30.md`; was Epic 12 until 2026-11-08 — `sprint-change-proposal-2026-11-08.md`, text whole; inserted 2026-10-25 — `sprint-change-proposal-2026-10-25.md`; GDD E13)*

Eric has **H5 Games Ads approval**; the **AdSense site review says Google cannot crawl the site and finds no content**, so the publisher site is not approved. Today every page — home, How-to-Play, Privacy — is an empty document filled by JavaScript; the home has no description; no page has Open Graph tags, a canonical or structured data; there is no `robots.txt` or `sitemap.xml`. The interstitial, the certified CMP and GA4 are already built behind the `PortalAdapter` (Epic 7). This epic made every page crawlable (13.1) and now builds the website around the game and splits the servers into three services: the design pass, the services, the site shell, the play flow, settings, the content pages, and approval. *(Re-cut 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; epic-13 amendment 9. Earlier: re-cut 2026-11-24 — `sprint-change-proposal-2026-11-24.md`: the Stitch landing redesign cancelled; ship select and settings added.)* Standing constraints: design choices are made from rendered options in 13.2, never asked abstractly; the website's tokens and components are `design-artifacts/D-Design-System/` (`tokens.md`), which also covers the windows designed in the WDS pass (settings, ship picker, Play dialog), and DESIGN.md stays the source for the in-match game UI *(amended 2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11; was "DESIGN.md stays the token source")*; each of 13.4–13.7 is built from its design delivery (`design-artifacts/E-Development/deliveries/DD-00N`) and test scenario, its create-story confirms that delivery's "Agent defaults pending Eric" rows with Eric first, and nothing is built from a design Eric has not picked *(added 2026-12-07)*; site pages never load the game; one version of every page; desktop sizes only; no `position:absolute` layout; Render only, and `render.yaml` stays the live deploy config *(2026-12-17 — `sprint-change-proposal-2026-12-17.md`: the game servers move to Vultr in Epic 14; everything else stays on Render)*; game servers never autoscale (one instance each) and never touch the database; services are Docker images built by Render from the repo's Dockerfiles (the Portal is a Static Site); this epic builds the three services as ONE new dev stack beside today's production — `render.yaml`'s dev side, replacing the staging service — and does not change the production service; Eric migrates when he chooses *(amended 2026-12-02 — `sprint-change-proposal-2026-12-02.md`; epic-13 amendment 10)*; no visible copy without Eric's words; `PROTOCOL_VERSION` unchanged unless a story finds otherwise.

**SERVICE BOUNDARIES (Eric, 2026-12-08; epic-13 amendment 12) — total separation of concerns.** Three services, three separate programs, each its own package, start file and image: (1) the **Web Portal** — a static site, the pages and the game client, no server code; (2) the **Meta API / Matchmaking** — a web app + Redis: the door, the queue, private lobbies, forming a match, choosing the game server, live counts, match results, and (Epic 15) accounts and the database; (3) the **Game servers** — one or more; a game server ONLY hosts games: no queue, no lobby, no public join door, no pages, no database. They are linked through Redis. No service contains another's job; there is no all-in-one / single-process mode and no role switch in a shared codebase. Eric: *"this is JUST THE GAME SERVER. THATS IT. IT HAS NO OTHER CONCERNS."*
**FRs covered:** FR39–FR40 (hardens NFR7–NFR9, NFR18–NFR19) · **Also:** AR11 (AdSense), UX-DR29, UX-DR39

### ~~Story 13.1: The Landing Page, Redesigned~~ — CANCELLED 2026-11-24 *(design pass — Google Stitch; team effort)*

*Eric: the home looks great; it only needs to be crawlable (`sprint-change-proposal-2026-11-24.md`, epic-13 amendment 1). Text kept below as history.*

As a first-time visitor (and as Google's crawler),
I want the front page to tell me what this game is and how to play it before I ever click,
So that I know whether to sail — and the site reads as a real site.

**Eric (2026-10-25):** *"we need to SERIOUSLY rethink the landing page and user experience so that we can get the site itself approved."* **Ruled:** design pass first, in **Google Stitch**; *"You will be responsible for creating prompts, though. Team effort."*

**Acceptance Criteria:**

**Given** DESIGN.md / EXPERIENCE.md and today's home (`client/src/ui/home.ts`)
**When** the design pass runs
**Then** the agent writes the Stitch prompts from DESIGN.md's tokens and registers and a content brief — what the page SAYS before the canvas: the pitch, how to play in a few lines, the modes, the How-to-Play and Privacy links, the community links — with the page's copy Eric's `[unruled]`; Eric drives Stitch and picks
**And** the chosen output is reconciled with DESIGN.md (tokens, type ramp, registers, the 1366×768 floor) and recorded there as a dated v5 update with the mock; EXPERIENCE.md's Journey A gains the first-visit read; Eric ratifies before 13.2 builds
**And** no code changes.

### Story 13.1: Crawlable Pages *(was 13.2 until 2026-11-24 — `sprint-change-proposal-2026-11-24.md`)*

As Google's crawler (and a reader with scripting off),
I want every page to carry its words in the HTML it serves, with a real document structure,
So that the site has content to index and nothing to guess.

**Eric (2026-11-24):** *"The home page looks great, it just isn't crawlable because it doesn't have a crawlable semantic structure."* **Ruled:** the home's look is unchanged; How to Play and Privacy carry the long text (epic-13 amendment 1).

**Acceptance Criteria:**

**Given** the three Vite entries (`/`, `/how-to-play`, `/privacy`) whose bodies are filled by JS from `home.ts`, `how-to-play/copy.ts`, `privacy/policyCopy.ts`
**When** crawlable pages land
**Then** every page's content is in the document AT BUILD TIME with a semantic structure (one `<h1>`, headings in order, `<main>` / `<nav>` landmarks, the HOW TO PLAY / PRIVACY / community links as real `<a href>`s) — the home's existing words, the How-to-Play copy and the privacy policy prerendered from their existing copy modules (the modules stay the single source; the runtime hydrates, never re-renders different text); a scripting-disabled reader gets the full text
**And** the home looks and behaves exactly as today: the canvas, every DOM layer, the queue / class / settings layers and every key binding unchanged; no new visible text
**And** the home carries a `<meta name="description">` (Eric's words, `[unruled]` at create-story); every page carries Open Graph + Twitter-card tags, a canonical URL and a page-specific `<title>`; production serves `/robots.txt` (allow all; sitemap pointer) and `/sitemap.xml` (the three pages) — both 404 on 2026-11-24; `ads.txt` stays as built; the staging host keeps `X-Robots-Tag: noindex` and the gate exactly as today
**And** NFR2's load budget untouched; the client build order and `express.static` serving unchanged
**And** structural tests only (the three documents contain their copy modules' headings; the meta set per page; robots / sitemap routes) — never a copy pin; `PROTOCOL_VERSION` unchanged.

### ~~Story 13.2: Ship Select, Redesigned~~ — CANCELLED 2026-12-01 (folded) *(added 2026-11-24 — `sprint-change-proposal-2026-11-24.md`)*

*Folded into 13.2 The Site, Designed and 13.5 The Play Flow (`sprint-change-proposal-2026-11-30.md`, epic-13 amendment 9). Text kept below as history.*

As a captain picking a hull before a match,
I want the ship select screen laid out clearly,
So that I can read the four hulls and my pick at a glance.

**Eric (2026-11-24):** *"Redesign of ship select."* **Ruled:** agent-rendered candidates, Eric picks (epic-13 amendment 1).

**Acceptance Criteria:**

**Given** today's ship select layer (`client/src/ui/classSelect.ts`: four hull cards, the SPECIAL pick, the horn row, CONFIRM SELECTION) and DESIGN.md
**When** the design sitting runs
**Then** the agent renders 2–3 candidate layouts on one artifact page using DESIGN.md's real tokens and type ramp and the real hull art and index data; Eric picks or adjusts; the pick is built
**And** what the screen offers (hulls, SPECIAL, horn, confirm / ESC, keyboard 1–4 / arrows / Enter) stays unless Eric rules a change at the sitting; no new visible text without his words
**And** the pick is recorded in DESIGN.md as a dated update; the 1366×768 floor holds; no tiny text; fixed-size elements stay fixed-size
**And** client-only; `PROTOCOL_VERSION` unchanged; structural tests only.

### ~~Story 13.3: Settings, Redesigned~~ — CANCELLED 2026-12-01 (folded) *(added 2026-11-24 — `sprint-change-proposal-2026-11-24.md`)*

*Folded into 13.2 The Site, Designed and 13.6 Settings (`sprint-change-proposal-2026-11-30.md`, epic-13 amendment 9). Text kept below as history.*

As a captain changing a setting,
I want the settings page organized so I can find a row and read its value,
So that it is not a garbled mess.

**Eric (2026-11-24):** *"Redesign of settings page so its not a garbled mess."* **Ruled:** agent-rendered candidates, Eric picks (epic-13 amendment 1).

**Acceptance Criteria:**

**Given** today's settings layer (`client/src/ui/settings.ts`) and DESIGN.md
**When** the design sitting runs
**Then** the agent renders 2–3 candidate layouts on one artifact page using DESIGN.md's real tokens and the real list of settings rows; Eric picks or adjusts; the pick is built
**And** every setting keeps its stored key and behavior; none is added, removed or renamed unless Eric rules it at the sitting
**And** the pick is recorded in DESIGN.md as a dated update; the 1366×768 floor holds; no tiny text
**And** client-only; `PROTOCOL_VERSION` unchanged; structural tests only.

### ~~Story 13.4: Publisher Approval~~ — RENUMBERED 13.8 2026-12-01 *(was 13.3 until 2026-11-24 — `sprint-change-proposal-2026-11-24.md`)*

*Now Story 13.8, below (`sprint-change-proposal-2026-11-30.md`). Text kept below as history.*

As the operator (Eric),
I want the site resubmitted and the first live interstitial seen on production,
So that the H5 approval turns into revenue.

**Acceptance Criteria:**

**Given** 13.1 on production
**When** the approval loop runs
**Then** Eric resubmits the site in AdSense; whatever the review names is fixed in this story — including an About / Contact page only if the review names one (Eric 2026-11-24: not up front) — each fix its own cycle, trackers stamped once
**And** once approved, the production smoke the ledger has owed since Epic 7 is run and recorded — Google's CMP renders, the `return-to-port` interstitial fires, GA4 consent flows (`deferred-work.md` "production smoke once Google's CMP renders", both entries closed); `VITE_ADSENSE_SLOT_RESULTS` stays Eric's call
**And** done = the publisher site is approved and the first live interstitial is seen on production; no game code changes.

### Story 13.2: The Site, Designed *(added 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; design pass, no code)*

*(DONE 2026-12-07, PR #402, as a WDS pass — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11. The picks are recorded in `design-artifacts/` (specs, design system, design log, deliveries DD-001–DD-005), not in DESIGN.md / EXPERIENCE.md. Where they differ from the text below: Front is one screen with no Latest News, over a real game capture (not a water-and-islands still); the leaderboard scaffold was not designed (leaderboards deferred); the patch-note format is the post's date and version; the ad-distance rule is checked at 13.8. Text kept as history.)*

As Eric,
I want to see the whole site — every page, the game's way in and way out, the navigation, the footer and the background — as rendered options before anything is built,
So that it is designed once, as one thing, by my pick.

**Eric (2026-11-30 / 12-01):** *"A nice, clean, CIC-themed website, queue integrated, serves the game when a match has been filled … So we need a thorough design pass."* — *"This is all less about the home page and more about the whole site itself, including the homepage (and game, of course)."* — *"Isn't the point of a design pass to see options?"* (epic-13 amendment 9)

**Acceptance Criteria:**

**Given** the research page (https://claude.ai/artifact/SV31HRN3GNNGZsL89DtDqz), DESIGN.md / EXPERIENCE.md, today's home, ship select, settings, queue and lobby modals, the game's entry (boarding, countdown) and exit (results, return to port), and colonist.io / openfront.io / lichess.org as references
**When** the design pass runs
**Then** the agent renders options for the site as a whole — the site map and page frame (header, footer, a still of water and islands, no ships, radar or animation) first, then every page and state on the picked frame: Home (welcome, Latest News), the play / queue / private-lobby flow as a live thing with real numbers, the moment the game loads, results and return, How to Play, News and Updates (list and post), About, Contact, Terms, Privacy, Settings, the Leaderboard scaffold, and the sign-in surface the dev realm needs — 2–3 options each where the choice is open; Eric picks or adjusts
**And** settled here by picking, not asked up front: menu shape, whether and where display ads sit (Google: content pages only, ≥150 px from Play buttons, never on queue / loading screens), the queue's display, the home's content, the patch-note format if Eric is ready (else parked)
**And** what ship select and settings offer stays unless Eric rules a change; every new visible word is Eric's
**And** the picks are recorded in DESIGN.md (dated v5: site frame, page template, background) and EXPERIENCE.md (the site map; Journey A's first visit); desktop sizes only; no code; no PR while a candidate waits on Eric's yes.

### Story 13.3: Three Services *(added 2026-12-01; REWRITTEN 2026-12-08 from Eric's words — epic-13 amendment 12; the earlier acceptance text here was written by an agent, contradicted Eric and has been removed)*

As the operator (Eric),
I want the app split into three services with three separate concerns — the Web Portal, the Meta API / Matchmaking, and the Game Servers,
So that each does one job, a game server only ever hosts games, and capacity grows by adding game servers.

**Eric (2026-12-08):** *"We are splitting into three services with three separate concerns: The Web Portal (a static site), The Meta API/Matchmaking (two things: a web app and redis), and Game Servers (there could eventually be more than one... this is JUST THE GAME SERVER. THATS IT. IT HAS NO OTHER CONCERNS.)"* — *"Each game server is just the game server, it does not get its own queue, it does not get its own whatever, it just hosts games. We are linking them through redis."* **(2026-12-07):** *"I DO NOT WANT THE MONOLITH ANYMORE."* — *"Jujst do compose. I need this easily runnable locally for dev purposes."* — *"Production is fucking frozen. This needs to work LOCALLY, then we get my render dev environment set up, then by the time this goes to production we are ready to swap servers."*

**SERVICE BOUNDARIES (Eric, 2026-12-08; epic-13 amendment 12) — total separation of concerns.** Three services, three separate programs, each its own package, start file and image: (1) the **Web Portal** — a static site, the pages and the game client, no server code; (2) the **Meta API / Matchmaking** — a web app + Redis: the door, the queue, private lobbies, forming a match, choosing the game server, live counts, match results, and (Epic 15) accounts and the database; (3) the **Game servers** — one or more; a game server ONLY hosts games: no queue, no lobby, no public join door, no pages, no database. They are linked through Redis. No service contains another's job; there is no all-in-one / single-process mode and no role switch in a shared codebase. Eric: *"this is JUST THE GAME SERVER. THATS IT. IT HAS NO OTHER CONCERNS."*

**Acceptance Criteria:** the story file `_bmad-output/implementation-artifacts/13-3-three-services.md` carries them (27, built from the quotes above). In short:

**Given** today's single server that serves the pages, runs the queue and lobbies and hosts every match
**When** the split lands
**Then** the Meta API / Matchmaking is its own package and image (`meta/`) holding the door, the queue, private lobbies, match forming, server choice, live counts and results intake, stateless over Redis
**And** the game server (`server/`) only hosts games: its queue room, lobby room, page-serving, public join door and staging gate are removed
**And** the two are linked through Redis only; the browser reaches a game server only with a seat the Meta API handed it
**And** the whole stack runs locally with one Docker Compose command, reloading on save; the old all-in-one `npm run dev` is gone
**And** `render.yaml`'s dev side describes the Portal (Static Site), the Meta API and one game server (Docker, Standard) and Key Value; production is frozen and nothing reaches `main` until Eric swaps
**And** an opening test proves the Redis link before the rest is built, and the matches-per-game-server number is measured on the Render dev environment.


### Story 13.4: The Site Shell *(added 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; ACs rewritten 2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11; design delivery DD-001)*

*(2026-12-08 — epic-13 amendment 12: the Portal is the Static Site and nothing else serves pages; there is no all-in-one server. Production is frozen until Eric swaps.)*

As a visitor,
I want every page on one frame, served fast from a static site,
So that hullcracker.io reads as one website and never downloads the game to read a page.

**Acceptance Criteria:**

**Given** design delivery DD-001 (`1.1-front`, `plain-pages`, the `1.2-game-page` shell, `D-Design-System/`), its test scenario TS-001, and 13.3's services
**When** the shell lands
**Then** the Portal is a Render Static Site serving every URL as a whole page on one frame written into the served HTML at build time (one version of every page — epic-13 amendment 3); the frame is the top bar (wordmark, Home · Guide · News with the Guide dropdown, the setup button, the play slot, the server icon, the person icon, the gear) and the footer (About · Contact · Privacy · Terms) on every page but the game; nothing in the bar or footer resizes or moves when its state, text or data changes
**And** Front is Layout A: one screen with no scroll at 1366×768 — headline, lead line, the live count (`— online` when it can't be fetched), the How to play link — over the real game capture (`design-artifacts/A-Product-Brief/visual-references/hero-capture-2026-12-04.jpg`), sized and compressed for the load budget; no Latest News section; reading pages sit on a solid ground *(Eric 2026-12-07: the capture, not the water-and-islands still)*
**And** the plain-page frame (text column, gap, the reserved ad column — empty) and the 404 page (plain frame, working top bar) are built; today's How to Play and Privacy move onto the plain frame with their text as it is (the Guide replaces How to Play in 13.7)
**And** the live count and the server tooltip read the Meta API (`/liveness` across every server)
**And** in-site links swap the page under the top bar, so the bar is never torn down (13.5's queue rides on this); every URL still answers whole, and with scripting off a link is an ordinary link (`game-architecture.md` § Amendment 2026-12-01, "The site as designed")
**And** the game stays playable at every merge: until 13.5, PLAY goes to today's game client on its own URL with today's queue, lobby and ship select unchanged; until 13.6 the gear opens nothing new on site pages; the person icon holds its fixed slot, and what it does before sign-in exists is `[unruled — Eric]` at create-story
**And** the client is split: no site page's module graph reaches `pixi.js` or the game; the game client is a versioned build (by commit) on the Portal; the previous production build stays published beside the current one; the AdSense loader and consent stay on the Portal's apex; GA4 unchanged
**And** `robots.txt`, `sitemap.xml`, `ads.txt` are served by the Portal; the dev Portal sends `noindex`
**And** colors, type, spacing and radii come from `tokens.md`; no text under 14 px; flex / grid flow, never `position:absolute`; checked at 1366×768, 1920×1080, ~1366×480; structural tests only.

*The 2026-12-01 text, superseded 2026-12-07 (the site design: Front over a real capture, the Guide in 13.7), kept as history:*

**Given** 13.2's picks and 13.3's services
**When** the shell lands
**Then** the Portal is a Render Static Site serving every page from one frame written into the served HTML at build time (one version of every page — epic-13 amendment 3); How to Play and Privacy move onto it; the background still is built from the real map generator and island painter (water and islands only)
**And** the client is split: no site page's module graph reaches `pixi.js` or the game; the game client is a versioned build (by commit) on the Portal; the previous production build stays published beside the current one; the AdSense loader and consent stay on the Portal's apex; GA4 unchanged
**And** `robots.txt`, `sitemap.xml`, `ads.txt` are served by the Portal; the dev Portal sends `noindex`
**And** flex / grid flow, never `position:absolute`; checked at 1366×768, 1920×1080, ~1366×480; structural tests only.

### Story 13.5: The Play Flow *(added 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; ACs rewritten 2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11; design delivery DD-002)*

*(2026-12-08 — epic-13 amendment 12: the play flow runs on the three services only — the queue and lobbies are the Meta API / Matchmaking's; a game server only hosts the match.)*

As a captain,
I want to press PLAY on any page, pick how to play, keep reading while the queue runs, and have the game appear the moment my match is filled,
So that the site is light until I play.

**Eric (2026-11-30 / 12-01):** *"We dont [want] to load up the game canvas until there's a game ready to play."* — the queue *"should be a live thing that gets relevent real numbers"*. **Design picks 2026-12-06 / 12-07** (`design-artifacts/_progress/00-design-log.md`): one play slot; the Play dialog with two tabs; the lobby on its own page; the ship picker; Return to Port to the page you were on. **Eric (2026-12-07):** *"Ranked queues and leaderboards will come when there is a player count to support it."*

**Acceptance Criteria:**

**Given** design delivery DD-002 (`2.2-play-dialog`, `3.4-lobby`, the play slot, setup button and ship picker of `1.1-front`, `1.2-game-page`, `1.3-ad-break`), its test scenario TS-002, 13.3's services and 13.4's shell
**When** the play flow lands
**Then** PLAY opens the Play dialog: two equal tabs, Matchmaking and Private lobby, one size on both. Matchmaking: exactly one kind picked of **Casual · Vs AI** — **no Ranked** *(Eric 2026-12-07: ranked comes when there is a player count to support it; the button returns with the story that builds it)* — then the size ticks that exist for that kind (Solo today), then Let's go
**And** Let's go joins a queue for every ticked size, closes the dialog and turns the play slot into its queued display in the same box: "Searching" and a timer, the queues, and an X that leaves every queue at once with no confirm; the queue shows only real numbers off the payloads (queue-honesty rules, epic-6 amendments 41/42)
**And** while queued the captain moves between pages with the queue still running, and the setup button is disabled at the same size
**And** the Private lobby tab: Create makes a lobby with the captain as host and loads `/lobby/CODE`; Join by code takes six letters and loads the lobby, or shows today's answer on a reserved line while the field keeps the code. `/lobby/CODE` is the lobby page and the invite link, and opening it joins straight away. The page is two columns as picked; today's lobby rules carry over unchanged (16 berths, Ready, the countdown, host-only Start now, the host passing on leave). Join by code only: no public list, no Lobbies menu item
**And** the setup button opens the ship picker as locked: name, ship, Special, horn; Confirm saves and the top bar shows the new setup at once; Cancel, X or Esc keep the old one. Ship numbers come from the game's own functions (`effectiveStats`, turret placement), never typed; damage reads as a % of a 1000 hp hull at Power 100 against Armor 100. It replaces today's ship select layer
**And** the client loads the game build the seat names, from the Portal, and creates the stage only on the seat (Vs AI: on the room create); the download may start while the captain waits; the seat is consumed in the same page; the game replaces the site page, full window, with no site top bar, and the URL of the page the captain was on is kept
**And** the way out: Return to Port or Abandon match draws one marble from the bag (5 marbles, 2 black to start, a tunable value; drawn without replacement, refilled when empty, kept per browser). Black: Google's interstitial (H5 Games Ads `adBreak`, in the game client), then the remembered page. White: straight to the remembered page. After a custom-lobby match: the front page. A blocked, unfilled or unanswered ad goes straight on; no ad ever shows before a match; nothing waits on an ad callback
**And** whether a break was drawn is recorded with the match's end, so the share of captains who play a second match can be read with and without a break (`1.3-ad-break`, "Measure")
**And** resume after reload, the cohort-collapse requeue and `HC_QUEUE_BOT_FILL` still work on the three services; the ambient scene, today's home, queue modal, lobby modal and ship select layer retire
**And** `[unruled — Eric]` at create-story: what shows when Let's go or Create fails; an invite link to a dead or full lobby; an empty callsign; the game page's URL
**And** cold load of `/` measured on a production build before and after, recorded; smokes first-try; `playCheck.mjs` in Chromium and Firefox; fixed sizes hold at 1366×768, 1920×1080, ~1366×480; structural tests only.

*The 2026-12-01 text, superseded 2026-12-07 (the site design: one play slot, the Play dialog, the lobby page, the marble bag; no Ranked), kept as history:*

As a captain,
I want to pick my ship, join the queue or a private lobby, watch it fill with real numbers, and have the game appear the moment my match is filled,
So that the site is light until I play.

**Eric (2026-11-30 / 12-01):** *"We dont [want] to load up the game canvas until there's a game ready to play."* — the queue *"should be a live thing that gets relevent real numbers"* — return to port *"lands wherever the user joins the queue from."*

**Given** 13.2's picks, 13.3's services, 13.4's shell
**When** the play flow lands
**Then** the home welcomes and the play / queue / lobby flow is built as picked; the queue shows only real numbers off the payloads (queue-honesty rules, epic-6 amendments 41/42)
**And** the client loads the game build the seat names, from the Portal, and creates the stage only on the seat (Solo vs AI: on the room create); the download may start while the captain waits in the queue; the seat is consumed in the same page, connecting to the game server it names
**And** return to port lands wherever the captain joined the queue from; resume after reload, private lobbies, the cohort-collapse requeue, the return-to-port interstitial and `HC_QUEUE_BOT_FILL` all still work; the ambient scene retires
**And** cold load of `/` measured on a production build before and after, recorded; smokes first-try; `playCheck.mjs` in Chromium and Firefox; structural tests only.

### Story 13.6: Settings *(added 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; folds the cancelled 13.3; ACs rewritten 2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11; design delivery DD-003)*

As a captain,
I want one settings window, the same from the gear on any page and from Esc in a match, organized so I can find a row and read its value,
So that it is not a garbled mess, wherever I open it.

**Eric (2026-11-24):** *"Redesign of settings page so its not a garbled mess."*

**Acceptance Criteria:**

**Given** design delivery DD-003 (`settings-window`), its test scenario TS-003, and today's `SettingsOverlay` (`ui/settings.ts`)
**When** settings lands
**Then** the gear opens the settings window over the current page on every site page, and Esc opens the same window in a live match — one window, one component, never two copies; there is no site settings page *(Eric 2026-12-07)*
**And** the window is the picked layout A: four side tabs (Display · Sound · Controls · Privacy), one row per setting, every control the same box size, the window one size on every tab and in both places; Reset settings and Abandon match (live match only; its spot stays empty on site pages) keep today's two-step confirm on the button
**And** every setting keeps its stored key and behavior; none is added, removed or renamed; changes apply and save at once; in a match the game keeps running underneath and sim keys are held off while the window is open
**And** the gear on a reading page opens the window without pulling `pixi.js` or the game into that page
**And** the window has no sign-out row (sign-out is the person icon's panel, 15.2); the key list stays read-only until 15.9
**And** no text under 14 px; checked at 1366×768, 1920×1080, ~1366×480 (a window too short scrolls its body inside and never resizes); structural tests only.

*The 2026-12-01 text, superseded 2026-12-07 (one window everywhere, no site settings page), kept as history:*

As a captain,
I want settings on a page of the site and the same settings on ESC in a match, organized so I can find a row and read its value,
So that it is not a garbled mess, wherever I open it.

**Given** 13.2's pick and today's `SettingsOverlay` (`ui/settings.ts`)
**When** the settings page lands
**Then** one settings component, two frames (site page, in-match overlay), as picked — never two copies
**And** every setting keeps its stored key and behavior unless Eric ruled a change at 13.2; no tiny text; desktop sizes only; structural tests only.

### Story 13.7: The Content Pages *(added 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; ACs rewritten 2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11; design delivery DD-004)*

As a visitor (and Google's reviewer),
I want a guide to the game, the news, what Hullcracker is, how to reach it and the terms of use,
So that the site has real content.

**Eric (2026-11-30 / 12-01):** *"Markdown files in the repo is probably fine for now."* **Design picks 2026-12-06 / 12-07** (`design-artifacts/_progress/00-design-log.md`): the Guide, a page per topic and per ship; News as a reader; the plain frame. **Eric (2026-12-07):** *"All measurements in KM. I don't care if we refer to HM internally but FFS no one knows what that means."* — *"Ranked queues and leaderboards will come when there is a player count to support it."*

**Acceptance Criteria:**

**Given** design delivery DD-004 (`2.3-guide`, `plain-pages`), its test scenario TS-004, and 13.4's shell
**When** the content pages land
**Then** the Guide replaces How to Play: `/guide`, a page per topic (ten) at `/guide/<topic>` and a page per ship (four) at `/guide/ships/<ship>`, each with the side menu showing the whole tree, the breadcrumb, its H1 and lead; weapon entries sit beside their tier tables; a ship page uses the ship picker's own stat block plus the ship's text
**And** guide numbers come from the game's own functions at build time (`effectiveStats`, the How to Play table builder), never typed; damage reads as a % of a 1000 hp hull at Power 100 against Armor 100
**And** every distance a player reads is in km — in the guide AND in the game (cards, tooltips, the radar readout; `client/src/util/hmText.ts`); hm stays internal *(Eric 2026-12-07)*
**And** News is the reader as picked: the post list, the open post, the reserved ad column; `/news` opens the newest post and `/news/<slug>` any post; posts are ONE set of Markdown files in the repo, written into the served HTML at build time; posting is adding a file and deploying; each post has its own URL in the sitemap and shows its date and, when it has one, its version. Front carries no Latest News
**And** About, Contact, Privacy and Terms sit in the plain frame, every word Eric's (the agent may draft for his redline); Contact shows Discord, Reddit and an email address as text; Terms and About keep the Privacy page's third-person, no-operator-name voice unless Eric rules otherwise; the Privacy page is checked against Google's required AdSense wording (third-party vendor cookies, the opt-out link) and covers the after-match ad break; any gap is raised
**And** every guide page and post has its own `<title>`, meta description and sitemap entry; the old How to Play URL leads to the Guide
**And** no leaderboard page is built *(Eric 2026-12-07: leaderboards wait for a player count; 15.13 deferred)*; the ad column stays reserved and empty on every page (a unit is switched on in 13.8); whether guide pages carry the column is `[unruled — Eric]` at create-story
**And** the side menu never collapses and tables keep their column widths; no text under 14 px; checked at 1366×768, 1920×1080, ~1366×480; structural tests only, no copy pins.

*The 2026-12-01 text, superseded 2026-12-07 (the Guide, the News reader, no Latest News on Front, no leaderboard scaffold), kept as history:*

As a visitor (and Google's reviewer),
I want the latest news, what Hullcracker is, how to reach it and the terms of use,
So that the site has real content.

**Eric (2026-11-30 / 12-01):** *"Skip the patch notes page. There will be a Latest News section on the home page, we can add a News and Updates section, use it like... for events and patch notes and shit."* — *"Markdown files in the repo is probably fine for now."* — leaderboard: *"We will have scaffolding for it and a plan ready to go."*

**Given** 13.4's shell and 13.2's page designs
**When** the content pages land
**Then** News and Updates and the home's Latest News read ONE set of Markdown post files in the repo, written into the served HTML at build time; posting is adding a file and deploying; each post has its own URL in the sitemap; the patch-note format follows Eric's ruling when he gives it
**And** About, Contact and Terms are served pages as picked, every word Eric's (the agent may draft for his redline); Terms and About keep the Privacy page's third-person, no-operator-name voice unless Eric rules otherwise; the Privacy page is checked against Google's required AdSense wording (third-party vendor cookies, the opt-out link) and any gap raised
**And** the Leaderboard page is the picked scaffold, built but NOT linked from the menu or the sitemap until 15.13 fills it (AdSense: no links to empty pages)
**And** structural tests only; no copy pins.

### Story 13.8: Publisher Approval *(was 13.4 until 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; was 13.3 until 2026-11-24)*

*(2026-12-02 — `sprint-change-proposal-2026-12-02.md`: "on production" is whichever production Eric runs at that time; migrating production onto the new stack is his, not a story's.)*

As the operator (Eric),
I want the site resubmitted and the first live interstitial seen on production,
So that the H5 approval turns into revenue.

**Acceptance Criteria:**

**Given** the website (13.1–13.7) on production
**When** the approval loop runs
**Then** Eric resubmits the site in AdSense; whatever the review names is fixed in this story, each fix its own cycle, trackers stamped once
**And** once approved, the production smoke the ledger has owed since Epic 7 is run and recorded — Google's CMP renders, the `return-to-port` interstitial fires, GA4 consent flows (`deferred-work.md` "production smoke once Google's CMP renders", both entries closed); `VITE_ADSENSE_SLOT_RESULTS` stays Eric's call
**And** before any display unit is switched on, its placement is checked against Google's placement rules as they read then (the 13.2 research cited at least 150 px between an ad and a Play button; the picked reading frame and News reader put the unit about 70 px below the top bar's PLAY at 1366 wide); if the layout fails, the agent renders fix options and Eric picks; until then the ad column stays reserved and empty *(added 2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11)*
**And** done = the publisher site is approved and the first live interstitial is seen on production; no game code changes.

## Epic 14: Game Servers on Vultr *(inserted 2026-12-17 — `sprint-change-proposal-2026-12-17.md`, Eric-approved; GDD E14; epic-14 amendment 1)*

Eric, 2026-12-17: *"We need the ability to stop a server worker from accepting new games so it can let its current games finish, update, and then restart cleanly."* Today a stop signal ends every match on a game server at once, and Render kills a service 300 seconds after asking it to stop, while a full match runs about 18 minutes. Game servers move to Vultr; the Portal, the Meta API and Redis stay on Render. The mechanism (how a worker closes, the two sets of worker slots, the machine in code, the pipeline) is §2 of the proposal, and every create-story reads it first. Three stories, in order, before launch and before Epic 15. Standing constraints on every story: an update never ends a running match; one process per container, each with its own name and address; a game server only hosts games (epic-13 amendment 12); no password or key in the repo, and the Vultr key never reaches the pipeline; existing screens kept; `PROTOCOL_VERSION` unchanged; nothing is created on Vultr or changed on Render without Eric.

### Story 14.1: Finish the Games, Then Stop

As the operator, I want a game server told to stop to refuse new games and finish its current ones, so that an update never ends a match.

**Acceptance Criteria:**

**Given** a worker with matches running and `HC_DRAIN_MAX_S` set, **when** it gets the stop signal, **then** it announces itself closed, refuses new matches with `stopping`, plays its matches to the end, sends their results and exits with code 0.
**And** a player who drops during this can reconnect to their match.
**And** a match being created when the signal arrives is either hosted to its end or refused, never lost.
**And** at the time limit the worker logs how many matches it is ending and exits.
**And** with the setting unset, or on a crash, it behaves as today.
**And** closing workers count in the live player numbers but are not offered as servers; workers sharing a name show as one row; with none open the row shows "maintenance".
**And** `/health` on the game server reports `pv` and `linked`, and on the Meta API `pv`.
**And** a smoke on the local test stack stops one of two servers mid-match and proves all of this.
**And** the two code comments that name the account store as "Story 14.1" (`shared/src/link.ts`, `meta/src/results.ts`) read 15.1.

### Story 14.2: Dev on Vultr

As the operator, I want the dev game server defined in code and deployed by a pipeline, so that production is rehearsed first.

**Acceptance Criteria:**

**Given** `infra/game/`, **when** Eric runs Terraform with his key, **then** the dev machine, its fixed IP and its firewall exist, and a second run changes nothing.
**And** a push to `development` that touches the game server runs the §2.2 update with no match ended.
**And** a new version that fails to start, link or match the Meta API's protocol leaves the old workers serving and the deploy red.
**And** `status`, `close`, `open` and `deploy` work from GitHub Actions.
**And** the SSH key can run nothing but `gs`, and `gs` refuses a commit that is not on the environment's branch.
**And** a rehearsal passes: a full match played across an update, a protocol-version change, a rollback, and a machine rebuilt from nothing.
**And** dev's Render game server is removed once the Vultr one has hosted matches.

### Story 14.3: Production on Vultr

As the operator, I want production's games hosted on the Vultr machine, so that we launch on it.

**Acceptance Criteria:**

**Given** 14.2 done, **when** Eric runs Terraform for production, **then** the 4-CPU machine exists in Seattle with DDoS protection on.
**And** the capacity run is done on it (at most 99 matches, with Eric's go-ahead) and its number replaces the placeholder `HC_CAPACITY` of 8. This closes 13.3's open acceptance item.
**And** Eric picks shared or dedicated CPUs from that result.
**And** the Vultr workers serve beside the Render one first; the Render one is then shut down while it has no matches.
**And** `docs/deploy.md` describes the new flow, including rebuild, rollback and planned reboot.

## Epic 15: The Account *(was Epic 14 until 2026-12-17 — `sprint-change-proposal-2026-12-17.md`, text whole, stories 14.N → 15.N; was Epic 13 until 2026-11-08 — `sprint-change-proposal-2026-11-08.md`, text whole; GDD E15 — was Epic 10 from the 2026-10-06 Sprint Change Proposal until 2026-10-25, when `sprint-change-proposal-2026-10-25.md` inserted Epics 10–12 (The Playtest Pass, The Ledger, The Front Door) and shifted this epic right with its text kept whole — stories 10.N → 13.N, text unchanged (→ 14.N on 2026-11-08); was Epic 9 / E9 until 2026-10-06; re-cut 2026-09-21 — no decks)*

Sign in with Google or Discord and keep things — lines, guns and hulls unlocked with tokens earned by playing on the Ship screen, a history of your own matches (hull, gun, cards taken), your key bindings, and a delete-my-account button — while an anonymous captain beside you sails the same rules with everything unlocked. Twelve stories in build order *(2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11: 15.13 The Leaderboard is DEFERRED until there is a player count to support it; the account pages — profile, match history, the site results page, the unlock surface, where level and tokens show — were parked by the site design (13.2) and are designed, from rendered options, before the stories that build them are created)* (15.13 added 2026-12-01, built after 15.7; 15.12 added 2026-11-20, built after 15.7; Eric-approved 2026-09-11; Story 15.5 deleted and 15.4 / 15.6 / 15.7 / 15.11 re-scoped by the 2026-09-21 Sprint Change Proposal). Standing constraints on every story: store very little (provider + opaque id); signing in never changes what you can do in a match; unlocks are variety, never power; **the account layer never takes the game down** (nothing in a tick ever awaits the database); Story 7-7 stays deferred and nothing here adds a deployable, CORS or a cross-origin cookie *(superseded 2026-12-01 — `sprint-change-proposal-2026-11-30.md`: the account layer lives in the Meta API, Epic 13's second service, cross-origin from the Portal; CORS on `/api/*` `/auth/*`)*; the account HTTP API is NOT part of `PROTOCOL_VERSION` (its contract is the endpoint path set, pinned by test); every log line obeys the PII rule (NFR24); **anonymous play on production is Eric's open question and no story pre-empts it**; the dev/staging host is account-only (FIRM — built in 15.2). File homes, naming and placement rules per AR56–AR58.

### Story 15.1: The Account Store Foundation (floor story) *(~~2026-10-25 note — `sprint-change-proposal-2026-10-25.md`: Epic 12 The Ledger builds the STORE half of this story first (Render Postgres + `@colyseus/database`, absence-gated, migrations, PGlite, `/metrics`) for anonymous match data; when this story is created it inherits that store and shrinks to the auth-side env table and the account tables — decided at its create-story, text below left as written~~)* *(2026-11-20 — `sprint-change-proposal-2026-11-20.md`: REVERSED — Epic 12 no longer builds the store (Eric); this story builds it WHOLE as written. Also at create-story: confirm `@colyseus/database` is the current module before mounting it (epic-11 retro action, re-homed from 12.1).)*

*(2026-12-01 — `sprint-change-proposal-2026-11-30.md`: the store lives in the **Meta API**, not an in-process module of the game server — supersedes AR22's "zero new deployables"; one Postgres per environment (production and the dev realm); game servers never connect to it. Reconciled at create-story.)*

*(2026-12-02 — `sprint-change-proposal-2026-12-02.md`: the store is a managed Render Postgres in the new dev stack, provisioned with this story; production's database comes with Eric's migration.)*

As the operator (Eric),
I want a database the game can write to, that is completely inert when it isn't configured,
So that accounts can be built on it without the game ever depending on it to boot.

**This is a FLOOR story on the Story 0.1 / 8.0 precedent — no player-visible change.** The `render.yaml` `databases:` entries land in THIS PR with the code that reads them, never ahead (AR24); the six `sync: false` secrets are set in the Render dashboard BEFORE this PR reaches `main` (NFR27).

**Acceptance Criteria:**

**Given** the game on Colyseus 0.18 (8.0) with `@colyseus/database` present but unmounted
**When** the store foundation lands
**Then** `server/src/account/` exists as an in-process module whose `index.ts` exposes exactly `accountEndpoints()` and `createAccountWriter()`, mounted once in `app.config.ts`; nothing under `game/` imports it and `world.ts` / `match.ts` keep zero persistence imports (AR22)
**And** the module is ABSENCE-GATED on `DATABASE_URL`: without it nothing mounts, `GameDatabase` is never constructed (a pin test asserts no construction without the URL — its default is a silent SQLite file), `/liveness` reports `account: false`, and the game is byte-identical to today; with it set but the database unreachable or a migration failing, the process STILL STARTS with the module OFF and logs `account.disabled { reason }` once (AR23, NFR25)
**And** storage is Render managed Postgres per environment (`hullcracker-db`, `hullcracker-dev-db`; region `oregon`; smallest paid tier) declared under `databases:` in `render.yaml` with `DATABASE_URL` via `fromDatabase.property: connectionString`; no persistent disk on either web service, ever; Render managed backups only (AR24, NFR26)
**And** the data layer is `@colyseus/database` (Drizzle + `postgres`), migrations are checked-in SQL under `server/drizzle/` generated by `drizzle-kit` and run at boot — never `"auto"` in production; `applyRouterDefaults` / the auto-mount is never called; unused plugin tables are not wired; `drizzle-orm`'s release candidate is pinned exactly (AR25)
**And** local dev and the server test suite run the REAL schema on PGlite (`HC_DEV_DB=pglite`) so `npm run check` exercises the real SQL with no Postgres installed; `HC_DEV_DB=pglite HC_DEV_OPTIONS=1 npm run dev` is documented; plain `npm run dev` is accounts-OFF (AR55, NFR26)
**And** the fourth error zone is in place: HTTP endpoints answer Result-shaped JSON (`{ ok, code, reason }`, stable dot.case codes, status carrying only the class); no stack trace, driver message or SQL leaves the process; anonymous joins are untouched by any account failure (NFR25)
**And** the env table is documented (`DATABASE_URL`, `JWT_SECRET`, `SESSION_SECRET`, `HC_OAUTH_GOOGLE_ID/_SECRET`, `HC_OAUTH_DISCORD_ID/_SECRET`, `HC_SITE_ORIGIN` in the clear); **no secret is ever a `VITE_` variable**; `client/.env.*` is added to `.gitignore` (`deferred-work.md:1789`) (NFR27)
**And** `/metrics` gains the `account` block; `/liveness` is proposed as `healthCheckPath` in the same PR (Eric's yes, `:1710`); the staging host gets its own database and OAuth apps so accounts ARE QA'd there (AR23, AR54).

### Story 15.2: Sign In with Google or Discord

*(2026-12-01 — `sprint-change-proposal-2026-11-30.md`: sign-in and token issue are Meta API routes, cross-origin from the Portal — CORS on `/api/*` `/auth/*`, `HC_SITE_ORIGIN` = the Portal; game servers verify the signed token themselves at their door; "the dev/staging host is account-only" becomes **the dev realm requires a dev-realm account with dev access, granted by Eric; no anonymous play on dev** (Eric: "Dev environment becomes accessible through a second account on the test realm. Accounts required, this one does not allow anonymous no-account play."), replacing 13.3's interim key. Reconciled at create-story.)*

*(2026-12-02 — `sprint-change-proposal-2026-12-02.md`: the dev realm is the new dev stack built by 13.3.)*

*(2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11: the client clauses below are replaced by the site design — design delivery DD-005, `design-artifacts/C-UX-Scenarios/02-rory-queues-ranked/2.1-sign-in/`; the struck text is kept as history. Server clauses unchanged.)*

As a captain,
I want to sign in with Google or Discord and be recognised at the door,
So that the game can keep things for me — and nothing about my match changes because I did.

**Acceptance Criteria:**

**Given** the store foundation (15.1)
**When** OAuth sign-in lands
**Then** auth is `@colyseus/auth` 0.18 on a CURATED endpoint subset (userdata + OAuth start + OUR callback) — Google `openid`, Discord `identify`, no email scope on either; `auth-login`, `auth-register`, `auth-anonymous` and forgot/reset/confirm are NEVER mounted (a pin test asserts the mounted path set); the popup callback is REPLACED by `oauthCallback.ts`, which `postMessage`s to `HC_SITE_ORIGIN` (never `'*'`, never derived from the `Host` header) (FR62, AR27)
**And** identity is keyed `(provider, subject)` through the module's own `onOAuthProviderCallback` upsert into `account_identities` + `account_profiles`; the callback writes `anonymous: false` (the module's default is `true`); `colyseus_users.email` is NULL for every player permanently; **a signed-in caller completing OAuth with a SECOND provider gets that identity LINKED to the same user** (Eric 2026-09-09) — never merged by email, never a second account (FR62, AR26, AR27)
**And** the session is a JWT `{ id, tokenVersion }` with `expiresIn: '30d'`, kept in localStorage across the return-to-port reload; sign-out bumps the token version so every issued token dies at once (`revocationCheck`) (FR62, AR27)
**And** BOTH doors verify: `StandardQueueRoom` and `ArenaRoom` `static onAuth` call one `verifyToken(headers)` AFTER the PV gate and the staging gate — the gate order is fixed and pinned — attaching `{ userId }` or `null` (anonymous is a first-class result, never an error); the Bearer token rides matchmaking (FR63, AR28)
**And** the client (DD-005): the top bar's person icon is the sign-in surface on every page. Signed out it is amber and opens a panel under it with two equal buttons, Discord first, Google second; on success the panel closes and the icon turns to its signed-in glyph in phosphor in the same slot. **No name, avatar, level or chip ever appears in the bar** *(Eric 2026-12-06)*. A provider failure or a closed popup leaves the panel open and nothing changed. `[unruled — Eric]` at create-story: the failure's words and look; what the icon does while `/liveness` reports `account: false`; a blocked popup (the design's default, a full-page redirect, would lose a running queue) (UX-DR67, UX-DR68 superseded by the site design) — ~~the client: a `SIGN IN` row (`GOOGLE · DISCORD`, Primary Button register, 30 px) renders on the anonymous home ONLY while `/liveness` reports `account: true` — ABSENT otherwise, never disabled; a popup closed/blocked or a provider error leaves the home anonymous and reports on the home status line in the `denied` register; signed in, the row is absent and the **Account Chip** (`LV n · n ⬢`, top-right by the settings gear, 34 px) stands, updating on sign-in, sign-out and every token spent; the signed-in home is today's home + the chip and NOTHING else — no `DECKS` link (UX-DR67, UX-DR68)~~
**And** signed in, the person icon opens "Sign out?" with one Confirm, and the X is cancel; the settings window gains no sign-out row *(Eric 2026-12-07; was ~~Settings gains SIGN OUT~~)*; `state.ts` gains one `account` slice written ONLY by `net/account.ts`; `/liveness` `account: true` is the client's only signal; the log gains `account.signin { provider, userId }`, `account.link`, `account.signout` under the PII rule (AR51, AR53, UX-DR69)
**And** **the dev/staging host is ACCOUNT-ONLY** (Eric, FIRM — UX-DR73): behind a server env flag set on `hullcracker-dev` only (never on production, where anonymous play stays Eric's open question), an anonymous verification result at EITHER door is refused with a stable reason after the staging-key gate, what a signed-out visitor's PLAY does on the dev realm is `[unruled — Eric]` at create-story — PLAY is a fixed part of the top bar on every page *(2026-12-07; was ~~the anonymous home renders the SIGN IN row and no mode buttons~~)*, and a mid-match reconnect is not re-gated (the resume token is the auth — the same posture as the PV and staging gates); the flag's absence leaves production byte-identical; pinned by a test at both doors (FR61, UX-DR73)
**And** a signed-in player's MATCH is byte-identical to an anonymous player's (deck loading stays on the default path until 15.5); the `dev.hullcracker.io`-style staging name question (`deferred-work.md:1720`) is raised because OAuth redirect URIs must name the host; `PROTOCOL_VERSION` does NOT bump (HTTP only).

### Story 15.3: Two-State Settings and Profile

*(2026-12-01 — `sprint-change-proposal-2026-11-30.md`: builds on the site as built in Epic 13 (settings is the Settings page, 13.6). Reconciled at create-story.)*

*(2026-12-07 — `sprint-change-proposal-2026-12-07.md`: settings is the one settings window (13.6), not a page; the setup that follows the account is callsign, ship, Special and horn (the ship picker, 13.5).)*

As a signed-in captain,
I want my callsign, colour, last class and settings to follow my account,
So that I get the same ship on any browser — while an anonymous player keeps today's browser-only behaviour untouched.

**Acceptance Criteria:**

**Given** sign-in (15.2) and the shipped localStorage settings store
**When** D17 / Novel Pattern 9 lands
**Then** the settings store is ONE store with two backends, `SettingsSource = 'local' | 'account'`, flipped only by `net/account.ts`; ANONYMOUS is byte-identical to today (`hullcracker.*` localStorage, no progression, no deck editor); SIGNED IN makes `account_profiles` the source of truth for callsign, colour preference, last class AND the settings store (FR67, AR31)
**And** the first sign-in of a fresh account SEEDS the profile from local (never wiping a carried callsign); every later sign-in overwrites local; edits while signed in write both; sign-out leaves local as it was (Eric 2026-09-09 verbatim) (FR67)
**And** `color_pref` is a PREFERENCE, never the server-assigned wheel index; the client-side random default `colorPref` (`deferred-work.md:321`) is re-homed so the server's no-pref branch is reachable; the colorblind-assist repaint seam (`:324`) is the settings→home seam this story builds (AR26)
**And** `hullcracker.mode` either gains a reachable reader or is deleted — decided here, not carried (`:1193`); the settings ANALYTICS row's EEA truth and the consent-storage fail-open (`:1389`, `:1404`) are NOT papered over by the migration and are called out if untouched (AR61)
**And** the Settings overlay's binding reference lists the v3 scheme (Q/E/R generic, `Shift`, 1–4 belt, no `5`) — view-only until 15.9 (UX-DR69)
**And** the log gains nothing new with PII; no PV change.

### Story 15.4: The Ship Screen

*(2026-12-01 — `sprint-change-proposal-2026-11-30.md`: builds on the site as built in Epic 13 (ship select lives in the Play flow, 13.5). Reconciled at create-story.)*

*(2026-12-07 — `sprint-change-proposal-2026-12-07.md`: the ship picker is built by 13.5 as designed. This story's text predates it (class tiles, the gun picker, the Class Chip, "returns to home"). It is re-cut after the account pages are designed; what remains is what an account adds to the picker.)*

As a captain,
I want one screen where I pick my ship, pick its gun, see its `Shift`, and see everything I have unlocked,
So that choosing a hull and seeing what I own are the same act — and the anonymous view is the same screen, just without the controls.

**Acceptance Criteria:**

**Given** sign-in (15.2), the catalog (8.1), the gun pick and the class Shifts (8.14, 8.15) and the shipped class-select layer
**When** the merged screen lands (ratified as the Ship & Deck screen, Eric 2026-09-11; the deck column DELETED and the tile widened by the 2026-09-21 Sprint Change Proposal — UX-DR60–66 await the designer's re-cut, see the proposal §4.5)
**Then** ONE DOM layer replaces the shipped class-select layer (scroll rail, ghost card, class frame retired; `classSelect.ts` and any `deckEditor.ts` idea MERGE) — no route, no `DECKS` link; opened ONLY by the deploy buttons / the Class Chip (`SELECT CLASS` / `CHANGE`); at the class layer's 1318 px; panes left→right class tiles · collection grid (widths re-cut by the designer now the 280 px deck column is gone); **CONFIRM SELECTION pinned bottom-right** (50 px amber Primary Button); header `SELECT CLASS · WHAT WILL YOU SAIL?` with the account chip hard right; 1–3 / arrows highlight, **Enter = CONFIRM SELECTION** unless a text field has focus, ESC returns home; the grid is the only thing that scrolls (FR64, UX-DR60)
**And** the Class Tile keeps its silhouette · class designation (`[NAME PENDING — Eric]`) · SPEED / ARMOR / TURNING pip rows on absolute anchors · a 14 px hue swatch, and REGAINS two rows the 8.10 tile lost: a **`Shift` ability line** (the hull's fixed ability, one glyph and one label) and a **gun picker** (three chips — deck gun preselected, machine gun, flak gun — the pick rides the seat as `gun`, 8.14); still no Q/E rows, no deck row, no fantasy line; selected = personal-hue outline + glow; **the Color Hoist sits at the FOOT of the tile column** (UX-DR26's sole home moves here); **the ghost "MORE CLASSES IN DEVELOPMENT" card is DROPPED** (Eric 2026-09-11) (UX-DR61)
**And** the collection grid shows every line, every gun and every hull at once, 5 wide, scrolling under a 70 px fade; the compact tile is glyph · name (9 px) · a lock state and nothing else; hover/focus raises the full five-row 216×226 refit card at 1:1; the 0.6-scale card is RETIRED; a locked entry is `{text-muted}` glyph + name with a full-alpha lock glyph; **on day one everything is lit** (Eric 2026-09-21: everything unlocked for everyone until the Default Set exists) (UX-DR62)
**And** the ANONYMOUS frame is the SAME layout differing by CAPABILITY, never by layout: lock + price and the account chip are ABSENT (not disabled); the whole grid is visible and lit (UX-DR66)
**And** CONFIRM SELECTION returns to home with the Class Chip updated (sub-line class · gun); first-run `SELECT CLASS` with the first hull pre-focused stands; the layer follows the yield rule (no inline `visibility` survives a hidden ancestor — `deferred-work.md:1374`, `:1379`); every register ≥ 9 px; the z register is left as the class layer's (UX-DR60, UX-DR84-equivalent)
**And** client-only, no PV change (the `gun` seat field is 8.14's bump).

### Story 15.5: ~~Named Decks and the Pre-Queue Gate~~ — DELETED 2026-09-21

Deleted by the 2026-09-21 Sprint Change Proposal: there are no decks to name, build, save or check. The only pre-queue check that survives is "hull and gun unlocked", done at the door in 14.6. The `decks` table, `/api/account/decks`, the deck dropdown, the legality line, the `−`/`+` steppers, `deckId`, `loadDeckFor`, `SAIL DEFAULT DECK`, `deck.rejected` and UX-DR64 / UX-DR65 / UX-DR71 / UX-DR75 never ship. The number is kept so 15.6–15.11 do not renumber.

### Story 15.6: Tokens, XP and Unlocks

*(2026-12-01 — `sprint-change-proposal-2026-11-30.md`: the real writer is the Meta API's intake of the match result a game server sends it through Redis (epic-13 amendment 12); XP and tokens are computed there; nothing on the tick awaits it. Reconciled at create-story.)*

*(2026-12-07 — `sprint-change-proposal-2026-12-07.md`: no account chip exists and none may appear in the top bar (Eric 2026-12-06). Where level and tokens show is designed with the account pages before this story is created.)*

As a signed-in captain,
I want to earn tokens by playing and spend them on lines, guns and hulls I don't yet have,
So that my collection grows by variety, never by power — and a new player's Default Set stays viable against mine.

**Eric gate:** `CONFIG.progression.matchesToCatalog` has NO number — Eric: *"It should take a while, but not too long."* This story PROPOSES a candidate against that sentence for him to confirm and ships nothing invented; every price is `[DRAFT]`, his dial. **On day one everything is unlocked for everyone** (Eric 2026-09-21: *"For now, everything is unlocked for everyone. Once accounts and progression are a thing and I have some playtest data, I'll pare that down to a 'Default Set.'"*) — this story ships the machinery with every unlock granted; the pared Default Set is a later CONFIG edit.

**Acceptance Criteria:**

**Given** the Ship screen (15.4) and the `NullWriter` port (8.21)
**When** progression lands
**Then** `account_progress (user_id, xp, tokens_spent)` and `unlocks (user_id, kind: line | gun | hull, id)` exist; level and available tokens are DERIVED (`level = f(xp)`, `available = level − tokens_spent`), never stored, so the match-end write is one atomic `UPDATE … SET xp = xp + $1` (FR65, AR26)
**And** `shared/src/sim/progression.ts` + `CONFIG.progression` carry the placement-scaled per-match XP curve, `soloXpFactor` (Solo vs AI discounted), `matchesToCatalog` (the OPEN intent dial, measured over the catalog as built) and the `[DRAFT]` prices per kind; one token per account level; `PROTOCOL_VERSION` bumps ONLY if the client reads the block (the `CONFIG.fleet` precedent) (FR65, AR52)
**And** **THREE unlock surfaces, one currency** (Eric 2026-09-21): a **line** is unlocked WHOLE (its copies are unlimited in the pool, 8.14 — there is nothing per copy to buy), a **gun** (deck gun, machine gun, flak gun) and a **hull**; never bought with money; the **Default Set** (`CONFIG.progression.defaultSet`, the lines / guns / hulls every account and every anonymous captain has from day one) is EVERYTHING until Eric pares it down from playtest data; the door checks the seat's hull and gun against the account's unlocks, and `drawOffer` filters each participant's pool by theirs (FR65)
**And** the collection tile becomes the control: **PRESS, THEN CONFIRM on the SAME tile** — the first press turns a locked tile AMBER with `⬢ n` (the price), the second press buys it; a pending tile cancels on ESC or any click elsewhere; an unaffordable tile is inert with its price dimmed; no armory page; unlocked IN PLACE (Hearthstone / MTG Arena shape) (UX-DR63 as re-cut)
**And** the REAL `AccountWriter` replaces the `NullWriter`: `recordMatch(record)` computes XP and tokens through `progression.ts` INSIDE the same transaction as the history rows (15.7 reads them), an in-process FIFO, retry once, `flush()` on shutdown (Render's SIGTERM on every deploy must not lose twenty XP grants); bots, anonymous captains and mid-match-deleted captains are written with `user_id = NULL`; nothing on the tick ever awaits it (AR33, AR34, NFR25)
**And** the account chip's `LV n · n ⬢` updates on every token spent; the log gains `account.write.ok { matchId, rows }` / `account.write.failed`; `/metrics` `account.writeOk / writeFailed / queueDepth`; the gun-mix win band (8.20) is the measurement that unlocks are variety, never power; token count and account level surface on the chip and on the Ship screen; nothing is ever bought with money (FR61, FR65, UX-DR74).

### Story 15.7: Match History and the Admin Console

*(2026-12-01 — `sprint-change-proposal-2026-11-30.md`: history routes and the admin console are served by the Meta API; the history page is a site page (Epic 13). Reconciled at create-story.)*

*(2026-11-20 note — `sprint-change-proposal-2026-11-20.md`: carries Epic 12.1's intent. Every finished match is written, bots and anonymous captains included (`user_id NULL`), so Eric's readout (15.12) covers all of them; no callsign is stored for an anonymous captain or a bot (Eric 2026-10-25); the table columns are reconciled at create-story against `MatchRecord` as built (hull, Shift, index bonus, drops, hands), because the list below predates Epics 10–12.)*

As a signed-in captain,
I want to read back my own draws — hull, gun, cards taken — from every match I've played, and as the operator, I want to read everyone's,
So that I learn from what I brought, drew and took, and Eric can see how the catalog performs in live play.

**Acceptance Criteria:**

**Given** the real writer (15.6)
**When** history and admin land
**Then** `matches (id, mode, started_at, ended_at, roster_size, winner_class)` and `match_participants (match_id, user_id nullable FK ON DELETE SET NULL, role, class, placement, kills, gun, drawn [{lineId, atMs}], taken [{lineId, atMs}])` exist and are written by the writer; `MatchRecord.pool` is stored whole (FR66, AR26)
**And** `GET /api/account/history?cursor=` returns ONLY the caller's own rows — hull, gun, drawn / taken with `T+mm:ss` stamps, placement, kills — cursor-paged, keyed on the caller's user id and never on match id, so **enemy draws are never returned by any route**; **the hidden pool appears only as the pool cards that player DREW** (Eric 2026-09-11) (FR66, AR30)
**And** the Match History page (~~DOM standard page chrome on the modal bed, reached from the account chip~~ *2026-12-07 — `sprint-change-proposal-2026-12-07.md`: no chip exists; the page is a site page designed with the account pages before this story is created; the site results page is reached from match history only, signed-in — Eric 2026-12-07*) renders rows in the kill-feed grammar — mono 14 px uppercase, class and callsign in text-safe hues, numbers phosphor; loading draws nothing; empty and failed fetch both render as absence (UX-DR70)
**And** `@colyseus/admin` is mounted at `/admin` + `/admin-api` in BOTH environments for Eric only (*"I DO want @colyseus/admin for ME"*): its own login, the bootstrap admin created once out of band and never by a route, behind the staging gate on dev, the account tables exposed as `tables`; player accounts never hold an admin role; the ONE stored password hash is the knowing exception, ledgered (FR69, AR30)
**And** the reconnect `sunk` catch-up note (`deferred-work.md:544`) and the quitter-wins question (`:1212`) are checked against what history now persists and either carried or raised; the `endedBy` enum persists only after `:921` is resolved (8.21)
**And** the log's one-line-per-match rule holds; no PV change.

### Story 15.12: Reading the Match Data *(was Story 12.2 Reading the Ledger until 2026-11-20 — `sprint-change-proposal-2026-11-20.md`; built after 15.7, before 15.8)*

As the operator (Eric),
I want the balance readouts I already know from the batch-sim harness, over the real matches in the store,
So that I tune from what people actually did.

**Acceptance Criteria:**

**Given** the match tables (15.1 / 15.7) and the harness's report modules (`server/scripts/harness/` — class share, gun × tier, placement, pool readouts, bot readouts)
**When** the readout lands
**Then** `server/scripts/ledgerReport.mjs` reads the store (`DATABASE_URL` or `HC_DEV_DB=pglite`) and renders the harness's existing shapes over live matches — win and placement share by hull and by gun, hands offered vs taken by line, consumable use, humans vs bots, match duration and end cause — filterable by game version, date range and mode; text output in the harness's register, no web UI, no admin console (that is 15.7)
**And** the report functions are pure over plain rows (unit-tested on fixtures); the script is documented beside the balance-sim how-to; nothing runs unprompted
**And** no code under `game/` changes; no PV change.

### Story 15.13: The Leaderboard — DEFERRED 2026-12-07 *(added 2026-12-01 — `sprint-change-proposal-2026-11-30.md`; built after 15.7)*

*(DEFERRED 2026-12-07 — `sprint-change-proposal-2026-12-07.md`, epic-13 amendment 11. Eric: "Ranked queues and leaderboards will come when there is a player count to support it." 13.7 builds no scaffold; when this story is revived it designs and builds its page whole. No ranked queue story exists. Text kept.)*

As a signed-in captain,
I want to see where I stand on the leaderboard,
So that playing well over time shows.

**Eric (2026-11-30):** *"your display callsign can be changed at any time by any player - logged in or not. Certain features (like unlocking extra stuff, participating in the leaderboards, etc) would be reserved for actual accounts."*

**Acceptance Criteria:**

**Given** the match tables (15.1 / 15.7), sign-in (15.2) and 13.7's Leaderboard scaffold
**When** the leaderboard lands
**Then** only matches sailed signed-in count; an anonymous captain never appears; a row shows the account's current display callsign (changeable at any time, signed in or not)
**And** what is ranked, over what window, and how many rows are `[unruled — Eric]` at create-story
**And** it fills 13.7's scaffold (no second page) and links it into the menu and sitemap; served by the Meta API (not `PROTOCOL_VERSION`); the PII rule holds.

### Story 15.8: Delete My Account

*(2026-12-07 — `sprint-change-proposal-2026-12-07.md`: builds on the one settings window (13.6), which has no account rows; where DELETE ACCOUNT sits is designed with the account pages. Reconciled at create-story.)*

As a signed-in captain,
I want to delete my account and everything it holds,
So that leaving is one honest action — and the match records stay, with my name gone from them.

**Acceptance Criteria:**

**Given** every account table (15.2–15.7)
**When** deletion lands
**Then** an authenticated `DELETE /api/account` runs ONE transaction: bump the token version FIRST, delete identities, profile, unlocks and progress, delete the `colyseus_users` row, set `match_participants.user_id = NULL` on every referencing row, respond 204; the anonymised match rows are RETAINED (Eric's metrics survive as anonymous rows) (FR68, AR30)
**And** Settings gains **DELETE ACCOUNT** with a confirm; after deletion the client is anonymous with local settings as they were; a mid-match deletion writes that captain's record with `user_id = NULL` (FR67, FR68, UX-DR69)
**And** the log gains `account.delete { userId }`; Google's and Discord's developer-terms expectation of a deletion path is met and cited in 15.10; no PV change.

### Story 15.9: Key Rebinding

*(2026-12-01 — `sprint-change-proposal-2026-11-30.md`: builds on the Settings page as built in 13.6. Reconciled at create-story.)*

*(2026-12-07 — `sprint-change-proposal-2026-12-07.md`: the editor is the Controls tab of the one settings window (13.6); there is no Settings page.)*

As a captain,
I want to rebind the keys I play with,
So that the scheme fits my hands — saved in my browser if I'm anonymous, and with my account if I'm signed in.

**Design gate:** UX-DR78 is a facilitator SKETCH, not a ratified design. This story opens with a `gds-ux` mini-pass (or an in-story design gate with Eric) for the editor's layout and copy before anything is built.

**Acceptance Criteria:**

**Given** two-state settings (15.3) and the shipped fixed v3 bindings
**When** rebinding lands (Eric 2026-09-11 — reversing the post-beta deferral)
**Then** bindings are per ACTION, never per key: helm W/S/A/D, weapon slots Q/E/R, `Shift` boost, belt 1–4 (**a belt digit and its refit-card pick are ONE action with two contexts — rebinding one rebinds both**), Tab, F, M, zoom; defaults are the v3 scheme; a binding conflict is REFUSED with a `denied` pulse on the clashing row, never silently swapped; RESET TO DEFAULTS exists (FR72, UX-DR78)
**And** bindings persist through the two-state settings source — localStorage when anonymous, an account setting when signed in (seed-from-local on first sign-in, account wins after, edits write both) (FR72, FR67)
**And** the Settings overlay's binding reference becomes the editor: one row per action in the existing key-chip family, click a chip and press a key; every chip everywhere (hotbar, refit cards, helm globe, How-to-Play keycaps) renders the live binding; the keyboard chokepoint's `preventDefault` set follows the bindings; rebinding `Shift` keeps the tap semantics and `Shift+Tab` still reaches Tab (UX-DR78, UX-DR59)
**And** AR17's and UX-DR31's "key remapping deferred post-beta" are recorded as REVERSED in Story 15.11's list; client-only plus the account settings field; no PV change.

### Story 15.10: The Privacy Paragraph

*(2026-11-20 note — `sprint-change-proposal-2026-11-20.md`: the paragraph also states that match results (hull, placement, cards) are stored server-side, with no name attached for an anonymous captain — carried from 12.1.)*

As a signed-in captain,
I want the privacy policy to say plainly what the account holds and how to delete it,
So that every sentence on that page is still a claim about shipped behaviour.

**Acceptance Criteria:**

**Given** every account feature landed (15.2–15.9)
**When** the paragraph lands in `client/src/privacy/policyCopy.ts`
**Then** ONE added paragraph on signed-in accounts states: what is held (provider name + opaque subject id; chosen callsign, colour preference, last class; the settings store incl. key bindings; unlocks and progress; per-match rows of own deck, draws and picks with placement and kills), the 30-day session token in localStorage, self-serve deletion leaving match rows with no account reference, that nothing is stored for a player who does not sign in, that the operator's admin console can read these tables, and Google and Discord named as providers (FR70, UX-DR72)
**And** the voice is third-person Hullcracker.io throughout — `Hullcracker.io` as the subject, never the passive, never an agentless absolute the code cannot support (the cycle-108 traps); the absence of a named controller IS the standing ruling and is not reopened (FR70)
**And** the policy's contact address and Google URLs render as links, not plain text (`deferred-work.md:1234`), through a helper How-to-Play can share
**And** `client/src/__tests__/privacyPolicy.test.ts` pins the new paragraph's claims and still carries NO name denylist; text only, no PV change.

### Story 15.11: Design & Doc Reconciliation (Epics 8–15) *(widened from "Epics 8–10" 2026-10-25)*

As the next agent to open these documents,
I want `gdd.md`, `game-architecture.md`, `DESIGN.md`, the ledger and the trackers to say what Epics 8, 9 and 10 actually built,
So that I never build a draw-pile counter because a sentence Eric retired is still standing.

**The Story 7.6 pattern (AR63).** This is the LAST story of the run and it pays every correction the three epics (8, 9, 10) accrued — including whatever Epic 9's tuning pass moved in `CONFIG` and map generation.

**Acceptance Criteria:**

**Given** Epics 8 through 13 landed
**When** the reconciliation runs
**Then** the UX pass's "corrections owed upstream" are written into `gdd.md` and `game-architecture.md` with dated supersession stamps: **the 2026-09-21 Sprint Change Proposal's re-cut** (decks retired, the common pool and its tilt, the gun pick, the three class Shifts, missile / monitor / heat seeking cut, the class designations, the retired match pool) reconciled across `gdd.md`, `catalog-v3.md`, `game-architecture.md` (the deck door and `checkDeck` amendment already ledgered at `deferred-work.md:1843`, now also the `gun` seat) and the `DESIGN.md` flags in the proposal's §4.5; the draw-pile counter DELETED (GDD deck model § / E8 story 3; D22's `OwnShip.deckLeft` off the wire); results = final LOADOUT, brought/drawn/taken history-only; ARMOR / SPEED / TURNING / DECK GUN start at Tier I equipped (catalog R14 wording); deck NAMES allowed (forge/GDD "Rejected" list; D12 `decks.name`); COPIES acquired per copy (GDD § Account progression; D12 `unlocks`; `matchesToCatalog` over 114 cards); the standalone `/decks` route gone (E9 story 3; `deckEditor.ts` + `classSelect.ts` merged); the dev/staging host account-only; keyboard-only out of scope (NFR wording); Sticky Keys accepted (AR63)
**And** this run's own rulings are written back the same way: NO FRIENDLY FIRE retires FR7's outrun law and the D25 non-exempt readings; the pre-queue legality gate supersedes D18's door-first framing; "starter" → `DEFAULT` in copy; key rebinding IN (AR17 / UX-DR31 reversed); the free auto-heal's actual mechanism recorded; `shield-ring` retired from DESIGN.md; the party-round wording fixes (AR63)
**And** every ledger thread named RESOLVED in AR59–AR62 is stamped in `deferred-work.md` with its closing story; every thread CARRIED that a story parked is stamped with where it now lives; the Story 7-7 revival brief gains the account-API CORS line (`deferred-work.md:1817`)
**And** `sprint-status.yaml` and `gds-workflow-status.yaml` carry their one-line stamps for Epics 8–10 (status, date, cycle, PV range, pointer) — never narrative; `epic-8-` through `epic-15-context-amendments.md` hold the rulings; `docs/key-decisions.md` gains the E8/E9/E10 entries in the house style (CLAUDE.md itself is frozen — Eric 2026-09-14)
**And** `DESIGN.md`'s `components:` marks the 18 added tokens BUILT (minus `shield-ring`, retired), the 4 retired tokens gone, and the ratified mocks stamped; `EXPERIENCE.md`'s Journey C loses its `[ASSUMPTION]` tags where Eric redlined them
**And** no code changes; `npm run check` green; both trackers diffed against the previous story's PR to prove the stamp rule held.
