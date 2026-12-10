# Feature Impact Analysis: Hullcracker.io website

**Created:** 2026-12-04 · **Phase:** 2 — Trigger Mapping · **Agent:** Saga · **Confirmed by Eric:** "Agree"
**Inputs:** the four personas and their driving forces (Workshop 3), the design focus (Workshop 4), the feature list confirmed by Eric (16 features; sign-in left out as basic login).

## Scoring

**Primary persona (⭐ Rory the Royale Regular):** High = 5 · Medium = 3 · Low = 1
**Other personas (Casey, Wes, Sasha — equal):** High = 3 · Medium = 1 · Low = 0

**Max possible score:** 14 (4 personas)
**Must Have threshold:** 11+ or Rory High (5)

**What the score means here:** how much each feature matters to the people we design for — where design attention goes. It does **not** override Eric's rulings on what is built and when (the forge, the Product Brief): "later" features stay later, and required features (trust pages, the play dialog, the front page) stay required whatever they score.

---

## Prioritized Features

| Rank | Feature | ⭐ Rory | Casey | Wes | Sasha | Score | Tier (by rule) |
|---|---|---|---|---|---|---|---|
| 1 | Guide | H 5 | H 3 | H 3 | M 1 | **12** | Must Have |
| 2 | Ranked | H 5 | L 0 | H 3 | H 3 | **11** | Must Have |
| 2 | Invite link / join code | H 5 | H 3 | L 0 | H 3 | **11** | Must Have |
| 2 | Records *(later, with accounts)* | H 5 | L 0 | H 3 | H 3 | **11** | Must Have |
| 5 | Pinned strip (ship · mode · PLAY) | H 5 | H 3 | M 1 | M 1 | **10** | Must Have |
| 6 | One-press Play | H 5 | H 3 | L 0 | M 1 | **9** | Must Have |
| 6 | Guest play (Casual, Vs AI) | H 5 | M 1 | L 0 | H 3 | **9** | Must Have |
| 6 | Live counts | H 5 | M 1 | L 0 | H 3 | **9** | Must Have |
| 6 | Ad-capped break | H 5 | H 3 | L 0 | M 1 | **9** | Must Have |
| 10 | Front page | M 3 | M 1 | H 3 | M 1 | **8** | Consider |
| 11 | Queue survives reading | H 5 | M 1 | L 0 | L 0 | **6** | Must Have (Rory High) |
| 12 | Play dialog | M 3 | M 1 | M 1 | L 0 | **5** | Consider |
| 13 | No-ads package *(later)* | M 3 | L 0 | L 0 | M 1 | **4** | Consider |
| 14 | News | L 1 | L 0 | L 0 | M 1 | **2** | Defer |
| 14 | Cosmetics store *(later)* | L 1 | L 0 | M 1 | L 0 | **2** | Defer |
| 16 | Trust pages (About, Contact, Privacy, Terms) | L 1 | L 0 | L 0 | L 0 | **1** | Defer by score — **required by objective 1** |

---

## Decisions

**Must Have (Rory High or 11+):**
- Guide (12)
- Ranked (11)
- Invite link / join code (11)
- Records (11) — *later, with accounts (forge ruling); design room for it now*
- Pinned strip (10)
- One-press Play (9)
- Guest play (9)
- Live counts (9)
- Ad-capped break (9)
- Queue survives reading (6)

**Consider:**
- Front page (8) — *exists by ruling; scored by what it must do for Wes*
- Play dialog (5) — *exists by forge ruling*
- No-ads package (4) — *later; Eric definite on selling it*

**Defer (low player impact):**
- News (2) — *Eric: "When there's news."*
- Cosmetics store (2) — *later, with accounts*
- Trust pages (1) — **not deferrable:** objective 1 (ads approved) needs them. Players don't drive them; the business does.

---

## Feature Details & Rationale

**Guide (12).** The only feature that answers every persona's learning or depth force: Rory "no way to learn" and "get better", Casey "too much to learn", Wes "too shallow" (the guide is where depth is shown — all ships on one page, the sensor game), Sasha "confusing to watch". It is also the main thing to read while queued.

**Ranked (11).** "Skill shows" for Rory (get better), Wes (win by skill, not money) and Sasha (look skilled). Casey is Low: Ranked is opt-in and Casey's fear is getting stomped. Risk carried from the forge: at about 20 online, an all-human ranked queue may never fire — which would turn Ranked into Rory's "dead lobby" fear.

**Invite link / join code (11).** "Play with people you know" for Rory, Casey and Sasha (fill a match with viewers). Wes Low: nothing in Wes's forces asks for it. It must work first time: Sasha's "viewers can't get in" fear lives here.

**Records (11).** Leaderboard, profile and match pages carry "skill shows" over time (Rory, Wes, Sasha). Later by ruling (accounts + the result store); the structure keeps room for them now.

**Pinned strip (10), One-press Play (9).** The "no waiting" core: into a match fast from any page (Rory, Casey). Sasha Medium: less dead air on stream.

**Guest play (9).** The "no walls" core: Rory's sign-up wall fear and Sasha's "viewers can't get in". Casey only Medium — Eric did not tick "being asked for things" among Casey's quit reasons.

**Live counts (9).** Answers "is anyone here?": Rory's dead lobbies, Sasha's "the game dies". Casey Medium (a hint the wait will be short).

**Ad-capped break (9).** Ads only between matches, capped by the marble bag, none on the game page: answers Rory's ad overload and Casey's "an ad before playing" while still serving objective 1.

**Front page (8).** Carried by Wes: it is where "is this pay-to-win too?" and "is it too shallow?" get answered first (positioning line, real capture of the hunt). Rory and Casey Medium: it says what the game is and leads into the guide.

**Queue survives reading (6).** Rory High: it makes the long ranked wait livable instead of a dead lobby. Others Low/Medium because they mostly play Casual / Vs AI, where the wait is short.

**Play dialog (5).** Medium for Rory (choice), Casey (Vs AI as a soft way in), Wes (Ranked). One-press Play means most visits never open it.

**No-ads package (4), Cosmetics store (2), News (2), Trust pages (1).** Low player pull. The store's main value for Wes is proof that money buys only looks. News is a weak "alive" signal for Sasha. Trust pages are business-required.

---

## Strategic Implications

1. **The guide is the site's most important reading page.** It answers four personas at once and fills the queue wait. Design it first among the reading pages.
2. **"No waiting, no walls" is one system:** pinned strip + one-press Play + guest play + ad-capped break + live counts. They score together and fail together; design them as one flow.
3. **Skill features (Ranked, Records) score high but depend on numbers that don't exist yet.** A ranked queue that never fires turns a top feature into the top fear. The open forge risk (~20 online) is the biggest threat on this map.
4. **Wes is won or lost on the front page.** Wes's three fears (pay-to-win, shallow, grind) are answered there or not at all.
5. **The invite link is three personas' feature.** It has to work first time, without sign-up, for a streamer's whole audience.

## Questions for Designer (Phase 4)

- How does the front page answer "is this pay-to-win too?" for Wes in the first screen, in the terse voice?
- How do live counts read when the numbers are small (a handful online) without feeding the dead-lobby fear?
- What does a queued player see on the guide while waiting, and how does the match start from there?
- How does an invite link land for a viewer who has never been to the site (guest, no sign-up, straight into the waiting room)?
- Where does the guide live relative to the pinned strip so "a way to learn" is one press away like Play?

---

_Generated with Whiteport Design Studio framework_
_Strategic input for Phase 4: UX Design and Phase 6: PRD/Development_

---

**Related:** [00-trigger-map.md](00-trigger-map.md) · [01-business-goals.md](01-business-goals.md) · [06-key-insights.md](06-key-insights.md)

_Back to [Trigger Map](00-trigger-map.md)_
