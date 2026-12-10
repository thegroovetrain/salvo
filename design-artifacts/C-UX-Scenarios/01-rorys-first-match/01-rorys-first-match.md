---
design_intent: S
design_status: specified
---

# 01: Rory's First Match

**Project:** Hullcracker.io website
**Created:** 2026-12-05
**Method:** Whiteport Design Studio (WDS) · Suggest mode, approved by Eric 2026-12-05

---

## Transaction (Q1)

**What this scenario covers:**
Get from a link to a good match with nothing in the way, and want another.

---

## Business Goal (Q2)

**Goal:** Players come back
**Objective:** share of new players who start a second match after their first (GA4, from launch). Objectives are unranked (Eric).

---

## User & Situation (Q3)

**Persona:** Rory the Royale Regular (Primary)
**Situation:** an evening at the desk on mouse and keyboard, scrolling Reddit between games of something else.

---

## Driving Forces (Q4)

**Hope:** a good naval fight in the next minute.

**Worry:** a sign-up form or a video ad between them and the game.

---

## Device & Starting Point (Q5 + Q6)

**Device:** Desktop
**Entry:** clicks a Reddit post about a naval battle royale in the browser and lands on the front page.

---

## Best Outcome (Q7)

**User Success:**
In a live match from PLAY, then Let's go, after landing: no account, no ad, no setup; afterwards presses PLAY again.

**Business Success:**
A counted first match followed by a counted second match: the vision's test, passed.

---

## Shortest Path (Q8)

1. **Front** — sees what the game is in one line over a real capture, PLAY in the top bar; presses PLAY, keeps Casual · Solo in the queue modal (2.2) and presses Let's go (no account).
2. **Game page** — plays the match to its end.
3. **Ad break** — this time the marble bag draws an ad: a full-screen break *after* the match; it ends on the front page, and Rory presses PLAY again ✓

**Eric 2026-12-07:** results are both: the in-game card stays, and a site results page exists outside this path. After the ad break the player returns to wherever they were before the match (front page here; front page always after a custom lobby).

---

## Trigger Map Connections

**Persona:** Rory the Royale Regular (Primary)

**Driving Forces Addressed:**
- ✅ **Want:** into a good match fast
- ❌ **Fear:** sign-up walls
- ❌ **Fear:** ad overload (never an ad before a match; the marble bag caps them after)

**Business Goal:** Players come back (second-match share)

---

## Scenario Steps

| Step | Folder | Purpose | Exit Action |
|------|--------|---------|-------------|
| 01.1 | `1.1-front/` | Understand what the game is and start a match: PLAY, then Let's go | Presses PLAY in the top bar's play slot, then Let's go |
| 01.2 | `1.2-game-page/` | Play the match (in-game UI is gds-ux; only the way in and out are site scope) | The match ends |
| 01.3 | `1.3-ad-break/` | Sit through a capped break after the match, back on the page left | Break ends; presses PLAY again ✓ |

**First step** (01.1) includes full entry context (Q3 + Q4 + Q5 + Q6).
**On-step interactions** (that don't leave the step) are documented as storyboard items within each page spec.
