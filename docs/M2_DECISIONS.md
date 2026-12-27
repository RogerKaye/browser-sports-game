# Milestone 2 Audit, Fixes & Milestone 3 Decisions

Reviewed 2026-12-26 on commit `1f9bdec` (`Implement Milestone 2: playable mobile-first management shell`), following M1 baseline commit `cea3ab1`.

No code, tests, existing docs, or git state were modified during this review.

---

## 1. Verification Summary

| Check | Result |
|---|---|
| `npx vitest run` | **122 / 122 passed** (10 test files, ~6.0s) |
| `npm run typecheck` (`tsc --noEmit && tsc --noEmit -p tsconfig.engine.json`) | **0 errors** |
| `npm run build` | **Passed** (`index-*.js`: `455.77 kB` / `145.37 kB` gzipped, well under the `250 KB` budget; `sim.worker-*.js`: `169.89 kB`; `index-*.css`: `6.02 kB` gzipped) |
| `npx tsx scripts/calibrate.ts --no-repeat` (seed `2026`) | **14 / 14 targets passed** after M1 cleanup commit `cea3ab1` (digest `7159b40af27c1c84`, slowest season `429 ms`) |

**Gate Verdict:** Milestone 2 is clean, well-structured, and passes every automated gate. Apply the **6 small targeted fixes (F1–F6)** below, commit them, and proceed directly into **Milestone 3**.

---

## 2. Milestone 2 Fixes (Apply Before Starting Milestone 3)

### F1. Make random club selection deterministic in the worker
- **File & lines:** `src/worker/handler.ts:119-123`
- **Problem:** `createCareer()` calls `Math.random()` when `career.clubId === 'RANDOM'`, breaking seed determinism and duplicating logic that `createWorld()` already handles with the seeded PRNG.
- **Fix:**
  1. Pass `humanClubId: career.clubId` directly to `createWorld({ seed: career.seed, saveId: career.saveId, humanManagerName: career.managerName, humanClubId: career.clubId })`.
  2. Read `const clubId = humanClubId(world)!;` and remove the `Math.random()` selection and redundant `assignHumanToClub(world, clubId)` call.
  3. Add a unit test in `tests/persistence.test.ts` verifying that two `createCareer()` calls with `clubId: 'RANDOM'` and the same `seed` assign the exact same club.

### F2. Prevent blank-screen hang when `openCareer` fires while busy
- **File & lines:** `src/ui/App.tsx:136-145`, `src/store/index.ts:60`
- **Problem:** `useApp`'s `run()` helper silently returns when `pendingOp !== null` (line `60`). If `App`'s `useEffect` triggers `openCareer` while another operation is still finishing, the call is dropped and `App` stays stuck rendering `null` on line `143`.
- **Fix:**
  1. In `App` (`src/ui/App.tsx:132-145`), subscribe to `const pendingOp = useApp((s) => s.pendingOp);`.
  2. Guard the effect with `if (needsLoad && pendingOp === null && route.saveId !== null) void openCareer(route.saveId);` and include `pendingOp` in the dependency array.
  3. Render a minimal centered loading placeholder (e.g. `<p className="py-16 text-center text-sm text-muted">Loading career…</p>`) instead of `null` while `needsLoad` is true.

### F3. Reset League Fixtures matchday stepper on new season & guard empty fixtures
- **File & lines:** `src/ui/screens/LeagueScreen.tsx:26`, `src/ui/screens/LeagueScreen.tsx:84-88`
- **Problem:** Clicking the header's **"New season"** button while viewing `League → Fixtures` leaves `<Fixtures>` mounted with `matchday` still stuck on `38` instead of resetting to `1`. Separately, `Math.max(...all.map((f) => f.matchday))` evaluates to `-Infinity` if `all` is ever empty.
- **Fix:**
  1. Pass `key={world.seasonNumber}` to `<Fixtures>` on line `26`.
  2. Compute `const last = all.length > 0 ? Math.max(...all.map((f) => f.matchday)) : 1;` on line `86`.

### F4. Mobile portrait polish for notched phones and 5-man formation lines
- **File & lines:** `src/ui/screens/SquadScreen.tsx:59`, `src/ui/screens/SquadScreen.tsx:142-145`
- **Problem:**
  1. On line `59`, the sticky swap bar uses hardcoded `top-[57px]`, which slides behind the sticky header whenever `env(safe-area-inset-top)` is non-zero on notched iPhones in PWA mode.
  2. On lines `142-145`, `MiniPitch` buttons are `w-[68px]` positioned across `left: ${10 + slot.baseY * 0.8}%`. In 5-man lines (`5-3-2` defense, `3-5-2` midfield) on a `375px` portrait viewport, adjacent labels overlap horizontally by ~`12px`.
- **Fix:**
  1. On line `59`, replace `top-[57px]` with `style={{ top: 'calc(57px + env(safe-area-inset-top))' }}`.
  2. In `MiniPitch` (lines `142-145`), change `w-[68px]` to `w-[56px]` (keeping the `size-11` / 44px circular badge intact) and spread positions with `left: ${7 + slot.baseY * 0.86}%`.

### F5. Surface Club Finances summary on Squad → Contracts
- **File & lines:** `src/ui/screens/SquadScreen.tsx:24`
- **Problem:** The club's own `balance`, `transferBudget`, and `currentWagesWeekly` vs `wageBudgetWeekly` are not shown anywhere in the M2 UI.
- **Fix:** When `tab === 'contracts'`, render a compact **`Club Finances`** `<Card>` above `<PlayerTable players={squadOf(world, club)} view="contracts" />` showing:
  - **Cash Balance** (`money(club.finances.balance)`)
  - **Transfer Budget** (`money(club.finances.transferBudget)`)
  - **Weekly Wages** (`${money(club.finances.currentWagesWeekly)} / ${money(club.finances.wageBudgetWeekly)}`) with a usage `<Bar>` (ratio clamped to `0–100%`).

### F6. Safe in-app `BackButton` navigation
- **File & lines:** `src/ui/components/BackButton.tsx:10`, `src/store/index.ts:89-93`, `src/store/index.ts:170`
- **Problem:** Checking `window.history.length > 1` navigates completely out of the app when the user opened a deep hash URL in an existing browser tab.
- **Fix:**
  1. Add `historyDepth: number` (initial `0`) to `useApp` (`src/store/index.ts`).
  2. Increment `historyDepth` on `navigate(route, false)` (leave unchanged on `replace = true`).
  3. Decrement `historyDepth` (clamped to `Math.max(0, s.historyDepth - 1)`) in the `popstate` handler.
  4. In `BackButton` (`src/ui/components/BackButton.tsx:10`), call `window.history.back()` only when `useApp.getState().historyDepth > 0`; otherwise call `useApp.getState().go({ screen: 'home' })`.

---

## 3. Milestone 3 Architectural Guidance

Lock these interfaces before implementing Milestone 3 (`docs/MILESTONES.md`, `docs/MATCH_ENGINE.md` §6–§7, `docs/UI_AND_MOBILE.md` §4D):

### M3-1. Worker Live Match API (`src/worker/handler.ts`)
Hold at most one active live `MatchSession` inside `createSimApi` alongside `active: WorldState`:
- `startLiveMatch(fixtureId: string)` — opens the session with `{ recordEvents: true, humanControls: true }`, returns initial snapshot plus club kits/names and player short lookup (or let UI read static metadata from `world`).
- `stepLiveMatch()` — advances one possession via `session.step()`.
- `applyLiveTactics(patch: TacticsPatch)` — applies tactical/formation change to the human side (effective next possession).
- `substituteLive(playerOutId: string, playerInId: string)` — performs a substitution on the human side (returns `{ ok, error? }` plus updated snapshot).
- `finishLiveMatch()` — runs remaining possessions to completion (`runToCompletion()`).
- `abandonLiveMatch()` — discards the session without mutating `world`, leaving the fixture unplayed on the current matchday.

When a live match reaches `done === true` (via `stepLiveMatch` or `finishLiveMatch`), perform completion atomically in the worker:
1. `commitMatch(world, result, session.getInjuries())`
2. Finish the remaining AI fixtures of that matchday via `advanceDay(world)`
3. Persist `world` via `store.write(world)`
4. Return `{ step, world: toClient(world), saveError, events }` so the UI can persist the watched `MatchEvent[]` into `matchLogs` (or inject `matchLogs` storage into `SaveStore` so the worker writes it directly alongside `store.write(world)` — preferred if supported cleanly in both worker and tests).

### M3-2. `matchLogs` Persistence (`src/storage/saves.ts`)
- Add `writeMatchLog(saveId, fixtureId, events, db)` and `readMatchLog(saveId, fixtureId, db)`.
- Enforce a **FIFO cap of `30` watched match logs per `saveId`**: after inserting, delete the oldest entries by `createdAt` whenever count exceeds `30`.
- Add unit tests in `tests/persistence.test.ts` covering round-trip read/write and FIFO pruning at 30.

### M3-3. Matchday Entry Point & Full-Screen Mode
- Add `{ screen: 'live'; id: string }` to `CareerRoute` and `parseRoute`/`routeHash` (`src/store/route.ts`).
- On matchday (`next.date === world.currentDate`), update `nextAction(world)` (`src/store/selectors.ts:45-47`) to navigate to `{ screen: 'live', id: next.id }` with label **`"Play Live Match"`** (`short: 'Play'`). Keep a secondary **`Quick Sim`** button on `HomeScreen`'s Next Match card so users can still skip watching if they want.
- Hide the bottom tab bar, sidebar rail, and standard top header in `Shell` (`src/ui/App.tsx`) while `route.screen === 'live'` so the 2D pitch and docked live controls fill mobile portrait viewports.

### M3-4. 2D Choreography & Canvas Renderer
- **`src/ui/match/choreography.ts`** — Pure TypeScript (zero DOM/Canvas imports so Vitest can test it directly).
  - Translate each `MatchEvent` + home/away formations into smooth frame keyframes using the formation-anchored elastic shift model (`docs/MATCH_ENGINE.md` §7).
  - Always use `toPitchCoords` (`src/engine/match/formations.ts`) for away formation coordinates (180° flip of both `x` and `y`).
  - Add a unit test verifying bounded `[0, 100]` coordinates, finite numbers, and anti-clumping player spacing across full simulated matches with `recordEvents: true`.
- **`src/ui/match/pitchRenderer.ts`** — DPR-scaled HTML5 Canvas 2D renderer.
  - Use `getClashFreeKit(home, away)` (`src/engine/generator/kits.ts`) for distinct dot colors and readable shirt numbers.
  - Orientation transform lives purely here: **vertical portrait on `< 1024px`** (user's team always attacks UP), **horizontal landscape on `≥ 1024px`**.
- **Playback UX:**
  - Speed controls: `Pause`, `1×`, `4×`, `8×`, **`Key Highlights`** (default).
  - In `Key Highlights`, play possessions containing any `event.isHighlight === true` at `1×` including **1–2 preceding buildup events** from the same `possessionId`; fast-forward mundane possessions.
  - Auto-pause at `HALFTIME` with concise stats + **`Start Second Half`**.
  - At `FULLTIME`, show MVP/score/stats summary and **`Continue`** (returns to `match` report or `home`).

---

## 4. Ordered Next Steps for Claude Code

1. Apply Milestone 2 fixes **F1–F6** and add the `clubId: 'RANDOM'` determinism test in `tests/persistence.test.ts`.
2. Verify: `npx vitest run`, `npm run build` (includes strict typecheck on app + engine), and quick visual check at `375×812` portrait and `1280×800` desktop (`Squad → Lineup` with `5-3-2`, `Squad → Contracts` showing Club Finances, and `League → Fixtures` rolling into Season 2).
3. Commit the M2 polish patch: `fix: milestone 2 review polish`.
4. Implement **Milestone 3** following `docs/MILESTONES.md`, `docs/MATCH_ENGINE.md` §6–§7, `docs/UI_AND_MOBILE.md` §4D, and §3 above.
5. Run the M3 verification gate (`npx vitest run`, `npm run build`, choreography tests, live match playtest in both `Key Highlights` and `1×/4×` modes with live tactic change + substitution + halftime + full-time commit at `375×812` and `1280×800`).
6. Commit Milestone 3 and write `docs/M3_REPORT.md` covering test/build results and any open decisions before starting Milestone 4.
