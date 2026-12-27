import type { Club, FormationId, Player, SetPieceTakers, Tactics, WorldState } from '../types';
import { FORMATIONS } from '../match/formations';
import { assignToSlots, BENCH_SIZE, chooseSetPieceTakers, isAvailable, selectBestLineup, slotRating } from './lineup';

export type TacticalDials = Partial<Pick<Tactics, 'mentality' | 'pressing' | 'tempo' | 'width'>>;

function requireClub(world: WorldState, clubId: string): Club {
  const club = world.clubs[clubId];
  if (!club) throw new Error(`Unknown club ${clubId}`);
  return club;
}

function starters(world: WorldState, club: Club): Player[] {
  return club.tactics.lineupIds.map((id) => world.players[id]).filter((p): p is Player => p !== undefined);
}

/** Keeps takers who still start and hands the job to the best starter otherwise. */
function refreshTakers(world: WorldState, club: Club): void {
  const auto = chooseSetPieceTakers(starters(world, club));
  const takers = club.tactics.setPieceTakers;
  for (const key of Object.keys(auto) as Array<keyof SetPieceTakers>) {
    const id = takers[key];
    if (id === null || !club.tactics.lineupIds.includes(id)) takers[key] = auto[key];
  }
}

export function setDials(world: WorldState, clubId: string, dials: TacticalDials): void {
  Object.assign(requireClub(world, clubId).tactics, dials);
}

/** Same eleven, re-slotted to fit the new shape as well as possible. */
export function setFormation(world: WorldState, clubId: string, formation: FormationId): void {
  const club = requireClub(world, clubId);
  const placed = assignToSlots(starters(world, club), FORMATIONS[formation], slotRating);
  if (placed.some((p) => p === null)) {
    club.tactics.formation = formation;
    Object.assign(club.tactics, selectBestLineup(club, world.players));
    return;
  }
  club.tactics.formation = formation;
  club.tactics.lineupIds = placed.map((p) => (p as Player).id);
}

export function autoPick(world: WorldState, clubId: string): void {
  const club = requireClub(world, clubId);
  Object.assign(club.tactics, selectBestLineup(club, world.players));
}

export function setTaker(world: WorldState, clubId: string, role: keyof SetPieceTakers, playerId: string): void {
  const club = requireClub(world, clubId);
  if (!club.tactics.lineupIds.includes(playerId)) throw new Error('Set-piece takers must be in the starting XI');
  club.tactics.setPieceTakers[role] = playerId;
}

/**
 * Swaps two squad members wherever they are (XI, bench or reserves). Swapping two starters trades slots.
 * Someone who cannot play may leave the XI or bench but may not be brought into them.
 */
export function swapPlayers(world: WorldState, clubId: string, firstId: string, secondId: string): void {
  const club = requireClub(world, clubId);
  if (firstId === secondId) return;
  const { lineupIds, benchIds } = club.tactics;
  const zone = (id: string): 'XI' | 'BENCH' | 'RESERVE' =>
    lineupIds.includes(id) ? 'XI' : benchIds.includes(id) ? 'BENCH' : 'RESERVE';

  for (const [id, target] of [[firstId, zone(secondId)], [secondId, zone(firstId)]] as const) {
    const player = world.players[id];
    if (!player || !club.squadIds.includes(id)) throw new Error('Player is not in this squad');
    const promoted = (zone(id) === 'RESERVE' && target !== 'RESERVE') || (zone(id) === 'BENCH' && target === 'XI');
    if (promoted && !isAvailable(player)) {
      throw new Error(`${player.lastName} is ${player.injury ? 'injured' : 'suspended'} and cannot be selected`);
    }
  }
  const trade = (id: string): string => (id === firstId ? secondId : id === secondId ? firstId : id);
  club.tactics.lineupIds = lineupIds.map(trade);
  club.tactics.benchIds = benchIds.map(trade).slice(0, BENCH_SIZE);
  refreshTakers(world, club);
}
