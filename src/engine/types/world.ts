import type { CompetitionType, FormationId, SeasonPhase } from './enums';
import type { Fixture, MatchResult, NewsItem, SeasonArchive, TransferListing, TransferOffer } from './match';
import type { Player } from './player';
import type { Tactics } from './tactics';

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
