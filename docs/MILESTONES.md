# Implementation Milestones

Implement these four milestones **strictly in order**. Do **not** begin the next milestone until every item in the current milestone's verification gate passes.

---

## Milestone 1 — Pure Engine & Statistical Calibration

**Goal:** Build the 100% pure-TypeScript core engine and prove via headless multi-season simulation that the soccer math feels realistic before writing any UI.

### Deliverables
1. Project bootstrap: `package.json`, `tsconfig.json` (strict mode), `vitest.config.ts`.
2. `src/engine/rng/` — Seeded deterministic PRNG (`mulberry32`) with serializable state and helpers.
3. `src/engine/types/` — All interfaces from `docs/DATA_MODEL.md`.
4. `src/engine/ratings/` — `calculateOvr` (exact 17-attribute weights summing to `1.00`), `getPositionEffectiveness`, `calculateEffectiveAttributes`.
5. `src/engine/generator/` — Procedural 20-club league generator (4 tiers, 24-man squads, realistic ages/attributes/kits, 40 free agents, clash-free kit helper).
6. `src/engine/calendar/` — Double round-robin Berger fixture generator + daily simulation loop (injuries, recovery, suspensions, matchday execution).
7. `src/engine/match/` — Unified zone/possession engine (`MatchSession` with `step()`, `applyTactics()`, `substitute()`, `getSnapshot()`, `runToCompletion()`), tactical modifiers, fatigue, cards, injuries, match ratings, and AI mid-match manager.
8. `src/engine/league/` — Standings table, leaders, awards, and `SeasonArchive` builder.
9. `src/engine/progression/` — Aging, attribute growth/decline, retirements, youth intake, offseason rollover.
10. `scripts/calibrate.ts` — Headless CLI runner simulating **10 full seasons (3,800 matches)** and printing a formatted metrics report against every target in `docs/MATCH_ENGINE.md` §8.
11. `tests/` — Vitest unit tests covering PRNG determinism, OVR weight sums (`= 1.00`), OOP matrix, Berger schedule validity (every pair plays once home & once away, 38 matchdays, no duplicate dates per club), `MatchSession` live subs/tactics, and full-season zero-crash soak test.

### Verification Gate
- `npx vitest run` passes with **0 failures**.
- `npx tsx scripts/calibrate.ts` prints metrics where **every target** in `docs/MATCH_ENGINE.md` §8 is met (goals/match `2.55–2.95`, H/D/A `43–48% / 24–28% / 26–31%`, shots `22–28`, Golden Boot `18–30`, champion pts `78–94`, 18th pts `30–40`, yellows `3.2–4.5`, reds `0.10–0.18`, OVR drift `≤ ±2.5`, 380 matches in `< 1,000 ms`).
- Confirm zero imports from `react`, `zustand`, `dexie`, or DOM APIs anywhere inside `src/engine/`.
- Re-run with the same seed and confirm identical final tables and top scorers.

---

## Milestone 2 — Persistence, Web Worker & Mobile-First Core UI

**Goal:** Playable browser career shell on phone and desktop with instant local saves, calendar advancement, squad management, league tables, and player profiles. (Matches can use `"Quick Sim"` in M2 before the live 2D viewer arrives in M3.)

### Deliverables
1. UI setup: `Vite`, `React 19`, `Tailwind CSS v4`, `Zustand`, `Dexie.js`, `lucide-react`.
2. `src/storage/` — Dexie schema (`saves`, `saveSnapshots`, `matchLogs`), save/load, delete, JSON export/import.
3. `src/worker/` — Web Worker RPC bridge (`sim.worker.ts` + typed `SimClient`) running world creation, day/month/season sims, and squad tactic updates off the main thread.
4. `src/store/` — Zustand store connecting UI to `SimClient` and Dexie.
5. Responsive shell: Mobile bottom tab bar (`375px` portrait) + desktop left sidebar rail (`≥ 1024px`).
6. Screens:
   - New Career & Save Slots (including Random Club & JSON import/export).
   - Home / Calendar Hub (next match card, Quick Sim Match / Day / Month / Season, alerts, news).
   - Squad & Tactics (`Lineup`, `Stats`, `Attributes`, `Contracts` tabs, mini-pitch preview, **tap-to-swap** XI/bench, formation & tactical pills, set-piece takers).
   - League Table, Fixtures (with completed match box score view), Leaders, History.
   - Player Profile (all 17 attributes clearly grouped, OVR/POT badges, fitness, contract, season/career stats).

### Verification Gate
- `npm run build` succeeds cleanly with strict TypeScript (`tsc --noEmit`).
- Create a new career, swap starters via tap-to-swap, sim an entire season, roll into Season 2, reload the browser tab, and confirm state persists identically from IndexedDB.
- Inspect every screen at **`375×812` mobile viewport** and **`1280×800` desktop viewport** — zero horizontal overflow on page body, all touch targets ≥ 44px, readable tabular numbers.

---

## Milestone 3 — Live 2D Dot Match Viewer & In-Game Choices

**Goal:** Deliver the signature BBGM × FM experience: watch matches unfold as smooth animated 2D dots on mobile or desktop and intervene live with tactics and substitutions.

### Deliverables
1. `src/ui/match/choreography.ts` — Pure keyframe translator turning `MatchEvent` + formations into elastic formation-anchored positions and explicit actor waypoints (no beehive clumping).
2. `src/ui/match/pitchRenderer.ts` — DPR-aware HTML5 Canvas 2D renderer supporting **vertical portrait orientation** (user attacks UP) and **horizontal landscape orientation**, kit colors + shirt numbers, clash-free away kit, ball flight shadow, pulsing carrier/goal highlights.
3. Live Matchday Screen:
   - Pinned scoreboard, live clock, live xG, thumb-friendly speed controls (`Pause`, `1×`, `4×`, `8×`, `Key Highlights`).
   - Docked tabbed drawer (`Commentary`, `Tactics & Subs`, `Stats`, `Ratings`).
   - Live tactical adjustments and substitutions (up to 5) piped directly to `MatchSession` in the Web Worker and effective on the next possession.
   - Halftime pause summary and Full-Time MVP/stats summary.
4. Persist watched matches into `matchLogs` Dexie table (FIFO cap of `30`).
5. Unit test verifying `choreography.ts` produces bounded coordinates (`[0, 100]`), valid finite numbers, and distinct player spacing (no overlapping clumping).

### Verification Gate
- `npx vitest run` and `npm run build` pass.
- Play a full live match in **Key Highlights** mode and **1×/4×** mode at `375×812` portrait and `1280×800` desktop:
  - Animations run smoothly with visible passes, wing crosses, aerial duels, shots, saves, and goals.
  - Pause mid-match, change mentality to `ALL_OUT_ATTACK`, make a substitution, resume, and verify commentary + stats + pitch dots immediately reflect the new player and setup.
  - Halftime triggers cleanly, full-time commits result + updates standings + simulates the rest of the matchday.

---

## Milestone 4 — Basic Transfers, Free Agents, Multi-Season Polish & PWA

**Goal:** Layer in the basic transfer market and free agent system, finalize multi-season continuity, and make the app installable offline on phones.

### Deliverables
1. `src/engine/transfers/` — Market value, wage demand, free agent signing, transfer window gating, 2-round club-to-club offer/counter/reject negotiation, transfer listing, AI club bids, AI roster maintenance.
2. Transfers & Finances Screen (`Market`, `Free Agents`, `Offers`, `Finances` tabs) + player actions on Player Profile (`Make Offer`, `Sign Free Agent`, `List for Transfer`, `Renew`, `Release`).
3. Offseason expiring-contract prompt for the human club.
4. `vite-plugin-pwa` manifest, offline service worker, app icons, `safe-area-inset` checks.
5. Vitest tests for market value/wage curves, transfer window gating, free agent acceptance/rejection, 2-round negotiation, and 5-season soak test with active AI transfers confirming every club maintains valid GK/squad counts and non-NaN finances.

### Verification Gate
- `npx vitest run` and `npm run build` pass cleanly.
- Complete a full multi-season cycle: buy a player in Summer window, sign a free agent, list and sell a player, play through Season 2, check `Season Archives`, `Manager Career History`, and player attribute aging.
- Verify PWA builds cleanly with service worker generated and loads offline after first visit.
