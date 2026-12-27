import type { Club, LeagueTableRow, WorldState } from '../types';
import { createRng } from '../rng';
import { bestElevenOvr, repairLineup, selectBestLineup } from '../ai/lineup';
import { daysBetween } from '../calendar/dates';
import { generateFixtures, seasonStartDate } from '../calendar/fixtures';
import { humanClubId } from '../calendar/matchday';
import { addNews } from '../calendar/news';
import { emptySeasonStats } from '../generator/player';
import { buildSeasonArchive } from '../league';
import { calculateMarketValue, clamp } from '../ratings';
import { refreshAiListings } from '../transfers/market';
import { agePlayer, retirementChance } from './aging';
import { balanceRoster, processContracts, pruneFreeAgents, removePlayer, youthIntake } from './roster';

const AWARD_NAMES = {
  GOLDEN_BOOT: 'Golden Boot', PLAYMAKER: 'Playmaker', GOLDEN_GLOVE: 'Golden Glove',
  PLAYER_OF_SEASON: 'Player of the Season', YOUNG_PLAYER: 'Young Player of the Season',
} as const;

function settleClub(world: WorldState, club: Club, row: LeagueTableRow, prize: number, clubCount: number): void {
  const f = club.finances;
  f.balance += prize + f.annualBroadcastRevenue;
  // Better clubs and better finishes earn bigger budgets; the base curve follows the generator's tiers.
  const finish = 1.15 - (0.3 * (row.position - 1)) / Math.max(1, clubCount - 1);
  const scale = clamp((club.reputation - 30) / 60, 0.05, 1.05);
  f.transferBudget = Math.max(0, Math.round((Math.min(f.balance * 0.7, (3 + 72 * scale ** 1.7) * 1e6) * finish) / 1e5) * 1e5);
  f.wageBudgetWeekly = Math.round(((260 + 1350 * scale ** 1.5) * 1e3 * finish) / 5e3) * 5e3;
  club.boardConfidence = Math.round(clamp(club.boardConfidence + (club.expectedFinish - row.position) * 2.5, 0, 100));

  const manager = club.managerId === null ? undefined : world.managers[club.managerId];
  if (!manager) return;
  const trophies = row.position === 1 ? [`${world.competitions[club.leagueId]?.name ?? 'League'} S${world.seasonNumber}`] : [];
  manager.careerHistory.push({
    seasonNumber: world.seasonNumber,
    clubId: club.id,
    clubName: club.name,
    leagueId: club.leagueId,
    played: row.played,
    wins: row.won,
    draws: row.drawn,
    losses: row.lost,
    finalPosition: row.position,
    trophies,
  });
  manager.trophies.push(...trophies);
  manager.reputation = Math.round(clamp(manager.reputation + (club.expectedFinish - row.position) * 0.4 + trophies.length * 2, 1, 99));
}

/** Rolls the world from OFFSEASON into the next PRESEASON (docs/PROGRESSION_AND_TRANSFERS.md §4). */
export function runOffseason(world: WorldState): void {
  if (world.seasonPhase !== 'OFFSEASON') throw new Error('The season is still in progress');
  const rng = createRng(world.rngState);
  const human = humanClubId(world);
  const leagues = Object.values(world.competitions).filter((c) => c.type === 'LEAGUE');

  // 1-2. Archive, awards, money, manager history. Wages are also due for the summer weeks the calendar skips.
  const summerWeeks = Math.floor(daysBetween(world.currentDate, seasonStartDate(world.seasonNumber + 1)) / 7);
  for (const club of Object.values(world.clubs)) club.finances.balance -= summerWeeks * club.finances.currentWagesWeekly;
  for (const league of leagues) {
    const archive = buildSeasonArchive(world, league.id);
    world.seasonArchives.push(archive);
    addNews(world, {
      category: 'AWARD',
      headline: `${world.clubs[archive.championClubId]?.name ?? 'Unknown'} win the ${league.name}`,
      body: archive.awards.map((a) => `${AWARD_NAMES[a.title]}: ${a.playerName}`).join('. '),
      relatedClubId: archive.championClubId,
    });
    for (const row of archive.table) {
      const club = world.clubs[row.clubId];
      if (club) settleClub(world, club, row, league.leagueConfig?.prizeMoneyByPosition[row.position - 1] ?? 0, archive.table.length);
    }
  }

  world.seasonNumber += 1;
  world.currentDate = seasonStartDate(world.seasonNumber);
  for (const manager of Object.values(world.managers)) manager.age += 1;

  // 3-4. Ageing, then retirements. Last season's stats still drive growth, so they are reset further down.
  for (const player of Object.values(world.players)) {
    // A copy: releases and signings below change `seasonStats.clubId` and must not rewrite history.
    if (player.seasonStats.appearances > 0) player.pastSeasons.push({ ...player.seasonStats });
    agePlayer(player, rng);
    player.yellowsThisSeason = 0;
    player.fitness = 100;
    // The summer break is long enough to clear bans and heal or shorten injuries.
    player.suspension = null;
    if (player.injury && (player.injury.daysRemaining -= 55) <= 0) player.injury = null;
    if (rng.chance(retirementChance(player))) {
      if (player.contract.clubId !== null && player.contract.clubId === human) {
        addNews(world, {
          category: 'SYSTEM',
          headline: `${player.firstName} ${player.lastName} retires`,
          body: `Retires aged ${player.age} after ${player.careerTotals.appearances} appearances.`,
          relatedClubId: human,
        });
      }
      removePlayer(world, player.id);
    }
  }

  // 5. Contracts, at the players' new age and rating.
  const clubs = Object.values(world.clubs);
  for (const club of clubs) processContracts(world, club, rng, club.id === human);

  // 6. Youth intake and roster balance. Weaker clubs get first pick of the free agents.
  for (const club of clubs) youthIntake(world, club, rng);
  for (const club of clubs.slice().sort((a, b) => a.reputation - b.reputation || (a.id < b.id ? -1 : 1))) {
    balanceRoster(world, club, club.id === human);
  }
  pruneFreeAgents(world);
  for (const player of Object.values(world.players)) {
    player.seasonStats = emptySeasonStats(world.seasonNumber, player.contract.clubId);
    // Contract length feeds the valuation and has just changed for everyone.
    player.marketValue = calculateMarketValue(player);
  }

  // 7. Board expectations, lineups, fixtures. The archive keeps the history, so old matches can go.
  for (const club of clubs) {
    club.finances.currentWagesWeekly = club.squadIds.reduce((s, id) => s + (world.players[id]?.contract.wageWeekly ?? 0), 0);
    club.tactics = club.id === human
      ? repairLineup(club, world.players)
      : { ...club.tactics, ...selectBestLineup(club, world.players) };
  }
  world.fixtures = {};
  world.results = {};
  for (const league of leagues) {
    league.clubIds
      .map((id) => ({ id, strength: world.clubs[id] ? bestElevenOvr(world.clubs[id], world.players) : 0 }))
      .sort((a, b) => b.strength - a.strength || (a.id < b.id ? -1 : 1))
      .forEach(({ id }, i) => {
        const club = world.clubs[id];
        if (club) club.expectedFinish = i + 1;
      });
    for (const f of generateFixtures(league, world.seasonNumber, rng)) world.fixtures[f.id] = f;
  }
  // Last season's deals and offers are history, and the summer window opens with fresh listings.
  world.transferOffers = {};
  refreshAiListings(world);
  world.seasonPhase = 'PRESEASON';
  world.rngState = rng.getState();
}
