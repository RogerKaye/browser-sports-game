# CLAUDE.md — Browser Soccer Manager Specification

Welcome! This repository currently contains the **architecture and design specification** for a client-side browser soccer management game combining **Basketball GM** (speed, clarity, zero-fog-of-war ratings, multi-season depth, instant local saves) with **Football Manager** (tactical expression, 2D live animated dot matchday, real-time subs and instructions).

Your job is to implement this game **strictly milestone by milestone** (`M1` → `M2` → `M3` → `M4`) as defined in [docs/MILESTONES.md](docs/MILESTONES.md).

---

## Locked Product Decisions

- **Platform:** Mobile-first browser PWA (playable cleanly at **375×812 portrait** on a phone and scaling smoothly to desktop), offline-capable via IndexedDB (`Dexie.js`).
- **Ratings visibility:** **No fog of war / no scouting.** All 17 attributes, `OVR`, and `POT` are directly visible for every player.
- **Attribute count:** **17 soccer attributes** (`0–100` integer scale) across 4 categories (Physical, Technical including `heading` and `setPieces`, Mental, Goalkeeping).
- **League scope:** V1 ships with **one 20-team league** (38 double round-robin matches). However, the data model **must** preserve the decoupled `World → Competitions → Clubs` and `Manager (clubId: string | null)` design so a multi-league "unemployed bum → top-flight coach" journeyman mode can be added in V2 without rewriting schemas.
- **Match viewer:** Unified pure-TypeScript possession/zone match engine powering both ultra-fast background simulation and **2D animated dot playback** on HTML5 Canvas with pause, speed controls, Key Highlights, live substitutions, and live tactical changes.
- **Transfers:** Basic transfer market and free agent logic only in **M4**, after core engine, mobile shell, and live 2D matchday are solid and verified.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| Build & Dev | `Vite` + `TypeScript` (strict mode, `noUncheckedIndexedAccess: true`) |
| UI Framework | `React 19` + `Tailwind CSS v4` |
| State Management | `Zustand` |
| Local Persistence | `Dexie.js` (IndexedDB) + JSON export/import |
| Background Compute | Native `Web Worker` (`src/worker/`) |
| Live 2D Pitch | `HTML5 Canvas 2D` with `requestAnimationFrame` + DPR scaling |
| Testing | `Vitest` (+ `tsx` CLI script for multi-season engine calibration) |
| Offline / Mobile | `vite-plugin-pwa` |
| Icons | `lucide-react` |

---

## Target Directory Layout

```text
├── CLAUDE.md
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DATA_MODEL.md
│   ├── MATCH_ENGINE.md
│   ├── PROGRESSION_AND_TRANSFERS.md
│   ├── UI_AND_MOBILE.md
│   └── MILESTONES.md
├── scripts/
│   └── calibrate.ts              # Headless 10-season calibration runner (M1)
├── src/
│   ├── engine/                   # 100% pure TS — zero DOM/React/IndexedDB/Canvas
│   │   ├── types/                # All interfaces from DATA_MODEL.md
│   │   ├── rng/                  # Seeded PRNG (mulberry32) + weighted helpers
│   │   ├── ratings/              # OVR, POT, out-of-position penalties
│   │   ├── match/                # Unified zone/possession engine + MatchSession
│   │   ├── calendar/             # Berger fixture generator + daily sim loop
│   │   ├── progression/          # Aging, growth, injuries, youth intake, retirements
│   │   ├── transfers/            # Market values, free agents, simple negotiations (M4)
│   │   ├── ai/                   # Lineup selection, in-match subs, roster maintenance
│   │   ├── generator/            # Procedural 20-club league & realistic rosters
│   │   └── league/               # Standings, leaders, awards, season archival
│   ├── storage/                  # Dexie schema, save/load, JSON import/export
│   ├── worker/                   # Web Worker protocol wrapping pure engine calls
│   ├── store/                    # Zustand slices connected to worker & storage
│   └── ui/                       # Mobile-first React UI + Canvas 2D pitch renderer
│       ├── components/           # Shared mobile-safe primitives
│       ├── screens/              # NewCareer, Home, Squad, Matchday, League, Player, Transfers
│       └── match/                # Choreography keyframes + Canvas 2D renderer
└── tests/                        # Vitest unit & integration tests
```

---

## Specification Index

Read the relevant doc before implementing any module:

1. **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — Module boundaries, data flow, Web Worker bridge, IndexedDB persistence, V2 multi-league future-proofing, performance budgets.
2. **[docs/DATA_MODEL.md](docs/DATA_MODEL.md)** — Exact TypeScript types, 17 attributes, 10 positions, exact position-weighted `OVR` formulas (all summing to `1.00`), and out-of-position penalty matrix.
3. **[docs/MATCH_ENGINE.md](docs/MATCH_ENGINE.md)** — Normalized pitch coords, 15-zone state machine, attribute-to-action formulas, tactical & fatigue modifiers, `MatchSession` stepping API, AI in-match logic, 2D dot choreography, Key Highlights filter, and hard 10-season calibration targets.
4. **[docs/PROGRESSION_AND_TRANSFERS.md](docs/PROGRESSION_AND_TRANSFERS.md)** — 20-club procedural world generator, Berger fixture scheduling, daily simulation loop, aging/development curves, youth intake, retirements, basic transfers, free agents, and club finances.
5. **[docs/UI_AND_MOBILE.md](docs/UI_AND_MOBILE.md)** — Mobile-first design system, PWA config, screen wireframes/specs (including tap-to-swap tactics and portrait/landscape 2D pitch layout).
6. **[docs/MILESTONES.md](docs/MILESTONES.md)** — Ordered implementation plan (`M1`–`M4`), deliverables, verification commands, and strict gate criteria.

---

## Strict Architectural Invariants

1. **Pure engine isolation:** Nothing inside `src/engine/` may import from `react`, `zustand`, `dexie`, `src/ui/`, `src/storage/`, `src/worker/`, or access `window`, `document`, `localStorage`, or `canvas`.
2. **Deterministic randomness:** Never call `Math.random()` inside `src/engine/`. Every randomized function accepts an injected `Rng` instance. Given the same seed and user actions, simulations must produce byte-identical results.
3. **Single unified match engine:** Background quick-sims and live watched 2D matches execute the **exact same** `MatchSession` step engine. Never build a separate "fast stat formula" simulator.
4. **Mobile-first interaction:** Every screen must be usable at `375×812` portrait with ≥44px touch targets. Critical actions (starting XI selection, substitutions, formation swaps) use **tap-to-swap** — never drag-and-drop-only or hover-only controls.
5. **Follow milestones in order:** Do not start `M2` until `M1` passes calibration and unit tests. Do not start `M4` (transfers) until `M3` (live 2D matchday) is complete and playable on mobile viewports.
