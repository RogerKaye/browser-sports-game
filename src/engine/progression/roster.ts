import type { Club, Player, Position, PositionGroup, WorldState } from '../types';
import type { Rng } from '../rng';
import { bestElevenOvr, selectBestLineup } from '../ai/lineup';
import { addNews } from '../calendar/news';
import { createContract, generatePlayer } from '../generator/player';
import { nextId, SQUAD_TEMPLATE } from '../generator/world';
import { canPayWage, updateWages, WAGE_TOLERANCE } from '../transfers/terms';
import { ALL_POSITIONS, calculateMarketValue, calculateWageDemand, clamp, POSITION_GROUP } from '../ratings';

export const MIN_BY_GROUP: Record<PositionGroup, number> = { GK: 2, DEF: 6, MID: 5, ATT: 4 };
const TARGET_SQUAD = 24;
export const MAX_AI_SQUAD = 25;
const MAX_HUMAN_SQUAD = 30;
const FREE_AGENT_CAP = 60;

export function squadPlayers(world: WorldState, club: Club): Player[] {
  return club.squadIds.map((id) => world.players[id]).filter((p): p is Player => p !== undefined);
}

export function removePlayer(world: WorldState, playerId: string): void {
  const clubId = world.players[playerId]?.contract.clubId;
  const club = clubId ? world.clubs[clubId] : undefined;
  if (club) club.squadIds = club.squadIds.filter((id) => id !== playerId);
  world.freeAgentIds = world.freeAgentIds.filter((id) => id !== playerId);
  delete world.transferListings[playerId];
  delete world.players[playerId];
}

export function releasePlayer(world: WorldState, playerId: string): void {
  const player = world.players[playerId];
  if (!player || player.contract.clubId === null) return;
  const club = world.clubs[player.contract.clubId];
  if (club) club.squadIds = club.squadIds.filter((id) => id !== playerId);
  player.contract = createContract(player, null, 0, world.seasonNumber);
  player.seasonStats.clubId = null;
  player.marketValue = 0;
  delete world.transferListings[playerId];
  world.freeAgentIds.push(playerId);
}

export function renewContract(world: WorldState, playerId: string, years: number): void {
  const player = world.players[playerId];
  if (!player || player.contract.clubId === null) return;
  player.contract = createContract(player, player.contract.clubId, years, world.seasonNumber);
  player.marketValue = calculateMarketValue(player);
}

/** What a player is worth to a squad: current level plus credit for realistic upside. */
export function squadValue(p: Player): number {
  const upside = p.age <= 23 ? 0.52 : p.age <= 26 ? 0.35 : 0;
  return p.ovr + (p.pot - p.ovr) * upside - Math.max(0, p.age - 31) * 0.8;
}

export function groupCount(squad: readonly Player[], group: PositionGroup): number {
  return squad.filter((p) => POSITION_GROUP[p.primaryPosition] === group).length;
}

export function canSpare(squad: readonly Player[], p: Player): boolean {
  const group = POSITION_GROUP[p.primaryPosition];
  return groupCount(squad, group) > MIN_BY_GROUP[group];
}

/**
 * Ticks contracts down. AI clubs keep expired players who are still good (or promising) enough and fit the wage budget;
 * the human club's are gone unless the user renewed them.
 * Runs after ageing and retirements, so it judges players at their new age and OVR.
 */
export function processContracts(world: WorldState, club: Club, rng: Rng, isHuman: boolean): void {
  const standard = bestElevenOvr(club, world.players);
  const wageLimit = club.finances.wageBudgetWeekly * WAGE_TOLERANCE;
  for (const p of squadPlayers(world, club)) {
    p.contract.yearsRemaining -= 1;
    if (p.contract.yearsRemaining > 0) continue;
    if (isHuman) {
      // The user was asked to renew before starting the season; whoever is left leaves.
      releasePlayer(world, p.id);
      addNews(world, {
        category: 'SYSTEM',
        headline: `${p.firstName} ${p.lastName} leaves`,
        body: 'The contract ran out and was not renewed.',
        relatedClubId: club.id,
        relatedPlayerId: p.id,
      });
      continue;
    }
    // "Club tier minimum" is measured against the club's own current XI, less normal squad depth.
    const maxAge = p.primaryPosition === 'GK' ? 35 : 33;
    updateWages(world, club);
    const newWages = club.finances.currentWagesWeekly - p.contract.wageWeekly + calculateWageDemand(p);
    const affordable = newWages <= wageLimit || squadValue(p) >= standard;
    const goodEnough = p.age <= maxAge && squadValue(p) >= standard - 11 && affordable;
    if (p.age > maxAge && p.ovr >= standard - 4) {
      renewContract(world, p.id, 1); // still starting calibre
    } else if (goodEnough || !canSpare(squadPlayers(world, club), p)) {
      renewContract(world, p.id, p.age >= 31 ? rng.int(1, 2) : rng.int(2, 5));
    } else {
      releasePlayer(world, p.id);
    }
  }
}

function neediestPosition(squad: readonly Player[], rng: Rng): Position {
  let best: Position = 'CM';
  let bestNeed = -Infinity;
  for (const position of ALL_POSITIONS) {
    const here = squad.filter((p) => p.primaryPosition === position);
    const ageing = here.filter((p) => p.age >= (position === 'GK' ? 33 : 30)).length;
    const need = (SQUAD_TEMPLATE[position] - here.length + ageing * 0.6) / SQUAD_TEMPLATE[position] + rng.float(0, 0.25);
    if (need > bestNeed) {
      bestNeed = need;
      best = position;
    }
  }
  return best;
}

/** 2-3 academy graduates per club, aimed at the positions the squad will need next. */
export function youthIntake(world: WorldState, club: Club, rng: Rng): void {
  const count = rng.int(2, 3);
  for (let i = 0; i < count; i++) {
    const position = neediestPosition(squadPlayers(world, club), rng);
    const meanPot =
      YOUTH.potBase + club.reputation * YOUTH.potPerReputation +
      Math.max(0, club.reputation - YOUTH.eliteReputation) * YOUTH.eliteBonus;
    const pot = clamp(Math.round(rng.normal(meanPot, YOUTH.potSpread)), 68, 92);
    const ovr = clamp(Math.round(rng.normal(52 + (pot - 60) * 0.3, 2.5)), 52, 66);
    const player = generatePlayer(rng, {
      id: nextId(world, 'plr'),
      position,
      age: rng.int(17, 18),
      ovr,
      pot,
      clubId: club.id,
      contractYears: rng.int(3, 4),
      seasonNumber: world.seasonNumber,
    });
    world.players[player.id] = player;
    club.squadIds.push(player.id);
  }
}

/** Academy quality follows reputation, a little more steeply at the top, so club tiers persist over decades. */
export const YOUTH = { potBase: 57, potPerReputation: 0.24, eliteReputation: 70, eliteBonus: 0.5, potSpread: 4.5 } as const;

/** Lets the best-paid squad players go until the club is back inside its wage limit. Its strongest eleven always stay. */
function shedWages(world: WorldState, club: Club): void {
  const { lineupIds } = selectBestLineup(club, world.players);
  while (club.finances.currentWagesWeekly > club.finances.wageBudgetWeekly * WAGE_TOLERANCE && club.squadIds.length > TARGET_SQUAD - 2) {
    const squad = squadPlayers(world, club);
    const victim = squad
      .filter((p) => !lineupIds.includes(p.id) && canSpare(squad, p))
      .sort((a, b) => b.contract.wageWeekly - a.contract.wageWeekly || (a.id < b.id ? -1 : 1))[0];
    if (!victim) return;
    releasePlayer(world, victim.id);
    updateWages(world, club);
  }
}

/** Releases surplus players, then covers any shortage from the free-agent pool. */
export function balanceRoster(world: WorldState, club: Club, isHuman: boolean): void {
  const limit = isHuman ? MAX_HUMAN_SQUAD : MAX_AI_SQUAD;
  for (;;) {
    const squad = squadPlayers(world, club);
    if (squad.length <= limit) break;
    const surplus = squad.filter((p) => canSpare(squad, p));
    const overstocked = (p: Player): number =>
      Math.max(0, squad.filter((q) => q.primaryPosition === p.primaryPosition).length - SQUAD_TEMPLATE[p.primaryPosition]);
    surplus.sort((a, b) => squadValue(a) - overstocked(a) * 4 - (squadValue(b) - overstocked(b) * 4) || (a.id < b.id ? -1 : 1));
    const victim = surplus[0];
    if (!victim) break;
    releasePlayer(world, victim.id);
    if (isHuman) {
      addNews(world, {
        category: 'SYSTEM',
        headline: `${victim.firstName} ${victim.lastName} released`,
        body: `The squad was over the ${MAX_HUMAN_SQUAD}-player limit.`,
        relatedClubId: club.id,
        relatedPlayerId: victim.id,
      });
    }
  }

  updateWages(world, club);
  if (!isHuman) shedWages(world, club);
  const sign = (group: PositionGroup | null): boolean => {
    let best: Player | null = null;
    for (const id of world.freeAgentIds) {
      const p = world.players[id];
      if (!p || (group !== null && POSITION_GROUP[p.primaryPosition] !== group)) continue;
      if (!isHuman && !canPayWage(world, club, p, calculateWageDemand(p))) continue;
      if (best === null || squadValue(p) > squadValue(best)) best = p;
    }
    if (!best) return false;
    world.freeAgentIds = world.freeAgentIds.filter((id) => id !== best.id);
    best.contract = createContract(best, club.id, best.age >= 31 ? 1 : 2, world.seasonNumber);
    best.seasonStats.clubId = club.id;
    best.marketValue = calculateMarketValue(best);
    club.squadIds.push(best.id);
    updateWages(world, club);
    if (isHuman) {
      addNews(world, {
        category: 'SYSTEM',
        headline: `${best.firstName} ${best.lastName} joins on a free`,
        body: 'Signed automatically because the club could not have fielded a team.',
        relatedClubId: club.id,
        relatedPlayerId: best.id,
      });
    }
    return true;
  };
  if (isHuman) {
    // Signings are the user's job; this only makes sure there is a team to field.
    while (groupCount(squadPlayers(world, club), 'GK') < 1 && sign('GK'));
    while (club.squadIds.length < 11 && sign(null));
    return;
  }
  for (const group of Object.keys(MIN_BY_GROUP) as PositionGroup[]) {
    while (groupCount(squadPlayers(world, club), group) < MIN_BY_GROUP[group] && sign(group));
  }
  while (club.squadIds.length < TARGET_SQUAD - 2 && sign(null));
}

/** Unattached players who find no club drift out of the professional game. */
export function pruneFreeAgents(world: WorldState): void {
  const ranked = world.freeAgentIds
    .map((id) => world.players[id])
    .filter((p): p is Player => p !== undefined)
    .sort((a, b) => squadValue(b) - squadValue(a) || (a.id < b.id ? -1 : 1));
  for (const p of ranked.slice(FREE_AGENT_CAP)) removePlayer(world, p.id);
}
