import type { AttributeKey, Player } from '../types';
import type { Rng } from '../rng';
import { calculateMarketValue, calculateOvr, clamp, OVR_WEIGHTS, rawOvr } from '../ratings';

const PHYSICAL: readonly AttributeKey[] = ['pace', 'stamina', 'strength', 'agility'];
const TECHNICAL: readonly AttributeKey[] = [
  'finishing', 'longShots', 'heading', 'passing', 'crossing', 'dribbling', 'tackling', 'setPieces',
];
const MENTAL: readonly AttributeKey[] = ['vision', 'positioning', 'decisions'];
const GOALKEEPING: readonly AttributeKey[] = ['reflexes', 'handling'];

/** Yearly attribute changes, tuned so league-wide OVR stays level (see scripts/calibrate.ts). */
export const GROWTH = {
  /** Share of the gap to POT closed per year at full development. */
  rate: 0.26,
  primeRate: 0.22,
} as const;

function bump(p: Player, key: AttributeKey, delta: number): void {
  p.attributes[key] = clamp(p.attributes[key] + Math.round(delta), 1, 99);
}

/** Attributes the position relies on move with OVR; unrelated ones (an ST's tackling) barely change. */
function relevance(p: Player, key: AttributeKey): number {
  if (OVR_WEIGHTS[p.primaryPosition][key] !== undefined) return 1;
  return GOALKEEPING.includes(key) ? 0 : 0.35;
}

/** Applies one birthday's worth of growth or decline. Call before season stats are reset. */
export function agePlayer(p: Player, rng: Rng): void {
  const { minutes, appearances, ratingSum } = p.seasonStats;
  p.age += 1;
  const gk = p.primaryPosition === 'GK';
  const growthEnd = gk ? 25 : 23;
  const primeEnd = gk ? 33 : 29;

  if (p.age <= growthEnd) {
    const playing = 0.75 + 0.45 * clamp(minutes / 1800, 0, 1);
    const form = appearances >= 8 && ratingSum / appearances > 6.8 ? 1.12 : 1;
    const gain = Math.max(0, p.pot - p.ovr) * GROWTH.rate * playing * form * rng.float(0.65, 1.35);
    for (const key of [...PHYSICAL, ...TECHNICAL, ...MENTAL, ...GOALKEEPING]) {
      bump(p, key, gain * relevance(p, key) + (relevance(p, key) > 0 ? rng.normal(0, 0.8) : 0));
    }
  } else if (p.age <= primeEnd) {
    const gap = Math.max(0, p.pot - p.ovr);
    const gain = Math.min(2, gap * GROWTH.primeRate);
    for (const key of [...TECHNICAL, ...MENTAL, ...GOALKEEPING]) {
      if (relevance(p, key) > 0) bump(p, key, clamp(gain * relevance(p, key) + rng.float(-0.9, 0.9), -1, 2));
    }
    for (const key of PHYSICAL) bump(p, key, rng.float(-0.9, 0.9));
  } else {
    // Deeper into the decline phase players lean towards the harsher end of each range.
    const late = clamp((p.age - primeEnd) / 7, 0, 1);
    for (const key of PHYSICAL) bump(p, key, -rng.float(2, 3.4 + 1.6 * late));
    for (const key of [...TECHNICAL, ...MENTAL, ...GOALKEEPING]) {
      if (relevance(p, key) > 0) bump(p, key, -rng.float(0, 1 + late));
    }
  }

  // POT is a hard ceiling: growth noise may not carry a player past it.
  for (let i = 0; i < 20 && calculateOvr(p.attributes, p.primaryPosition) > p.pot; i++) {
    const keys = Object.keys(OVR_WEIGHTS[p.primaryPosition]) as AttributeKey[];
    const over = rawOvr(p.attributes, p.primaryPosition) - p.pot;
    if (over >= 1) for (const k of keys) bump(p, k, -1);
    else bump(p, keys[i % keys.length] as AttributeKey, -1);
  }
  p.ovr = calculateOvr(p.attributes, p.primaryPosition);
  if (p.age > primeEnd) p.pot = p.ovr;
  p.marketValue = calculateMarketValue(p);
}

const RETIREMENT_CHANCE: Record<number, number> = { 33: 0.05, 34: 0.15, 35: 0.35, 36: 0.6, 37: 0.85 };

/** Goalkeepers follow the same curve two years later. */
export function retirementChance(p: Pick<Player, 'age' | 'primaryPosition'>): number {
  const age = p.primaryPosition === 'GK' ? p.age - 2 : p.age;
  return age >= 38 ? 1 : (RETIREMENT_CHANCE[age] ?? 0);
}
