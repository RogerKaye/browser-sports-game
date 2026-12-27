import type { Club, Fixture, MatchPlayerRating, MatchResult, Player, WorldState } from '../types';
import { createRng, hashSeed } from '../rng';
import type { Rng } from '../rng';
import { bestElevenOvr, repairLineup, selectBestLineup } from '../ai/lineup';
import { createMatchSession } from '../match/session';
import type { MatchInjury, MatchInput, MatchSession } from '../match/session';
import { clamp, POSITION_GROUP } from '../ratings';
import { addNews } from './news';

export function humanClubId(world: WorldState): string | null {
  return world.managers[world.humanManagerId]?.clubId ?? null;
}

function requireClub(world: WorldState, id: string): Club {
  const club = world.clubs[id];
  if (!club) throw new Error(`Unknown club ${id}`);
  return club;
}

function squadRecord(world: WorldState, club: Club): Record<string, Player> {
  const out: Record<string, Player> = {};
  for (const id of club.squadIds) {
    const p = world.players[id];
    if (p) out[id] = p;
  }
  return out;
}

/** AI clubs pick their best XI and a mentality suited to the opponent; the human's choices are only repaired. */
function prepareTactics(world: WorldState, club: Club, opponent: Club, isHome: boolean): void {
  if (club.id === humanClubId(world)) {
    club.tactics = repairLineup(club, world.players);
    return;
  }
  const edge = bestElevenOvr(club, world.players) - bestElevenOvr(opponent, world.players) + (isHome ? 2 : -2);
  club.tactics.mentality = edge > 9 ? 'ATTACKING' : edge < -9 ? 'DEFENSIVE' : 'BALANCED';
  Object.assign(club.tactics, selectBestLineup(club, world.players));
}

/**
 * Each fixture has its own random stream derived from the world seed, so a match plays out the same
 * whether it is watched or simmed, and regardless of the order the day's games are run in.
 */
export function fixtureRng(world: WorldState, fixture: Fixture): Rng {
  return createRng(hashSeed(world.seed, fixture.id));
}

export function openMatch(
  world: WorldState,
  fixtureId: string,
  options: { recordEvents?: boolean; humanControls?: boolean } = {},
): MatchSession {
  const fixture = world.fixtures[fixtureId];
  if (!fixture || fixture.status !== 'SCHEDULED') throw new Error(`Fixture ${fixtureId} cannot be played`);
  const homeClub = requireClub(world, fixture.homeClubId);
  const awayClub = requireClub(world, fixture.awayClubId);
  prepareTactics(world, homeClub, awayClub, true);
  prepareTactics(world, awayClub, homeClub, false);
  const human = options.humanControls ? humanClubId(world) : null;
  const input: MatchInput = {
    fixtureId: fixture.id,
    competitionId: fixture.competitionId,
    seasonNumber: fixture.seasonNumber,
    matchday: fixture.matchday,
    date: fixture.date,
    homeClub,
    awayClub,
    homePlayers: squadRecord(world, homeClub),
    awayPlayers: squadRecord(world, awayClub),
    recordEvents: options.recordEvents ?? false,
    humanSide: human === null ? null : human === homeClub.id ? 'HOME' : human === awayClub.id ? 'AWAY' : null,
  };
  return createMatchSession(input, fixtureRng(world, fixture));
}

function applyRow(player: Player, row: MatchPlayerRating, conceded: number): void {
  const s = player.seasonStats;
  const c = player.careerTotals;
  // A stoppage-time substitute enters and leaves at 90 but still counts as having played.
  const minutes = Math.max(1, row.minuteOut - row.minuteIn);
  const group = POSITION_GROUP[row.positionPlayed];
  const cleanSheet = conceded === 0 && minutes >= 60 && (group === 'GK' || group === 'DEF') ? 1 : 0;
  s.appearances++;
  if (row.started) s.starts++;
  s.minutes += minutes;
  s.goals += row.goals;
  s.assists += row.assists;
  s.shots += row.shots;
  s.shotsOnTarget += row.shotsOnTarget;
  s.xg += row.xg;
  s.keyPasses += row.keyPasses;
  s.passesCompleted += row.passesCompleted;
  s.passesAttempted += row.passesAttempted;
  s.tacklesWon += row.tacklesWon;
  s.interceptions += row.interceptions;
  s.saves += row.saves;
  s.cleanSheets += cleanSheet;
  s.yellowCards += row.yellowCards;
  s.redCards += row.redCards;
  s.ratingSum += row.rating;
  c.appearances++;
  c.goals += row.goals;
  c.assists += row.assists;
  c.cleanSheets += cleanSheet;
  c.yellowCards += row.yellowCards;
  c.redCards += row.redCards;
  c.ratingSum += row.rating;

  player.fitness = row.endStamina;

  if (row.redCards > 0) {
    // Two yellows cost one match and do not count towards accumulation; a straight red costs two.
    const straight = row.yellowCards < 2;
    if (straight) player.yellowsThisSeason += row.yellowCards;
    player.suspension = { matchesRemaining: straight ? 2 : 1, reason: 'RED_CARD' };
  } else if (row.yellowCards > 0) {
    player.yellowsThisSeason += row.yellowCards;
    if (player.yellowsThisSeason % 5 === 0) {
      player.suspension = { matchesRemaining: 1, reason: 'YELLOW_ACCUMULATION' };
    }
  }
}

/** Writes a finished match into the world. Used for simmed and watched matches alike. */
export function commitMatch(world: WorldState, result: MatchResult, injuries: readonly MatchInjury[]): void {
  const fixture = world.fixtures[result.fixtureId];
  if (!fixture || fixture.status !== 'SCHEDULED') throw new Error(`Fixture ${result.fixtureId} was already played`);
  const human = humanClubId(world);
  const rows = new Map(result.playerRatings.map((r) => [r.playerId, r]));

  for (const [clubId, scored, conceded] of [
    [result.homeClubId, result.homeGoals, result.awayGoals],
    [result.awayClubId, result.awayGoals, result.homeGoals],
  ] as const) {
    const moraleShift = scored > conceded ? 2 : scored === conceded ? 0 : -2;
    for (const id of requireClub(world, clubId).squadIds) {
      const player = world.players[id];
      if (!player) continue;
      // Serve existing bans first so that a ban earned today starts with the next match.
      if (player.suspension && --player.suspension.matchesRemaining <= 0) player.suspension = null;
      const row = rows.get(id);
      if (row) applyRow(player, row, conceded);
      const target = 65 + (row ? 5 : -5);
      player.morale = Math.round(clamp(player.morale + moraleShift + (target - player.morale) * 0.05, 5, 100));
    }
  }

  for (const { playerId, injury } of injuries) {
    const player = world.players[playerId];
    if (!player) continue;
    player.injury = { ...injury };
    if (player.contract.clubId !== null && player.contract.clubId === human) {
      addNews(world, {
        category: 'INJURY',
        headline: `${player.firstName} ${player.lastName} injured`,
        body: `${injury.name}: out for ${injury.daysRemaining} days.`,
        relatedClubId: human,
        relatedPlayerId: playerId,
      });
    }
  }

  world.results[result.id] = result;
  fixture.status = 'COMPLETED';
  fixture.resultId = result.id;

  if (human === result.homeClubId || human === result.awayClubId) {
    addNews(world, {
      category: 'MATCH',
      headline: `${requireClub(world, result.homeClubId).name} ${result.homeGoals}-${result.awayGoals} ${requireClub(world, result.awayClubId).name}`,
      body: `Matchday ${result.matchday} result.`,
      relatedClubId: human,
    });
  }
}

export function simulateFixture(world: WorldState, fixtureId: string): MatchResult {
  const session = openMatch(world, fixtureId);
  const result = session.runToCompletion();
  commitMatch(world, result, session.getInjuries());
  return result;
}
