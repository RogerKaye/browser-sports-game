# Milestone 1 Decisions & Review

Reviewed 2026-12-26 against `docs/M1_REPORT.md`, `CLAUDE.md`, `docs/MILESTONES.md`, `docs/MATCH_ENGINE.md`, `docs/PROGRESSION_AND_TRANSFERS.md`, `docs/ARCHITECTURE.md`, and the implemented code in `src/engine/`, `scripts/calibrate.ts`, and `tests/`.

No code, existing docs, or git repository state was modified during this review.

---

## Independent Verification Summary

| Check | Result |
|---|---|
| `npx vitest run` | **95 / 95 passed** (8 test files, ~7.4s) |
| `npx tsc --noEmit` | **0 errors** |
| `npx tsx scripts/calibrate.ts` (seed `2026`) | **14 / 14 targets passed**, identical digest `a1b63ba93aeb837b`, slowest season `382 ms` |

### Fresh Unseen Seeds (10 seasons / 3,800 matches each, `--no-repeat`)

| Seed | G/match | H% / D% / A% | Shots | xG/sh | Yel / Red | Boot mean | Champ mean | 18th mean | OVR drift | Age | Slowest ms | Result |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `42` | 2.76 | 45.2 / 25.7 / 29.1 | 26.0 | 0.111 | 3.41 / 0.151 | 24.4 | 87.2 | 32.9 | +1.42 | 24.90 | 336 | PASS |
| `999` | 2.81 | 44.9 / 25.2 / 29.9 | 26.7 | 0.111 | 3.42 / 0.158 | 25.2 | 81.1 | 34.3 | +1.11 | 25.20 | 336 | PASS |
| `1337` | 2.86 | 46.8 / **23.8** / 29.3 | 27.3 | 0.112 | 3.42 / 0.152 | 27.1 | 85.8 | 31.6 | +1.81 | 24.86 | 360 | 1 miss: Draw % `23.8` (min `24`) |
| `5555` | 2.61 | 45.1 / 25.7 / 29.2 | 25.4 | 0.110 | 3.37 / 0.151 | 24.3 | 81.3 | 32.7 | +1.42 | 24.75 | 328 | PASS |
| `7777` | 2.67 | 45.8 / 26.7 / 27.5 | 26.7 | 0.110 | 3.39 / 0.150 | 23.2 | **77.0** | 32.1 | +1.55 | 24.92 | 325 | 1 miss: Champ `77.0` (min `78`) |
| `88888` | 2.87 | 46.3 / 24.6 / 29.1 | 28.0 | 0.112 | 3.62 / 0.158 | 22.5 | 83.3 | 33.8 | +0.81 | 25.13 | 617 | PASS |

**4 / 6 fresh seeds passed all 14 targets.** Both misses were small single-boundary variances (`0.2%` on Draw %, `1.0 pt` on Champion mean). Goals/xG sits tightly around `0.91–0.95` across all tested seeds.

---

## 1. Decisions (D1 – D8)

### D1. What to do next
- **Chosen:** **Option A — Proceed to Milestone 2 after a small M1 cleanup patch** (do **not** spend extra cycles re-tuning match balance constants right now).
- **Reason:** Four of six fresh unseen seeds pass all 14 targets and the two misses are tiny single-boundary variances (`23.8%` draw vs `24%`, `77.0` champion pts vs `78`), while core scoring, card, age, OVR drift, and simulation speed metrics are consistently healthy. Minor tuning (e.g., goals/xG ~`0.91–0.95` or champion-point spread) can wait until Milestone 3 live playtesting.
- **Instructions for coding agent:**
  1. Leave the match-balance tuning values in `src/engine/match/constants.ts` unchanged for now.
  2. Update `docs/MATCH_ENGINE.md` §8 to explicitly state that the Golden Boot (`18–30`), Champion points (`78–94`), and 18th-place points (`30–40`) targets are **10-season means** (single outlier seasons are expected in soccer).
  3. Update `docs/MATCH_ENGINE.md` §1 and §6 to document the verified M1 engine interfaces/behavior cited in `docs/M1_REPORT.md` §3: 180° away coordinate rotation (`toPitchCoords` in `src/engine/match/formations.ts` — both `x` and `y` flipped), `MatchSession.getInjuries()`, `openMatch` / `commitMatch` flow with `advanceDay({ pauseForHumanMatch: true })`, and `fixtureRng` per-fixture seeding.

### D2. Put the project under git
- **Chosen:** **Yes (approved by project owner).**
- **Reason:** The project owner approved initializing version control so the clean Milestone 1 baseline is saved before Milestone 2 begins.
- **Instructions for coding agent:** Immediately after completing the M1 cleanup fixes (steps 1–4 below) and confirming the verification gate passes, run `git init` (respecting the existing `.gitignore`), stage the project files, and make a baseline commit (e.g., `chore: milestone 1 engine baseline and cleanup`) before writing any Milestone 2 code.

### D3. Straight red card rate
- **Chosen:** **Option A — Keep `0.005` base (`1.5×` on cynical fouls) and update the spec.**
- **Reason:** At ~22 fouls/match, `0.005` base + `1.5×` on counter/box fouls plus second yellows yields `0.150–0.160` red cards/match across every tested seed — squarely inside `0.10–0.18` without artificially suppressing realistic foul counts.
- **Instructions for coding agent:**
  1. Keep `straightRedPerFoul: 0.005` in `src/engine/match/constants.ts:103` and the `1.5×` cynical multiplier in `src/engine/match/session.ts:771`.
  2. In `docs/MATCH_ENGINE.md` §5 under **Cards**, replace:
     - Old: ``Straight red on violent/last-man foul (`~0.8%` of fouls).``
     - New: ``Straight red on violent/last-man foul (`~0.5%` base of fouls, `1.5×` on counter/box fouls).``

### D4. Extra home advantage
- **Chosen:** **Option A — Keep `homeEdge: 0.045` and document it in the spec.**
- **Reason:** A small `±0.045` log-odds edge on duels places home win rate right in the middle of the target (`44.9–46.8%` vs `43–48%`) without inflating raw home player attributes past `1.04×`, which would skew home shots and pass accuracy.
- **Instructions for coding agent:**
  1. Keep `HOME_ADVANTAGE = 1.04` (`src/engine/ratings/position.ts:37`) and `TUNING.homeEdge = 0.045` (`src/engine/match/constants.ts:59`).
  2. In `docs/MATCH_ENGINE.md` §2 and §4, document that in addition to the `1.04` home effective-attribute multiplier, contested duels apply a `±0.045` crowd log-odds edge (`TUNING.homeEdge`), and note that the calibrated logistic slope `TUNING.duelK = 0.0268` lives in `src/engine/match/constants.ts:51`.

### D5. Free agents before Milestone 4
- **Chosen:** **Option A — Keep offseason free-agent backfilling as roster maintenance for M1–M3, scoped to AI-only once Milestone 4 ships.**
- **Reason:** Without backfilling, retirements and expirations can push clubs below positional minimums (especially `2 GK`) without distorting youth academies with extra 17-year-olds.
- **Instructions for coding agent:**
  1. Keep `balanceRoster()` (`src/engine/progression/roster.ts:119-152`) active for M1–M3.
  2. Add a `TODO(M4)` comment at `src/engine/progression/offseason.ts:104` noting that once Milestone 4's Free Agents UI exists, `balanceRoster` must stop auto-signing free agents for the human club.
  3. Inside `balanceRoster()`, when `isHuman` is `true` and an emergency free agent is signed, emit a `SYSTEM` news item via `addNews()` so the user sees why the player appeared in the squad.
  4. Document this temporary M1–M3 roster-maintenance behavior in `docs/PROGRESSION_AND_TRANSFERS.md` §4 step 6.

### D6. Human club contracts and squad size
- **Chosen:** **Option B — Auto-renew all non-retiring human club players until Milestone 4** *(disagreeing with the report's Option A recommendation)*.
- **Reason:** Silently releasing a user's favorite player or club captain between seasons in M2/M3 with no renew/release UI feels unfair and broken, whereas auto-renewing human expiring contracts under the existing 30-man cap avoids surprise departures without pulling M4 UI scope forward into M2.
- **Instructions for coding agent:**
  1. Update `processContracts(world, club, rng, isHuman)` in `src/engine/progression/roster.ts:60` (and its caller at `src/engine/progression/offseason.ts:76`) so that when `isHuman` is `true`, every non-retiring expiring player automatically renews (`age >= 31 ? rng.int(1, 2) : rng.int(2, 3)` years). Add a `TODO(M4)` comment to replace human auto-renewal with the M4 contract prompt.
  2. Keep `MAX_HUMAN_SQUAD = 30` in `balanceRoster()` (`src/engine/progression/roster.ts:120`) so only the lowest-`squadValue` surplus player is trimmed if youth intake exceeds 30, and emit a `SYSTEM` news item when a human player is trimmed.
  3. Update `notifyExpiringContracts()` (`src/engine/calendar/season.ts:63-78`) so M2/M3 users are told contracts were/will be auto-renewed rather than prompted to act on a UI that does not exist yet (or note `"Auto-renewed until transfer/contract tools are enabled"`).
  4. Add/update a unit test in `tests/season.test.ts` verifying that non-retiring human expiring players are retained across offseason rollover in M1–M3.

### D7. Match history between seasons
- **Chosen:** **Option A — Keep deleting prior-season `fixtures` and `results` at offseason rollover.**
- **Reason:** Retaining `seasonArchives` (final table + awards) and players' `pastSeasons[]` while clearing full per-match results bounds save size to O(1) per season, which is essential for mobile IndexedDB and V2's multi-league world.
- **Instructions for coding agent:**
  1. Keep `world.fixtures = {}; world.results = {};` in `src/engine/progression/offseason.ts:115-116`.
  2. Explicitly document in `docs/PROGRESSION_AND_TRANSFERS.md` §4 step 7 and `docs/ARCHITECTURE.md` (Memory discipline) that prior-season `fixtures` and `results` are cleared at rollover while `seasonArchives`, `player.pastSeasons`, and up to `30` recent watched `matchLogs` are preserved.

### D8. Market value and wage formulas (needed before M2 displays values/wages)
- **Chosen:** **Option A — Treat the spec comments as intent and refit both curves now, before Milestone 2 UI displays player values and wages.**
- **Reason:** Under the old formulas an 88-OVR superstar is valued at only €1.38M (breaking €5M–€80M transfer budgets), and wages are so flat that `club_20` already starts over its weekly wage budget (`€278K` vs `€245K`) while `club_01` spends barely half (`€825K` vs `€1,595K`).
- **Instructions for coding agent:**
  1. Replace the base curves in `src/engine/ratings/valuation.ts`:
     - **`calculateMarketValue(player)`:**
       - Base curve: `const ovrFactor = 1_500_000 * Math.exp(0.19 * (Math.max(40, player.ovr) - 68));`
       - Keep existing `ageFactor`, `potBonus`, and `contractFactor` (`0` for free agents).
       - Round to nearest `50_000`; apply a floor of `50_000` when `player.contract.clubId !== null`.
       - Base checkpoints (before age/pot/contract multipliers): OVR `55` ≈ `€0.15M`, `68` = `€1.50M`, `75` ≈ `€5.65M`, `80` ≈ `€14.65M`, `88` ≈ `€67.10M`.
     - **`calculateWageDemand(player)`:**
       - Base curve: `const base = 15_000 * Math.exp(0.105 * (Math.max(40, player.ovr) - 68));`
       - Keep existing `ageFactor` (`<= 20 ? 0.7 : >= 32 ? 0.78 : 1.0`), minimum `1_500`, round to nearest `500`.
       - Base checkpoints (before age factor): OVR `55` ≈ `€4.0K`, `68` = `€15.0K`, `75` ≈ `€31.5K`, `80` ≈ `€53.0K`, `88` ≈ `€122.5K`.
       - Verified across all 20 clubs on seed `2026`: every club lands between **65%–83%** of `wageBudgetWeekly` (`club_01`: `1,223K / 1,595K`; `club_20`: `203K / 245K`) and stays cash-flow positive (`+€6.9M` to `+€50.0M/yr` net before transfer spending).
  2. Update `docs/PROGRESSION_AND_TRANSFERS.md` §5 with these exact formulas and updated comments.
  3. Add unit tests in `tests/ratings.test.ts` pinning the OVR `68 / 80 / 88` checkpoints for both functions (plus free agent `marketValue === 0` and club player floor `>= 50_000`).
  4. Add an assertion in `tests/generator.test.ts` confirming every generated club starts within budget (`club.finances.currentWagesWeekly <= club.finances.wageBudgetWeekly * 0.95`).

---

## 2. Problems Found That the Report Missed

1. **Out-of-band `TACTIC_CHANGE` and `SUBSTITUTION` events are silently lost on the next `step()`**
   - **File & lines:** `src/engine/match/session.ts:302`, `src/engine/match/session.ts:319-332`, `src/engine/match/session.ts:334-343`, `src/engine/match/session.ts:961-975`, `src/engine/match/session.ts:1140-1165`
   - **Problem:** `applyTactics()` and `substitute()` emit events directly into `this.events`, but `step()` resets `this.events = []` on line `302` before advancing. In Milestone 3, pausing the match, changing tactics or making a sub, and calling `step()` drops those events completely — and reading `getSnapshot().events` mixes them into the previous possession's events.
   - **Fix:** Buffer out-of-band events in a `private pendingEvents: MatchEvent[] = []` array (append there when emitted outside `step()`, then initialize `this.events = this.pendingEvents; this.pendingEvents = [];` at line `302` of `step()`). Add a test in `tests/match.test.ts` confirming `TACTIC_CHANGE` and `SUBSTITUTION` appear cleanly on the next `step()` without duplicating prior events.

2. **`advanceDay()` has no `OFFSEASON` guard and keeps advancing dates & deducting wages**
   - **File & lines:** `src/engine/calendar/season.ts:84-91`
   - **Problem:** Calling `advanceDay()` when `world.seasonPhase === 'OFFSEASON'` finds zero scheduled fixtures, increments `world.currentDate` indefinitely past summer, and calls `payWages()` (line `88`) every Monday.
   - **Fix:** At the top of `advanceDay()`, if `world.seasonPhase === 'OFFSEASON'`, return `{ playedFixtureIds: [], pendingHumanFixtureId: null, seasonEnded: true }`. Add a unit test in `tests/season.test.ts`.

3. **AI `processContracts()` hard-cuts every player with `age > 32`, dumping active starters and prime-age goalkeepers**
   - **File & lines:** `src/engine/progression/roster.ts:66` (compare `src/engine/progression/aging.ts:35`)
   - **Problem:** `const goodEnough = p.age <= 32 && squadValue(p) >= standard - 11;` unconditionally releases every 33-year-old whose contract expires, including 80+ OVR starters and 33-year-old goalkeepers whose prime extends through age `33` (`aging.ts:35`).
   - **Fix:** Use a position-aware cap (`const maxAge = p.primaryPosition === 'GK' ? 35 : 33;`) and let starting-caliber veterans (`p.ovr >= standard - 4`) renew on 1-year deals instead of dropping them into free agency.

4. **`processContracts()` runs before `agePlayer()` and retirements during rollover, and `releasePlayer()` leaves stale `seasonStats.clubId`**
   - **File & lines:** `src/engine/progression/offseason.ts:76-82`, `src/engine/progression/roster.ts:27-35`
   - **Problem:** Contracts are renewed/priced using *previous-season* age and OVR, then those same players immediately age and potentially retire lines later. Separately, `releasePlayer()` never clears `player.seasonStats.clubId = null` (hidden at rollover by line `82`, but a latent bug for mid-season releases in M4).
   - **Fix:** In `runOffseason()`, push `pastSeasons` first, then run `agePlayer()` and retirements, then run `processContracts()`, and reset `player.seasonStats = emptySeasonStats(world.seasonNumber, player.contract.clubId)` after contract processing and roster balancing. Also set `player.seasonStats.clubId = null` inside `releasePlayer()` (`src/engine/progression/roster.ts:32`).

5. **Midfield `progress()` emits no `PASS` event on success, causing a ~25-unit ball coordinate jump in M3**
   - **File & lines:** `src/engine/match/session.ts:534-546`
   - **Problem:** `buildUp()` ends its `PASS` at `x = 42..55`, then `progress()` succeeds without emitting an event, and `openAttack()` starts at `x = 66..80` — teleporting the ball across midfield on the live 2D pitch.
   - **Fix:** Inside `if (this.rng.chance(p))` (`session.ts:542-546`), emit a `PASS` event from `(x, y)` to `(Math.min(72, x + 16), y)` using existing `passer` and `x/y` (zero extra `rng` calls, so all seeds stay byte-identical).

6. **Stoppage-time substitutes log `0` minutes played while incrementing `appearances`**
   - **File & lines:** `src/engine/match/session.ts:966-967`, `src/engine/calendar/matchday.ts:79`
   - **Problem:** A player subbed on at `minute = 90` receives `minuteIn = 90, minuteOut = 90`, so `matchday.ts:79` computes `minutes = 0` while still incrementing `appearances` by `1`.
   - **Fix:** Change `src/engine/calendar/matchday.ts:79` to `const minutes = Math.max(1, row.minuteOut - row.minuteIn);`.

7. **Low-priority M4 finance note: offseason jump skips ~8 summer Mondays of wages**
   - **File & lines:** `src/engine/progression/offseason.ts:71`
   - **Problem:** Jumping `currentDate` from ~May 20 straight to `July 15` means clubs pay ~`44` weekly wage cycles per season while collecting full annual broadcast + prize revenue (driving club balances upward every year).
   - **Fix:** No immediate change required before M2, but either charge the skipped summer weeks (`Math.floor(daysBetween(prevDate, nextDate) / 7)`) during `runOffseason` or factor it in when calibrating the M4 transfer economy.

---

## 3. Ordered Next Steps for the Coding Agent

1. **Apply the M1 cleanup code fixes:**
   - Refit `calculateMarketValue` and `calculateWageDemand` in `src/engine/ratings/valuation.ts` (D8).
   - Buffer out-of-band `TACTIC_CHANGE`/`SUBSTITUTION` events and emit the `PASS` event on successful `progress()` in `src/engine/match/session.ts` (Missed #1, #5).
   - Add the `OFFSEASON` guard in `src/engine/calendar/season.ts` and `Math.max(1, ...)` minute floor in `src/engine/calendar/matchday.ts` (Missed #2, #6).
   - Update `src/engine/progression/roster.ts` and `src/engine/progression/offseason.ts` for D5 (`TODO(M4)` + backfill news), D6 (human auto-renewal until M4 + trim news + `notifyExpiringContracts` copy), Missed #3 (position-aware veteran renewal age), and Missed #4 (age/retire before contract renewals + `releasePlayer` `seasonStats.clubId` reset).
2. **Update the spec docs to match the locked decisions:**
   - `docs/MATCH_ENGINE.md` (D1 10-season mean note + `toPitchCoords` 180° rotation + `getInjuries()`, D3 `0.5%` / `1.5×` straight red, D4 `homeEdge: 0.045` and `duelK: 0.0268`).
   - `docs/PROGRESSION_AND_TRANSFERS.md` (D5 temporary M1–M3 backfill note, D7 clearing `fixtures`/`results` at rollover, D8 new exponential market value and wage formulas).
   - `docs/ARCHITECTURE.md` (D7 note on clearing prior-season `fixtures`/`results` at rollover).
3. **Add/update tests:**
   - `tests/ratings.test.ts` (valuation & wage checkpoints at OVR `68 / 80 / 88`, free agent value `0`, club floor `50_000`).
   - `tests/generator.test.ts` (every club starts with `currentWagesWeekly <= wageBudgetWeekly * 0.95`).
   - `tests/match.test.ts` (`applyTactics` / `substitute` events surface on next `step()` without duplicating prior events).
   - `tests/season.test.ts` (`advanceDay()` no-ops during `OFFSEASON`; human expiring contracts auto-renew during M1–M3; stoppage-time sub logs `>= 1` minute).
4. **Re-run the full M1 verification gate:**
   - `npx vitest run` (all tests pass)
   - `npx tsc --noEmit` (0 errors)
   - `npx tsx scripts/calibrate.ts` (default seed `2026` passes all targets)
   - Quick regression check on a few fresh seeds (`--seed=42 --no-repeat`, `--seed=5555 --no-repeat`, `--seed=88888 --no-repeat`) to confirm the offseason ordering/contract fix keeps OVR drift, age, and table balance healthy.
5. **Initialize git and commit the clean M1 baseline (D2 approved):** run `git init` (using the existing `.gitignore`), stage files, and create the Milestone 1 baseline commit before writing Milestone 2 code.
6. **Start Milestone 2** from `docs/MILESTONES.md`.
