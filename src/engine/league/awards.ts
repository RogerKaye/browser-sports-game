import type { Player, SeasonArchive, SeasonAward, WorldState } from '../types';
import { getLeagueTable } from './standings';

export type LeaderCategory = 'goals' | 'assists' | 'cleanSheets' | 'rating' | 'xg';

export interface LeaderRow {
  playerId: string;
  clubId: string;
  value: number;
}

export function averageRating(p: Player): number {
  return p.seasonStats.appearances > 0 ? p.seasonStats.ratingSum / p.seasonStats.appearances : 0;
}

function competitionPlayers(world: WorldState, competitionId: string): Player[] {
  const clubIds = world.competitions[competitionId]?.clubIds ?? [];
  return clubIds.flatMap((id) => world.clubs[id]?.squadIds ?? [])
    .map((id) => world.players[id])
    .filter((p): p is Player => p !== undefined && p.seasonStats.appearances > 0);
}

/** Players need half of the club's matches so far to qualify for the average-rating charts. */
function ratingThreshold(world: WorldState, competitionId: string): number {
  const played = Object.values(world.results).filter(
    (r) => r.competitionId === competitionId && r.seasonNumber === world.seasonNumber,
  ).length;
  const clubs = world.competitions[competitionId]?.clubIds.length ?? 1;
  return Math.max(1, Math.floor(played / clubs));
}

function rank(players: Player[], value: (p: Player) => number): Player[] {
  return players.slice().sort(
    (a, b) => value(b) - value(a) || a.seasonStats.minutes - b.seasonStats.minutes || (a.id < b.id ? -1 : 1),
  );
}

const VALUES: Record<LeaderCategory, (p: Player) => number> = {
  goals: (p) => p.seasonStats.goals,
  assists: (p) => p.seasonStats.assists,
  cleanSheets: (p) => (p.primaryPosition === 'GK' ? p.seasonStats.cleanSheets : 0),
  rating: averageRating,
  xg: (p) => p.seasonStats.xg,
};

export function getLeaders(world: WorldState, competitionId: string, category: LeaderCategory, limit = 10): LeaderRow[] {
  const value = VALUES[category];
  const min = category === 'rating' ? ratingThreshold(world, competitionId) : 1;
  const pool = competitionPlayers(world, competitionId).filter((p) => p.seasonStats.appearances >= min && value(p) > 0);
  return rank(pool, value).slice(0, limit).map((p) => ({ playerId: p.id, clubId: p.contract.clubId ?? '', value: value(p) }));
}

export function computeAwards(world: WorldState, competitionId: string): SeasonAward[] {
  const players = competitionPlayers(world, competitionId);
  const min = ratingThreshold(world, competitionId);
  const regulars = players.filter((p) => p.seasonStats.appearances >= min);
  const awards: SeasonAward[] = [];
  const give = (title: SeasonAward['title'], pool: Player[], value: (p: Player) => number): void => {
    const winner = rank(pool, value)[0];
    if (!winner || value(winner) <= 0) return;
    awards.push({
      title,
      playerId: winner.id,
      playerName: `${winner.firstName} ${winner.lastName}`,
      clubId: winner.contract.clubId ?? '',
      value: Math.round(value(winner) * 100) / 100,
    });
  };
  give('GOLDEN_BOOT', players, VALUES.goals);
  give('PLAYMAKER', players, VALUES.assists);
  give('GOLDEN_GLOVE', players, VALUES.cleanSheets);
  give('PLAYER_OF_SEASON', regulars, averageRating);
  const young = regulars.filter((p) => p.age <= 21);
  give('YOUNG_PLAYER', young.length > 0 ? young : players.filter((p) => p.age <= 21), averageRating);
  return awards;
}

export function buildSeasonArchive(world: WorldState, competitionId: string): SeasonArchive {
  const table = getLeagueTable(world, competitionId);
  return {
    seasonNumber: world.seasonNumber,
    competitionId,
    championClubId: table[0]?.clubId ?? '',
    table,
    awards: computeAwards(world, competitionId),
  };
}
