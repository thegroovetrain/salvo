---
title: 'Twelve players a match'
type: 'feature'
created: '2026-12-22'
status: 'done'
baseline_revision: '7717983d'
context: []
warnings: []
---

## Intent

Eric (2026-12-22): *"lets just go ahead and adjust the game to 12 players in solo."* Twelve splits evenly into duos and trios later. Epic-14 amendment 6.

## Built

- `PLAYER_CAP` 16 → 12 (`shared/src/lobbyRules.ts`); `CONFIG.match.fillTo` (harness only) 16 → 12. Everything else reads the cap: queue, Vs AI, bot fill, lobby berths, spawn slots, room size.
- `PROTOCOL_VERSION` 128 → 129: the client reads the cap.
- The lobby page's design spec says twelve berths, two columns of six.

## Verification

- Lint, every type-check, and the shared, meta, client and server suites.
- The test-stack smokes (stack, queue, lobby, solo, match) and a look at the lobby page.
