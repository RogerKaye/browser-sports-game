# Milestone 3 Verification, Decisions & Milestone 4 Guidance

Reviewed 2026-12-27 against `docs/M3_REPORT.md`, commit `347cf51` (`Implement Milestone 3: live 2D matchday`), M2 polish commit `b80ba5a`, and the **12 currently uncommitted files** implementing the `liveMatches` DB v2 journal and `handOver()` leave-early recovery.

No code, tests, existing docs, or git commits were modified during this review.

---

## 1. Independent Verification Summary

| Check | Result |
|---|---|
| `npx vitest run` | **144 / 144 passed** (11 files, including `tests/live.test.ts` — 19 tests) |
| `npm run typecheck` (`tsc --noEmit && tsc --noEmit -p tsconfig.engine.json`) | **0 errors** |
| `npm run build` | **Passed** (`index-*.js`: `491.52 kB` / `157.96 kB` gzipped, under `250 KB` budget; `sim.worker-*.js`: `172.83 kB`; `index-*.css`: `6.46 kB` gzipped) |
| `npx tsx scripts/calibrate.ts --no-repeat` (seed `2026`) | **14 / 14 targets passed**, identical digest `7159b40af27c1c84`, slowest season `382 ms` |
| Commit `b80ba5a` (M2 fixes `F1–F6`) | **Verified** — all 6 M2 review fixes landed cleanly |
| `PitchRenderer` goal placement | **Verified** across all 4 combinations (`portrait`/`landscape` × `flipped` true/false) — goals always sit outside the pitch lines |
| Working tree | **12 modified, uncommitted files** on top of `347cf51` (leave-early recovery + `handOver()`) |

**Gate Verdict:** Milestone 3 passes cleanly. Land the **3 small targeted fixes (`F2–F4`)**, commit the pending M3 work cleanly (`F1`), and proceed directly into **Milestone 4**.

*(Note: Manual phone testing and observing live penalty / red card banners remain good checks to run during final M4 polish.)*

---

## 2. Decisions on Milestone 3 Open Items

- **Leaving a match early (`liveMatches` journal + `handOver()`):** **Approved.** Replaying the journal up to the last possession and having the assistant finish the match prevents save-scumming, preserves full-match determinism, and falls back safely if a journal cannot be rebuilt.
- **OD1 — Live tactic changes:** **Keep match-only.** Do not overwrite the club's saved baseline tactics after full-time.
- **OD2 — Stored `matchLogs` viewer:** **Add a `Commentary` tab to `MatchReportScreen` in Milestone 4** whenever `readMatchLog(saveId, fixtureId)` returns stored events, with an `All` / `Key Events` toggle.
- **OD3 — Dot size vs. slight overlap on phones:** **Keep the readable dot size.** Legible shirt numbers on a `375px` portrait pitch matter more than eliminating minor overlap during tight marking; choreography already enforces spacing and prevents stacking/swarming.
- **OD4 — Shirt numbers:** **Keep per-match `1–20` for V1.** Defer permanent squad numbers to V2 so we avoid a player schema change before Milestone 4.

---

## 3. Milestone 3 Fixes (Apply & Commit Before Starting Milestone 4)

### F1. Commit the pending Milestone 3 working tree
- **State:** `12` modified files on top of `347cf51` (`docs/ARCHITECTURE.md`, `docs/M3_REPORT.md`, `docs/MATCH_ENGINE.md`, `src/engine/match/session.ts`, `src/storage/db.ts`, `src/storage/saves.ts`, `src/store/index.ts`, `src/ui/screens/LiveScreen.tsx`, `src/worker/handler.ts`, `src/worker/store.ts`, `tests/live.test.ts`, `tests/persistence.test.ts`).
- **Fix:** After applying **F2–F4** below and re-running the verification gate, commit all pending M3 files cleanly as:
  `fix: milestone 3 leave-early recovery and review polish`

### F2. `Key Highlights` misses substitutions inside `window.skipped` and adds empty 90ms stalls
- **Files & lines:** `src/ui/match/playback.ts:177-180`, `src/ui/match/choreography.ts:76, 378-405`
- **Problem:**
  1. `lead` and `tail` are always queued even when `window.skipped` or `window.rest` is empty, adding motionless `90 ms` clips before/after highlights.
  2. Worse, if `window.skipped` contains a `SUBSTITUTION` (which has `isHighlight: false`), `lead = buildSkip(window.skipped, this.pose, before, before)` does not update `shapes`. Then `shown = buildClip(window.shown, finalPose(lead), before, after)` animates the highlight without the incoming substitute in `shapes` until `changeShapes(shapesAfter)` runs at the end — hiding the substitute dot even if they score.
- **Fix:**
  1. Export a pure helper `applyShapeEvents(shapes: Shapes, events: readonly MatchEvent[]): Shapes` from `src/ui/match/choreography.ts` that walks `events` and applies `SUBSTITUTION` (`replaceId(s, q, p)`) and `RED_CARD` (`replaceId(s, p, null)`).
  2. In `src/ui/match/playback.ts:177-180`:
     - Compute `const mid = applyShapeEvents(before, window.skipped);`
     - Only push `lead = buildSkip(window.skipped, this.pose, before, mid)` when `window.skipped.length > 0`.
     - Build `shown = buildClip(window.shown, lead ? finalPose(lead) : this.pose, mid, after)`.
     - Only push `tail = buildSkip(window.rest, finalPose(shown), after, after)` when `window.rest.length > 0`.
  3. Add a unit test in `tests/live.test.ts` verifying that a highlight possession preceded by a `SUBSTITUTION` in `window.skipped` includes the incoming substitute (and excludes the withdrawn player) during the highlight clip.

### F3. `LiveScreen` Leave button double-tap race & `leaveLive` dropped while busy
- **Files & lines:** `src/ui/screens/LiveScreen.tsx:46-52, 97-101, 150-151`, `src/store/index.ts:66, 182-188`
- **Problem:**
  1. Inside the `"Leave this match?"` dialog (`LiveScreen.tsx:150-151`), `Leave` and `Stay` are not disabled while `leave()` runs. A double-tap on `Leave` hits `current === null` on the second tap, resolves immediately, reads `fixture.status === 'SCHEDULED'`, and navigates to `Home` before `leaveLiveMatch` finishes.
  2. `useApp.leaveLive()` (`store/index.ts:182`) goes through `run()`, which silently returns if `pendingOp !== null` (line `66`), so an unmount cleanup triggered while another operation is running can silently drop `leaveLiveMatch`.
- **Fix:**
  1. Add a `leavingBusy` boolean state in `LiveMatch` (`LiveScreen.tsx`) and disable both `Leave` and `Stay` while `leave()` is running.
  2. Update `leaveLive()` in `src/store/index.ts` to always call `sim.call('leaveLiveMatch')` directly without being gated by `pendingOp !== null` (the worker's `enqueue` already serializes commands strictly).

### F4. `LiveMatchPlayer.skipToEnd()` silently ignores taps during `this.busy`
- **File & lines:** `src/ui/match/playback.ts:119-121, 149-156`
- **Problem:** During `Key Highlights` or `8×` speed, `next()` sets `this.busy = true` on nearly every possession (~`90 ms` cadence). Tapping **Skip to full-time** during that worker roundtrip hits `if (this.busy || ...) return;` on line `120` and silently does nothing.
- **Fix:** Add `private pendingSkip = false;`. If `skipToEnd()` is called while `this.busy` is true (and not `closed` or `FINISHED`), set `this.pendingSkip = true` and return; inside `guard()`'s `finally` block after `this.busy = false`, if `this.pendingSkip` is set, clear it and invoke `void this.skipToEnd()`.

---

## 4. Milestone 4 Architectural & Financial Calibration Guidance

### M4-1. Fix 10-Season Club Finance Drift First
Verified diagnostic on seed `2026` at Season 11 start:
- Top clubs (`club_01`–`club_04`) accumulate **`€479M–€533M`** cash because clubs only pay ~`44` weekly wage cycles/year (summer jump skips ~`8` Mondays), broadcast revenue is high, and there are no non-wage operating costs.
- Bottom clubs drift **over wage budget**: `club_17` (`410K / 380K`, `1.08×`), `club_19` (`277K / 260K`, `1.07×`), and `club_20` (`283K / 225K`, `1.26×`) because weak clubs get first pick of free agents with zero wage-budget checks.

Apply these four targeted fixes at the start of Milestone 4:
1. **True 52-week wage year:** Inside `runOffseason()` (`src/engine/progression/offseason.ts`), deduct skipped summer wage weeks (`Math.floor(daysBetween(prevDate, nextDate) / 7) * club.finances.currentWagesWeekly`) so clubs no longer get 8 free weeks every summer.
2. **Moderate TV & prize income:**
   - In `src/engine/generator/world.ts:215`, lower `annualBroadcastRevenue` from `inBand(tier.wageBudget) * 40` to `inBand(tier.wageBudget) * 26`.
   - In `src/engine/generator/world.ts:261`, scale `prizeMoneyByPosition` to `€4M–€32M` (instead of `€6M–€40M`).
3. **Give relegation clubs realistic wage headroom:**
   - In `src/engine/progression/offseason.ts:25`, raise the bottom-end base in `settleClub` from `210` to `260`.
   - In `src/engine/generator/world.ts:26`, raise Tier 4 `wageBudget` minimum from `240e3` to `260e3`.
4. **Enforce wage-budget discipline on AI signings:** In both AI free-agent and AI transfer signings (`src/engine/progression/roster.ts` and `src/engine/transfers/`), require `currentWagesWeekly + playerWage <= wageBudgetWeekly * 1.05` (bypassing only if the club has `< 2 GK` or `< 18` total players).

### M4-2. Pure Engine Transfer Module (`src/engine/transfers/`)
Implement `docs/PROGRESSION_AND_TRANSFERS.md` §5:
- **Transfer windows:** Open during `SUMMER` (`07-15..08-31`) and `WINTER` (`01-01..01-31`); free agents available anytime.
- **Free agent signing:** Immediate accept/decline with clear one-line reason (`wage` vs `reputation` vs `squad cap`).
- **Club-to-club offers:** 2-round negotiation (`accept` / `counter` / `reject`) using `marketValue * depthMultiplier * (isListed ? 0.85 : 1.15)`.
- **Selling & contracts:** Transfer listing toggle, occasional incoming AI bids during open windows, release to free agency, contract renewals.
- **AI roster maintenance:** Active during open windows (~`15–30` league-wide deals/window), respecting positional minimums and the wage cap above.
- **Resolve both `TODO(M4)` markers:**
  - Replace human auto-renewal in `processContracts()` and human auto-backfill in `balanceRoster()` with the Offseason Expiring Contracts prompt (keep an emergency safety fallback only if the human would drop below `11` players or `0 GK`).

### M4-3. Milestone 4 UI Screens
- **5th navigation tab: `Market`** (`screen: 'market'`) with `Market` · `Free Agents` · `Offers` · `Finances` tabs, transfer window status banner, position/OVR/age/search/listed filters, and inline bid/sign modal.
- **`PlayerScreen` Actions:** `Make Offer`, `Sign Free Agent`, `Renew`, `List for Transfer`, `Release`.
- **`MatchReportScreen` Commentary tab (OD2):** Reads `readMatchLog(saveId, fixtureId)` and displays stored events with an `All` / `Key Events` toggle (shown only when a log exists).
- **Offseason Expiring Contracts prompt:** Shown on `HomeScreen`'s `SeasonSummary` before clicking `Start Season N+1`.

### M4-4. PWA & Offline Polish (`vite-plugin-pwa`)
- Install and configure `vite-plugin-pwa` (`registerType: 'autoUpdate'`, standalone display, `#0b1120` theme/background, icons derived from `public/icon.svg`).
- Verify the service worker and web manifest generate cleanly in `dist/` and that the app loads offline after first visit.

---

## 5. Ordered Next Steps for Claude Code

1. Apply Milestone 3 fixes **F2–F4** and add the `window.skipped` substitution test in `tests/live.test.ts`.
2. Verify: `npx vitest run` and `npm run build` pass.
3. Commit all pending M3 files cleanly (**F1**): `fix: milestone 3 leave-early recovery and review polish`.
4. Implement **Milestone 4** in order:
   - `M4-1` financial rebalancing
   - `M4-2` `src/engine/transfers/` + unit tests + 5-season transfer/finance soak test (confirming valid GK/squad counts, non-NaN finances, and bounded balances/wages)
   - `M4-3` Market / Finances / Contract / Commentary UI
   - `M4-4` `vite-plugin-pwa` offline manifest & service worker
5. Run the full M4 verification gate (`npx vitest run`, `npm run build`, `npx tsx scripts/calibrate.ts --no-repeat`, 5-season transfer/finance soak test, PWA build check).
6. Commit Milestone 4 and write `docs/M4_REPORT.md`.
