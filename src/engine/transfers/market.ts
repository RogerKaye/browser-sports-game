import type { Club, Player, PositionGroup, WorldState } from '../types';
import { createRng, hashSeed } from '../rng';
import type { Rng } from '../rng';
import { bestElevenOvr } from '../ai/lineup';
import { addDays, daysBetween } from '../calendar/dates';
import { seasonStartDate } from '../calendar/fixtures';
import { addNews } from '../calendar/news';
import { nextId, SQUAD_TEMPLATE, STARTERS_PER_POSITION } from '../generator/world';
import { canSpare, groupCount, MAX_AI_SQUAD, MIN_BY_GROUP, squadPlayers, squadValue } from '../progression/roster';
import { calculateMarketValue, POSITION_GROUP } from '../ratings';
import { completeMove } from './deals';
import { canPayWage, minAcceptableFee, MIN_SQUAD_SIZE, wageAsk, wantsClub } from './terms';
import { transferWindow } from './windows';

const MARKET = {
  /** Chance per club and window day of looking for an upgrade. It fades as deals approach `windowDeals`. */
  activity: { SUMMER: 0.07, WINTER: 0.09 },
  /** League-wide ceiling for ordinary deals in one window, so squads stay recognisable. */
  windowDeals: 30,
  /** Places above the normal limit that a club may fill while the window is open; the summer trims them. */
  extraPlaces: 2,
  /** Smallest improvement worth a signing, in squad value (about OVR points). */
  minGain: 2,
  /** No single signing may take more than this share of the transfer budget. */
  maxBudgetShare: 0.7,
  listedBidChance: 0.1,
  unlistedBidChance: 0.045,
} as const;

const humanClub = (world: WorldState): string | null => world.managers[world.humanManagerId]?.clubId ?? null;
const contractYears = (p: Player): number => (p.age >= 31 ? 1 : p.age >= 28 ? 2 : 4);
const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : 1);

/** Each AI club puts its least useful players up for sale, or its best-paid ones if it is over the wage budget. Runs when a window opens. */
export function refreshAiListings(world: WorldState): void {
  const human = humanClub(world);
  for (const club of Object.values(world.clubs)) {
    if (club.id === human) continue;
    for (const id of club.squadIds) delete world.transferListings[id];
    const squad = squadPlayers(world, club);
    const starting = new Set(club.tactics.lineupIds);
    const overBudget = club.finances.currentWagesWeekly > club.finances.wageBudgetWeekly;
    const count = overBudget ? 4 : Math.min(3, Math.max(1, squad.length - 22));
    const surplus = (p: Player): number => {
      const peers = squad.filter((q) => q.primaryPosition === p.primaryPosition).length;
      return (peers - SQUAD_TEMPLATE[p.primaryPosition]) * 4 - squadValue(p) + (overBudget ? p.contract.wageWeekly / 1500 : 0);
    };
    const listed = squad.filter((p) => (overBudget || !starting.has(p.id)) && canSpare(squad, p)).sort((a, b) => surplus(b) - surplus(a) || byId(a, b));
    for (const p of listed.slice(0, count)) {
      world.transferListings[p.id] = { playerId: p.id, clubId: club.id, askingPrice: 0, listedDate: world.currentDate };
      world.transferListings[p.id]!.askingPrice = minAcceptableFee(world, p);
    }
  }
}

/** How much better the club would be with this player: against the starter they would replace, or a missing squad place. */
function gain(club: Club, squad: readonly Player[], standard: number, p: Player): number {
  const peers = squad.filter((q) => q.primaryPosition === p.primaryPosition).map(squadValue).sort((a, b) => b - a);
  const incumbent = peers[STARTERS_PER_POSITION[p.primaryPosition] - 1] ?? standard - 12;
  const upgrade = squadValue(p) - incumbent;
  const thin = peers.length < SQUAD_TEMPLATE[p.primaryPosition] - (club.squadIds.length < 23 ? 0 : 1);
  return thin ? Math.max(upgrade, squadValue(p) - (standard - 8)) : upgrade;
}

/** Cash left after setting aside half of the wages still due; season-end income covers the other half. */
function spareCash(world: WorldState, club: Club): number {
  const seasonEnd = addDays(seasonStartDate(world.seasonNumber + 1), -56);
  const weeksLeft = Math.max(0, daysBetween(world.currentDate, seasonEnd) / 7);
  return club.finances.balance - 0.5 * weeksLeft * club.finances.currentWagesWeekly;
}

const affords = (world: WorldState, club: Club, p: Player, fee: number): boolean =>
  fee <= Math.min(club.finances.transferBudget * MARKET.maxBudgetShare, spareCash(world, club)) &&
  canPayWage(world, club, p, wageAsk(club, p)) && wantsClub(club, p);

/** The club signs the best free agent or transfer target it can afford, if that is worth it. */
function shop(world: WorldState, club: Club, rng: Rng, group: PositionGroup | null, moved: Set<string>): void {
  const human = humanClub(world);
  const squad = squadPlayers(world, club);
  const standard = bestElevenOvr(club, world.players);
  let best: { player: Player; fee: number; score: number } | null = null;
  for (const p of Object.values(world.players)) {
    const seller = p.contract.clubId;
    if (seller === club.id || seller === human || moved.has(p.id)) continue;
    if (seller === null && !world.freeAgentIds.includes(p.id)) continue;
    if (group !== null && POSITION_GROUP[p.primaryPosition] !== group) continue;
    const benefit = gain(club, squad, standard, p);
    if (group === null && benefit < MARKET.minGain) continue;
    if (seller !== null) {
      const from = world.clubs[seller]!;
      // Regular starters only leave for a club of at least the same standing.
      if (from.reputation > club.reputation && !world.transferListings[p.id] && from.tactics.lineupIds.includes(p.id)) continue;
      if (from.squadIds.length <= MIN_SQUAD_SIZE + 2 || !canSpare(squadPlayers(world, from), p)) continue;
    }
    const fee = seller === null ? 0 : minAcceptableFee(world, p);
    if (!affords(world, club, p, fee)) continue;
    const cost = fee / Math.max(1, club.finances.transferBudget);
    const score = benefit - cost * 6 + (world.transferListings[p.id] ? 3 : 0) + rng.float(0, 3);
    if (best === null || score > best.score) best = { player: p, fee, score };
  }
  if (!best) return;
  completeMove(world, best.player, club, best.fee, { wage: wageAsk(club, best.player), years: contractYears(best.player) });
  moved.add(best.player.id);
}

/** AI interest in the user's players, listed or not. */
function bidForHumanPlayers(world: WorldState, club: Club, rng: Rng, moved: ReadonlySet<string>): void {
  const others = Object.values(world.clubs).filter((c) => c.id !== club.id && c.squadIds.length < MAX_AI_SQUAD + MARKET.extraPlaces);
  const opinion = new Map(others.map((c) => [c.id, { squad: squadPlayers(world, c), standard: bestElevenOvr(c, world.players) }]));
  const talked = new Set(Object.values(world.transferOffers).map((o) => `${o.toClubId}:${o.playerId}`));
  const unlisted = rng.chance(MARKET.unlistedBidChance);
  for (const p of rng.shuffle(squadPlayers(world, club))) {
    const listing = world.transferListings[p.id];
    if (moved.has(p.id) || !(listing ? rng.chance(MARKET.listedBidChance) : unlisted)) continue;
    const value = calculateMarketValue(p);
    const fee = Math.max(50_000, Math.round(Math.min(value * rng.float(0.85, 1.15), listing?.askingPrice ?? Infinity) / 50_000) * 50_000);
    const keen = others.filter((c) => {
      const { squad, standard } = opinion.get(c.id)!;
      const useful = listing ? squadValue(p) >= standard - 9 : gain(c, squad, standard, p) >= MARKET.minGain;
      return useful && !talked.has(`${c.id}:${p.id}`) && affords(world, c, p, fee);
    });
    if (keen.length === 0) continue;
    const buyer = rng.pick(keen);
    const id = nextId(world, 'off');
    world.transferOffers[id] = {
      id, playerId: p.id, fromClubId: club.id, toClubId: buyer.id, fee, proposedWageWeekly: wageAsk(buyer, p),
      proposedYears: contractYears(p), round: 1, status: 'PENDING', createdDate: world.currentDate,
    };
    addNews(world, {
      category: 'TRANSFER',
      headline: `${buyer.name} bid for ${p.firstName} ${p.lastName}`,
      body: 'Answer it under Market, Offers, before the transfer deadline.',
      relatedClubId: buyer.id,
      relatedPlayerId: p.id,
    });
    if (!listing) break;
  }
}

/** One day on the transfer market. Uses its own random stream, so matches are unaffected by how often it is called. */
export function runTransferDay(world: WorldState): void {
  const trading = transferWindow(world);
  const human = humanClub(world);
  if (!trading.open) {
    // Deadline passed: unanswered offers lapse and AI clubs stop selling. The user's own list stays.
    for (const o of Object.values(world.transferOffers)) if (o.status === 'PENDING' || o.status === 'COUNTERED') o.status = 'REJECTED';
    for (const l of Object.values(world.transferListings)) if (l.clubId !== human) delete world.transferListings[l.playerId];
    return;
  }
  const config = world.competitions[world.activeCompetitionId]?.leagueConfig?.transferWindows.find((w) => w.name === trading.name);
  if (world.currentDate.slice(5) === config?.startDate) refreshAiListings(world);

  const rng = createRng(hashSeed(world.seed, `market:${world.currentDate}`));
  const done = Object.values(world.transferOffers).filter((o) => o.status === 'COMPLETED');
  const moved = new Set(done.map((o) => o.playerId));
  const recent = done.filter((o) => daysBetween(o.createdDate, world.currentDate) < 60).length;
  const activity = MARKET.activity[trading.name] * Math.max(0, 1 - recent / MARKET.windowDeals);
  for (const club of rng.shuffle(Object.values(world.clubs))) {
    if (club.id === human) continue;
    const squad = squadPlayers(world, club);
    const short = (Object.keys(MIN_BY_GROUP) as PositionGroup[]).find((g) => groupCount(squad, g) < MIN_BY_GROUP[g]);
    if (short) shop(world, club, rng, short, moved);
    else if (squad.length < MAX_AI_SQUAD + MARKET.extraPlaces && rng.chance(squad.length < 22 ? activity * 3 : activity)) shop(world, club, rng, null, moved);
  }
  const mine = human === null ? undefined : world.clubs[human];
  if (mine) bidForHumanPlayers(world, mine, rng, moved);
}
