# Architecture

## High-Level System Design

The application is a **100% client-side, local-first PWA** with no backend server required. Heavy simulation work runs inside a **Web Worker** using a pure TypeScript engine, while **IndexedDB (Dexie.js)** persists career saves locally on the user's phone or desktop browser.

```text
+-------------------------------------------------------------------+
|                        React 19 UI Layer                          |
|  Home | Squad & Tactics | Live 2D Pitch | League | Player | Xfers |
|   (Mobile-first 375px portrait+, Bottom Nav / Desktop Rail)       |
+---------------------------------+---------------------------------+
                                  | actions / selectors
                                  v
+-------------------------------------------------------------------+
|                      Zustand Client Store                         |
|  activeWorldMeta | activeView | liveMatchUI | uiToast | pendingOp |
+-------------------+----------------------------+------------------+
                    | postMessage RPC            | direct async reads
                    v                            v
+-----------------------------------+  +----------------------------+
|       Simulation Web Worker       |  |    IndexedDB (Dexie.js)    |
|  (src/worker/sim.worker.ts)       |  |  - saves (metadata)        |
|                                   |  |  - saveSnapshots (World)   |
|  Wraps pure src/engine/ modules:  |  |  - matchLogs (watched only)|
|  - createNewWorld(config, seed)   |  +----------------------------+
|  - advanceDay / simToNextMatch    |                 ^
|  - simFullSeason (batch)          |                 | save/load
|  - createMatchSession (live)      |-----------------+
|  - step / applyTactics / sub      |   worker commits snapshots
|  - submitTransferOffer / signFA   |   on day/match/season end
+-----------------------------------+
                    |
                    v
+-------------------------------------------------------------------+
|                   Pure Engine (src/engine/)                       |
|  Zero DOM / React / Canvas / IndexedDB / Math.random()            |
|  types | rng | ratings | match | calendar | progression | ai |    |
|  generator | league | transfers                                   |
+-------------------------------------------------------------------+
```

---

## Module Boundaries

### 1. `src/engine/` (Pure Core)
Must compile and run directly in Node.js (via `Vitest` and `tsx scripts/calibrate.ts`) as well as in the browser Web Worker.

- **`types/`** — Canonical interfaces for world state, competitions, managers, clubs, players, tactics, matches, transfers, and archives.
- **`rng/`** — Seeded PRNG (`mulberry32`) with deterministic serializable state (`rng.getState()` / `rng.setState()`) so saving mid-season preserves full reproducibility. Includes `next()`, `int(min, max)`, `float(min, max)`, `chance(p)`, `normal(mean, stdDev)`, `pick(arr)`, `weightedPick(items)`, and `shuffle(arr)`.
- **`ratings/`** — Pure functions for `calculateOvr(attrs, position)`, `getPositionEffectiveness(player, slotPos)`, and `calculateEffectiveAttributes(player, slotPos, stamina)`.
- **`generator/`** — Procedural generator for leagues, clubs, stadiums, kit colors (with WCAG contrast helper), managers, and balanced 24-player squads.
- **`match/`** — The single unified zone/possession engine (`MatchSession`), choreography event payload builder, AI mid-match manager logic, and match rating calculator.
- **`calendar/`** — Berger table double round-robin fixture generator and day-by-day world advancer.
- **`progression/`** — Daily fitness recovery, injury healing, card suspension decrements, offseason aging/growth, youth intake, and retirements.
- **`league/`** — Standings table calculation (Points → GD → GF → Head-to-Head → Name), stat leaders, awards, and compact `SeasonArchive` builder.
- **`ai/`** — Pre-match lineup selection (respecting injuries, suspensions, stamina, and position fit), in-match sub/tactic logic, and basic roster maintenance.
- **`transfers/`** *(M4)* — Market valuation, wage demand formula, free agent decisions, transfer window gating, 2-round negotiation logic and the daily AI market (`runTransferDay`, on its own seeded random stream). World schema version `2` marks the M4 economy; `storage/migrations.ts` upgrades older saves.

### 2. `src/storage/` (Dexie Persistence)
Encapsulates IndexedDB schema, migrations, save slots, and JSON export/import.

### 3. `src/worker/` (Web Worker Bridge)
Defines a typed request/response protocol so the main UI thread never blocks during multi-week sims or full-season simulations. Provides a clean async client wrapper (`SimClient`) used by Zustand. Note: in unit tests or SSR-less fallbacks, the same handler dispatch function can run synchronously on the main thread.

### 4. `src/store/` (Zustand State)
Holds thin view state and caches derived projections (standings, squad rows, current fixture) rather than duplicating deep mutation logic. **All state mutations to `WorldState` go through `src/engine/` functions.**

### 5. `src/ui/` (Mobile-First Presentation)
- Uses Tailwind CSS v4 with semantic CSS custom properties for dark-mode sports analytics styling.
- **`src/ui/match/`** contains:
  - `choreography.ts` — Pure translator turning a `MatchEvent` + home/away formations into smooth 2D frame keyframes.
  - `pitchRenderer.ts` — Stateless HTML5 Canvas 2D renderer supporting both **horizontal (desktop/landscape)** and **vertical (mobile portrait)** pitch orientations using coordinate transforms only.

---

## Multi-League Journeyman Future-Proofing (V1 → V2)

Even though V1 generates **one 20-team league**, these structural rules ensure V2 (20+ leagues, promotion/relegation, cups, unemployed start, coaching career ladder) requires **zero schema rewrites**:

1. **`Manager` is decoupled from `Club`:**
   - Every club references `managerId: string | null`, and every manager references `clubId: string | null`.
   - `humanManager.clubId === null` natively represents an unemployed coach.
   - `Manager` tracks `reputation (0–100)`, `careerHistory[]`, and `trophies[]`.
2. **`WorldState` stores maps/arrays of `Competition`s:**
   - Clubs carry `leagueId` (not a hardcoded assumption of "the one league").
   - Fixtures carry `competitionId` and `seasonNumber`, ready for domestic cups, playoffs, and continental tournaments.
   - `LeagueConfig` already contains `countryCode`, `tier`, `reputation`, `promotionSlots`, and `relegationSlots` (default `0` or metadata-only in V1).
3. **Engine functions accept `competitionId` / `clubId`:**
   - Never hardcode `20` teams or `38` matchdays inside `calendar/`, `league/`, or `match/`. Derive counts from the competition's `clubIds.length`.
4. **Memory discipline for 20+ leagues on mobile:**
   - **Never** embed full `MatchEvent[]` arrays inside `WorldState`.
   - Background/simulated matches execute through the same `MatchSession` with `recordEvents: false` (or immediately discard event logs after extracting `MatchResult`, `MatchTeamStats`, and `MatchPlayerRating[]`).
   - Only matches the user **watches live** (or explicitly opts to save) persist their `MatchEvent[]` timeline into the separate `matchLogs` Dexie table.
   - Clear the previous season's `fixtures` and `results` at offseason rollover. `seasonArchives` (final table and awards), each player's `pastSeasons` and recent watched `matchLogs` are what survive.
   - Cap stored `matchLogs` to the most recent `30` watched matches (FIFO pruning) so mobile browser storage stays small.

---

## Persistence Schema (Dexie.js)

Database name: `SoccerGMDB`, currently at version `2`:

| Table | Primary Key & Indexes | Contents |
| :--- | :--- | :--- |
| `saves` | `id`, `updatedAt` | Lightweight `SaveMeta` list for instant home screen load (save name, club name, manager name, season, day, version). |
| `saveSnapshots` | `saveId` | Serialized `WorldState` (using plain objects/arrays only — no `Map`/`Set` or class instances). |
| `matchLogs` | `[saveId+fixtureId]`, `saveId`, `createdAt` | Full `MatchEvent[]` + commentary replay data for watched matches only. |
| `liveMatches` | `saveId` | Journal of a live match in progress: possessions played and the user's changes. Deleted by the next world save. |

### Serialization Rules
- Keep `WorldState` strictly JSON-serializable (`Record<string, T>` instead of `Map`, arrays instead of `Set`).
- Store `rngState: number` inside `WorldState` so reloads continue the exact deterministic timeline.
- Include `schemaVersion: number` on `WorldState` and write a simple migration pipeline stub in `src/storage/migrations.ts`.
- Support **Export Save (.json)** and **Import Save (.json)** (excluding bloated `matchLogs`, or optionally including them) for easy backup across phone and desktop.

---

## Live Match State Ownership

While a live match is in progress:
- The **Web Worker** owns the live `MatchSession` instance (mutated only via `step`, `applyTactics`, `substitute`, `runToCompletion`).
- The **UI** receives immutable `MatchStepPayload` snapshots (`state`, `events`, `stats`, `ratings`) and plays back their animation keyframes on Canvas at `1×`, `4×`, `8×`, or `Key Highlights` speed.
- Changing tactics or making a substitution during playback sends a command to `MatchSession`, taking effect immediately on the **very next possession**.
- On full-time, the worker commits the `MatchResult` to `WorldState`, simulates the rest of that matchday's AI fixtures, writes the updated snapshot to `saveSnapshots`, and optionally writes the watched `MatchEvent[]` into `matchLogs`.
- If the user leaves the match, `handOver()` gives their side to the AI manager, the match is played out and the result counts.
- If the user closes or reloads the page mid-match, opening the career again rebuilds the match from its `liveMatches` journal up to the last possession played, then finishes it the same way.

---

## Performance Budgets

| Operation | Target Budget |
| :--- | :--- |
| Single headless match sim (recordEvents: false) | `< 2 ms` (desktop), `< 5 ms` (mid-range mobile) |
| Full matchday (10 matches) | `< 25 ms` |
| Full 20-team season (380 matches) | `< 1,000 ms` inside Web Worker |
| IndexedDB save snapshot write (1 league) | `< 80 ms` |
| Live 2D Canvas animation loop | `60 fps` (gracefully degrades to `30 fps` on battery saver) |
| Initial JS bundle (gzipped) | `< 250 KB` |
