import type { FormationId, FormationSlot, Position } from '../types';

type Raw = [Position, number, number];

const build = (raw: Raw[]): readonly FormationSlot[] =>
  raw.map(([role, baseX, baseY], slotIndex) => ({ slotIndex, role, baseX, baseY }));

const GK: Raw = ['GK', 6, 50];
const BACK_FOUR: Raw[] = [['LB', 27, 14], ['CB', 22, 37], ['CB', 22, 63], ['RB', 27, 86]];

/** Home perspective, attacking towards x = 100. */
export const FORMATIONS: Record<FormationId, readonly FormationSlot[]> = {
  '4-4-2': build([GK, ...BACK_FOUR, ['LW', 52, 13], ['CM', 46, 38], ['CM', 46, 62], ['RW', 52, 87], ['ST', 73, 38], ['ST', 73, 62]]),
  '4-3-3': build([GK, ...BACK_FOUR, ['CM', 50, 30], ['CDM', 40, 50], ['CM', 50, 70], ['LW', 70, 16], ['ST', 76, 50], ['RW', 70, 84]]),
  '4-2-3-1': build([GK, ...BACK_FOUR, ['CDM', 41, 38], ['CDM', 41, 62], ['LW', 62, 16], ['CAM', 60, 50], ['RW', 62, 84], ['ST', 77, 50]]),
  '3-5-2': build([GK, ['CB', 22, 28], ['CB', 20, 50], ['CB', 22, 72], ['LB', 47, 10], ['CDM', 40, 50], ['CM', 50, 34], ['CM', 50, 66], ['RB', 47, 90], ['ST', 74, 38], ['ST', 74, 62]]),
  '5-3-2': build([GK, ['LB', 30, 10], ['CB', 21, 30], ['CB', 19, 50], ['CB', 21, 70], ['RB', 30, 90], ['CM', 48, 30], ['CDM', 40, 50], ['CM', 48, 70], ['ST', 72, 38], ['ST', 72, 62]]),
  '4-1-4-1': build([GK, ...BACK_FOUR, ['CDM', 37, 50], ['LW', 56, 14], ['CM', 51, 37], ['CM', 51, 63], ['RW', 56, 86], ['ST', 76, 50]]),
};

export const FORMATION_IDS = Object.keys(FORMATIONS) as FormationId[];

/**
 * Converts attacking-perspective coordinates to the canonical home-perspective pitch.
 * The away side is rotated 180° (x and y), so its left back really faces the home right winger.
 */
export function toPitchCoords(side: 'HOME' | 'AWAY', x: number, y: number): { x: number; y: number } {
  return side === 'HOME' ? { x, y } : { x: 100 - x, y: 100 - y };
}
