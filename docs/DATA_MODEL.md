# Data Model

All entities inside `src/engine/types/` must be **plain JSON-serializable TypeScript objects** (`Record<string, T>` instead of `Map`, `string[]` instead of `Set`). Use string IDs (e.g. `club_01`, `plr_0042`, `fix_s1_0123`).

---

## 1. Core Enums & Primitive Types

```ts
export type Position =
  | 'GK'
  | 'LB'
  | 'CB'
  | 'RB'
  | 'CDM'
  | 'CM'
  | 'CAM'
  | 'LW'
  | 'RW'
  | 'ST';

export type PositionGroup = 'GK' | 'DEF' | 'MID' | 'ATT';

export type Foot = 'L' | 'R' | 'BOTH';

export type SeasonPhase =
  | 'PRESEASON'
  | 'REGULAR_SEASON'
  | 'OFFSEASON';

export type CompetitionType = 'LEAGUE' | 'DOMESTIC_CUP' | 'CONTINENTAL_CUP';

export type FormationId =
  | '4-4-2'
  | '4-3-3'
  | '4-2-3-1'
  | '3-5-2'
  | '5-3-2'
  | '4-1-4-1';

export type Mentality =
  | 'PARK_THE_BUS'
  | 'DEFENSIVE'
  | 'BALANCED'
  | 'ATTACKING'
  | 'ALL_OUT_ATTACK';

export type Pressing = 'LOW' | 'MEDIUM' | 'HIGH';
export type Tempo = 'SLOW' | 'NORMAL' | 'FAST';
export type Width = 'NARROW' | 'NORMAL' | 'WIDE';
```

---

## 2. The 17 Player Attributes (`0–100`)

Every player shares the exact same 17-attribute schema. All attributes are integers clamped to `[1, 99]` (display scale `0–100`). **No fog of war / no scouting:** every value is directly visible.

```ts
export interface PlayerAttributes {
  // Physical (4)
  pace: number;       // Sprint speed, breakaways, defensive recovery
  stamina: number;    // 90-min energy pool & fatigue resistance
  strength: number;   // Physical & aerial duels, holding up play
  agility: number;    // Acceleration, sharp turns, dribbling balance, GK dives

  // Technical (8)
  finishing: number;  // Composure & shot accuracy inside the penalty box
  longShots: number;  // Shot power & accuracy outside the penalty box
  heading: number;    // Aerial accuracy & defensive clearances from crosses/corners
  passing: number;    // Short & medium pass execution under pressure
  crossing: number;   // Delivery quality from wide areas & corners
  dribbling: number;  // 1v1 take-ons & close control
  tackling: number;   // Standing/sliding tackles & ball recovery
  setPieces: number;  // Free kicks, penalties, and corner delivery precision

  // Mental (3)
  vision: number;     // Spotting through balls & creative passes
  positioning: number;// Off-the-ball movement, defensive shape, GK angles
  decisions: number;  // Action selection under pressure, composure, avoiding fouls

  // Goalkeeping (2)
  reflexes: number;   // Shot-stopping reactions & 1v1 saves
  handling: number;   // Catching, claiming crosses, minimizing rebounds
}

export const ATTRIBUTE_KEYS = [
  'pace', 'stamina', 'strength', 'agility',
  'finishing', 'longShots', 'heading', 'passing',
  'crossing', 'dribbling', 'tackling', 'setPieces',
  'vision', 'positioning', 'decisions',
  'reflexes', 'handling',
] as const;

export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];
```

---

## 3. World, Competition, Manager & Club

```ts
export interface SaveMeta {
  id: string;
  name: string;
  schemaVersion: number;
  createdAt: string;           // ISO timestamp
  updatedAt: string;           // ISO timestamp
  humanManagerName: string;
  clubName: string | null;     // null when unemployed (V2)
  leagueName: string;
  seasonNumber: number;
  currentDate: string;         // YYYY-MM-DD
}

export interface WorldState {
  schemaVersion: number;
  saveId: string;
  seed: number;
  rngState: number;            // Serializable PRNG state
  currentDate: string;         // YYYY-MM-DD (e.g. '2026-08-01')
  seasonNumber: number;        // 1-indexed
  seasonPhase: SeasonPhase;
  humanManagerId: string;
  activeCompetitionId: string; // Primary league viewed by default

  competitions: Record<string, Competition>;
  clubs: Record<string, Club>;
  managers: Record<string, Manager>;
  players: Record<string, Player>;
  fixtures: Record<string, Fixture>;
  results: Record<string, MatchResult>;
  transferListings: Record<string, TransferListing>; // M4
  freeAgentIds: string[];                              // M4
  transferOffers: Record<string, TransferOffer>;       // M4
  news: NewsItem[];                                    // Capped at last 80 items
  seasonArchives: SeasonArchive[];
  nextIdCounter: number;
}

export interface LeagueConfig {
  countryCode: string;         // e.g. 'ENG' (fictionalized in V1)
  tier: number;                // 1 = top flight, 2 = second tier, etc.
  reputation: number;          // 0–100
  promotionSlots: number;      // 0 in V1 single-league
  relegationSlots: number;     // 3 (informational zone highlight in V1)
  transferWindows: Array<{
    name: 'SUMMER' | 'WINTER';
    startDate: string;         // MM-DD (e.g. '07-01')
    endDate: string;           // MM-DD (e.g. '08-31')
  }>;
  prizeMoneyByPosition: number[]; // length = clubIds.length, in currency units
}

export interface Competition {
  id: string;
  name: string;
  shortName: string;           // e.g. 'PREM'
  type: CompetitionType;
  clubIds: string[];
  leagueConfig: LeagueConfig | null;
}

export interface ManagerCareerEntry {
  seasonNumber: number;
  clubId: string;
  clubName: string;
  leagueId: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  finalPosition: number;
  trophies: string[];
}

export interface Manager {
  id: string;
  name: string;
  nationality: string;
  age: number;
  isHuman: boolean;
  clubId: string | null;       // null = unemployed (V2 journeyman ready)
  reputation: number;          // 0–100 (V1 starts at club tier baseline)
  preferredFormation: FormationId;
  careerHistory: ManagerCareerEntry[];
  trophies: string[];
}

export interface ClubFinances {
  balance: number;             // Cash on hand (EUR/GBP abstract units)
  transferBudget: number;      // Available for transfer fees (M4)
  wageBudgetWeekly: number;    // Target weekly wage cap (M4)
  currentWagesWeekly: number;  // Computed sum of squad weekly wages
  annualBroadcastRevenue: number;
}

export interface Club {
  id: string;
  name: string;
  shortName: string;           // 3-letter code e.g. 'NOR'
  city: string;
  stadiumName: string;
  stadiumCapacity: number;
  leagueId: string;
  managerId: string | null;
  primaryColor: string;        // Hex e.g. '#1d4ed8'
  secondaryColor: string;      // Hex e.g. '#f8fafc'
  textColor: string;           // High-contrast ink on primaryColor
  reputation: number;          // 0–100
  expectedFinish: number;      // 1..N target set each season
  boardConfidence: number;     // 0–100 (V1 informational, V2 firing trigger)
  finances: ClubFinances;
  squadIds: string[];
  tactics: Tactics;
}
```

---

## 4. Tactics & Lineup

```ts
export interface FormationSlot {
  slotIndex: number;           // 0..10 (0 is always GK)
  role: Position;              // Tactical position required by slot
  baseX: number;               // Normalized 0..100 (home perspective, attacks -> 100)
  baseY: number;               // Normalized 0..100 (left touchline -> right touchline)
}

export interface SetPieceTakers {
  penaltyTakerId: string | null;
  freeKickTakerId: string | null;
  cornerTakerId: string | null;
}

export interface Tactics {
  formation: FormationId;
  lineupIds: string[];         // Exact length 11, aligned to formation slots (index 0 = GK)
  benchIds: string[];          // Up to 9 substitutes
  mentality: Mentality;
  pressing: Pressing;
  tempo: Tempo;
  width: Width;
  setPieceTakers: SetPieceTakers;
}
```

### Supported Formations (`baseX` / `baseY` Home Coordinates)
Every formation places GK at slot `0` (`x: 6, y: 50`). Remaining slots are ordered Def → Mid → Att, Left → Right:
- **`4-4-2`:** `GK`, `LB, CB, CB, RB`, `LW, CM, CM, RW`, `ST, ST`
- **`4-3-3`:** `GK`, `LB, CB, CB, RB`, `CM, CDM, CM`, `LW, ST, RW`
- **`4-2-3-1`:** `GK`, `LB, CB, CB, RB`, `CDM, CDM`, `LW, CAM, RW`, `ST`
- **`3-5-2`:** `GK`, `CB, CB, CB`, `LB, CDM, CM, CM, RB`, `ST, ST`
- **`5-3-2`:** `GK`, `LB, CB, CB, CB, RB`, `CM, CDM, CM`, `ST, ST`
- **`4-1-4-1`:** `GK`, `LB, CB, CB, RB`, `CDM`, `LW, CM, CM, RW`, `ST`

*(Note: `3-5-2` and `5-3-2` wing-backs map cleanly to `LB`/`RB` so we keep the roster locked to 10 positions.)*

---

## 5. Player, Contract, Fitness & Stats

```ts
export interface Contract {
  clubId: string | null;       // null = free agent
  wageWeekly: number;
  yearsRemaining: number;      // Decremented each offseason
  expirySeason: number;
}

export interface InjuryState {
  name: string;                // e.g. 'Hamstring Strain'
  daysRemaining: number;
  severity: 'MINOR' | 'MODERATE' | 'MAJOR';
}

export interface SuspensionState {
  matchesRemaining: number;
  reason: 'RED_CARD' | 'YELLOW_ACCUMULATION';
}

export interface PlayerSeasonStats {
  seasonNumber: number;
  clubId: string | null;
  appearances: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  keyPasses: number;
  passesCompleted: number;
  passesAttempted: number;
  tacklesWon: number;
  interceptions: number;
  saves: number;
  cleanSheets: number;
  yellowCards: number;
  redCards: number;
  ratingSum: number;           // Divide by appearances for avg rating
}

export interface PlayerCareerTotals {
  appearances: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  yellowCards: number;
  redCards: number;
  ratingSum: number;
}

export interface Player {
  id: string;
  firstName: string;
  lastName: string;
  nationality: string;
  age: number;
  preferredFoot: Foot;
  primaryPosition: Position;
  secondaryPositions: Position[];
  attributes: PlayerAttributes;
  ovr: number;                 // Cached calculateOvr(attributes, primaryPosition)
  pot: number;                 // Potential OVR ceiling (1..99), always visible
  fitness: number;             // 0..100 match-day starting readiness (recovers daily)
  morale: number;              // 0..100 (driven by playing time & club results)
  yellowsThisSeason: number;   // Triggers 1-match ban at 5, 10, 15...
  injury: InjuryState | null;
  suspension: SuspensionState | null;
  contract: Contract;
  marketValue: number;         // Derived/cached valuation
  seasonStats: PlayerSeasonStats;
  careerTotals: PlayerCareerTotals;
  pastSeasons: PlayerSeasonStats[];
}
```

---

## 6. Fixtures, Matches, Events & Archives

```ts
export type FixtureStatus = 'SCHEDULED' | 'COMPLETED';

export interface Fixture {
  id: string;
  competitionId: string;
  seasonNumber: number;
  matchday: number;            // 1..38
  date: string;                // YYYY-MM-DD
  homeClubId: string;
  awayClubId: string;
  status: FixtureStatus;
  resultId: string | null;
}

export interface MatchTeamStats {
  possessionTicks: number;     // Convert to % via home / (home + away)
  shots: number;
  shotsOnTarget: number;
  xg: number;
  bigChances: number;          // Shots with xG >= 0.25
  corners: number;
  fouls: number;
  yellowCards: number;
  redCards: number;
  offsides: number;
  passesAttempted: number;
  passesCompleted: number;
  tacklesWon: number;
  interceptions: number;
  saves: number;
}

export interface MatchPlayerRating {
  playerId: string;
  clubId: string;
  positionPlayed: Position;
  started: boolean;
  minuteIn: number;
  minuteOut: number;           // 90 (+stoppage tracked as 90 for stat math)
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  keyPasses: number;
  passesAttempted: number;
  passesCompleted: number;
  tacklesWon: number;
  interceptions: number;
  saves: number;
  yellowCards: number;
  redCards: number;
  endStamina: number;          // 0..100 remaining at exit/FT
  rating: number;              // 3.0..10.0, rounded to 1 decimal
}

export interface MatchResult {
  id: string;
  fixtureId: string;
  competitionId: string;
  seasonNumber: number;
  matchday: number;
  date: string;
  homeClubId: string;
  awayClubId: string;
  homeGoals: number;
  awayGoals: number;
  stats: {
    home: MatchTeamStats;
    away: MatchTeamStats;
  };
  playerRatings: MatchPlayerRating[];
  goalScorers: Array<{
    side: 'HOME' | 'AWAY';
    minute: number;
    stoppageMinute: number;
    scorerId: string;
    assistId: string | null;
    isPenalty: boolean;
    isOwnGoal: boolean;
  }>;
  mvpPlayerId: string;
}

export type MatchEventType =
  | 'KICKOFF'
  | 'PASS'
  | 'THROUGH_BALL'
  | 'DRIBBLE'
  | 'CROSS'
  | 'TACKLE'
  | 'INTERCEPTION'
  | 'CLEARANCE'
  | 'SHOT_ON_TARGET'
  | 'SHOT_OFF_TARGET'
  | 'SHOT_BLOCKED'
  | 'SAVE'
  | 'WOODWORK'
  | 'GOAL'
  | 'FOUL'
  | 'YELLOW_CARD'
  | 'RED_CARD'
  | 'CORNER'
  | 'FREE_KICK'
  | 'PENALTY_AWARDED'
  | 'INJURY'
  | 'SUBSTITUTION'
  | 'TACTIC_CHANGE'
  | 'HALFTIME'
  | 'FULLTIME';

export interface MatchEvent {
  id: number;
  possessionId: number;
  minute: number;
  stoppageMinute: number;
  type: MatchEventType;
  side: 'HOME' | 'AWAY';
  primaryPlayerId: string | null;
  secondaryPlayerId: string | null; // Receiver, defender, assister, or GK
  fromX: number;               // Normalized 0..100 (home perspective)
  fromY: number;               // Normalized 0..100
  toX: number;
  toY: number;
  xg?: number;
  isHighlight: boolean;
  homeScoreAfter: number;
  awayScoreAfter: number;
  commentary: string;
}

export interface LeagueTableRow {
  clubId: string;
  position: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  form: Array<'W' | 'D' | 'L'>; // Last 5 matches, oldest -> newest
}

export interface NewsItem {
  id: string;
  date: string;
  category: 'MATCH' | 'INJURY' | 'TRANSFER' | 'AWARD' | 'BOARD' | 'SYSTEM';
  headline: string;
  body: string;
  relatedClubId?: string;
  relatedPlayerId?: string;
}

export interface TransferListing {
  playerId: string;
  clubId: string;
  askingPrice: number;
  listedDate: string;
}

export interface TransferOffer {
  id: string;
  playerId: string;
  fromClubId: string | null; // null for a free agent
  toClubId: string;
  fee: number;
  proposedWageWeekly: number;
  proposedYears: number;
  round: 1 | 2;
  status: 'PENDING' | 'ACCEPTED' | 'COUNTERED' | 'REJECTED' | 'COMPLETED';
  counterFee?: number;
  createdDate: string;
}

export interface SeasonAward {
  title: 'GOLDEN_BOOT' | 'PLAYMAKER' | 'GOLDEN_GLOVE' | 'PLAYER_OF_SEASON' | 'YOUNG_PLAYER';
  playerId: string;
  playerName: string;
  clubId: string;
  value: number;               // Goals, assists, clean sheets, or avg rating
}

export interface SeasonArchive {
  seasonNumber: number;
  competitionId: string;
  championClubId: string;
  table: LeagueTableRow[];
  awards: SeasonAward[];
}
```

---

## 7. Position-Weighted `OVR` Formula

`OVR` is computed as `Math.round(sum(attributes[key] * weight))` clamped to `[1, 99]`.

> **Design Note on `setPieces`:** `setPieces` is intentionally excluded from base position `OVR` weights so a dead-ball specialist doesn't artificially inflate their general open-play rating. Instead, `setPieces` heavily drives corner accuracy, direct free-kick shots, and penalties inside the match engine, and automatically surfaces the club's best set-piece takers.

Every position's weights below sum to **exactly `1.00`**:

| Position | Attribute Weights (sum = `1.00`) |
| :--- | :--- |
| **`GK`** | `reflexes: 0.30`, `handling: 0.25`, `positioning: 0.15`, `agility: 0.12`, `decisions: 0.08`, `passing: 0.06`, `strength: 0.04` |
| **`CB`** | `tackling: 0.24`, `positioning: 0.20`, `strength: 0.15`, `heading: 0.14`, `decisions: 0.10`, `pace: 0.09`, `passing: 0.08` |
| **`LB` / `RB`** | `pace: 0.16`, `tackling: 0.16`, `stamina: 0.14`, `crossing: 0.13`, `positioning: 0.12`, `passing: 0.10`, `dribbling: 0.08`, `agility: 0.06`, `decisions: 0.05` |
| **`CDM`** | `tackling: 0.20`, `positioning: 0.16`, `passing: 0.15`, `decisions: 0.13`, `stamina: 0.12`, `strength: 0.10`, `vision: 0.08`, `heading: 0.06` |
| **`CM`** | `passing: 0.19`, `vision: 0.15`, `stamina: 0.13`, `decisions: 0.13`, `dribbling: 0.11`, `tackling: 0.10`, `positioning: 0.09`, `longShots: 0.05`, `pace: 0.05` |
| **`CAM`** | `vision: 0.19`, `passing: 0.17`, `dribbling: 0.16`, `decisions: 0.12`, `finishing: 0.11`, `longShots: 0.10`, `agility: 0.09`, `pace: 0.06` |
| **`LW` / `RW`** | `pace: 0.18`, `dribbling: 0.18`, `crossing: 0.14`, `agility: 0.12`, `finishing: 0.11`, `passing: 0.09`, `vision: 0.08`, `stamina: 0.06`, `positioning: 0.04` |
| **`ST`** | `finishing: 0.24`, `positioning: 0.15`, `heading: 0.12`, `pace: 0.12`, `strength: 0.10`, `dribbling: 0.09`, `decisions: 0.08`, `longShots: 0.05`, `agility: 0.05` |

---

## 8. Out-of-Position Penalty Matrix

Applied to all effective attributes during match resolution when a player plays in `slotPos`:

| Fit Tier | Condition | Multiplier |
| :--- | :--- | :--- |
| **Natural** | `slotPos === player.primaryPosition` | `1.00` |
| **Secondary** | `player.secondaryPositions.includes(slotPos)` | `0.94` |
| **Adjacent** | Same tactical neighborhood (table below) | `0.86` |
| **Mismatched Outfield** | Outfield player in unrelated outfield slot | `0.72` |
| **GK Mismatch** | Outfield player at `GK`, or `GK` in any outfield slot | `0.35` |

**Adjacent Role Map:**
- `CB`: `['LB', 'RB', 'CDM']`
- `LB`: `['CB', 'RB', 'LW']`
- `RB`: `['CB', 'LB', 'RW']`
- `CDM`: `['CB', 'CM']`
- `CM`: `['CDM', 'CAM']`
- `CAM`: `['CM', 'LW', 'RW', 'ST']`
- `LW`: `['RW', 'CAM', 'LB', 'ST']`
- `RW`: `['LW', 'CAM', 'RB', 'ST']`
- `ST`: `['CAM', 'LW', 'RW']`
- `GK`: `[]`

> Keep a unit test verifying every `OVR` weight map sums to `1.00` within `1e-9` and that penalty multipliers are applied symmetrically.
