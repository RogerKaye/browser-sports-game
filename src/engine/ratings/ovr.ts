import type { AttributeKey, PlayerAttributes, Position, PositionGroup } from '../types';

export type OvrWeights = Partial<Record<AttributeKey, number>>;

const FULLBACK: OvrWeights = {
  pace: 0.16, tackling: 0.16, stamina: 0.14, crossing: 0.13, positioning: 0.12,
  passing: 0.1, dribbling: 0.08, agility: 0.06, decisions: 0.05,
};
const WINGER: OvrWeights = {
  pace: 0.18, dribbling: 0.18, crossing: 0.14, agility: 0.12, finishing: 0.11,
  passing: 0.09, vision: 0.08, stamina: 0.06, positioning: 0.04,
};

/** `setPieces` is deliberately absent everywhere (docs/DATA_MODEL.md §7). */
export const OVR_WEIGHTS: Record<Position, OvrWeights> = {
  GK: { reflexes: 0.3, handling: 0.25, positioning: 0.15, agility: 0.12, decisions: 0.08, passing: 0.06, strength: 0.04 },
  CB: { tackling: 0.24, positioning: 0.2, strength: 0.15, heading: 0.14, decisions: 0.1, pace: 0.09, passing: 0.08 },
  LB: FULLBACK,
  RB: FULLBACK,
  CDM: { tackling: 0.2, positioning: 0.16, passing: 0.15, decisions: 0.13, stamina: 0.12, strength: 0.1, vision: 0.08, heading: 0.06 },
  CM: { passing: 0.19, vision: 0.15, stamina: 0.13, decisions: 0.13, dribbling: 0.11, tackling: 0.1, positioning: 0.09, longShots: 0.05, pace: 0.05 },
  CAM: { vision: 0.19, passing: 0.17, dribbling: 0.16, decisions: 0.12, finishing: 0.11, longShots: 0.1, agility: 0.09, pace: 0.06 },
  LW: WINGER,
  RW: WINGER,
  ST: { finishing: 0.24, positioning: 0.15, heading: 0.12, pace: 0.12, strength: 0.1, dribbling: 0.09, decisions: 0.08, longShots: 0.05, agility: 0.05 },
};

const WEIGHT_ENTRIES = Object.fromEntries(
  Object.entries(OVR_WEIGHTS).map(([pos, w]) => [pos, Object.entries(w)]),
) as Record<Position, Array<[AttributeKey, number]>>;

export const ALL_POSITIONS: readonly Position[] = ['GK', 'LB', 'CB', 'RB', 'CDM', 'CM', 'CAM', 'LW', 'RW', 'ST'];

export const POSITION_GROUP: Record<Position, PositionGroup> = {
  GK: 'GK', LB: 'DEF', CB: 'DEF', RB: 'DEF', CDM: 'MID', CM: 'MID', CAM: 'MID', LW: 'ATT', RW: 'ATT', ST: 'ATT',
};

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Unrounded weighted rating; used where ranking or fitting needs sub-integer precision. */
export function rawOvr(attrs: PlayerAttributes, position: Position): number {
  let sum = 0;
  for (const [key, weight] of WEIGHT_ENTRIES[position]) sum += attrs[key] * weight;
  return sum;
}

export function calculateOvr(attrs: PlayerAttributes, position: Position): number {
  // The epsilon keeps exact .5 sums from rounding down because of float error.
  return clamp(Math.round(rawOvr(attrs, position) + 1e-9), 1, 99);
}
