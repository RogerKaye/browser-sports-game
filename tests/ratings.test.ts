import { describe, expect, it } from 'vitest';
import {
  ADJACENT_ROLES, ALL_POSITIONS, ATTRIBUTE_KEYS, calculateEffectiveAttributes, calculateMarketValue, calculateOvr,
  calculateWageDemand, createRng,
  fatigueMultiplier, generatePlayer, getPositionEffectiveness, OVR_WEIGHTS,
} from '../src/engine';
import type { PlayerAttributes, Position } from '../src/engine';

const flat = (v: number) => Object.fromEntries(ATTRIBUTE_KEYS.map((k) => [k, v])) as unknown as PlayerAttributes;
const player = (position: Position) =>
  generatePlayer(createRng(3), { id: 'p', position, age: 25, ovr: 75, clubId: 'c', contractYears: 2, seasonNumber: 1 });

describe('OVR', () => {
  it('has 17 attributes and weights summing to 1.00 for every position, without setPieces', () => {
    expect(ATTRIBUTE_KEYS).toHaveLength(17);
    for (const p of ALL_POSITIONS) {
      const sum = Object.values(OVR_WEIGHTS[p]).reduce((a, b) => a + b, 0);
      expect(Math.abs(sum - 1)).toBeLessThan(1e-9);
      expect(OVR_WEIGHTS[p].setPieces).toBeUndefined();
    }
  });

  it('returns the common value for flat attributes and clamps to 1..99', () => {
    for (const p of ALL_POSITIONS) {
      expect(calculateOvr(flat(70), p)).toBe(70);
      expect(calculateOvr(flat(0), p)).toBe(1);
      expect(calculateOvr(flat(120), p)).toBe(99);
    }
  });

  it('computes a hand-checked striker', () => {
    // 60 everywhere, finishing 90 (weight 0.24) and heading 80 (weight 0.12): 60 + 7.2 + 2.4 = 69.6
    expect(calculateOvr({ ...flat(60), finishing: 90, heading: 80 }, 'ST')).toBe(70);
  });

  it('generates players at exactly the requested OVR', () => {
    for (const p of ALL_POSITIONS) expect(player(p).ovr).toBe(75);
  });
});

describe('out-of-position matrix', () => {
  const at = (primaryPosition: Position, slot: Position, secondaryPositions: Position[] = []) =>
    getPositionEffectiveness({ primaryPosition, secondaryPositions }, slot);

  it('applies each tier', () => {
    expect(at('ST', 'ST')).toBe(1);
    expect(at('ST', 'CB', ['CB'])).toBe(0.94);
    expect(at('ST', 'CAM')).toBe(0.86);
    expect(at('ST', 'CB')).toBe(0.72);
    expect(at('ST', 'GK')).toBe(0.35);
    expect(at('GK', 'ST')).toBe(0.35);
    expect(at('GK', 'GK')).toBe(1);
  });

  it('is symmetric for every pair of positions', () => {
    for (const a of ALL_POSITIONS) {
      for (const b of ALL_POSITIONS) {
        expect(ADJACENT_ROLES[a].includes(b)).toBe(ADJACENT_ROLES[b].includes(a));
        expect(at(a, b)).toBe(at(b, a));
      }
    }
  });
});

describe('effective attributes', () => {
  it('starts fading below 70 stamina', () => {
    expect(fatigueMultiplier(100)).toBe(1);
    expect(fatigueMultiplier(70)).toBe(1);
    expect(fatigueMultiplier(35)).toBeCloseTo(0.825);
    expect(fatigueMultiplier(0)).toBeCloseTo(0.65);
  });

  it('multiplies position, fatigue and home advantage', () => {
    const p = { ...player('CM'), attributes: flat(80), secondaryPositions: [] as Position[] };
    expect(calculateEffectiveAttributes(p, 'CAM', 100, true).passing).toBeCloseTo(80 * 0.86 * 1.04);
    expect(calculateEffectiveAttributes(p, 'CM', 100, false).passing).toBe(80);
  });
});

describe('valuation', () => {
  // Age 26 with a 3-year deal isolates the base curve: age and potential factors are 1, the contract factor is 1.15.
  const rated = (ovr: number, patch: { age?: number; clubId?: string | null } = {}) => {
    const p = player('CM');
    return { ...p, ovr, pot: ovr, age: patch.age ?? 26, contract: { ...p.contract, yearsRemaining: 3, clubId: patch.clubId === undefined ? 'c' : patch.clubId } };
  };

  it('pins market values at OVR 68 / 80 / 88', () => {
    // Values are rounded to 50K, so compare the recovered base curve to within one rounding step.
    for (const [ovr, base] of [[68, 1_500_000], [80, 14_665_000], [88, 67_052_000]] as const) {
      expect(Math.abs(calculateMarketValue(rated(ovr)) / 1.15 - base)).toBeLessThan(25_000);
      expect(calculateMarketValue(rated(ovr)) % 50_000).toBe(0);
    }
  });

  it('pins wage demands at OVR 68 / 80 / 88', () => {
    expect([68, 80, 88].map((ovr) => calculateWageDemand(rated(ovr)))).toEqual([15_000, 53_000, 122_500]);
    expect(calculateWageDemand(rated(80, { age: 19 }))).toBe(37_000);
    expect(calculateWageDemand(rated(80, { age: 33 }))).toBe(41_000);
    expect(calculateWageDemand(rated(40))).toBe(1_500);
  });

  it('values free agents at zero and club players at no less than 50K', () => {
    expect(calculateMarketValue(rated(88, { clubId: null }))).toBe(0);
    expect(calculateMarketValue(rated(40, { age: 35 }))).toBe(50_000);
  });
});
