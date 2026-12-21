---
title: 'How to Play, rewritten with Eric (and the game changes it asked for)'
type: 'content'
created: '2026-12-21'
status: 'done'
baseline_revision: '1c8f6d80'
context: []
warnings: []
---

## Intent

**Problem:** The site's How to Play page was agent-written: a grab bag of facts, numbers that go stale with balance, sections a new player never reaches in that order, and no pictures of the screens it talks about.

**Approach:** Eric and the agent went through it in chat, section by section. Eric set the outline, wrote or approved every line, and picked every picture. Where the game itself stood in the way of an honest screenshot or a consistent word, the game changed.

## What was decided (epic-13 amendments 61-69)

- **The page** (61): a briefing for brand-new players, in the order they play: intro, Pick your ship, Hit Play, The screen, Pick your first upgrade, Set sail (Steering, Camera, Sight and radar, Crates and supply drops, Taunt), Fight (Guns, Weapons, Abilities, Ramming and running aground, Sinking), Level up (Earning experience, Spending levels, What upgrades do), Survive. No hard numbers but Eric's own (16:00, "a minute later"). No controls cheat sheet: each control is taught where it is used.
- **Pictures** (62-64, 66, 68): real captures from the dev stack at 1920x1080, labeled in style B (white outline + white number badge, baked into the image). Ship select (8 labels), the Play window (3), the pre-match HUD (16: You, Aiming Reticle, Upgrade Selection, Match Status, ... Experience Bar), a zoomed-out radar frame, one supply-drop zone, and the XP crate and wreck as the game's own `drawCrate` draws them. Pictures stay at column width. Steering, Camera, Pick your first upgrade and Islands have none (Eric).
- **Words the game now uses:** "Special" is **Command Ability** (66), "Horn" is **Taunt** (69), the Play dialog's captions are **Queue Type** and **Team Size** with nothing moved (65).
- **The countdown** (67, 68): the reticle and aim preview show at the held start line (no denial pulses); the storm plane is drawn around the opening ring before go-live; the panels no longer dim; the mid-screen MATCH STARTING / ALL STATIONS LOCKED / big numeral are gone; the Match Status bar shows through the countdown, clock held at T+00:00, ring slot reading MATCH STARTS IN m:ss.

## Built

- `client/content/guide/how-to-play.md` (the page), `client/content/guide/specials.md` -> `command-abilities.md`, pictures in `client/public/site/guide/`, `.prose img` fits the column.
- `client/src/site/copy.ts`, `site/play/dialog.ts` (captions), `site/picker/view.ts` and `settings/window/copy.ts` (Command Ability, Taunt).
- `client/src/game/ownRender.ts`, `render/zone.ts`, `game/renderAlive.ts` (reticle + storm pre-match), `game/matchChrome.ts`, `ui/phase.ts`, `game/consoleHud.ts`, `game/inputHooks.ts` (countdown in the bar, no dim).
- Tests changed with the rulings: `zone.test.ts` (idle draws the plane, never the mark), `phaseUx.test.ts` (the countdown draws nothing mid-screen), `seo.test.ts` (a content page may load its own `/site/` pictures, nothing else).

## Verification

- Every measured Play dialog row sits exactly where it sat on `development` (kinds 297.5, ticks 402, Difficulty 498.5, Let's go 572.5 at 1920x1080).
- The pre-match HUD picture is a real countdown frame showing the reticle, the storm, REDRAW and MATCH STARTS IN together.
- `npm run check:changed` before the PR.
