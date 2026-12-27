# UI & Mobile-First Design Spec

The game must feel **native, fast, and thumb-friendly on a phone (`375×812` portrait)** while gracefully expanding into a spacious Basketball GM / Football Manager analytics dashboard on desktop (`≥ 1024px`).

---

## 1. Visual Language & Theme

- **Aesthetic:** Crisp dark-mode sports analytics terminal (high contrast, dense-but-breathable stats, minimal chrome).
- **Palette (Tailwind v4 theme tokens):**
  - App background: `#0b1120` (deep slate-navy)
  - Card / panel surface: `#111827` with subtle border `#1f2937`
  - Primary text: `#f8fafc`, muted text: `#94a3b8`
  - Accent (interactive / live): `#10b981` (pitch emerald)
  - Pitch turf: alternating subtle stripes `#14532d` / `#166534` with crisp `#ecfdf5` markings at ~`0.75` opacity
- **Rating Color Bands (consistent everywhere — lists, profiles, match ratings):**
  - `85–99` (Elite): Emerald `#34d399`
  - `75–84` (Strong): Cyan/Sky `#38bdf8`
  - `65–74` (Solid): Amber `#fbbf24`
  - `50–64` (Developing/Depth): Orange `#fb923c`
  - `< 50` (Poor): Rose `#fb7185`
- **Tabular numerals:** Always apply `tabular-nums` to scores, tables, clock, ratings, wages, and stats so columns never jitter during live simulation.
- **Touch targets:** Minimum `44×44px` height/width for all tappable buttons, pills, tabs, and swap rows.

---

## 2. Navigation Shell & Responsive Breakpoints

- **Mobile (`< 768px`):**
  - Sticky compact top header: Club badge/shortName, current date, quick `"Next"` / `"Play"` action indicator.
  - **Bottom tab bar (5 icons):** `Home` · `Squad` · `Match` (or `Calendar`) · `League` · `Market` (M4).
  - Full-screen **Matchday Mode** hides the bottom nav bar to maximize pitch + live controls space.
- **Desktop (`≥ 768px`):**
  - Fixed left sidebar rail (`220px`) with the same 5 destinations + save management link.
  - Multi-column content grids (e.g., side-by-side pitch + live commentary/tactics panel during Matchday).

---

## 3. PWA Configuration

- Configure `vite-plugin-pwa` with `registerType: 'autoUpdate'`, standalone display mode, dark theme color `#0b1120`, and clean soccer pitch SVG app icons so users can **"Add to Home Screen"** on iOS Safari and Android Chrome and play fully offline.
- Include `viewport-fit=cover` and respect CSS `env(safe-area-inset-bottom)` on the bottom nav and matchday control bar.

---

## 4. Screen-by-Screen Specifications

### A. New Career & Save Slots (`/`)
- List existing local saves from Dexie (`save.name`, club, season, date, `Continue` / `Export JSON` / `Delete`).
- `Import Save JSON` button.
- **New Career Wizard (2 quick steps):**
  1. Manager Name + optional seed (hidden behind "Advanced").
  2. Pick starting club from the 20 generated teams (shows club kit dot, Tier, Avg OVR, Budget, Expected Finish) — OR tap **"Random Club"**.
  *(Note: Future V2 adds an "Unemployed Journeyman" option right here without changing the flow.)*

### B. Home / Calendar Hub
- **Hero Next Match Card:** Opponent kit dot, Home/Away, Matchday `X/38`, kickoff date, recent form chips (`W D L`), primary CTA button: **`Play Live Match`** (when today is matchday) or **`Sim to Next Match`**.
- Secondary controls: `Sim 1 Day`, `Sim 1 Month`, `Sim Season` (inside a compact menu on mobile to avoid clutter).
- **Quick Glance Cards:** Current league position + points, Top Scorer, Squad Alerts (injuries, suspensions, low-fitness starters, expiring contracts).
- **Recent News Feed:** Last 5–8 items (results, injuries, transfers, awards).

### C. Squad & Tactics (Tap-to-Swap!)
- **Segmented tabs:** `Lineup` · `Stats` · `Attributes` · `Contracts`.
- **`Lineup` tab (mobile-first tap-to-swap):**
  - Compact visual **mini-pitch formation preview** at top showing all 11 starters as colored kit circles with `POS` + `OVR` + tiny stamina ring.
  - Below: Formation selector pill bar (`4-4-2`, `4-3-3`, `4-2-3-1`, `3-5-2`, `5-3-2`, `4-1-4-1`) + **Auto-Pick Best XI** button.
  - Tactical pills: **Mentality** (5-step segmented), **Pressing** (L/M/H), **Tempo** (S/N/F), **Width** (N/N/W).
  - **Set-piece takers** auto-default to highest `setPieces` starter, with simple tap dropdowns to override (Penalty, Free Kick, Corner).
  - **Tap-to-Swap interaction:** Tap any starter (highlights emerald border) → tap any bench/reserve player (or another starter) to swap slots immediately. **Zero drag-and-drop required.**
  - Clear inline badges: Out-of-position penalty warning (`OOP`), Injury cross (`INJ 12d`), Suspension card (`SUS 1m`), Stamina bar.
- **`Stats` / `Attributes` / `Contracts` tabs:** Horizontal-scroll safe tables with a **sticky left Name + POS column** so scrolling stats on a 375px screen stays effortless.

### D. Live 2D Matchday View (The Star Experience)
#### Mobile Portrait Layout (`375×812`)
```text
┌─────────────────────────────────────┐
│ NOR  1 - 0  ARS      64'   xG 1.4-0.6│  ← Pinned Scoreboard
│ [⏸] [1×] [4×] [8×] [★ Highlights]   │  ← Thumb Speed Bar
├─────────────────────────────────────┤
│                                     │
│         VERTICAL 2D PITCH           │
│      (User team attacks UP ↑)       │
│     • Animated dots w/ shirt #      │
│     • Smooth ball + aerial shadow   │
│     • Crisp subtle highlight pulse  │
│                                     │
├─────────────────────────────────────┤
│ [Feed] [Tactics & Subs] [Stats] [XI]│  ← Docked Bottom Drawer
├─────────────────────────────────────┤
│ 64' ⚡ Through ball to Vance!       │
│ 64' 🎯 Shot saved by keeper (0.28)  │
│ 63' Sub: Hale ON ↔ Brooks OFF       │
└─────────────────────────────────────┘
```

#### Desktop Landscape Layout (`≥ 1024px`)
- **Horizontal 2D pitch** on the left (~65% width) with scoreboard + speed controls pinned above it.
- Persistent tabbed panel (`Feed` / `Tactics & Subs` / `Stats` / `Ratings`) on the right (~35% width).

#### Live Matchday Controls & States
- **Speed Modes:** `Pause`, `1×`, `4×`, `8×`, `Key Highlights` (default recommended!).
- **Tactics & Subs Tab (works live while playing or paused):**
  - Tap-to-change `Mentality`, `Pressing`, `Tempo`, `Width`, or `Formation` — takes effect on the **very next possession** with an instant confirmation toast + commentary entry.
  - **Substitutions:** Shows remaining subs (`5/5`), starting XI with live **stamina bars + live match rating**, tap starter → tap bench player → confirm sub immediately.
- **Halftime Intermission:** Auto-pauses at `45'`, shows concise HT stats (Score, xG, Shots, Possession %) + quick `"Adjust Tactics"` or **`Start Second Half`**.
- **Full-Time Modal:** Final score, MVP badge, goal timeline, team stats comparison bar chart, player ratings, and **`Continue`** (commits day's other results & returns to Home or League).
- **Canvas Rendering Quality:**
  - Always scale canvas by `window.devicePixelRatio` for razor-sharp text/circles on Retina mobile screens.
  - Render home/away dots using kit `primaryColor` + `textColor` shirt numbers (with `getClashFreeKit` active).
  - Show a tiny radial arc around the active ball carrier dot and a soft shadow under airborne balls (crosses/corners/shots).
  - Use a small translucent **goal/chance banner** overlaid briefly on the pitch for goals, penalties, and red cards.

### E. League Table, Fixtures & Leaders
- **Segmented tabs:** `Table` · `Fixtures` · `Leaders` · `History`.
- **`Table`:** Rank, Club (kit dot + shortName), `P`, `W`, `D`, `L`, `GD`, `PTS`, last 5 `Form` dots (hidden on ultra-narrow view, shown ≥ 430px). Highlight Champion slot (`#1`), European band (`#2–4`), and Relegation band (`#18–20`). Highlight user's club row subtly.
- **`Fixtures`:** Matchday stepper (`< MD 14 >`), click any completed match to inspect its box score, scorers, stats, and player ratings.
- **`Leaders`:** Goals (Golden Boot), Assists, Clean Sheets, Avg Rating, xG.
- **`History`:** Past seasons table of Champions + awards (`SeasonArchive[]`).

### F. Player Profile
- Header: Name, Age, Nationality, Foot, Natural + Secondary Positions, Club, **large `OVR` & `POT` badges**.
- **17 Attributes grouped cleanly in 4 cards** (`Physical 4`, `Technical 8`, `Mental 3`, `Goalkeeping 2`) with horizontal colored bars + exact numeric values.
- **Current Status:** Fitness bar, Morale, Injury/Suspension status, Market Value, Weekly Wage, Years Remaining.
- **Tabs:** `Season Stats` · `Career History` · `Actions` (M4: Renew / List for Transfer / Release / Make Transfer Offer / Sign Free Agent).

### G. Transfers & Finances (M4)
- **Window Status Banner:** `"Summer Window Open · 21 days left"` or `"Window Closed (Opens Jan 1)"` (free agents always available).
- **Segmented tabs:** `Market` · `Free Agents` · `Offers` · `Finances`.
- **Filters:** Position chips (`ALL`, `GK`, `DEF`, `MID`, `ATT`), Min OVR slider, Max Age, Search by name, `"Transfer Listed Only"` toggle.
- Simple inline bid modal showing Market Value, Asking/Est. Price, Remaining Transfer Budget, and Remaining Wage Budget.
- `Finances` tab shows cash balance, weekly wage total vs. budget bar, broadcast income, and league position prize money preview.
