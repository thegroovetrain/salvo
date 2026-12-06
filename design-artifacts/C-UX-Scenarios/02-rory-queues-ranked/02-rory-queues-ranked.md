---
design_intent: S
design_status: not-started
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
**Entry:** types hullcracker.io and lands on the front page; the strip still shows the last choice (Casual solo).

---

## Best Outcome (Q7)

**User Success:**
Queued for Ranked, learned a ship while waiting, and the match started straight from the guide; the queue place never lost.

**Business Success:**
A new account, a ranked queue that fires, and a time-to-fire recorded.

---

## Shortest Path (Q8)

1. **Sign-in** — from the top menu (right), signs in with Discord; back on the front page.
2. **Play dialog** — opens it from the label beside Play, picks Ranked (solo); queued, the strip shows the search time.
3. **Guide** — opens it from the top menu and reads while waiting.
4. **Big ship window** — opens one ship to read it in full; the match is found mid-read and Rory goes into it ✓

**Eric 2026-12-05:** sign-in is not in the play dialog; it lives in the top menu.
**Open for Phase 4:** what a guest sees for Ranked in the play dialog (Ranked needs an account).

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
| 02.1 | `2.1-sign-in/` | Get an account (Discord or Google) for Ranked | Signed in, back on the front page; opens the label beside Play |
| 02.2 | `2.2-play-dialog/` | Pick Ranked (solo) and queue | Queued; selects Guide in the top menu |
| 02.3 | `2.3-guide/` | Read while the queue runs | Opens one ship in the big ship window |
| 02.4 | `2.4-big-ship-window/` | Read one ship in full | Match found mid-read; into the match ✓ |

**Storyboard:** the queue state (strip shows search time) persists across 02.2 → 02.3 → 02.4.
