import type { Club, Competition, FormationId, Manager, Mentality, Player, Position, Pressing, Tactics, Tempo, Width, WorldState } from '../types';
import { createRng } from '../rng';
import type { Rng } from '../rng';
import { bestElevenOvr, selectBestLineup } from '../ai/lineup';
import { calculateMarketValue, calculateOvr, calculateWageDemand, clamp } from '../ratings';
import { generateFixtures, seasonStartDate } from '../calendar/fixtures';
import { refreshAiListings } from '../transfers/market';
import { CLUB_IDENTITIES, generateName } from './names';
import { getReadableTextColor, KIT_COLORS } from './kits';
import { fitAttributesToOvr, generatePlayer } from './player';

export const SCHEMA_VERSION = 2;

interface ClubTier {
  clubs: number;
  xiOvr: [number, number];
  reputation: [number, number];
  transferBudget: [number, number];
  wageBudget: [number, number];
  capacity: [number, number];
}

export const CLUB_TIERS: readonly ClubTier[] = [
  { clubs: 4, xiOvr: [79, 83], reputation: [82, 92], transferBudget: [45e6, 80e6], wageBudget: [1.1e6, 1.7e6], capacity: [52000, 75000] },
  { clubs: 6, xiOvr: [74, 78], reputation: [66, 80], transferBudget: [20e6, 42e6], wageBudget: [650e3, 1.05e6], capacity: [36000, 56000] },
  { clubs: 6, xiOvr: [69, 73], reputation: [50, 65], transferBudget: [10e6, 22e6], wageBudget: [380e3, 620e3], capacity: [25000, 38000] },
  { clubs: 4, xiOvr: [65, 68], reputation: [35, 49], transferBudget: [5e6, 12e6], wageBudget: [260e3, 360e3], capacity: [18000, 27000] },
];

/** Ideal 24-man composition; also used by youth intake and roster maintenance. */
export const SQUAD_TEMPLATE: Record<Position, number> = {
  GK: 3, LB: 2, CB: 4, RB: 2, CDM: 2, CM: 3, CAM: 2, LW: 2, RW: 2, ST: 2,
};
export const STARTERS_PER_POSITION: Record<Position, number> = {
  GK: 1, LB: 1, CB: 2, RB: 1, CDM: 1, CM: 2, CAM: 1, LW: 1, RW: 1, ST: 1,
};

/** 4 prospects, 6 developing, 9 prime, 4 experienced, 1 veteran. */
const AGE_PYRAMID: ReadonlyArray<{ count: number; age: [number, number] }> = [
  { count: 4, age: [17, 20] },
  { count: 6, age: [21, 23] },
  { count: 9, age: [24, 28] },
  { count: 4, age: [29, 32] },
  { count: 1, age: [33, 35] },
];

export function nextId(world: Pick<WorldState, 'nextIdCounter'>, prefix: string): string {
  return `${prefix}_${String(world.nextIdCounter++).padStart(4, '0')}`;
}

/** Yearly TV income, in weeks of the starting wage budget. */
export const BROADCAST_WEEKS = 26;

/** From €32M for the champions down to €4M for last place. */
export const prizeMoney = (clubCount: number): number[] =>
  Array.from({ length: clubCount }, (_, i) => roundTo(32e6 - (i * 28e6) / Math.max(1, clubCount - 1), 100000));

const roundTo = (v: number, step: number): number => Math.round(v / step) * step;

function generateSquad(rng: Rng, club: Club, targetXi: number, world: WorldState): void {
  const slots: Array<{ position: Position; depth: number }> = [];
  for (const position of Object.keys(SQUAD_TEMPLATE) as Position[]) {
    for (let i = 0; i < SQUAD_TEMPLATE[position]; i++) {
      slots.push({ position, depth: Math.max(0, i - STARTERS_PER_POSITION[position] + 1) });
    }
  }
  const ages = rng.shuffle(AGE_PYRAMID.flatMap((b) => Array.from({ length: b.count }, () => rng.int(b.age[0], b.age[1]))));
  // Hand out ages so that prospects mostly fill depth roles, with some noise for wonderkids.
  const ageOrder = ages
    .map((age) => ({ age, key: (age <= 20 ? 3 : age <= 23 ? 1.2 : age >= 33 ? 1.4 : 0) + rng.float(0, 1.6) }))
    .sort((a, b) => a.key - b.key);
  const slotOrder = slots.map((s) => ({ ...s, key: s.depth + rng.float(0, 0.9) })).sort((a, b) => a.key - b.key);

  const squad: Player[] = slotOrder.map((slot, i) => {
    const age = ageOrder[i]?.age ?? 25;
    const youthGap = age <= 18 ? 7 : age <= 20 ? 4 : 0;
    const ovr = targetXi - slot.depth * 5 - (slot.depth > 0 ? youthGap : youthGap / 2) + rng.normal(0, 2.6);
    return generatePlayer(rng, {
      id: nextId(world, 'plr'),
      position: slot.position,
      age,
      ovr: clamp(ovr, 42, 93),
      clubId: club.id,
      contractYears: rng.int(1, 5),
      seasonNumber: world.seasonNumber,
    });
  });

  for (const p of squad) world.players[p.id] = p;
  club.squadIds = squad.map((p) => p.id);

  // Nudge the whole squad until its best eleven hits the tier target.
  for (let i = 0; i < 6; i++) {
    const diff = targetXi - bestElevenOvr(club, world.players);
    if (Math.abs(diff) < 0.5) break;
    for (const p of squad) {
      const gap = p.pot - p.ovr;
      fitAttributesToOvr(p.attributes, p.primaryPosition, p.ovr + (Math.round(diff) || Math.sign(diff)));
      p.ovr = calculateOvr(p.attributes, p.primaryPosition);
      p.pot = Math.max(p.ovr, Math.min(96, p.ovr + gap));
    }
  }
  for (const p of squad) {
    p.contract.wageWeekly = calculateWageDemand(p);
    p.marketValue = calculateMarketValue(p);
  }
}

const FORMATION_WEIGHTS: ReadonlyArray<{ item: FormationId; weight: number }> = [
  { item: '4-3-3', weight: 28 }, { item: '4-2-3-1', weight: 27 }, { item: '4-4-2', weight: 17 },
  { item: '4-1-4-1', weight: 10 }, { item: '3-5-2', weight: 10 }, { item: '5-3-2', weight: 8 },
];

function generateTactics(rng: Rng, formation: FormationId): Tactics {
  const pick = <T,>(options: Array<[T, number]>): T =>
    rng.weightedPick(options.map(([item, weight]) => ({ item, weight })));
  return {
    formation,
    lineupIds: [],
    benchIds: [],
    mentality: 'BALANCED' satisfies Mentality,
    pressing: pick<Pressing>([['LOW', 2], ['MEDIUM', 5], ['HIGH', 3]]),
    tempo: pick<Tempo>([['SLOW', 2], ['NORMAL', 6], ['FAST', 2]]),
    width: pick<Width>([['NARROW', 2], ['NORMAL', 5], ['WIDE', 3]]),
    setPieceTakers: { penaltyTakerId: null, freeKickTakerId: null, cornerTakerId: null },
  };
}

export interface WorldConfig {
  seed: number;
  saveId?: string;
  humanManagerName?: string;
  /** `null`/omitted leaves the human unemployed; every club is then AI-run. */
  humanClubId?: string | 'RANDOM' | null;
}

/** Puts the human manager in charge of a club, displacing its AI manager. */
export function assignHumanToClub(world: WorldState, clubId: string): void {
  const human = world.managers[world.humanManagerId];
  const club = world.clubs[clubId];
  if (!human || !club) throw new Error(`Unknown club ${clubId}`);
  if (human.clubId !== null) {
    const old = world.clubs[human.clubId];
    if (old) old.managerId = null;
  }
  const displaced = club.managerId === null ? undefined : world.managers[club.managerId];
  if (displaced) displaced.clubId = null;
  club.managerId = human.id;
  human.clubId = club.id;
  human.reputation = club.reputation;
  human.preferredFormation = club.tactics.formation;
}

export function createWorld(config: WorldConfig): WorldState {
  const rng = createRng(config.seed);
  const leagueId = 'comp_01';
  const humanManagerId = 'mgr_human';
  const world: WorldState = {
    schemaVersion: SCHEMA_VERSION,
    saveId: config.saveId ?? `save_${config.seed}`,
    seed: config.seed,
    rngState: 0,
    currentDate: seasonStartDate(1),
    seasonNumber: 1,
    seasonPhase: 'PRESEASON',
    humanManagerId,
    activeCompetitionId: leagueId,
    competitions: {}, clubs: {}, managers: {}, players: {}, fixtures: {}, results: {},
    transferListings: {}, freeAgentIds: [], transferOffers: {}, news: [], seasonArchives: [],
    nextIdCounter: 1,
  };

  const identities = rng.shuffle(CLUB_IDENTITIES);
  const kits = rng.shuffle(KIT_COLORS);
  const clubIds: string[] = [];

  for (const tier of CLUB_TIERS) {
    for (let i = 0; i < tier.clubs; i++) {
      const index = clubIds.length;
      const identity = identities[index];
      const kit = kits[index];
      if (!identity || !kit) throw new Error('Not enough club identities');
      // Spread clubs evenly through the tier band (strongest first) with a little jitter.
      const t = clamp(1 - (i + rng.float(0.1, 0.9)) / tier.clubs, 0, 1);
      const inBand = ([lo, hi]: [number, number]): number => lo + (hi - lo) * t;
      const formation = rng.weightedPick(FORMATION_WEIGHTS);
      const clubId = `club_${String(index + 1).padStart(2, '0')}`;
      const managerName = generateName(rng);
      const reputation = Math.round(inBand(tier.reputation));

      const manager: Manager = {
        id: `mgr_${String(index + 1).padStart(2, '0')}`,
        name: `${managerName.firstName} ${managerName.lastName}`,
        nationality: managerName.nationality,
        age: rng.int(38, 66),
        isHuman: false,
        clubId,
        reputation,
        preferredFormation: formation,
        careerHistory: [],
        trophies: [],
      };
      const club: Club = {
        id: clubId,
        name: identity.name,
        shortName: identity.shortName,
        city: identity.city,
        stadiumName: identity.stadium,
        stadiumCapacity: roundTo(rng.int(tier.capacity[0], tier.capacity[1]), 100),
        leagueId,
        managerId: manager.id,
        primaryColor: kit[0],
        secondaryColor: kit[1],
        textColor: getReadableTextColor(kit[0]),
        reputation,
        expectedFinish: index + 1,
        boardConfidence: 65,
        finances: {
          balance: roundTo(inBand(tier.transferBudget) * 1.4, 100000),
          transferBudget: roundTo(inBand(tier.transferBudget), 100000),
          wageBudgetWeekly: roundTo(inBand(tier.wageBudget), 5000),
          currentWagesWeekly: 0,
          annualBroadcastRevenue: roundTo(inBand(tier.wageBudget) * BROADCAST_WEEKS, 100000),
        },
        squadIds: [],
        tactics: generateTactics(rng, formation),
      };
      world.managers[manager.id] = manager;
      world.clubs[club.id] = club;
      clubIds.push(club.id);
      generateSquad(rng, club, inBand(tier.xiOvr), world);
      club.finances.currentWagesWeekly = club.squadIds.reduce((s, id) => s + (world.players[id]?.contract.wageWeekly ?? 0), 0);
      Object.assign(club.tactics, selectBestLineup(club, world.players));
    }
  }

  const freeAgentPositions = Object.entries(SQUAD_TEMPLATE).map(([p, weight]) => ({ item: p as Position, weight }));
  for (let i = 0; i < 40; i++) {
    const veteran = rng.chance(0.45);
    const player = generatePlayer(rng, {
      id: nextId(world, 'plr'),
      position: rng.weightedPick(freeAgentPositions),
      age: veteran ? rng.int(29, 34) : rng.int(18, 25),
      ovr: veteran ? rng.int(62, 76) : rng.int(58, 70),
      clubId: null,
      contractYears: 0,
      seasonNumber: 1,
    });
    world.players[player.id] = player;
    world.freeAgentIds.push(player.id);
  }

  const competition: Competition = {
    id: leagueId,
    name: 'Premier Division',
    shortName: 'PREM',
    type: 'LEAGUE',
    clubIds,
    leagueConfig: {
      countryCode: 'ENG',
      tier: 1,
      reputation: 85,
      promotionSlots: 0,
      relegationSlots: 3,
      transferWindows: [
        { name: 'SUMMER', startDate: '07-15', endDate: '08-31' },
        { name: 'WINTER', startDate: '01-01', endDate: '01-31' },
      ],
      prizeMoneyByPosition: prizeMoney(clubIds.length),
    },
  };
  world.competitions[leagueId] = competition;

  world.managers[humanManagerId] = {
    id: humanManagerId,
    name: config.humanManagerName ?? 'Alex Manager',
    nationality: 'ENG',
    age: 40,
    isHuman: true,
    clubId: null,
    reputation: 40,
    preferredFormation: '4-3-3',
    careerHistory: [],
    trophies: [],
  };

  for (const f of generateFixtures(competition, 1, rng)) world.fixtures[f.id] = f;
  if (config.humanClubId) assignHumanToClub(world, config.humanClubId === 'RANDOM' ? rng.pick(clubIds) : config.humanClubId);
  refreshAiListings(world);
  world.rngState = rng.getState();
  return world;
}
