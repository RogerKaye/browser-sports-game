import type { Club, Player, WorldState } from '../types';
import { canSpare, squadPlayers } from '../progression/roster';
import { calculateMarketValue, calculateWageDemand, clamp } from '../ratings';

/** The board tolerates wages this far over budget. */
export const WAGE_TOLERANCE = 1.05;
export const MAX_SQUAD_SIZE = 30;
export const MAX_CONTRACT_YEARS = 5;
/** Below this a club may exceed its wage budget to fill the squad, and may not sell or release anyone. */
export const MIN_SQUAD_SIZE = 18;
const MIN_KEEPERS = 2;

const roundFee = (v: number): number => Math.round(v / 50_000) * 50_000;

export function updateWages(world: WorldState, club: Club): void {
  club.finances.currentWagesWeekly = squadPlayers(world, club).reduce((sum, p) => sum + p.contract.wageWeekly, 0);
}

/** Weekly wages the board would still approve; negative when the club is over the limit. */
export const wageRoom = (club: Club): number => Math.floor(club.finances.wageBudgetWeekly * WAGE_TOLERANCE - club.finances.currentWagesWeekly);

const keepers = (world: WorldState, club: Club): number => squadPlayers(world, club).filter((p) => p.primaryPosition === 'GK').length;

export function canPayWage(world: WorldState, club: Club, player: Player, wage: number): boolean {
  if (wage <= wageRoom(club) || club.squadIds.length < MIN_SQUAD_SIZE) return true;
  return player.primaryPosition === 'GK' && keepers(world, club) < MIN_KEEPERS;
}

/** The lowest weekly wage the player accepts from this club: famous clubs get a discount, small ones pay extra. */
export function wageAsk(club: Club, player: Player): number {
  const reputationBonus = (club.reputation - 50) * 0.002;
  return Math.max(1500, Math.ceil((calculateWageDemand(player) * (1.08 - reputationBonus)) / 500) * 500);
}

/** Players do not join, and seldom stay at, a club far below their level. */
export function wantsClub(club: Club, player: Player): boolean {
  const clubLevel = 65 + (club.reputation - 35) * 0.316;
  const reach = player.contract.clubId === club.id ? 13 : 7;
  return player.ovr <= clubLevel + reach;
}

/** Why the player turns the contract down, or null if they accept it. */
export function refusal(club: Club, player: Player, wage: number): string | null {
  if (!wantsClub(club, player)) return 'Prefers a higher-reputation club';
  if (wage < wageAsk(club, player)) return 'Wants higher wages';
  return null;
}

/** What the player's club would let them go for right now. */
export function minAcceptableFee(world: WorldState, player: Player): number {
  const club = player.contract.clubId === null ? undefined : world.clubs[player.contract.clubId];
  if (!club) return 0;
  const asking = world.transferListings[player.id]?.askingPrice;
  if (asking) return asking; // the club named its price
  const depth = canSpare(squadPlayers(world, club), player) ? 1 : 1.35;
  const listed = world.transferListings[player.id] ? 0.85 : 1.15;
  return Math.max(50_000, roundFee(calculateMarketValue(player) * depth * listed));
}

/** The price the user should expect to pay. The seller may want more if the player is hard to replace. */
export const estimatedPrice = (world: WorldState, player: Player): number =>
  world.transferListings[player.id]?.askingPrice ?? Math.max(50_000, roundFee(player.marketValue * 1.15));

export const counterFee = (minimum: number): number => roundFee(minimum * 1.05);

/** Paid when a contract is torn up: twelve weeks' wages. */
export const severance = (player: Player): number => player.contract.wageWeekly * 12;

/** Why the club cannot lose this player, or null if it can. */
export function mustKeep(world: WorldState, club: Club, player: Player): string | null {
  if (club.squadIds.length <= MIN_SQUAD_SIZE) return `The squad cannot drop below ${MIN_SQUAD_SIZE} players`;
  if (player.primaryPosition === 'GK' && keepers(world, club) <= MIN_KEEPERS) return `The squad needs at least ${MIN_KEEPERS} goalkeepers`;
  return null;
}

/** Contract length counting this season. Between seasons the next rollover takes a year off, so one is added. */
export function contractFor(world: WorldState, clubId: string, wage: number, years: number): Player['contract'] {
  const yearsRemaining = clamp(years, 1, MAX_CONTRACT_YEARS) + (world.seasonPhase === 'OFFSEASON' ? 1 : 0);
  return { clubId, wageWeekly: wage, yearsRemaining, expirySeason: world.seasonNumber + yearsRemaining - 1 };
}
