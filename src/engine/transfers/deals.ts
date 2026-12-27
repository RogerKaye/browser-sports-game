import type { Club, Player, TransferOffer, WorldState } from '../types';
import { addDays, daysBetween } from '../calendar/dates';
import { addNews } from '../calendar/news';
import { nextId } from '../generator/world';
import { repairLineup } from '../ai/lineup';
import { releasePlayer, squadPlayers } from '../progression/roster';
import { calculateMarketValue } from '../ratings';
import {
  canPayWage, contractFor, counterFee, MAX_CONTRACT_YEARS, MAX_SQUAD_SIZE, minAcceptableFee, mustKeep, refusal, severance, updateWages, wageAsk, wageRoom,
} from './terms';
import { transferWindow } from './windows';

/** `ok` is whether the user got what they asked for; `message` always says what happened. */
export interface DealResult {
  ok: boolean;
  message: string;
}
export interface ContractTerms {
  wage: number;
  years: number;
}

/** The contract length suggested to the user, in years added. */
export const usualYears = (player: Player): number => (player.age >= 31 ? 1 : player.age >= 28 ? 2 : 3);

const COOL_OFF_DAYS = 7;
const no = (message: string): DealResult => ({ ok: false, message });
const yes = (message: string): DealResult => ({ ok: true, message });
const euros = (v: number): string => (v >= 1e6 ? `€${(v / 1e6).toFixed(1)}M` : `€${Math.round(v / 1e3)}K`);

function requireClub(world: WorldState, id: string): Club {
  const club = world.clubs[id];
  if (!club) throw new Error(`Unknown club ${id}`);
  return club;
}

function requirePlayer(world: WorldState, id: string): Player {
  const player = world.players[id];
  if (!player) throw new Error('This player has left the game');
  return player;
}

function requireTerms({ wage, years }: ContractTerms): void {
  if (!Number.isFinite(wage) || wage < 0) throw new Error('Enter a weekly wage');
  if (!Number.isInteger(years) || years < 1 || years > MAX_CONTRACT_YEARS - 1) throw new Error('Contracts run for 1 to 4 years');
}

/** Why the buyer cannot complete the signing, or null. */
function obstacle(world: WorldState, club: Club, player: Player, fee: number, wage: number): string | null {
  if (club.squadIds.length >= MAX_SQUAD_SIZE) return `The squad is full (${MAX_SQUAD_SIZE} players)`;
  if (fee > club.finances.transferBudget) return `The transfer budget is ${euros(club.finances.transferBudget)}`;
  if (!canPayWage(world, club, player, wage)) return `Only ${euros(Math.max(0, wageRoom(club)))} a week is left for wages`;
  return null;
}

/** Records and carries out a move that everyone has agreed to. A null seller means a free agent. */
export function completeMove(world: WorldState, player: Player, buyer: Club, fee: number, terms: ContractTerms, offer?: TransferOffer): void {
  const seller = player.contract.clubId === null ? undefined : world.clubs[player.contract.clubId];
  if (seller) {
    seller.squadIds = seller.squadIds.filter((id) => id !== player.id);
    seller.finances.balance += fee;
    seller.finances.transferBudget += fee;
  }
  world.freeAgentIds = world.freeAgentIds.filter((id) => id !== player.id);
  delete world.transferListings[player.id];
  buyer.squadIds.push(player.id);
  buyer.finances.balance -= fee;
  buyer.finances.transferBudget -= fee;
  player.contract = contractFor(world, buyer.id, terms.wage, terms.years);
  player.seasonStats.clubId = buyer.id;
  player.marketValue = calculateMarketValue(player);

  const deal: TransferOffer = offer ?? {
    id: nextId(world, 'off'), playerId: player.id, fromClubId: seller?.id ?? null, toClubId: buyer.id, fee,
    proposedWageWeekly: terms.wage, proposedYears: terms.years, round: 1, status: 'COMPLETED', createdDate: world.currentDate,
  };
  Object.assign(deal, { status: 'COMPLETED', fee, createdDate: world.currentDate });
  world.transferOffers[deal.id] = deal;
  for (const o of Object.values(world.transferOffers)) {
    if (o.playerId === player.id && (o.status === 'PENDING' || o.status === 'COUNTERED')) o.status = 'REJECTED';
  }
  for (const club of [seller, buyer]) {
    if (!club) continue;
    updateWages(world, club);
    if (club === seller) club.tactics = repairLineup(club, world.players);
  }

  const human = world.managers[world.humanManagerId]?.clubId;
  if (buyer.id === human || seller?.id === human || fee >= NEWSWORTHY_FEE) {
    addNews(world, {
      category: 'TRANSFER',
      headline: `${player.firstName} ${player.lastName} joins ${buyer.name}`,
      body: seller ? `${euros(fee)} from ${seller.name}.` : 'Signed as a free agent.',
      relatedClubId: buyer.id,
      relatedPlayerId: player.id,
    });
  }
}
const NEWSWORTHY_FEE = 20_000_000;

export function signFreeAgent(world: WorldState, clubId: string, playerId: string, terms: ContractTerms): DealResult {
  requireTerms(terms);
  const club = requireClub(world, clubId);
  const player = requirePlayer(world, playerId);
  if (player.contract.clubId !== null) return no(`${player.lastName} is no longer a free agent`);
  const problem = obstacle(world, club, player, 0, terms.wage);
  if (problem) return no(problem);
  const reason = refusal(club, player, terms.wage);
  if (reason) return no(`${player.lastName} says no: ${reason}`);
  completeMove(world, player, club, 0, terms);
  return yes(`${player.lastName} has signed`);
}

/** The first date the seller will talk about this player again, or null if they are willing now. */
export function talksResume(world: WorldState, clubId: string, playerId: string): string | null {
  const last = Object.values(world.transferOffers)
    .filter((o) => o.playerId === playerId && o.toClubId === clubId && o.status === 'REJECTED')
    .map((o) => o.createdDate).sort().at(-1);
  return last !== undefined && daysBetween(last, world.currentDate) < COOL_OFF_DAYS ? addDays(last, COOL_OFF_DAYS) : null;
}

/** Round 1: the selling club accepts, names its price or refuses. Impossible offers are turned back without using it up. */
export function makeOffer(world: WorldState, clubId: string, playerId: string, fee: number, terms: ContractTerms): DealResult {
  requireTerms(terms);
  if (!Number.isFinite(fee) || fee <= 0) throw new Error('Enter a transfer fee');
  const buyer = requireClub(world, clubId);
  const player = requirePlayer(world, playerId);
  const seller = player.contract.clubId === null ? undefined : world.clubs[player.contract.clubId];
  if (!seller) return signFreeAgent(world, clubId, playerId, terms);
  if (seller.id === clubId) throw new Error(`${player.lastName} already plays for you`);
  if (!transferWindow(world).open) return no(`The transfer market is closed until ${transferWindow(world).date}`);
  if (Object.values(world.transferOffers).some((o) => o.playerId === playerId && o.toClubId === clubId && o.status === 'COUNTERED')) {
    return no(`Answer ${seller.name}'s counter-offer first`);
  }
  const resume = talksResume(world, clubId, playerId);
  if (resume) return no(`${seller.name} will not talk again before ${resume}`);
  const problem = obstacle(world, buyer, player, fee, terms.wage);
  if (problem) return no(problem);
  const reason = refusal(buyer, player, terms.wage);
  if (reason) return no(`${player.lastName} says no: ${reason}`);

  const minimum = minAcceptableFee(world, player);
  const offer: TransferOffer = {
    id: nextId(world, 'off'), playerId, fromClubId: seller.id, toClubId: clubId, fee, proposedWageWeekly: terms.wage,
    proposedYears: terms.years, round: 1, status: 'PENDING', createdDate: world.currentDate,
  };
  world.transferOffers[offer.id] = offer;
  if (fee >= minimum) {
    completeMove(world, player, buyer, fee, terms, offer);
    return yes(`${seller.name} accept. ${player.lastName} has signed`);
  }
  if (fee >= minimum * 0.78) {
    Object.assign(offer, { status: 'COUNTERED', round: 2, counterFee: counterFee(minimum) });
    return no(`${seller.name} want ${euros(offer.counterFee as number)}`);
  }
  offer.status = 'REJECTED';
  return no(`${seller.name} reject the offer`);
}

/** Round 2: meeting the counter-offer closes the deal, anything less ends the talks. `fee` null walks away. */
export function answerCounter(world: WorldState, clubId: string, offerId: string, fee: number | null): DealResult {
  const offer = world.transferOffers[offerId];
  if (!offer || offer.toClubId !== clubId || offer.status !== 'COUNTERED') return no('These talks are over');
  const player = requirePlayer(world, offer.playerId);
  const buyer = requireClub(world, clubId);
  if (fee === null || fee < (offer.counterFee ?? Infinity)) {
    Object.assign(offer, { status: 'REJECTED', createdDate: world.currentDate });
    return fee === null ? yes(`You walked away from ${player.lastName}`) : no('The talks have collapsed');
  }
  const terms = { wage: offer.proposedWageWeekly, years: offer.proposedYears };
  const problem = obstacle(world, buyer, player, fee, terms.wage);
  if (problem) return no(problem);
  const reason = refusal(buyer, player, terms.wage);
  if (reason) {
    offer.status = 'REJECTED';
    return no(`${player.lastName} says no: ${reason}`);
  }
  completeMove(world, player, buyer, fee, terms, offer);
  return yes(`${player.lastName} has signed`);
}

/** The user's answer to a bid for one of their players. */
export function answerBid(world: WorldState, clubId: string, offerId: string, accept: boolean): DealResult {
  const offer = world.transferOffers[offerId];
  if (!offer || offer.fromClubId !== clubId || offer.status !== 'PENDING') return no('This bid is no longer on the table');
  const player = requirePlayer(world, offer.playerId);
  const buyer = requireClub(world, offer.toClubId);
  if (!accept) {
    offer.status = 'REJECTED';
    return yes(`Bid for ${player.lastName} rejected`);
  }
  const keep = mustKeep(world, requireClub(world, clubId), player);
  if (keep) return no(keep);
  if (obstacle(world, buyer, player, offer.fee, offer.proposedWageWeekly)) {
    offer.status = 'REJECTED';
    return no(`${buyer.name} have withdrawn their bid`);
  }
  completeMove(world, player, buyer, offer.fee, { wage: offer.proposedWageWeekly, years: offer.proposedYears }, offer);
  return yes(`${player.lastName} sold to ${buyer.name} for ${euros(offer.fee)}`);
}

/** Puts a player up for sale at `askingPrice` (market value if omitted), or takes them off the list with null. */
export function setListing(world: WorldState, clubId: string, playerId: string, askingPrice?: number | null): DealResult {
  const player = requirePlayer(world, playerId);
  if (player.contract.clubId !== clubId) throw new Error('This player is not at your club');
  if (askingPrice === null) {
    delete world.transferListings[playerId];
    return yes(`${player.lastName} is no longer for sale`);
  }
  const price = askingPrice ?? calculateMarketValue(player);
  if (!Number.isFinite(price) || price <= 0) throw new Error('Enter an asking price');
  world.transferListings[playerId] = { playerId, clubId, askingPrice: price, listedDate: world.currentDate };
  return yes(`${player.lastName} is up for sale at ${euros(price)}`);
}

/** Tears up a contract; the player becomes a free agent and is paid off. */
export function releaseFromContract(world: WorldState, clubId: string, playerId: string): DealResult {
  const club = requireClub(world, clubId);
  const player = requirePlayer(world, playerId);
  if (player.contract.clubId !== clubId) throw new Error('This player is not at your club');
  const keep = mustKeep(world, club, player);
  if (keep) return no(keep);
  club.finances.balance -= severance(player);
  releasePlayer(world, playerId);
  for (const o of Object.values(world.transferOffers)) {
    if (o.playerId === playerId && (o.status === 'PENDING' || o.status === 'COUNTERED')) o.status = 'REJECTED';
  }
  updateWages(world, club);
  club.tactics = repairLineup(club, world.players);
  return yes(`${player.lastName} has been released`);
}

/** Adds `years` to the current contract at a new wage. */
export function extendContract(world: WorldState, clubId: string, playerId: string, terms: ContractTerms): DealResult {
  requireTerms(terms);
  const club = requireClub(world, clubId);
  const player = requirePlayer(world, playerId);
  if (player.contract.clubId !== clubId) throw new Error('This player is not at your club');
  const total = player.contract.yearsRemaining + terms.years;
  if (total > MAX_CONTRACT_YEARS) return no(`Contracts can run for ${MAX_CONTRACT_YEARS} years at most`);
  const raise = terms.wage - player.contract.wageWeekly;
  if (raise > 0 && !canPayWage(world, club, player, raise)) return no(`Only ${euros(Math.max(0, wageRoom(club)))} a week is left for wages`);
  const reason = refusal(club, player, terms.wage);
  if (reason) return no(`${player.lastName} says no: ${reason}`);
  player.contract = { clubId, wageWeekly: terms.wage, yearsRemaining: total, expirySeason: world.seasonNumber + total - 1 };
  player.marketValue = calculateMarketValue(player);
  updateWages(world, club);
  return yes(`${player.lastName} has signed a new contract`);
}

/** Players whose contract ends with this season. */
export const expiringPlayers = (world: WorldState, club: Club): Player[] =>
  squadPlayers(world, club).filter((p) => p.contract.yearsRemaining <= 1).sort((a, b) => b.ovr - a.ovr);

/** Offers everyone whose contract is ending the wage they ask for, best players first. */
export function renewExpiring(world: WorldState, clubId: string): DealResult {
  const players = expiringPlayers(world, requireClub(world, clubId));
  const lost = players.filter((p) => !extendContract(world, clubId, p.id, { wage: wageAsk(requireClub(world, clubId), p), years: usualYears(p) }).ok);
  const signed = players.length - lost.length;
  if (lost.length === 0) return yes(`${signed} ${signed === 1 ? 'contract' : 'contracts'} renewed`);
  return no(`${signed} renewed. Not possible: ${lost.map((p) => p.lastName).join(', ')}`);
}
