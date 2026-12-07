---
design_intent: S
design_status: specified
---

# 02: Rory Queues Ranked

**Project:** Hullcracker.io website
**Created:** 2026-12-05
**Method:** Whiteport Design Studio (WDS) · Suggest mode, approved by Eric 2026-12-05

---

## Transaction (Q1)

**What this scenario covers:**
Get into a ranked queue and spend the wait well, without losing the place in it.

---

## Business Goal (Q2)

**Goal:** Ranked fills (also feeds Players come back)
**Objective:** how long an all-human ranked queue takes to fire, and how often it fires. Objectives are unranked (Eric).

---

## User & Situation (Q3)

**Persona:** Rory the Royale Regular (Primary)
**Situation:** back for another evening at the desk after a few Casual matches, wanting matches that count.

---

## Driving Forces (Q4)

**Hope:** a match where skill counts.

**Worry:** sitting in an empty queue forever.

---

## Device & Starting Point (Q5 + Q6)

**Device:** Desktop
**Entry:** types hullcracker.io and lands on the front page; the top bar's play slot shows PLAY.

---

## Best Outcome (Q7)

**User Success:**
Queued for Ranked, learned a ship while waiting, and the match started straight from the guide; the queue place never lost.

**Business Success:**
A new account, a ranked queue that fires, and a time-to-fire recorded.

---

## Shortest Path (Q8)

1. **Sign-in** — clicks the person icon at the right of the top bar; the sign-in panel drops under it; signs in with Discord; the panel closes and the page never changes.
2. **Play dialog** — presses PLAY; on the Matchmaking tab picks Ranked (Solo) and presses Let's go; queued, the play slot shows "Searching" + the timer.
3. **Guide** — opens it from the top bar's Guide menu and reads while waiting; opens one ship's page (`/guide/ships/<ship>`); the match is found mid-read and Rory goes into it ✓

**Eric 2026-12-05:** sign-in is not in the play dialog; it lives in the top menu.
**Resolved (Eric 2026-12-06):** a guest sees Ranked greyed out, not pickable (2.2).
**Removed (Eric 2026-12-06):** the Big ship window (2.4); the guide's read-only ship pages replace it.

---

## Trigger Map Connections

**Persona:** Rory the Royale Regular (Primary)

**Driving Forces Addressed:**
- ✅ **Want:** get better
- ✅ **Want:** into a good match fast
- ❌ **Fear:** dead lobbies (the wait made livable by reading; the queue survives page changes)
- ❌ **Fear:** no way to learn (the guide while queued)

**Business Goal:** Ranked fills (time to fire, how often)

---

## Scenario Steps

| Step | Folder | Purpose | Exit Action |
|------|--------|---------|-------------|
| 02.1 | `2.1-sign-in/` | Get an account (Discord or Google) for Ranked | Signed in; the panel closes, the page is unchanged; presses PLAY |
| 02.2 | `2.2-play-dialog/` | Pick Ranked (solo) and queue | Queued; selects Guide in the top bar menu |
| 02.3 | `2.3-guide/` | Read while the queue runs, ending on a ship page | Match found mid-read; into the match ✓ |

**Storyboard:** the queue state (the play slot shows "Searching" + timer) persists across 02.2 → 02.3 and every guide page.
