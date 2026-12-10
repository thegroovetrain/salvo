# Product Brief: Hullcracker.io website

**Owner:** Eric · **Agent:** Saga (WDS Phase 1) · **Date:** 2026-12-04
**Scope:** the whole website around the game. The in-game UI is out of scope (gds-ux).
**Inputs:** `_bmad-output/forge/website-ux-shape/forged-idea.md` (HARDENED 2026-12-04) and the Phase 1 dialog in `dialog/`.

---

## Strategic Summary

Hullcracker is the game Eric wanted to play: a naval battle royale that is quick to play in a browser. The website exists to put it in front of the people who will want it too and get them into a match fast.

Its players come from browser games and battle royales. They arrive from a Reddit post, a search or a video, often on a phone, and they have been burned by ad overload, sign-up walls, dead lobbies and deep games with no way to learn. The site answers that with one structural idea: there is no play page. Play and the ship are pinned on every page; everything underneath is for reading, which is what makes the long all-human ranked wait livable.

It earns without annoying anyone: rate-capped ads between matches, a paid no-ads package, and later a cosmetics-only store. Ships are earned by playing, never bought. Success is ad approval, players coming back for a second match, and a ranked queue that fills.

## Vision

The website exists to get people into Hullcracker, the quick browser naval battle royale Eric wanted to play, by putting it in front of the people who will want it too and getting them into a match fast. Play is one press away on every page; the rest of the site is for reading. The real test is people coming back for another match.

## Positioning

For battle royale players, casual players, browser-game fans (OpenFront) and World of Warships players tired of the grind, Hullcracker is a naval battle royale in the browser that is simple to get into, with real depth: a high skill ceiling, but not too high. Unlike World of Warships, it has no pay-to-win and no grind. Ships are earned by playing; money buys only cosmetics, never progression or power.

| Component | |
|---|---|
| Target | browser-game fans who like battle royales (primary); casual players; World of Warships players |
| Need | naval combat that is quick and fair to get into |
| Category | naval battle royale in the browser |
| Key benefit | simple to get into, real depth |
| Differentiator | the sensor game; no pay-to-win, no grind |

## Product Concept

**No play page.** Play and the ship sit in the same place on every page; the pages underneath are for reading.

- One press on Play starts the last-used choice (Casual solo the first time). A label beside Play shows the choice and opens the play dialog: one kind (Ranked, Casual or Vs AI), then tick sizes inside it.
- Built for the long wait: Ranked is all humans however long it takes, so a queued player keeps reading (guide, news, later profile) and the match starts from wherever they are.
- Friends, first build: invite link or join code into a waiting room for one private match.

The full set of rulings is in the forged idea.

## Target Users

**Primary: a browser-game fan who likes battle royales.** Plays .io games like OpenFront and knows "last one standing".

- **When:** a quick match on a break; a long evening at the desk on mouse and keyboard; with friends after a link is dropped in Discord.
- **How they find us:** Reddit and Discord posts, search, videos and streamers.
- **What drives them away elsewhere:** ad overload (agar.io: a video ad before nearly every game), sign-up walls, dead lobbies, no way to learn.
- **What they want:** into a good match fast, get better, play with friends.

**Secondary:** casual players who want something fun and quick; World of Warships players who want naval combat without the grind and pay-to-win.

## Business Model

B2C, free to play. The player is the only user and the only payer.

- **Ads:** a full-screen break between matches, rate-capped by a "marble bag" (Eric's example: 5 marbles, 2 black; draw after each match, black means an ad, refill only when empty), so never an ad every game and never before a match. About one unit on most reading pages. The game page has no ads. No units show before approval.
- **No-ads package:** sold in some form (form open).
- **Cosmetics store:** with accounts, later. Cosmetics only; ships are earned by playing.
- **Donations or Patreon:** possible.
- **No portal distribution.** Eric keeps the game and the servers.

## Success Criteria

Unranked: they are a gate, a rate and a consequence, not rivals. No targets until there is data.

1. **Ads approved:** AdSense / H5 Games approval for hullcracker.io (yes/no).
2. **Players come back:** share of new players who start a second match after their first, tracked from launch.
3. **Ranked fills:** time for an all-human ranked queue to fire, and how often it fires, tracked once Ranked exists.

## Competitive Landscape

| Alternative | What it does well | Where it falls short |
|---|---|---|
| World of Warships | deep naval fantasy | install, grind, pay-to-win |
| Other battle royales | the genre | not naval, not in a tab |
| .io games (OpenFront) | instant play in a tab | shallower, not naval |
| Doing nothing | already installed | loses only if the first match is fast and they want a second |

**Unfair advantage:** the sensor game (two-tier fog: true-sight bubble plus a rotating radar sweep with terrain shadows; hunting and hiding are the game) and a naval battle royale in a tab.
**Reality check:** the format can be copied; the sensor game is the moat.

## Constraints & Context

- **Timeline:** no ship date. H5 Games ads approval pending; Eric may have to reapply if it is not approved by about 2026-12-11. Casual solo, Vs AI and Ranked with accounts exist before the traffic push.
- **Budget:** solo, self-funded; about $75/mo for the dev stack plus a $25 production server. *Flexible if the design needs it.*
- **Technical:** static HTML + TypeScript via Vite; the served HTML is the page and JS only adds. Three services: static Portal, Meta API, game servers. Render now, Vultr later through the same Docker images. Google ad-program rules apply. *Build approach flexible if the design needs it; the three-service split stays.*
- **Platform:** responsive web, desktop-first. Reading pages (front, guide, news) also work on phones; the game is desktop-only (mouse + keyboard). No install, no native app.
- **Brand and craft:** the game's DESIGN.md exists (how the site relates to it is decided in the Visual Direction steps). American spelling, terse labels, no tiny text, layout held by flex/grid flow (no absolute positioning).

## Tone of Voice

**For UI labels and system messages.**

1. **Terse:** the bare word that names the thing. Players are not stupid.
2. **Plain:** no slang or nicknames ("torpedo", never "fish"); explanations live in the guide, not in labels.
3. **Naval tension, playful wrapper:** "Silly Is Sanctioned". The tension is real; a light touch around it is allowed.

| Where | Not us | Us (illustrative, not site copy) |
|---|---|---|
| Button | "Start your adventure!" | "PLAY" |
| Queue | "Hang tight, finding worthy foes!" | "Searching 1:42" |
| Error | "Oops! Something went wrong 😢" | "Server full. Retrying." |
| Empty | "Nothing here yet! Go make history!" | "No matches yet." |

---

**Status:** Product Brief complete (steps 01–12). Content & Language, Visual Direction and Platform Requirements follow in Phase 1 (steps 13–36).
**Next phase after Phase 1:** Trigger Mapping (Phase 2).
**Last updated:** 2026-12-04
