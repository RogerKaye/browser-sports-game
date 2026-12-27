import type { Player } from '../types';

// Formulas from docs/PROGRESSION_AND_TRANSFERS.md §5. Until the M4 transfer market exists, only the
// cached `marketValue` and initial/renewal wages use them.

export function calculateMarketValue(player: Player): number {
  if (player.contract.clubId === null) return 0;
  // €1.5M at 68, ~€14.7M at 80, ~€67M at 88
  const ovrFactor = 1_500_000 * Math.exp(0.19 * (Math.max(40, player.ovr) - 68));
  const ageFactor =
    player.age <= 21 ? 1.35 :
    player.age <= 24 ? 1.2 :
    player.age <= 27 ? 1.0 :
    player.age <= 30 ? 0.78 :
    player.age <= 32 ? 0.5 : 0.25;
  const potBonus = player.age <= 24 ? 1 + Math.max(0, player.pot - player.ovr) * 0.035 : 1;
  const contractFactor = Math.min(1.15, 0.55 + player.contract.yearsRemaining * 0.2);
  return Math.max(50_000, Math.round((ovrFactor * ageFactor * potBonus * contractFactor) / 50_000) * 50_000);
}

export function calculateWageDemand(player: Pick<Player, 'ovr' | 'age'>): number {
  // €15K at 68, ~€53K at 80, ~€122K at 88
  const base = 15_000 * Math.exp(0.105 * (Math.max(40, player.ovr) - 68));
  const ageFactor = player.age <= 20 ? 0.7 : player.age >= 32 ? 0.78 : 1.0;
  return Math.max(1500, Math.round((base * ageFactor) / 500) * 500);
}
