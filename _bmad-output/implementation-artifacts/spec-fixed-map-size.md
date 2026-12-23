---
title: 'The map is one fixed size'
type: 'refactor'
created: '2026-12-21'
status: 'done'
baseline_revision: 'edc3dc6f'
context: []
warnings: []
---

## Intent

Eric (2026-12-21): the map is a fixed size and does not depend on player count; the formula that could scale it was supposed to be deleted long ago. Epic-14 amendment 5.

## Built

- Deleted `CONFIG.map.capRef` and `mapRadius()`; the ocean radius is `CONFIG.map.baseRadius`.
- `generateMap(seed)` and `new World(seed, zoneCfg, opts)` no longer take a player count.
- `WelcomeMsg` loses `playerCap` (its only reader was the client's map build). `PROTOCOL_VERSION` 127 → 128.
- Tests that built oceans of other sizes now run on the real one; the scaling test is deleted.

## Verification

- 12 maps hashed before and after: identical, height field included.
- Lint, every type-check, and the shared, meta, client and server suites.
