import type { Position } from './enums';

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
  fromClubId: string | null;   // Selling club; null for a free agent
  toClubId: string;
  fee: number;
  proposedWageWeekly: number;
  proposedYears: number;
  round: 1 | 2;
  status: 'PENDING' | 'ACCEPTED' | 'COUNTERED' | 'REJECTED' | 'COMPLETED';
  counterFee?: number;
  createdDate: string;         // Date of the last answer once one has been given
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
