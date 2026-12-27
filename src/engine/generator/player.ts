import { ATTRIBUTE_KEYS } from '../types';
import type { AttributeKey, Contract, Foot, Player, PlayerAttributes, PlayerSeasonStats, Position } from '../types';
import type { Rng } from '../rng';
import { calculateMarketValue, calculateOvr, calculateWageDemand, clamp, OVR_WEIGHTS, rawOvr } from '../ratings';
import { generateName } from './names';

type Offsets = Record<AttributeKey, number>;

const offsets = (values: string): Offsets => {
  const nums = values.trim().split(/\s+/).map(Number);
  return Object.fromEntries(ATTRIBUTE_KEYS.map((k, i) => [k, nums[i] ?? 0])) as Offsets;
};

/** Typical attribute relative to the player's target OVR. */
const TEMPLATES: Record<Position, Offsets> = {
  //           pac sta str agi | fin lon hea pas cro dri tac set | vis pos dec | ref han
  GK:  offsets('-28 -30  -4   0  -58 -54 -56 -14 -56 -52 -56 -50   -24   0  -2    3   0'),
  CB:  offsets(' -5  -6   5  -9  -36 -30   4  -6 -26 -20   3 -32   -18   2  -1  -62 -62'),
  LB:  offsets('  4   4  -7   1  -30 -22 -16  -3   1  -2   0 -18   -10  -2  -3  -62 -62'),
  RB:  offsets('  4   4  -7   1  -30 -22 -16  -3   1  -2   0 -18   -10  -2  -3  -62 -62'),
  CDM: offsets(' -8   3   2  -6  -26 -10  -5   0 -16  -8   2 -14    -3   1   1  -62 -62'),
  CM:  offsets(' -5   3  -5  -3  -14  -3 -16   3  -7   0  -6  -8     1  -2   1  -62 -62'),
  CAM: offsets(' -2  -5 -14   2   -4  -2 -20   2  -5   3 -28  -4     3  -5   0  -62 -62'),
  LW:  offsets('  5  -2 -14   4   -5  -8 -22  -4   0   4 -30  -8    -4  -5  -6  -62 -62'),
  RW:  offsets('  5  -2 -14   4   -5  -8 -22  -4   0   4 -30  -8    -4  -5  -6  -62 -62'),
  ST:  offsets('  0  -6  -1  -2    4  -5   0 -12 -22  -2 -38 -14   -12   2  -3  -62 -62'),
};

/** Natural variations that make two equally rated players feel different. */
const ARCHETYPES: Partial<Record<Position, ReadonlyArray<Partial<Offsets>>>> = {
  ST: [
    { pace: 9, dribbling: 8, agility: 7, heading: -12, strength: -9 },
    { heading: 10, strength: 10, pace: -10, agility: -8, dribbling: -6 },
    {},
  ],
  CB: [{ pace: 8, passing: 8, strength: -6, heading: -5 }, { strength: 7, heading: 8, pace: -9, passing: -6 }, {}],
  CM: [{ tackling: 10, stamina: 5, dribbling: -6, vision: -5 }, { vision: 7, passing: 5, pace: -6, tackling: -8 }, {}],
  LW: [{ finishing: 9, longShots: 7, crossing: -9 }, { crossing: 8, finishing: -8 }, {}],
  RW: [{ finishing: 9, longShots: 7, crossing: -9 }, { crossing: 8, finishing: -8 }, {}],
  LB: [{ crossing: 7, dribbling: 6, tackling: -7 }, { tackling: 7, positioning: 5, crossing: -9 }, {}],
  RB: [{ crossing: 7, dribbling: 6, tackling: -7 }, { tackling: 7, positioning: 5, crossing: -9 }, {}],
};

/** Shifts the attributes that count towards `position` until the rounded OVR equals `target`. */
export function fitAttributesToOvr(attrs: PlayerAttributes, position: Position, target: number): void {
  const keys = Object.keys(OVR_WEIGHTS[position]) as AttributeKey[];
  const goal = clamp(Math.round(target), 1, 99);
  for (let i = 0; i < 40 && calculateOvr(attrs, position) !== goal; i++) {
    const diff = goal - rawOvr(attrs, position);
    if (Math.abs(diff) >= 1) {
      const step = Math.round(diff);
      for (const k of keys) attrs[k] = clamp(attrs[k] + step, 1, 99);
    } else {
      const k = keys[i % keys.length] as AttributeKey;
      attrs[k] = clamp(attrs[k] + Math.sign(diff), 1, 99);
    }
  }
}

export function generateAttributes(rng: Rng, position: Position, targetOvr: number): PlayerAttributes {
  const template = TEMPLATES[position];
  const archetypes = ARCHETYPES[position];
  const archetype = archetypes ? rng.pick(archetypes) : {};
  const attrs = {} as PlayerAttributes;
  for (const key of ATTRIBUTE_KEYS) {
    const noise = clamp(rng.normal(0, 4.5), -10, 10);
    attrs[key] = Math.round(clamp(targetOvr + template[key] + (archetype[key] ?? 0) + noise, 3, 99));
  }
  // Roughly one outfielder in seven is a genuine dead-ball specialist (2-3 per squad).
  if (position !== 'GK' && rng.chance(position === 'CB' ? 0.04 : 0.17)) {
    attrs.setPieces = Math.round(clamp(targetOvr + rng.float(2, 14), 1, 97));
  }
  fitAttributesToOvr(attrs, position, targetOvr);
  return attrs;
}

const SECONDARY_OPTIONS: Record<Position, readonly Position[]> = {
  GK: [],
  CB: ['RB', 'LB', 'CDM'],
  LB: ['LW', 'CB', 'RB'],
  RB: ['RW', 'CB', 'LB'],
  CDM: ['CM', 'CM', 'CB'],
  CM: ['CDM', 'CAM'],
  CAM: ['CM', 'LW', 'RW'],
  LW: ['RW', 'RW', 'CAM', 'ST'],
  RW: ['LW', 'LW', 'CAM', 'ST'],
  ST: ['CAM', 'LW', 'RW'],
};

export function rollPotential(rng: Rng, age: number, ovr: number): number {
  if (age <= 21) return Math.min(96, ovr + rng.int(6, 22));
  if (age <= 25) return Math.min(96, ovr + rng.int(2, 10));
  if (age <= 28) return Math.min(96, ovr + rng.int(0, 3));
  return ovr;
}

export function emptySeasonStats(seasonNumber: number, clubId: string | null): PlayerSeasonStats {
  return {
    seasonNumber, clubId, appearances: 0, starts: 0, minutes: 0, goals: 0, assists: 0, shots: 0, shotsOnTarget: 0,
    xg: 0, keyPasses: 0, passesCompleted: 0, passesAttempted: 0, tacklesWon: 0, interceptions: 0, saves: 0,
    cleanSheets: 0, yellowCards: 0, redCards: 0, ratingSum: 0,
  };
}

export function createContract(
  player: Pick<Player, 'ovr' | 'age'>,
  clubId: string | null,
  years: number,
  seasonNumber: number,
): Contract {
  return {
    clubId,
    wageWeekly: clubId === null ? 0 : calculateWageDemand(player),
    yearsRemaining: clubId === null ? 0 : years,
    expirySeason: clubId === null ? seasonNumber : seasonNumber + years - 1,
  };
}

export interface PlayerSpec {
  id: string;
  position: Position;
  age: number;
  ovr: number;
  pot?: number;
  clubId: string | null;
  contractYears: number;
  seasonNumber: number;
}

export function generatePlayer(rng: Rng, spec: PlayerSpec): Player {
  const { position, age } = spec;
  const name = generateName(rng);
  const attributes = generateAttributes(rng, position, spec.ovr);
  const ovr = calculateOvr(attributes, position);
  const footRoll = rng.next();
  const leftBias = position === 'LB' || position === 'LW' ? 0.62 : position === 'RB' || position === 'RW' ? 0.06 : 0.2;
  const preferredFoot: Foot = footRoll < leftBias ? 'L' : footRoll > 0.94 ? 'BOTH' : 'R';
  const options = SECONDARY_OPTIONS[position];
  const secondaryPositions = options.length > 0 && rng.chance(0.55) ? [rng.pick(options)] : [];

  const player: Player = {
    id: spec.id,
    ...name,
    age,
    preferredFoot,
    primaryPosition: position,
    secondaryPositions,
    attributes,
    ovr,
    pot: Math.max(ovr, spec.pot ?? rollPotential(rng, age, ovr)),
    fitness: 100,
    morale: rng.int(60, 80),
    yellowsThisSeason: 0,
    injury: null,
    suspension: null,
    contract: createContract({ ovr, age }, spec.clubId, spec.contractYears, spec.seasonNumber),
    marketValue: 0,
    seasonStats: emptySeasonStats(spec.seasonNumber, spec.clubId),
    careerTotals: {
      appearances: 0, goals: 0, assists: 0, cleanSheets: 0, yellowCards: 0, redCards: 0, ratingSum: 0,
    },
    pastSeasons: [],
  };
  player.marketValue = calculateMarketValue(player);
  return player;
}
