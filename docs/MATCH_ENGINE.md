# Unified Match Engine & 2D Choreography

One pure-TypeScript possession/zone engine (`src/engine/match/`) powers **both**:
1. **Background simulation:** Runs an entire 90-minute match in ~1–2 ms (`recordEvents: false`).
2. **Live 2D Matchday playback:** Steps possession-by-possession, emits structured `MatchEvent[]` with normalized pitch coordinates, accepts live tactical changes and substitutions mid-match, and renders smooth 60fps animated dots.

---

## 1. Normalized Pitch Coordinates & 15-Zone Grid

All engine logic and event payloads use a **single canonical coordinate space**:
- **`x`: `0 → 100`** (length of pitch, **home goal at `x = 0`**, **away goal at `x = 100`**).
- **`y`: `0 → 100`** (width of pitch, left touchline at `y = 0`, right touchline at `y = 100`, center at `y = 50`).
- For the **AWAY** team attacking toward `x = 0`, rotate the pitch 180°: `attackX = 100 - x` **and** `attackY = 100 - y`, so a left back faces the opposing right winger. Always convert with `toPitchCoords(side, x, y)` from `src/engine/match/formations.ts`, including for away formation anchors in the renderer.

*(Note: At halftime, visual teams can swap ends in the Canvas renderer if desired, or keep attacking direction consistent for mobile clarity — recommended default on mobile portrait: **user's team always attacks UP**.)*

### 15 Zones (5 Length Bands × 3 Width Lanes)
- **Length bands (`x` from attacking team's perspective):**
  - `0`: Own Box / Deep (`0–20`)
  - `1`: Def Third (`20–40`)
  - `2`: Midfield (`40–60`)
  - `3`: Att Third (`60–80`)
  - `4`: Final Third / Box (`80–100`)
- **Width lanes (`y`):**
  - `0`: Left (`0–33`)
  - `1`: Center (`33–67`)
  - `2`: Right (`67–100`)

---

## 2. Effective Attributes & Fatigue

Before resolving any action involving player `p` in tactical slot `slotPos`:

```ts
// 1. Out-of-position penalty (1.00 / 0.94 / 0.86 / 0.72 / 0.35)
const posMult = getPositionEffectiveness(p, slotPos);

// 2. Fatigue degradation (starts biting below 70% stamina)
const staminaRatio = Math.max(0, Math.min(1, currentStamina / 100));
const fatigueMult = staminaRatio >= 0.70
  ? 1.0
  : 0.65 + 0.35 * (staminaRatio / 0.70);

// 3. Home advantage (small subtle boost)
const homeMult = isHome ? 1.04 : 1.0;

// 4. Effective attribute
const eff = (attr: number) => clamp(attr * posMult * fatigueMult * homeMult, 1, 99);
```

In addition to the `1.04` home attribute multiplier, contested duels apply a small crowd edge to their log-odds: `+0.045` when the home side attacks, `-0.045` when the away side does (`TUNING.homeEdge`, see §4).

### Stamina Drain Per Minute
Each match lasts ~`90` minutes plus stoppage time (`1–3` mins FH, `2–6` mins SH). Base stamina drain per game minute:

```ts
const drainPerMin =
  0.52 *
  (1.28 - 0.50 * (player.attributes.stamina / 100)) *
  pressingDrainMult *   // LOW: 0.85 | MEDIUM: 1.00 | HIGH: 1.22
  tempoDrainMult *      // SLOW: 0.92 | NORMAL: 1.00 | FAST: 1.12
  roleDrainMult;        // GK: 0.15 | CB: 0.75 | ST: 0.88 | CM/CDM/CAM: 1.05 | LB/RB/LW/RW: 1.10
```

A player starting at `100` fitness with `75` stamina in a medium-press match ends around `~56–62` stamina; high-pressing wingers fade into the `40s` by minute 75, making substitutions genuinely meaningful.

---

## 3. Tactical Modifier Table

| Dial | Option | Attack Boost | Defense Solidity | Turnover Risk | Transition Speed | Stamina Drain |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **Mentality** | `PARK_THE_BUS` | `-0.18` | `+0.22` | `-0.10` | `-0.10` | `0.90` |
| | `DEFENSIVE` | `-0.08` | `+0.10` | `-0.04` | `-0.04` | `0.95` |
| | `BALANCED` | `0.00` | `0.00` | `0.00` | `0.00` | `1.00` |
| | `ATTACKING` | `+0.10` | `-0.10` | `+0.05` | `+0.06` | `1.05` |
| | `ALL_OUT_ATTACK` | `+0.20` | `-0.22` | `+0.12` | `+0.12` | `1.12` |
| **Pressing** | `LOW` | `-0.04` | `+0.04` (compact) | `-0.06` | `-0.05` | `0.85` |
| | `MEDIUM` | `0.00` | `0.00` | `0.00` | `0.00` | `1.00` |
| | `HIGH` | `+0.06` (high wins) | `-0.06` (space behind) | `+0.08` opp. error | `+0.08` | `1.22` |
| **Tempo** | `SLOW` | `+0.04` pass acc | `+0.03` | `-0.08` | `-0.15` | `0.92` |
| | `NORMAL` | `0.00` | `0.00` | `0.00` | `0.00` | `1.00` |
| | `FAST` | `+0.05` counter | `-0.04` | `+0.09` | `+0.18` | `1.12` |
| **Width** | `NARROW` | Central bias (`+0.12`) | Central cover | — | — | `1.00` |
| | `NORMAL` | Balanced | Balanced | — | — | `1.00` |
| | `WIDE` | Wing/cross bias (`+0.16`) | Flank cover | — | — | `1.03` |

**Red Card Penalty:** Playing with fewer than 11 players scales team defensive solidity and midfield progression by `(playersOnPitch / 11)^1.4` (roughly `0.87` at 10 men, `0.75` at 9 men).

---

## 4. Possession State Machine

A 90-minute match averages **~110–135 possessions** (~`0.65–0.85` game minutes each, slightly accelerated by `FAST` tempo or lengthened by `SLOW` tempo).

```text
KICKOFF
  │
  ▼
BUILD_UP (Band 0–1) ──turnover──► COUNTER_ATTACK (opp Band 2–3)
  │ pass ok
  ▼
PROGRESSION (Band 2) ──foul──► FREE_KICK (midfield or dangerous)
  ├── wide choice (width) ──► WING_ATTACK (Band 3, Lane 0/2)
  └── central choice ───────► CENTRAL_ATTACK (Band 3, Lane 1)
                                   │
             ┌─────────────────────┴─────────────────────┐
             ▼                                           ▼
     CROSS / AERIAL DUEL                        CHANCE_CREATION / 1v1
      (→ header or clear)                       (through ball / dribble / cutback)
             │                                           │
             └─────────────────────┬─────────────────────┘
                                   ▼
                                 SHOT  (or long shot from Band 2–3)
           ┌───────────────┬───────┴───────┬───────────────┐
           ▼               ▼               ▼               ▼
         GOAL         SAVE / BLOCK    OFF_TARGET /     CORNER /
      (→ KICKOFF)     (→ rebound /      WOODWORK       PENALTY
                       corner /       (→ GK BUILD_UP)  (→ SET PIECE)
                       GK hold)
```

### Contested Duel Formula
Use a smooth logistic curve so higher-rated players clearly win more often without making matches deterministic:

```ts
function winProb(attackScore: number, defenseScore: number, k = 0.055, baseBias = 0): number {
  const x = k * (attackScore - defenseScore) + baseBias;
  return 1 / (1 + Math.exp(-x));
}
```

The calibrated values live in `TUNING` in `src/engine/match/constants.ts`: the logistic slope is `duelK = 0.0268` (the `k = 0.055` above was the pre-calibration starting point), and `baseBias` is set per phase. The home crowd edge `homeEdge = ±0.045` is added to `baseBias` in contested duels.

### Complete 17-Attribute Action Mapping

| Match Phase / Action | Attacking Score Formula | Defending Score Formula |
| :--- | :--- | :--- |
| **Build-Up Pass** | `0.45*passing + 0.25*decisions + 0.15*vision + 0.15*agility` | `0.40*positioning + 0.35*tackling + 0.25*pace` |
| **Midfield Progression / Through Ball** | `0.40*vision + 0.35*passing + 0.25*decisions` | `0.40*positioning + 0.30*tackling + 0.30*decisions` |
| **1v1 Dribble / Take-On** | `0.45*dribbling + 0.25*agility + 0.20*pace + 0.10*decisions` | `0.45*tackling + 0.25*pace + 0.20*positioning + 0.10*strength` |
| **Wide Cross** | `0.50*crossing + 0.20*vision + 0.15*pace + 0.15*dribbling` | `0.45*positioning + 0.35*pace + 0.20*tackling` |
| **Aerial Duel (Cross / Corner)** | `0.45*heading + 0.35*strength + 0.20*positioning` | `0.40*heading + 0.35*strength + 0.25*positioning` (GK may claim with `0.50*handling + 0.30*positioning + 0.20*strength`) |
| **Box Shot (xG Conversion)** | `0.50*finishing + 0.20*positioning + 0.15*decisions + 0.15*agility` *(header uses `heading` instead of `finishing`)* | GK: `0.45*reflexes + 0.25*positioning + 0.15*agility + 0.15*handling` |
| **Long Shot (Outside Box)** | `0.55*longShots + 0.20*finishing + 0.15*decisions + 0.10*strength` | GK: `0.45*reflexes + 0.25*handling + 0.20*positioning + 0.10*agility` |
| **Direct Free Kick** | `0.60*setPieces + 0.25*longShots + 0.15*finishing` | GK: `0.45*reflexes + 0.30*positioning + 0.25*agility` |
| **Corner Delivery** | `0.55*setPieces + 0.30*crossing + 0.15*vision` | Defense aerial unit avg |
| **Penalty Kick** | `0.55*setPieces + 0.35*finishing + 0.10*decisions` | GK: `0.55*reflexes + 0.25*positioning + 0.20*agility` *(base conversion ~`0.77`)* |
| **Rebound / Loose Ball** | `0.40*positioning + 0.30*pace + 0.30*agility` | GK `handling` controls chance of parrying vs catching cleanly |
| **Foul Discipline** | Lower `decisions` & `tackling` raises foul probability | — |

### Expected Goals (`xG`) Bands
Assign each shot a realistic base `xG` adjusted slightly by shot context (defender pressure, header vs foot, counter-attack):
- **Tap-in / Open goal / 1v1 cutback:** `0.28 – 0.55`
- **Close box shot:** `0.12 – 0.28`
- **Header from cross/corner:** `0.07 – 0.18`
- **Edge-of-box shot:** `0.04 – 0.10`
- **Long shot:** `0.02 – 0.06`
- **Direct free kick:** `0.05 – 0.11`
- **Penalty:** `0.76` (fixed statistical xG)

Goal probability = `clamp(baseXg * finishingVsGkMultiplier, 0.01, 0.92)`.

---

## 5. Fouls, Cards, Injuries & Match Ratings

- **Fouls:** Triggered when a defender loses a duel or makes an aggressive pressing challenge. Lower `tackling` and `decisions` increase foul odds.
  - Inside opponent box → `PENALTY_AWARDED` (~0.25–0.32 per match total).
  - Band 3 outside box → dangerous `FREE_KICK` (chance to shoot directly or deliver cross).
  - Elsewhere → reset build-up / midfield free kick.
- **Cards:**
  - Foul has `~16%` yellow card probability (higher on counters / tactical fouls).
  - Second yellow = `RED_CARD`.
  - Straight red on violent/last-man foul (`~0.5%` base of fouls, `1.5×` on counter/box fouls).
- **Injuries:** Low probability per possession (`~0.0025`, slightly higher when `stamina < 40%`). Minor (`3–7` days, 55%), Moderate (`10–28` days, 35%), Major (`35–90` days, 10%). Auto-triggers forced substitution if subs remain.
- **Substitutions:** Standard **5 substitutions** per side per match.
- **Live Match Rating (`3.0–10.0`):**
  - Start at `6.5` (outfield) / `6.5` (GK).
  - Adjustments: Goal `+1.0`, Assist `+0.65`, Key pass `+0.15`, Big chance missed `-0.30`, Tackle/Interception `+0.08`, Pass accuracy bonus/penalty, Save `+0.22`, Clean sheet (GK/DEF at FT) `+0.50`, Goal conceded (GK `-0.25`, DEF `-0.10`), Yellow `-0.35`, Red `-1.50`.
  - Clamp to `[3.0, 10.0]`, round to 1 decimal.

---

## 6. `MatchSession` Live Stepping API

```ts
export interface MatchInput {
  fixtureId: string;
  competitionId: string;
  seasonNumber: number;
  matchday: number;
  date: string;
  homeClub: Club;
  awayClub: Club;
  homePlayers: Record<string, Player>;
  awayPlayers: Record<string, Player>;
  recordEvents: boolean;          // false for background AI sims
  humanSide: 'HOME' | 'AWAY' | null;
}

export interface MatchStepResult {
  done: boolean;
  minute: number;
  stoppageMinute: number;
  period: 'FIRST_HALF' | 'HALFTIME' | 'SECOND_HALF' | 'FULLTIME';
  homeScore: number;
  awayScore: number;
  events: MatchEvent[];           // Events generated during this possession
  stats: { home: MatchTeamStats; away: MatchTeamStats };
  ratings: Record<string, MatchPlayerRating>;
  activeLineups: { home: string[]; away: string[] };
  activeStamina: Record<string, number>;
  activeTactics: { home: Tactics; away: Tactics };
  subsRemaining: { home: number; away: number };
  redCardedIds: string[];
  result?: MatchResult;           // Populated when done === true
}

export interface MatchSession {
  step(): MatchStepResult;        // Advances 1 possession (or halftime/fulltime marker)
  applyTactics(side: 'HOME' | 'AWAY', patch: Partial<Pick<Tactics, 'mentality' | 'pressing' | 'tempo' | 'width' | 'formation'>>): void;
  substitute(side: 'HOME' | 'AWAY', playerOutId: string, playerInId: string): { ok: boolean; error?: string };
  handOver(side: 'HOME' | 'AWAY'): void;  // the AI manager runs this side from now on
  getSnapshot(): MatchStepResult;
  runToCompletion(): MatchResult;
  getInjuries(): MatchInjury[];   // { playerId, injury }: MatchResult has no injury field
}

export function createMatchSession(input: MatchInput, rng: Rng): MatchSession;
```

Events caused by `applyTactics()` or `substitute()` between steps are held back and delivered at the start of the next `step()`'s `events`.

### Playing a Match From the World
- `openMatch(world, fixtureId, { recordEvents, humanControls })` prepares both lineups and returns a `MatchSession`.
- `commitMatch(world, session.runToCompletion(), session.getInjuries())` writes the result, player stats, bans and injuries into the world.
- **Live human match:** call `advanceDay(world, { pauseForHumanMatch: true })` until it returns `pendingHumanFixtureId`, play that fixture with `openMatch` → `commitMatch`, then call `advanceDay` again to finish the same day's other fixtures.
- **Randomness:** `fixtureRng(world, fixture)` gives each fixture its own stream, derived from the world seed and fixture ID. A match therefore plays out the same whether watched or simmed, and replaying it with the same lineups and choices repeats it exactly.

### AI Manager Mid-Match Behavior
Runs automatically on AI-controlled sides (never overrides `humanSide`):
- **Substitutions:** Checks at minutes `58'`, `68'`, `78'`, `84'`. Replaces lowest-stamina outfielder (`< 58%`) or lowest-rated attacker when trailing, picking best available bench player for that slot. Never subs a GK unless injured/sent off.
- **Mentality shifts:**
  - Trailing by 1+ at `65'` → step mentality up (`BALANCED → ATTACKING`).
  - Trailing by 1+ at `80'` → `ALL_OUT_ATTACK` + `HIGH` pressing.
  - Leading by 1 at `78'` (if underdog or away) → step down (`DEFENSIVE`).
  - Red card received → drop mentality 1 step, compact shape.

---

## 7. 2D Dot Choreography Specification (Preventing "Beehive Soccer")

The engine emits **logical match events** (`fromX, fromY, toX, toY`, actors, type). The UI's `src/ui/match/choreography.ts` converts each event into smooth 60fps keyframes using a **formation-anchored elastic model**:

1. **Base Anchor:** Every player on the pitch has their formation slot `(baseX, baseY)`.
2. **Elastic Team Shift:** On each frame, shift the entire team block smoothly toward the ball:
   - Attacking team pushes forward (`+12` to `+22` along `x` based on ball `x` and `mentality`).
   - Defending team drops back (`-8` to `-18` along `x`) and compresses vertically toward `ball.y` by `width` factor (`NARROW: 0.72`, `NORMAL: 0.85`, `WIDE: 0.96`).
   - GKs stay anchored near their goal line (`x = 5..12` or `88..95`) tracking `ball.y` clamped to `[38, 62]`.
3. **Explicit Actor Waypoints:** Only the **1–3 involved actors** leave their elastic anchor to execute the event:
   - `PASS` / `THROUGH_BALL`: Passer approaches `from`, ball travels along curved/linear path to `to`, receiver moves onto `to`.
   - `DRIBBLE`: Carrier advances with ball pinned slightly ahead; nearest defender shadows slightly offset.
   - `CROSS`: Winger goes wide near corner/byline; ball arcs (`quadratic` lift shadow) into the box; striker & CB sprint to the aerial contact point.
   - `SHOT` / `SAVE` / `GOAL`: Ball streaks rapidly (`280–450 ms`) toward goal corner; GK dives laterally across the goal mouth; on `GOAL`, a brief celebration pulse & score banner triggers (`900 ms`).
   - `SET_PIECE`: Players smoothly arrange around the box before the kick is taken.
4. **Interpolation & Duration:**
   - Standard pass/dribble event: `~650 ms` at `1×` speed.
   - Shot/Save/Woodwork: `~550 ms` + brief `350 ms` hold.
   - Goal: `~1,200 ms` total with pulsing ring on scorer & net ripple.
   - At `4×` speed divide durations by `4`; at `8×` divide by `8`.

### Key Highlights Filter
During **`Key Highlights`** playback mode:
- Non-highlight possessions fast-forward rapidly (clock ticks briskly, ball moves subtly or skips to next highlight).
- **Play at normal `1×` speed** when a possession contains any event with `isHighlight === true`:
  - `GOAL`
  - `WOODWORK`
  - `PENALTY_AWARDED`
  - `RED_CARD`
  - `INJURY`
  - `SHOT_ON_TARGET` / `SHOT_OFF_TARGET` / `SHOT_BLOCKED` with `xg >= 0.08`
  - Dangerous `FREE_KICK` in Band 3/4 (direct shot attempt)
  - Include the **1–2 preceding buildup events** from the same `possessionId` so every highlight shows the attack developing rather than teleporting straight to a shot!

---

## 8. Hard Calibration Targets (M1 Verification Gate)

Before starting M2, `scripts/calibrate.ts` must simulate **10 full seasons (3,800 matches)** of a procedural 20-team league and verify every metric falls inside its target band:

The Golden Boot, Champion points and 18th-place points targets apply to the **10-season mean**. Single outlier seasons are expected in soccer. Rates per match are taken over all 3,800 matches.

| Metric | Target Range |
| :--- | :--- |
| Average total goals / match | **`2.55 – 2.95`** |
| Home win rate | **`43% – 48%`** |
| Draw rate | **`24% – 28%`** |
| Away win rate | **`26% – 31%`** |
| Total shots / match (both teams) | **`22 – 28`** |
| Average xG / shot | **`0.09 – 0.13`** |
| Golden Boot winner (38 matches, 10-season mean) | **`18 – 30`** goals |
| League Champion points (38 matches, 10-season mean) | **`78 – 94`** pts |
| 18th Place (relegation cutline) points (10-season mean) | **`30 – 40`** pts |
| Yellow cards / match (both teams) | **`3.2 – 4.5`** |
| Red cards / match (both teams) | **`0.10 – 0.18`** |
| Mean player OVR drift over 10 seasons | **`≤ ±2.5`** OVR points |
| Mean player age drift over 10 seasons | **`24.5 – 27.0`** yrs |
| Simulation speed (380 matches, headless) | **`< 1,000 ms`** |
