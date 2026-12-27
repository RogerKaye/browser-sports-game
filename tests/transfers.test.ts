import { beforeEach, describe, expect, it } from 'vitest';
import {
  advanceDay, answerBid, answerCounter, calculateMarketValue, canSpare, createWorld, estimatedPrice, expiringPlayers, extendContract, makeOffer,
  minAcceptableFee, releaseFromContract, renewExpiring, runOffseason, setListing, signFreeAgent, simToSeasonEnd, squadPlayers, transferWindow, usualYears,
  wageAsk, wageRoom, wantsClub,
} from '../src/engine';
import type { Club, Player, TransferOffer, WorldState } from '../src/engine';

const ME = 'club_10';
let world: WorldState;
let me: Club;
beforeEach(() => {
  world = createWorld({ seed: 51, humanClubId: ME });
  me = world.clubs[ME]!;
  me.finances.transferBudget = 200e6;
  me.finances.balance = 300e6;
  me.finances.wageBudgetWeekly = 3e6;
});

/** A player of another club who would join and can be spared. */
const target = (): Player =>
  Object.values(world.players).find((p) => {
    const club = world.clubs[p.contract.clubId ?? ''];
    return club !== undefined && club.id !== ME && !world.transferListings[p.id] && wantsClub(me, p) && canSpare(squadPlayers(world, club), p) && club.squadIds.length > 22;
  })!;
const freeAgent = (): Player => {
  const p = target();
  releaseFromContract(world, p.contract.clubId!, p.id);
  return p;
};
const terms = (p: Player) => ({ wage: wageAsk(me, p), years: 3 });
const wages = (club: Club): number => squadPlayers(world, club).reduce((s, p) => s + p.contract.wageWeekly, 0);
const bid = (p: Player, toClubId: string, fee: number): TransferOffer =>
  (world.transferOffers['off_x'] = {
    id: 'off_x', playerId: p.id, fromClubId: ME, toClubId, fee, proposedWageWeekly: p.contract.wageWeekly, proposedYears: 2, round: 1,
    status: 'PENDING', createdDate: world.currentDate,
  });

describe('transfer windows', () => {
  it('is open from July 15 to August 31 and through January, inclusive', () => {
    const at = (date: string) => { world.currentDate = date; return transferWindow(world); };
    expect(at('2026-07-15')).toEqual({ open: true, name: 'SUMMER', date: '2026-08-31', days: 47 });
    expect(at('2026-08-31')).toMatchObject({ open: true, days: 0 });
    expect(at('2026-09-01')).toEqual({ open: false, name: 'WINTER', date: '2027-01-01', days: 122 });
    expect(at('2027-01-31')).toMatchObject({ open: true, name: 'WINTER' });
    expect(at('2027-02-01')).toMatchObject({ open: false, name: 'SUMMER', date: '2027-07-15' });
    world.seasonPhase = 'OFFSEASON';
    expect(at('2027-07-20').open).toBe(false);
  });
});

describe('buying', () => {
  it('moves the player, the money and the wages when the fee is met', () => {
    const p = target();
    const seller = world.clubs[p.contract.clubId!]!;
    const fee = minAcceptableFee(world, p);
    const before = { mine: { ...me.finances }, theirs: { ...seller.finances } };
    expect(makeOffer(world, ME, p.id, fee, terms(p)).ok).toBe(true);
    expect(me.squadIds).toContain(p.id);
    expect(seller.squadIds).not.toContain(p.id);
    expect(me.finances.balance).toBe(before.mine.balance - fee);
    expect(me.finances.transferBudget).toBe(before.mine.transferBudget - fee);
    expect(seller.finances.balance).toBe(before.theirs.balance + fee);
    expect(me.finances.currentWagesWeekly).toBe(wages(me));
    expect(seller.finances.currentWagesWeekly).toBe(wages(seller));
    expect(p.contract).toMatchObject({ clubId: ME, yearsRemaining: 3, expirySeason: 3 });
    expect(p.seasonStats.clubId).toBe(ME);
    expect([...seller.tactics.lineupIds, ...seller.tactics.benchIds]).not.toContain(p.id);
  });

  it('asks more for players it cannot replace and less for listed ones', () => {
    const p = target();
    const seller = world.clubs[p.contract.clubId!]!;
    const value = calculateMarketValue(p);
    const near = (v: number) => expect(Math.abs(minAcceptableFee(world, p) - v)).toBeLessThanOrEqual(25_000);
    near(value * 1.15);
    setListing(world, seller.id, p.id, value * 0.85);
    near(value * 0.85);
    expect(estimatedPrice(world, p)).toBe(minAcceptableFee(world, p));
    setListing(world, seller.id, p.id, null);
    seller.squadIds = seller.squadIds.filter((id) => id === p.id || world.players[id]!.primaryPosition !== p.primaryPosition).slice(0, 12);
    if (!seller.squadIds.includes(p.id)) seller.squadIds.push(p.id);
    expect(canSpare(squadPlayers(world, seller), p)).toBe(false);
    near(value * 1.15 * 1.35);
  });

  it('counters a close bid once, then closes or collapses', () => {
    const p = target();
    const min = minAcceptableFee(world, p);
    expect(makeOffer(world, ME, p.id, min * 0.8, terms(p)).ok).toBe(false);
    const offer = Object.values(world.transferOffers).at(-1)!;
    expect(offer).toMatchObject({ status: 'COUNTERED', round: 2 });
    expect(Math.abs(offer.counterFee! - min * 1.05)).toBeLessThanOrEqual(25_000);
    const copy = structuredClone(world);
    expect(answerCounter(world, ME, offer.id, offer.counterFee!).ok).toBe(true);
    expect(p.contract.clubId).toBe(ME);

    expect(answerCounter(copy, ME, offer.id, offer.counterFee! - 1).ok).toBe(false);
    expect(copy.transferOffers[offer.id]!.status).toBe('REJECTED');
    expect(makeOffer(copy, ME, p.id, min * 2, terms(p)).message).toContain('will not talk again');
  });

  it('rejects low bids and refuses impossible ones without starting talks', () => {
    const p = target();
    const min = minAcceptableFee(world, p);
    me.finances.transferBudget = min - 1;
    expect(makeOffer(world, ME, p.id, min, terms(p)).message).toContain('transfer budget');
    me.finances.transferBudget = 200e6;
    expect(makeOffer(world, ME, p.id, min, { wage: 1, years: 3 }).message).toContain('higher wages');
    me.finances.wageBudgetWeekly = me.finances.currentWagesWeekly / 1.05;
    expect(makeOffer(world, ME, p.id, min, terms(p)).message).toContain('left for wages');
    me.finances.wageBudgetWeekly = 3e6;
    expect(world.transferOffers).toEqual({});
    makeOffer(world, ME, p.id, min * 0.7, terms(p));
    expect(Object.values(world.transferOffers)).toMatchObject([{ status: 'REJECTED' }]);
    world.currentDate = '2026-10-01';
    expect(makeOffer(world, ME, p.id, min, terms(p)).message).toContain('closed until 2027-01-01');
  });

  it('refuses bad input', () => {
    const p = target();
    for (const fee of [0, -5, NaN]) expect(() => makeOffer(world, ME, p.id, fee, terms(p))).toThrow();
    for (const years of [0, 5, 1.5]) expect(() => makeOffer(world, ME, p.id, 1e6, { wage: 9000, years })).toThrow();
    expect(() => makeOffer(world, ME, me.squadIds[0]!, 1e6, terms(p))).toThrow();
  });
});

describe('free agents', () => {
  it('sign outside the window for the wage they ask, and not for less', () => {
    const p = freeAgent();
    world.currentDate = '2026-10-10';
    expect(signFreeAgent(world, ME, p.id, { ...terms(p), wage: wageAsk(me, p) - 500 }).message).toContain('higher wages');
    expect(signFreeAgent(world, ME, p.id, terms(p)).ok).toBe(true);
    expect(world.freeAgentIds).not.toContain(p.id);
    expect(p.contract.clubId).toBe(ME);
    expect(p.marketValue).toBeGreaterThan(0);
  });

  it('turn down small clubs and full squads', () => {
    const p = freeAgent();
    p.ovr = 95;
    expect(signFreeAgent(world, ME, p.id, { wage: 1e6, years: 2 }).message).toContain('higher-reputation');
    p.ovr = 60;
    me.squadIds.push(...Object.keys(world.players).filter((id) => !me.squadIds.includes(id) && id !== p.id).slice(0, 30 - me.squadIds.length));
    expect(signFreeAgent(world, ME, p.id, terms(p)).message).toContain('squad is full');
  });
});

describe('selling, releasing and renewing', () => {
  it('sells to a bidder and repairs the lineup', () => {
    const p = world.players[me.tactics.lineupIds[9]!]!;
    const buyer = world.clubs['club_01']!;
    Object.assign(buyer.finances, { transferBudget: 200e6, balance: 300e6, wageBudgetWeekly: 9e6 });
    const balance = me.finances.balance;
    const offer = bid(p, buyer.id, 5e6);
    expect(answerBid(world, ME, offer.id, true).ok).toBe(true);
    expect(p.contract.clubId).toBe(buyer.id);
    expect(me.finances.balance).toBe(balance + 5e6);
    expect(me.tactics.lineupIds).toHaveLength(11);
    expect(me.tactics.lineupIds).not.toContain(p.id);
    expect(Object.values(me.tactics.setPieceTakers)).not.toContain(p.id);
    expect(answerBid(world, ME, offer.id, true).ok).toBe(false);
  });

  it('keeps two goalkeepers and eighteen players', () => {
    const keepers = squadPlayers(world, me).filter((p) => p.primaryPosition === 'GK');
    while (keepers.length > 2) expect(releaseFromContract(world, ME, keepers.pop()!.id).ok).toBe(true);
    expect(releaseFromContract(world, ME, keepers[0]!.id).message).toContain('goalkeepers');
    const outfield = squadPlayers(world, me).filter((p) => p.primaryPosition !== 'GK');
    while (me.squadIds.length > 18) expect(releaseFromContract(world, ME, outfield.pop()!.id).ok).toBe(true);
    expect(releaseFromContract(world, ME, outfield[0]!.id).ok).toBe(false);
    expect(answerBid(world, ME, bid(outfield[0]!, 'club_01', 9e6).id, true).ok).toBe(false);
  });

  it('charges severance and clears the listing on release', () => {
    const p = squadPlayers(world, me).find((q) => q.primaryPosition === 'CM')!;
    setListing(world, ME, p.id);
    expect(world.transferListings[p.id]!.askingPrice).toBe(calculateMarketValue(p));
    const { balance } = me.finances;
    const pay = p.contract.wageWeekly * 12;
    releaseFromContract(world, ME, p.id);
    expect(me.finances.balance).toBe(balance - pay);
    expect(world.freeAgentIds).toContain(p.id);
    expect(world.transferListings[p.id]).toBeUndefined();
    expect(me.finances.currentWagesWeekly).toBe(wages(me));
  });

  it('extends contracts up to five years in total', () => {
    const p = squadPlayers(world, me).find((q) => q.contract.yearsRemaining === 2)!;
    expect(extendContract(world, ME, p.id, { wage: wageAsk(me, p), years: 4 }).ok).toBe(false);
    expect(extendContract(world, ME, p.id, { wage: wageAsk(me, p), years: 3 }).ok).toBe(true);
    expect(p.contract).toMatchObject({ yearsRemaining: 5, expirySeason: 5 });
  });

  it('renews the whole list for next season, and lets the rest go', () => {
    simToSeasonEnd(world);
    me.finances.wageBudgetWeekly = 9e6;
    const expiring = expiringPlayers(world, me);
    expect(expiring.length).toBeGreaterThan(1);
    expect(renewExpiring(world, ME).ok).toBe(true);
    expect(expiringPlayers(world, me)).toEqual([]);
    const years = new Map(expiring.map((p) => [p.id, usualYears(p)]));
    const dropped = expiring[0]!;
    dropped.contract.yearsRemaining = 1;
    dropped.age = 25;
    runOffseason(world);
    expect(me.squadIds).not.toContain(dropped.id);
    expect(world.news.some((n) => n.relatedPlayerId === dropped.id && n.headline.endsWith('leaves'))).toBe(true);
    for (const p of expiring.slice(1)) if (world.players[p.id]) expect(p.contract).toMatchObject({ clubId: ME, yearsRemaining: years.get(p.id) });
  });
});

describe('AI market', () => {
  it('trades within its limits, bids for listed players and lets offers lapse at the deadline', () => {
    for (const p of squadPlayers(world, me).filter((q) => q.primaryPosition !== 'GK').slice(0, 6)) setListing(world, ME, p.id);
    const start = new Set(me.squadIds);
    let bids: TransferOffer[] = [];
    while (transferWindow(world).open) {
      advanceDay(world);
      if (transferWindow(world).open) bids = Object.values(world.transferOffers).filter((o) => o.fromClubId === ME);
    }
    const done = Object.values(world.transferOffers).filter((o) => o.status === 'COMPLETED');
    expect(done.length).toBeGreaterThanOrEqual(12);
    expect(done.length).toBeLessThanOrEqual(45);
    expect(new Set(done.map((o) => o.playerId)).size).toBe(done.length);
    expect(done.every((o) => o.toClubId !== ME && o.fromClubId !== ME)).toBe(true);
    expect(new Set(me.squadIds)).toEqual(start);
    expect(bids.length).toBeGreaterThan(0);
    for (const o of bids) expect(world.transferOffers[o.id]!.status).toBe('REJECTED');
    expect(Object.values(world.transferListings).every((l) => l.clubId === ME)).toBe(true);
    for (const club of Object.values(world.clubs)) expect(club.finances.transferBudget).toBeGreaterThanOrEqual(0);
    expect(wageRoom(world.clubs['club_01']!)).toBeGreaterThanOrEqual(0);
  });

  it('is deterministic', () => {
    const run = () => { const w = createWorld({ seed: 52, humanClubId: ME }); for (let i = 0; i < 60; i++) advanceDay(w); return JSON.stringify(w); };
    expect(run()).toBe(run());
  });
});
