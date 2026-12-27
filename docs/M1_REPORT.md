# Milestone 1 Report and Open Decisions

Written 2026-12-26 for the reviewer deciding what happens next. Milestone 1 (pure engine and calibration) is implemented. Milestone 2 has not been started. The project folder is not a git repository, so nothing is committed.

## 1. Gate status

| Check | Result |
|---|---|
| `npx vitest run` | 95 of 95 tests pass (8 files) |
| `npx tsc --noEmit` | No errors |
| `npx tsx scripts/calibrate.ts` | All targets met on the default seed, 2026 |
| Same seed run twice | Identical world hash, including tables and top scorers |
| Engine isolation | No React, storage, worker or DOM use in `src/engine/` (enforced by `tests/purity.test.ts`) |

### Calibration: 10 seasons, 3,800 matches, seed 2026

| Metric | Result | Target |
|---|---|---|
| Goals / match | 2.74 | 2.55–2.95 |
| Home / draw / away | 45.8% / 24.7% / 29.4% | 43–48 / 24–28 / 26–31 |
| Shots / match | 26.3 | 22–28 |
| xG / shot | 0.111 | 0.09–0.13 |
| Golden Boot goals, 10-season mean | 24.9 (seasons 20–33) | 18–30 |
| Champion points, 10-season mean | 86.2 (seasons 76–90) | 78–94 |
| 18th-place points, 10-season mean | 34.8 (seasons 31–39) | 30–40 |
| Yellow / red cards per match | 3.47 / 0.160 | 3.2–4.5 / 0.10–0.18 |
| OVR drift | +1.54 | within ±2.5 |
| Mean age after season 10 | 25.0 | 24.5–27.0 |
| Slowest 380-match season | 304 ms | under 1,000 ms |

### Known limits

- The three "mean" rows are judged on the 10-season average. The spec does not say whether every single season must be in range. On seed 2026, one Golden Boot winner (33) and one champion (76 points) fell outside.
- 15 other seeds were run on the final engine settings: 1–7, 101–104 and 201–204. Eleven passed everything. Four missed one target each:

| Seed | Miss |
|---|---|
| 5 | Golden Boot mean 30.3 (max 30) |
| 102 | Champion mean 77.2 (min 78) |
| 201 | Champion mean 76.4 (min 78) |
| 203 | Goals 2.55 when rounded, just under the 2.55 minimum |

- All 16 of those seeds were also looked at while tuning, so they are not an independent test. A fresh check should use seeds not listed here.
- Goals run at 0.93 per xG on seed 2026, so displayed xG slightly overstates scoring.

## 2. Decisions needed

### D1. What to do next
- **A. Start Milestone 2 (recommended).** The specified gate passes, and tuning can continue later in `src/engine/match/constants.ts`.
- **B. Tune further first.** Only needed if the gate should hold on most seeds or in every season. The weakest metric is champion points, which run low on some seeds.

### D2. Put the project under git
**Recommended: yes, before Milestone 2.** There is currently no history to go back to. A `.gitignore` already exists. The user has not yet asked for a repository or a commit.

### D3. Straight red card rate
The spec says about 0.8% of fouls; the engine uses a base of 0.5%, raised 1.5× for cynical fouls. With about 22 fouls per match, 0.8% alone gives roughly 0.18 reds, the top of the 0.10–0.18 target, before any second yellows.
- **A. Keep 0.5% and update the spec text (recommended).**
- **B. Restore 0.8%** and widen the red card target or cut fouls.

### D4. Extra home advantage
The spec's 1.04 attribute multiplier alone gave home win rates of about 42–44% in tuning, often under the 43% minimum. A small extra term (`homeEdge: 0.045`) was added to duels.
- **A. Keep it and document it in the spec (recommended).**
- **B. Remove it** and raise the 1.04 multiplier instead.

### D5. Free agents before Milestone 4
In the offseason, clubs sign free agents only to meet positional minimums or a 22-player squad. Without this, retirements and releases could leave clubs short. There are no fees, bids or windows.
- **A. Keep it as roster maintenance (recommended).**
- **B. Remove it** and cover gaps with extra youth players until Milestone 4.

### D6. Human club contracts and squad size
Until the Milestone 4 contract prompt exists, the human club's expiring contracts follow the AI rule: good enough players renew, others are released. The club gets a news item listing expiring contracts when the season ends. Squads over 30 are trimmed automatically (AI clubs: over 25).
- **A. Keep until Milestone 4 (recommended).**
- **B. Renew all of the human's players automatically**, so none leave without the user's choice.
- **C. Bring a basic renew/release screen forward into Milestone 2.**

### D7. Match history between seasons
At rollover, the previous season's fixtures and match results are deleted to keep saves small. The final table, awards and player season stats are kept. Past-season box scores are therefore unavailable.
- **A. Keep deleting them (recommended).** The UI spec's History tab only asks for champions and awards.
- **B. Keep them**, which makes saves grow every season.

### D8. Market value and wage formulas (needed before Milestone 4)
The formulas in `docs/PROGRESSION_AND_TRANSFERS.md` §5 do not produce the values in their own comments. They are implemented exactly as written. Base values, before age, potential and contract factors:

| OVR | Value: formula | Value: comment | Weekly wage: formula | Weekly wage: comment |
|---|---|---|---|---|
| 68 | €0.41M | €1.5M | €19K | €16K |
| 80 | €0.91M | €18M | €38K | €58K |
| 88 | €1.38M | €65M | €55K | €110K |

Changing only the multiplier cannot fix the values, because the comments imply a much steeper curve. Clubs start with transfer budgets of €5M–€80M, so formula values would make almost every player affordable.
- **A. Treat the comments as the intent and refit both curves (recommended).** Wage changes affect Milestone 1 finances, so club balances should be rechecked.
- **B. Treat the formulas as the intent** and shrink the budgets.

## 3. Details later milestones must respect

- **Away coordinates:** the away side is rotated 180° (both `x` and `y`), while the spec only mentions `x`. This makes a left back face the opposing right winger. The Milestone 3 renderer should use `toPitchCoords` in `src/engine/match/formations.ts` for formation positions.
- **Injuries:** `MatchResult` has no injury field, so `MatchSession` has an extra `getInjuries()` method. Pass its result to `commitMatch` along with the match result.
- **Live matches:** call `advanceDay` with `pauseForHumanMatch`, then `openMatch`, then `commitMatch`, then `advanceDay` again to finish that day.
- **Replays:** each fixture's randomness comes from the world seed and fixture ID. Reloading and replaying with the same lineup and choices gives the same match.
- **Interpretations:** two yellows give a one-match ban and do not count towards accumulation. Fitness recovers by 6 per day below 50, otherwise by 9. Matchday 1 is the first Saturday on or after August 15.

## 4. Where to look

| Topic | File |
|---|---|
| Match tuning numbers | `src/engine/match/constants.ts` |
| Match engine | `src/engine/match/session.ts` |
| Season loop and saving results | `src/engine/calendar/season.ts`, `matchday.ts` |
| Ageing, contracts, youth, rollover | `src/engine/progression/` |
| Value and wage formulas | `src/engine/ratings/valuation.ts` |
| Calibration runner | `scripts/calibrate.ts` (`--seed=N`, `--seasons=N`, `--no-repeat`) |
