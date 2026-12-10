# Trigger Map: Hullcracker.io website

> Connect business goals to user psychology — why people act, not just what they do.

**Created:** 2026-12-04
**Author:** Eric (workshops facilitated by Saga, WDS Phase 2)
**Mode:** Workshop — every goal, persona and force came from Eric's answers; the workshop record is [dialog/workshop-log.md](dialog/workshop-log.md)
**Methodology:** Based on Effect Mapping (Balic & Domingues), adapted for WDS

---

## Trigger Map Visualization

```mermaid
%%{init: {'theme':'base', 'themeVariables': { 'fontFamily':'Inter, system-ui, sans-serif', 'fontSize':'14px'}}}%%
flowchart LR
    %% Business Goals (Left)
    BG0["<br/>🌟 VISION<br/><br/>Get people into Hullcracker<br/>In front of those who want it<br/>Into a match fast<br/>Play one press away, rest for reading<br/>The test: they come back<br/><br/>"]
    BG1["<br/>📊 OBJECTIVES (UNRANKED)<br/><br/>Ads approved: yes or no<br/>Players come back: 2nd-match share<br/>Ranked fills: time to fire, how often<br/>No targets until there is data<br/><br/>"]

    %% Central Platform
    PLATFORM["<br/>⚓ HULLCRACKER.IO<br/><br/>Naval battle royale in the browser<br/><br/>From an install, a grind and a wallet<br/>to one press in a tab,<br/>a fair fight that rewards skill,<br/>and a reason to play again<br/><br/>"]

    %% Target Groups (Right)
    TG0["<br/>🎯 RORY THE ROYALE REGULAR<br/>PRIMARY TARGET<br/><br/>Adult gamer or student<br/>Plays big BRs, .io games, naval games<br/>Breaks, evenings, with friends<br/>Finds games on Reddit, Discord, video<br/><br/>"]
    TG1["<br/>☕ CASEY THE COFFEE-BREAK CASUAL<br/>SECONDARY TARGET<br/><br/>Bored, low-commitment or lapsed<br/>Phone games, browser game sites<br/>Plays whatever friends play<br/><br/>"]
    TG2["<br/>🚢 WES THE WEARY WARSHIPS VET<br/>SECONDARY TARGET<br/><br/>World of Warships veteran or quitter<br/>30s to 50s, evenings at a desk<br/>Tired of grind and pay-to-win<br/><br/>"]
    TG3["<br/>🎥 SASHA THE STREAMER<br/>SECONDARY TARGET<br/><br/>Small streamer or big creator<br/>Or YouTube video maker<br/>Needs a game to grow on<br/><br/>"]

    %% Driving Forces (Far Right)
    DF0["<br/>🎯 RORY'S DRIVERS<br/><br/>WANTS<br/>✅ Into a good match fast<br/>✅ Get better<br/>✅ Play with friends<br/><br/>FEARS<br/>❌ Dead lobbies<br/>❌ Ad overload<br/>❌ No way to learn<br/><br/>"]
    DF1["<br/>☕ CASEY'S DRIVERS<br/><br/>WANTS<br/>✅ A good moment fast<br/>✅ Play with friends<br/>✅ Get it at a glance<br/><br/>FEARS<br/>❌ Getting stomped<br/>❌ Waiting<br/>❌ Too much to learn<br/><br/>"]
    DF2["<br/>🚢 WES'S DRIVERS<br/><br/>WANTS<br/>✅ Naval combat<br/>✅ Win by skill, not money<br/>✅ The hunt<br/><br/>FEARS<br/>❌ Pay-to-win<br/>❌ Too shallow<br/>❌ Another grind<br/><br/>"]
    DF3["<br/>🎥 SASHA'S DRIVERS<br/><br/>WANTS<br/>✅ Moments to show<br/>✅ Something new<br/>✅ Look skilled<br/><br/>FEARS<br/>❌ Dead air<br/>❌ The game dies on them<br/>❌ Confusing to watch<br/><br/>"]

    %% Connections
    BG0 --> PLATFORM
    BG1 --> PLATFORM
    PLATFORM --> TG0
    PLATFORM --> TG1
    PLATFORM --> TG2
    PLATFORM --> TG3
    TG0 --> DF0
    TG1 --> DF1
    TG2 --> DF2
    TG3 --> DF3

    %% Styling
    classDef businessGoal fill:#f3f4f6,color:#1f2937,stroke:#d1d5db,stroke-width:2px
    classDef platform fill:#e5e7eb,color:#111827,stroke:#9ca3af,stroke-width:3px
    classDef targetGroup fill:#f9fafb,color:#1f2937,stroke:#d1d5db,stroke-width:2px
    classDef drivingForces fill:#f3f4f6,color:#1f2937,stroke:#d1d5db,stroke-width:2px

    class BG0,BG1 businessGoal
    class PLATFORM platform
    class TG0,TG1,TG2,TG3 targetGroup
    class DF0,DF1,DF2,DF3 drivingForces
```

The diagram shows each persona's **top 3** wants and fears (Eric picked them). The full sets are in the persona documents.

---

## Summary

**Primary target:** 🎯 **Rory the Royale Regular**. Rory goes from walking away from games over ad overload, sign-up walls, dead lobbies and no way to learn, to one press into a good match, getting better and playing with friends.

**Secondary (equal, unranked):** ☕ Casey the Coffee-Break Casual · 🚢 Wes the Weary Warships Vet · 🎥 Sasha the Streamer.

### The Flywheel

The three objectives are not rivals (Eric: a gate, a rate and a consequence). This is how they feed each other:

1. 🔓 **Ads approved (the gate):** the site can earn and pay for its servers without annoying anyone (the marble bag, after matches only).
2. 🔁 **Players come back (the rate):** a first match that's fast and fair makes people want a second. This is the vision's real test.
3. 🏆 **Ranked fills (the consequence):** enough returning players make an all-human ranked queue fire, so skill shows. That gives Rory, Wes and Sasha a reason to come back again, which feeds step 2.

### Key Transformation

**Before:** a naval fight means an install, a grind and a wallet. A browser game means a toy buried in ads and sign-ups, with nobody to play.
**After:** one press in a tab, a fair fight where skill wins, a way to learn, and people to play with.

---

## Design Focus

**Primary:** Rory · **Secondary:** Casey, Wes, Sasha
**Rule (Workshop 4):** a fear shared by three or more personas, including Rory, is a Must.

**Must address**
1. **No waiting:** into a match fast, and the queue wait livable by reading.
2. **No walls:** play without signing up, and never an ad before a match.
3. **A way to learn:** the guide, and a game you can follow.
4. **Play with people you know:** the invite link or code works the first time.

**Should address**
5. **No pay-to-win and no grind, said plainly.**
6. **Skill shows:** room to get better; later ranked, a leaderboard and profiles.
7. **A soft way in:** Vs AI and Casual, so newcomers don't get stomped.
8. **Looks alive:** live counts near Play, and news.

**Could address**
9. **Show the hunt:** real sensor-game captures, with moments worth showing.

---

## Detailed Documentation

### Business strategy: [01-business-goals.md](01-business-goals.md)

**Vision:** The website exists to get people into Hullcracker — the quick browser naval battle royale Eric wanted to play — by putting it in front of the people who will want it too and getting them into a match fast. Play is one press away on every page; the rest of the site is for reading. The real test is people coming back for another match.

**Objectives (unranked, measured, no target numbers until there's data):**
- **Ads approved:** AdSense / H5 Games approval for hullcracker.io (yes or no); reapply around 2026-12-11 if needed.
- **Players come back:** the share of new players who start a second match after their first, from launch.
- **Ranked fills:** how long an all-human ranked queue takes to fire, and how often it fires, once Ranked exists.

### Target users

**🎯 [02-rory-the-royale-regular.md](02-rory-the-royale-regular.md): primary**
An adult gamer or a student who plays the big battle royales, .io games and naval games, on breaks, on evenings and with friends.
- **Wants:** into a good match fast · get better · play with friends
- **Fears:** ad overload · sign-up walls · dead lobbies · no way to learn

**☕ [03-casey-the-coffee-break-casual.md](03-casey-the-coffee-break-casual.md): secondary**
A bored non-gamer, a low-commitment gamer or a busy lapsed gamer. Plays phone games, browser game sites and whatever friends play.
- **Wants:** fun and quick · a good moment fast · play with friends · stop anytime · get it at a glance
- **Fears:** getting stomped · waiting · too much to learn

**🚢 [04-wes-the-weary-warships-vet.md](04-wes-the-weary-warships-vet.md): secondary**
A World of Warships veteran in their 30s to 50s, or a burned-out quitter of any age who misses naval combat.
- **Wants:** naval combat · win by skill, not money · the hunt · ships earned by playing
- **Fears:** pay-to-win · too shallow · another grind

**🎥 [05-sasha-the-streamer.md](05-sasha-the-streamer.md): secondary**
A small streamer, a big .io or battle-royale creator, or a YouTube video maker.
- **Wants:** play with viewers · moments to show · something new · look skilled
- **Fears:** dead air · viewers can't get in · confusing to watch · the game dies on them

**Not a persona:** the invited friend. Any of the four can arrive through an invite link, so the link is designed as a way in for all of them.

### Strategic implications: [06-key-insights.md](06-key-insights.md)

- **Waiting is the enemy.** It's the strongest fear on the map (Rory, Casey, Sasha).
- **People you know.** The invite link or code serves three of the four personas.
- **Being able to follow it.** The guide answers four personas at once.
- **Tensions:** depth against simplicity, skill against getting stomped, ads against ad overload, accounts against sign-up walls. Each is settled by an existing ruling (positioning, Vs AI and Casual, the marble bag, guest play).

### Feature priorities: [feature-impact-analysis.md](feature-impact-analysis.md)

- **Top scorers:** Guide (12); Ranked, Invite link / code, Records (11); Pinned strip (10).
- **"No waiting, no walls" is one system:** strip, one-press Play, guest play, ad-capped break and live counts (all 9–10).
- **Trust pages** score 1 with players but are required for ad approval.
- Scores direct design attention only; Eric's rulings decide what is built and when.

---

## How to Read the Diagram

- **Left to right:** business goals → the platform → the people it serves → what drives them. Every page traces back along these arrows.
- **Top to bottom:** Rory, the primary target, is at the top. The three secondaries below are equal; their order means nothing. The two business-goal boxes aren't ranked either.
- **✅ Wants** pull a persona toward the site. **❌ Fears** push them away, and they usually weigh more (loss aversion). Design answers both.
- **Top 3 only:** each box shows the three forces Eric picked; the persona documents have the full sets.

---

## For Agents

**Workflow:** `skill:wds-2-trigger-mapping` · **Next phase:** `skill:wds-3-scenarios`

Read the Product Brief in `A-Product-Brief/` and this hub before any Phase 3 or 4 work. Every page spec should trace back to a driving force here.

**Harm:** inventing personas or forces. Every one here came from Eric's answers. Add new ones only through Eric.

| # | Document | Purpose | Status |
|---|---|---|---|
| 00 | [00-trigger-map.md](00-trigger-map.md) | this hub | complete |
| 01 | [01-business-goals.md](01-business-goals.md) | vision, objectives, flywheel | complete |
| 02–05 | persona files | one per target group | complete |
| 06 | [06-key-insights.md](06-key-insights.md) | patterns, tensions, implications | complete |
| — | [feature-impact-analysis.md](feature-impact-analysis.md) | forces × features scoring | complete |
| — | [dialog/workshop-log.md](dialog/workshop-log.md) | workshop record | complete |

---

_Generated with Whiteport Design Studio framework_
_Trigger Mapping methodology credits: Effect Mapping by Mijo Balic & Ingrid Domingues (inUse), adapted with negative driving forces_
