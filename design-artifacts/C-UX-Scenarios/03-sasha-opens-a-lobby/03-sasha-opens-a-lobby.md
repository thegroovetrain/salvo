---
design_intent: S
design_status: not-started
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

1. **Lobbies home** — chooses Create.
2. **Create lobby** — creates a private lobby; gets the code and link.
3. **Join by code** — a viewer, on their own screen, types the code from chat as a guest.
4. **Lobby** — viewers fill in; Sasha starts the match ✓

**Eric 2026-12-05:** custom lobbies (create with a join code, join by code, a list of public matches) are their own set of pages, kept out of the quick Play button and play dialog. Create-with-code and join-by-code exist on today's site and are kept.
**Open for Phase 4:** the lobby settings on Create; the public list on Lobbies home (not on this path); how an invite link lands (straight into the lobby).

---

**Eric 2026-12-07:** the path is now two steps: the Play dialog's Private lobby tab (Create, or Join by code) → the lobby page. 3.1 Lobbies home, 3.2 Create lobby and 3.3 Join by code fold into that tab (2.2); there is no Lobbies menu item.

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
| 03.1 | `3.1-lobbies-home/` | Find where custom matches live | Chooses Create |
| 03.2 | `3.2-create-lobby/` | Create a private lobby and get a code and link | Shares the code; a viewer takes it to Join by code |
| 03.3 | `3.3-join-by-code/` | A viewer gets in from the code, as a guest | Enters the code; lands in the lobby |
| 03.4 | `3.4-lobby/` | Wait together until the match starts | Sasha starts the match ✓ |

**Storyboard:** the lobby filling (03.4) is documented as on-page states.
