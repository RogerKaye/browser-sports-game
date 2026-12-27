import type { PlayerAttributes } from './attributes';
import type { Foot, Position } from './enums';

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
