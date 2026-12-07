---
design_intent: S
design_status: specified
---

# 03: Sasha Opens a Lobby

**Project:** Hullcracker.io website
**Created:** 2026-12-05
**Method:** Whiteport Design Studio (WDS) · Suggest mode, approved by Eric 2026-12-05

---

## Transaction (Q1)

**What this scenario covers:**
Open a private match and get viewers into it from one code.

---

## Business Goal (Q2)

**Goal:** Players come back
**Objective:** second-match share; a wave of new players in one match, each a counted first match. Objectives are unranked (Eric).

---

## User & Situation (Q3)

**Persona:** Sasha the Streamer (Secondary)
**Situation:** live on stream at the desk, wanting to play with viewers.

---

## Driving Forces (Q4)

**Hope:** viewers and Sasha in one match within a minute.

**Worry:** viewers stuck outside while the stream goes quiet.

---

## Device & Starting Point (Q5 + Q6)

**Device:** Desktop (viewers too: the game needs one)
**Entry:** already on the site mid-stream; opens the Play dialog and uses its private lobby part (Eric 2026-12-07; was a Lobbies menu item).

---

## Best Outcome (Q7)

**User Success:**
A match full of viewers who joined from one code, no one signed up, started on stream without dead air.

**Business Success:**
A wave of new players in one match, each a counted first match.

---

## Shortest Path (Q8)

1. **Play dialog, Private lobby tab** (2.2) — Sasha presses PLAY, opens the Private lobby tab and presses Create; a new lobby opens with Sasha as host.
2. **Lobby** (3.4, `/lobby/CODE`) — Sasha shares the code or the invite link on stream. Viewers join from the Private lobby tab (type the code, Join) or straight from the invite link, as guests; the berths fill; Sasha starts the match ✓

**Eric 2026-12-07:** the path is two steps: the Play dialog's Private lobby tab (Create, or Join by code) → the lobby page. 3.1 Lobbies home, 3.2 Create lobby and 3.3 Join by code are folded into that tab; there is no Lobbies menu item, no `/lobbies` page and no public lobby list. The lobby page `/lobby/CODE` is also the invite link.
This supersedes the 2026-12-05 call (lobbies as their own pages, kept out of the play dialog, with a public list). Create-with-code and join-by-code exist on today's site and are kept.
**Resolved 2026-12-07:** lobby settings live on the lobby page (as today); no public list; an invite link lands straight in the lobby.

---

## Trigger Map Connections

**Persona:** Sasha the Streamer (Secondary); viewers arrive as Rory or Casey

**Driving Forces Addressed:**
- ✅ **Want:** play with viewers
- ❌ **Fear:** viewers can't get in
- ❌ **Fear:** dead air

**Business Goal:** Players come back

---

## Scenario Steps

| Step | Folder | Purpose | Exit Action |
|------|--------|---------|-------------|
| 03.1 | `../02-rory-queues-ranked/2.2-play-dialog/` (Private lobby tab) | Create a lobby (Sasha) or join one by code (viewers) | Create or Join → the lobby page |
| 03.2 | `3.4-lobby/` | Wait together until the match starts; viewers may arrive by invite link | Sasha starts the match ✓ |

Folders `3.1-lobbies-home/`, `3.2-create-lobby/`, `3.3-join-by-code/` hold only a "Removed 2026-12-07" note and their mocks (history).

**Storyboard:** the lobby filling (03.4) is documented as on-page states.
