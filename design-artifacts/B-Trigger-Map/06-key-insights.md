# Key Insights & Strategic Implications

> How the Trigger Map informs design and development decisions

**Document:** Trigger Map — Key Insights
**Created:** 2026-12-04
**Status:** COMPLETE. Patterns confirmed by Eric in Workshop 3; focus confirmed in Workshop 4.

---

## The Flywheel: Players Who Come Back Drive Everything

The objectives are **unranked** (Eric: a gate, a rate and a consequence), so the template's Priority 1 / 2 / 3 tiers are not used. They connect as a loop:

- **🔓 Ads approved (the gate):** the site earns without annoying anyone, so the servers stay paid. Pending; reapply around 2026-12-11.
- **🔁 Players come back (the rate):** a fast, fair, wall-free first match naturally leads to a second. Tracked from launch; no target until there's data.
- **🏆 Ranked fills (the consequence):** returning players make all-human ranked queues fire, so skill shows. That is a reason to come back, which feeds the rate.

---

## Primary Development Focus

1. **Make Rory's second match happen:** everything in "no waiting, no walls" serves the vision's real test.
2. **One press, from anywhere:** the pinned strip and one-press Play are the site's spine.
3. **A way to learn:** the guide is the most important reading page; it answers four personas at once.
4. **Show Wes there's no catch:** no pay-to-win, no grind and real depth, visible on the front page.
5. **Let people bring people:** the invite link or code, working the first time, for friends (Rory, Casey) and audiences (Sasha).

---

## Critical Success Factors

- **No waiting:** Play to match in as few steps as possible; a long ranked wait made livable by reading (the queue survives page changes).
- **No walls:** guests play Casual and Vs AI with no account; never an ad before a match.
- **Signs of life:** live counts near Play, shown honestly even when small.
- **Proof of depth:** the sensor game shown in real current-build captures, not claimed.
- **Ranked must fire:** the biggest risk on the map. At about 20 online an all-human queue may never fire (open forge risk), and then a top feature becomes the top fear (dead lobbies).

---

## Cross-Group Patterns (Workshop 3, confirmed)

**Shared**
- **Waiting is the enemy.** Rory: dead lobbies. Casey: waiting. Sasha: dead air. The strongest fear on the map.
- **Playing with people you know.** Rory, Casey, Sasha (viewers). Served by the invite link or code.
- **Being able to follow it.** Rory: no way to learn. Casey: too much to learn, get it at a glance. Sasha: confusing to watch.
- **Skill shows.** Rory: get better. Wes: win by skill. Sasha: look skilled.

**Only one persona**
- Wes: pay-to-win and grind suspicion. Sasha: the game dies on them. Casey: stop anytime.

**Tensions, and what already settles them**
| Tension | Between | Settled by |
|---|---|---|
| Depth against simplicity | Wes "too shallow" ↔ Casey "too much to learn" | Positioning: "simple to get into, real depth; a high skill ceiling, but not too high" |
| Skill against getting stomped | Rory, Wes, Sasha ↔ Casey | Vs AI and Casual as the soft way in; Ranked opt-in |
| Ads against ad overload | Objective 1 ↔ Rory, Casey | The marble bag: after matches only, rate-capped; game page ad-free; no-ads package |
| Accounts against sign-up walls | Ranked ↔ Rory, Sasha's viewers | Guests play Casual and Vs AI with no account |

---

## Design Implications

### Pinned strip (ship · mode · PLAY), every page
- **Must:** sit in the same place on every page; one press starts the last-used choice. *(Rory: match fast. Casey: quick. Sasha: dead air.)*
- **Must:** keep the queue alive across page changes. *(Rory: dead lobbies made livable.)*
- **Must:** live counts near Play. *(Rory: dead lobbies. Sasha: the game dies.)*

### Front page
- **Must:** say what the game is in one line beside a real capture. *(Casey: at a glance. Sasha: something new.)*
- **Must:** answer pay-to-win, shallowness and grind in the first screen, in the terse voice. *(Wes: all three fears.)*
- **Must:** lead into the quick guide. *(Rory: no way to learn.)*
- **Must not:** ask for an account, or add first-visit popups or toasts (forge ruling).

### Guide
- **Must:** how to play, controls, and every ship on one page; the big ship window shows the same content. *(Rory, Casey, Wes, Sasha.)*
- **Must:** be the natural place to read while queued. *(Rory: dead lobbies.)*
- **Should:** show the depth of the sensor game. *(Wes: too shallow; the hunt.)*

### Play dialog
- **Must:** one kind (Ranked, Casual or Vs AI), then tick sizes; Vs AI and Casual visible as soft ways in. *(Casey: getting stomped.)*

### Invite link / join code
- **Must:** work the first time, with no account, straight into the waiting room. *(Sasha: viewers can't get in. Rory, Casey: friends.)*

### Ads
- **Must:** after a match only (the marble bag), never before one, never on the game page, nothing before approval. *(Rory: ad overload. Casey: an ad before playing.)*

### News
- **Should:** show the game is alive, in the solo dev's voice, "when there's news". *(Sasha: the game dies.)*

### Trust pages (About, Contact, Privacy, Terms)
- **Must:** exist and be reachable from every footer; a readable email address. *(Objective 1: ads approved. No persona drives them.)*

---

## Emotional Transformation Goals

These are design targets in each persona's voice, **not site copy**.

- 🎯 **Rory:** "I pressed Play and was in a good match. I'm getting better, and my friends are in the next one."
- ☕ **Casey:** "I got it in one look, had a good moment in a minute, and nobody stomped me."
- ⚓ **Wes:** "No catch. Skill decides, the hunt is real, and nobody bought their way ahead."
- 🎥 **Sasha:** "My viewers got in from one code, and every match had something worth clipping."

---

## Design Focus Statement (Workshop 4, confirmed)

**Primary:** Rory · **Secondary (equal):** Casey, Wes, Sasha

**Must address:** (1) no waiting · (2) no walls · (3) a way to learn · (4) play with people you know.
**Should address:** (5) no pay-to-win or grind, said plainly · (6) skill shows · (7) a soft way in · (8) looks alive.
**Could address:** (9) show the hunt.

---

## Development Phases (from the forge's rulings, not new decisions)

- **Before the traffic push:** the pinned strip, one-press Play and the play dialog; Casual solo, Vs AI, and Ranked with accounts (Discord + Google); invite link / join code into a private-match waiting room; front, guide, news and trust pages; ad slots designed in but empty until approval.
- **Later:** duo and trio queues; a lasting party with team modes; records (leaderboard, profile, match pages) once the result store exists; the no-ads package and the cosmetics store; a live matches board; more languages when data says so.

---

## Related Documents

- **[00-trigger-map.md](00-trigger-map.md):** visual overview and navigation
- **[01-business-goals.md](01-business-goals.md):** vision, objectives, flywheel
- **[02-rory-the-royale-regular.md](02-rory-the-royale-regular.md):** primary persona
- **[03-casey-the-coffee-break-casual.md](03-casey-the-coffee-break-casual.md)** · **[04-wes-the-weary-warships-vet.md](04-wes-the-weary-warships-vet.md)** · **[05-sasha-the-streamer.md](05-sasha-the-streamer.md)**
- **[feature-impact-analysis.md](feature-impact-analysis.md):** feature priorities
- **[dialog/workshop-log.md](dialog/workshop-log.md):** the workshop record

---

_Back to [Trigger Map](00-trigger-map.md)_
