# World Generation, Progression & Transfers

---

## 1. Procedural 20-Club League Generator (V1)

The generator (`src/engine/generator/`) builds a balanced, fictional 20-club top-flight league (e.g. **"Premier Division"**) with rich flavor and clear strength tiers so seasons tell real stories.

### Club Tiers & Strength Targets

| Tier | Clubs | Target Avg XI `OVR` | Club `reputation` | Expected Finish | Starting Transfer Budget (M4) | Weekly Wage Budget |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Title Contenders** | 4 | `79 – 83` | `82 – 92` | `1 – 4` | `45M – 80M` | `1.1M – 1.7M` |
| **Upper Mid-Table** | 6 | `74 – 78` | `66 – 80` | `5 – 10` | `20M – 42M` | `650K – 1.05M` |
| **Lower Mid-Table** | 6 | `69 – 73` | `50 – 65` | `11 – 16` | `10M – 22M` | `380K – 620K` |
| **Relegation Battlers** | 4 | `65 – 68` | `35 – 49` | `17 – 20` | `5M – 12M` | `260K – 360K` |

### Squad Composition (24 Players / Club = 480 Active Players)
- **3 GK**
- **8 DEF:** `2 LB`, `4 CB`, `2 RB`
- **7 MID:** `2 CDM`, `3 CM`, `2 CAM`
- **6 ATT:** `2 LW`, `2 RW`, `2 ST`
- **Secondary positions:** ~55% of outfield players receive 1 realistic adjacent secondary position (e.g., `LW ↔ RW`, `CDM ↔ CM`, `CB ↔ RB`).
- **Age pyramid:** 4 prospects (`17–20`), 6 developing (`21–23`), 9 prime (`24–28`), 4 experienced (`29–32`), 1 veteran (`33–35`).
- **Potential (`POT`):**
  - Age `17–21`: `OVR + random(6..22)` (clamped to `96`).
  - Age `22–25`: `OVR + random(2..10)`.
  - Age `26–28`: `OVR + random(0..3)`.
  - Age `29+`: `POT = OVR`.
- **Attribute shaping:** Generate each player around a position-specific template derived from their target `OVR` with `±6–10` natural variance so strikers feel different (e.g., fast dribbler vs. aerial target man) and `setPieces` has a few genuine dead-ball specialists per squad.
- **Initial Free Agents (M4):** Generate `~40` unattached players (`OVR 58–76`, mix of young releases and veterans) inside `freeAgentIds`.

### Club Flavor & Kit Contrast
- Fictional city-based club names, 3-letter `shortName`, stadium name, and capacity (`18,000 – 75,000`).
- Distinct primary/secondary hex kits. Ensure a deterministic `getClashFreeKit(home, away)` helper swaps the away team to its secondary kit (or neutral slate/white fallback) when primary colors are too close visually on the 2D dot pitch.

---

## 2. Fixture Generator (Berger Round-Robin Table)

`src/engine/calendar/fixtures.ts` generates a **double round-robin** schedule for any even number of clubs `N` (in V1, `N = 20` → `38` matchdays, `380` total fixtures):
- First half (`matchdays 1–19`): Standard circle/Berger rotation algorithm.
- Second half (`matchdays 20–38`): Exact reverse home/away fixtures.
- Alternate home/away each round where possible so no club suffers excessive consecutive away trips.
- **Calendar Dates:** Start preseason on **July 15**; League Matchday 1 on **August 15**; roughly 1 matchday per week (primarily Saturdays, with 4–5 midweek Wednesdays so the season wraps cleanly around **May 20**).
- Always derive `totalMatchdays = (clubIds.length - 1) * 2` from the competition's club list (never hardcode `38`).

---

## 3. Daily Simulation Loop

Advancing 1 calendar day runs in strict deterministic order:
1. **Heal injuries:** Decrement `daysRemaining` for injured players; clear `injury` when `0` and set `fitness = Math.max(player.fitness, 75)`.
2. **Recover fitness:** Players who did not play today recover `+9` fitness (`+6` if playing through minor fatigue), capped at `100`.
3. **Execute fixtures scheduled for `currentDate`:**
   - Skip the human club's match if the user chose **Play Live** (pauses at matchday until watched or quick-simmed).
   - AI clubs automatically select their best available starting XI & bench via `selectBestLineup(club, players)`.
   - Commit `MatchResult` to `world.results`, update `PlayerSeasonStats`, `yellowsThisSeason`, `suspensions`, `injuries`, and post-match `fitness` (based on `endStamina`).
4. **Weekly finances (every Monday):** Subtract `currentWagesWeekly` from `club.finances.balance`.
5. **Season rollover check:** When all regular-season fixtures are `COMPLETED`, transition `seasonPhase` to `'OFFSEASON'` and present the Season Summary & Offseason button.

### Yellow Card Accumulation & Suspensions
- `RED_CARD` → `1` match suspension (or `2` for straight red).
- Every `5th` yellow card (`5`, `10`, `15`…) → `1` match suspension (`YELLOW_ACCUMULATION`).
- Suspensions decrement only when the player's club actually completes a fixture.

---

## 4. Offseason Progression, Youth Intake & Retirements

Triggered once per season when advancing from `OFFSEASON` into `seasonNumber + 1` (August/July reset):

1. **Archive season:** Compute final `LeagueTableRow[]` and `SeasonAward[]` (`GOLDEN_BOOT`, `PLAYMAKER`, `GOLDEN_GLOVE`, `PLAYER_OF_SEASON`, `YOUNG_PLAYER` age ≤ 21), push to `world.seasonArchives`, and update `manager.careerHistory`.
2. **Prize money & finances:** Award `leagueConfig.prizeMoneyByPosition[rank - 1]` + `annualBroadcastRevenue` to each club's balance. Refresh `transferBudget` and `wageBudgetWeekly` scaled by club reputation and finish. Prize money runs from €32M (1st) to €4M (20th); `annualBroadcastRevenue` starts at 26 weeks of the wage budget. Wages are also charged for the summer weeks the calendar skips.
3. **Contract updates:** Runs **after** steps 4 and 5, so players are judged and paid at their new age and `OVR`. Decrement `contract.yearsRemaining`, then for expired contracts:
   - **AI clubs** keep players up to age `33` (GK `35`) whose squad value (`OVR` plus credit for potential) is within `11` of the club's best-XI average. Older players still within `4` `OVR` of that average renew for 1 year. Nobody is released if it would break a positional minimum.
   - **Human club:** the season summary lists every expiring contract with a Renew button (or all at once at the asked wages). Starting the season with contracts open asks for confirmation; whoever was not renewed becomes a free agent.
4. **Player Aging & Attribute Growth/Decline:**
   - Increment `age += 1`, reset `seasonStats` (moving prior year into `pastSeasons`), reset `yellowsThisSeason = 0`, set `fitness = 100`.
   - **Growth phase (`17–23`, GK `17–25`):** Positive delta toward `POT`, boosted by playing time (`minutes / 1800`) and good avg rating (`> 6.8`). Technical + Physical + Mental attributes rise proportionally.
   - **Prime phase (`24–29`, GK `26–33`):** Small fluctuations (`-1` to `+2` on mental/technical if still below `POT`).
   - **Decline phase (`30+`, GK `34+`):** Physical attributes (`pace`, `stamina`, `agility`, `strength`) decline faster (`-2` to `-5`/yr) than Technical/Mental (`0` to `-2`/yr), mirroring real soccer careers.
   - Recompute `player.ovr = calculateOvr(player.attributes, player.primaryPosition)`.
5. **Retirements:**
   - Probability rises steeply with age: `33`: 5%, `34`: 15%, `35`: 35%, `36`: 60%, `37`: 85%, `38+`: 100% (GKs shifted `+2` years later).
   - Retired players are removed from club squads and free agency (keep minimal archive stats inside awards/history).
6. **Youth Intake:**
   - Generate `2–3` academy prospects (`age 17–18`, `OVR 52–66`, `POT 68–92` scaled slightly by club reputation) per club so every roster stays around `22–26` players and league-wide average age stays steady at `~25.5` over 20+ seasons.
   - **Roster maintenance (AI clubs):** clubs over the limit (AI `25`, human `30`) release their lowest-value surplus players. Clubs below a positional minimum (`2 GK, 6 DEF, 5 MID, 4 ATT`) or `22` players sign the best available free agents, with no fees or bids. The human club gets a `SYSTEM` news item for each such release or signing. Once the M4 Free Agents screen exists, automatic signings apply to AI clubs only. AI clubs renew and sign only within `1.05 ×` their wage budget and release well-paid reserves if above it, unless they are short of players. The human club is only topped up automatically if it could not field a team (below `11` players or without a goalkeeper).
7. **Board expectations & fixtures:** Recompute `expectedFinish` from updated club squad strengths, generate next season's fixtures, set `seasonPhase = 'PRESEASON'`, reset `currentDate` to July 15 of the new year. The previous season's `fixtures` and `results` are cleared to keep saves small; `seasonArchives`, each player's `pastSeasons` and up to `30` watched `matchLogs` are kept.

---

## 5. Basic Transfer & Free Agent System (M4 Only)

Keep transfers **intentionally simple, transparent, and fair** so they complement the core management loop without turning into a contract-lawyer simulator.

### Market Value Formula
```ts
function calculateMarketValue(player: Player): number {
  if (player.contract.clubId === null) return 0; // free agents have no transfer value
  const ovrFactor = 1_500_000 * Math.exp(0.19 * (Math.max(40, player.ovr) - 68)); // ~€0.13M at 55, €1.5M at 68, ~€5.7M at 75, ~€14.7M at 80, ~€67M at 88
  const ageFactor =
    player.age <= 21 ? 1.35 :
    player.age <= 24 ? 1.20 :
    player.age <= 27 ? 1.00 :
    player.age <= 30 ? 0.78 :
    player.age <= 32 ? 0.50 : 0.25;
  const potBonus = player.age <= 24 ? 1 + Math.max(0, player.pot - player.ovr) * 0.035 : 1;
  const contractFactor = Math.min(1.15, 0.55 + player.contract.yearsRemaining * 0.20);
  return Math.max(50_000, Math.round((ovrFactor * ageFactor * potBonus * contractFactor) / 50_000) * 50_000);
}
```

### Weekly Wage Demand Formula
```ts
function calculateWageDemand(player: Player): number {
  const base = 15_000 * Math.exp(0.105 * (Math.max(40, player.ovr) - 68)); // ~€3.8K at 55, €15K at 68, ~€31K at 75, ~€53K at 80, ~€122K at 88
  const ageFactor = player.age <= 20 ? 0.70 : player.age >= 32 ? 0.78 : 1.0;
  return Math.max(1500, Math.round((base * ageFactor) / 500) * 500);
}
```

### Free Agents (Available Anytime)
- Player has `contract.clubId === null` and appears in `freeAgentIds`.
- **No transfer fee.** User proposes a weekly wage and contract length (`1–4` years).
- **Decision rule:**
  - If `proposedWage >= demand * (1.08 - clubReputationBonus)` and squad size `< 30` and club can afford wages → **Accept immediately.**
  - Else → **Decline** with a clear one-line reason (`"Wants higher wages"` or `"Prefers a higher-reputation club"`).

### Transfer Market (Open in Summer: Jul 15 – Aug 31, Winter: Jan 1 – Jan 31)
- **Buying a player from another club:**
  - User submits a `TransferOffer` (`fee`, `proposedWageWeekly`, `proposedYears`).
  - Selling club computes `minAcceptableFee = marketValue * depthMultiplier * (isTransferListed ? 0.85 : 1.15)` where `depthMultiplier` is `1.35` if selling drops them below minimum depth at that position (`GK < 2`, `DEF < 6`, `MID < 5`, `ATT < 4`).
  - **Round 1:**
    - `fee >= minAcceptableFee` → **Accept** (moves immediately if budget & wages fit).
    - `fee >= minAcceptableFee * 0.78` → **Counter** at `round(minAcceptableFee * 1.05)`.
    - Otherwise → **Reject.**
  - **Round 2:** Accept only if user matches/exceeds counter fee; otherwise deal collapses.
- **Selling a player:**
  - User can toggle **List for Transfer** on any squad player (sets `askingPrice = marketValue` or custom amount).
  - During transfer windows, AI clubs with budget and positional need occasionally send bids (`0.85–1.15× marketValue`). User taps **Accept / Reject**.
  - User can also **Release** a player directly to free agency (if desired, simple small severance warning).
- **Rules added in M4:**
  - A player's wage must fit `1.05 × wageBudgetWeekly`, unless the club has fewer than `18` players or `2` goalkeepers. No club may sell or release below those numbers.
  - `clubReputationBonus = (reputation - 50) * 0.002`. Players refuse clubs far below their level: `ovr > 65 + (reputation - 35) * 0.316 + 7` (`+ 13` when renewing).
  - A listed player's price is the asking price. After a rejection or collapsed talks the seller waits `7` days.
  - A player moves at most once a season through the AI market. Unanswered offers lapse at the deadline.
  - An unlisted starter only joins an AI club of equal or higher reputation. Without this the market levels the league and champions fall below the `78`-point calibration target.
  - Severance on release is `12` weeks' wages. Contracts can run `5` years in total.
- **AI Roster Maintenance:**
  - During each transfer window, AI clubs inspect positional minimums (`2 GK, 6 DEF, 5 MID, 4 ATT`).
  - If short (e.g., due to retirements or sales), they sign the highest-OVR affordable free agent first, or buy a transfer-listed player within budget.
  - Keep AI activity brisk but controlled (~15–30 transfers per window across the league) so squad identities stay recognizable.
