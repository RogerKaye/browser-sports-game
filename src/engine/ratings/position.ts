import { ATTRIBUTE_KEYS } from '../types';
import type { Player, PlayerAttributes, Position } from '../types';
import { clamp } from './ovr';

export const ADJACENT_ROLES: Record<Position, readonly Position[]> = {
  GK: [],
  CB: ['LB', 'RB', 'CDM'],
  LB: ['CB', 'RB', 'LW'],
  RB: ['CB', 'LB', 'RW'],
  CDM: ['CB', 'CM'],
  CM: ['CDM', 'CAM'],
  CAM: ['CM', 'LW', 'RW', 'ST'],
  LW: ['RW', 'CAM', 'LB', 'ST'],
  RW: ['LW', 'CAM', 'RB', 'ST'],
  ST: ['CAM', 'LW', 'RW'],
};

export const POSITION_FIT = {
  natural: 1.0,
  secondary: 0.94,
  adjacent: 0.86,
  mismatched: 0.72,
  gkMismatch: 0.35,
} as const;

export function getPositionEffectiveness(
  player: Pick<Player, 'primaryPosition' | 'secondaryPositions'>,
  slotPos: Position,
): number {
  if (slotPos === player.primaryPosition) return POSITION_FIT.natural;
  if (slotPos === 'GK' || player.primaryPosition === 'GK') return POSITION_FIT.gkMismatch;
  if (player.secondaryPositions.includes(slotPos)) return POSITION_FIT.secondary;
  if (ADJACENT_ROLES[player.primaryPosition].includes(slotPos)) return POSITION_FIT.adjacent;
  return POSITION_FIT.mismatched;
}

export const HOME_ADVANTAGE = 1.04;

/** Fatigue starts to bite below 70% stamina. */
export function fatigueMultiplier(stamina: number): number {
  const ratio = clamp(stamina / 100, 0, 1);
  return ratio >= 0.7 ? 1 : 0.65 + 0.35 * (ratio / 0.7);
}

export function calculateEffectiveAttributes(
  player: Player,
  slotPos: Position,
  stamina: number,
  isHome = false,
): PlayerAttributes {
  const mult = getPositionEffectiveness(player, slotPos) * fatigueMultiplier(stamina) * (isHome ? HOME_ADVANTAGE : 1);
  const out = { ...player.attributes };
  for (const key of ATTRIBUTE_KEYS) out[key] = clamp(out[key] * mult, 1, 99);
  return out;
}
