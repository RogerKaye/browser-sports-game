import type { Mentality, Pressing, Tempo, Width } from '../types';

export interface TacticModifier {
  attack: number;
  solidity: number;
  turnover: number;
  transition: number;
  drain: number;
}

const m = (attack: number, solidity: number, turnover: number, transition: number, drain: number): TacticModifier => ({
  attack, solidity, turnover, transition, drain,
});

// docs/MATCH_ENGINE.md §3
export const MENTALITY_MODS: Record<Mentality, TacticModifier> = {
  PARK_THE_BUS: m(-0.18, 0.22, -0.1, -0.1, 0.9),
  DEFENSIVE: m(-0.08, 0.1, -0.04, -0.04, 0.95),
  BALANCED: m(0, 0, 0, 0, 1),
  ATTACKING: m(0.1, -0.1, 0.05, 0.06, 1.05),
  ALL_OUT_ATTACK: m(0.2, -0.22, 0.12, 0.12, 1.12),
};
/** HIGH pressing's 0.08 turnover is an *opponent* error, so it lives in PRESS_FORCED_ERROR. */
export const PRESSING_MODS: Record<Pressing, TacticModifier> = {
  LOW: m(-0.04, 0.04, -0.06, -0.05, 0.85),
  MEDIUM: m(0, 0, 0, 0, 1),
  HIGH: m(0.06, -0.06, 0, 0.08, 1.22),
};
export const PRESS_FORCED_ERROR: Record<Pressing, number> = { LOW: 0, MEDIUM: 0, HIGH: 0.08 };
/** SLOW's +0.04 is pass accuracy and FAST's +0.05 applies to counters only; see the *_BONUS maps. */
export const TEMPO_MODS: Record<Tempo, TacticModifier> = {
  SLOW: m(0, 0.03, -0.08, -0.15, 0.92),
  NORMAL: m(0, 0, 0, 0, 1),
  FAST: m(0, -0.04, 0.09, 0.18, 1.12),
};
export const TEMPO_PASS_BONUS: Record<Tempo, number> = { SLOW: 0.04, NORMAL: 0, FAST: 0 };
export const TEMPO_COUNTER_BONUS: Record<Tempo, number> = { SLOW: 0, NORMAL: 0, FAST: 0.05 };
export const TEMPO_DURATION: Record<Tempo, number> = { SLOW: 1.07, NORMAL: 1, FAST: 0.93 };
export const WIDTH_WING_BIAS: Record<Width, number> = { NARROW: -0.12, NORMAL: 0, WIDE: 0.16 };
export const WIDTH_DRAIN: Record<Width, number> = { NARROW: 1, NORMAL: 1, WIDE: 1.03 };
/** Narrow teams cover the centre, wide teams cover the flanks. */
export const WIDTH_COVER: Record<Width, { center: number; flank: number }> = {
  NARROW: { center: 0.06, flank: -0.06 },
  NORMAL: { center: 0, flank: 0 },
  WIDE: { center: -0.06, flank: 0.06 },
};

/** Every number that shapes match statistics. Change these only alongside scripts/calibrate.ts. */
export const TUNING = {
  /** Slope of the logistic duel curve. */
  duelK: 0.0268,
  /** How strongly the tactical table's ±0.xx values move a duel's log-odds. */
  tacticScale: 1.5,
  /** How strongly turnover risk hurts keeping the ball; it also feeds the opponent's counter chance. */
  turnoverScale: 0.9,
  /** Log-odds help for a side that is behind, standing in for urgency and the leader sitting off. */
  trailingPush: 0.05,
  /** Crowd effect on duels, on top of the 1.04 attribute multiplier. */
  homeEdge: 0.045,

  possessionMinutes: 0.78,

  // Base log-odds of each phase for evenly matched sides.
  buildUpBias: 1.5,
  progressionBias: 0.05,
  counterBias: 0.1,
  dribbleBias: -0.15,
  crossBias: 0.2,
  aerialBias: 0.05,
  throughBallBias: -0.85,

  counterFromBuildUp: 0.42,
  counterFromProgression: 0.17,
  wingShare: 0.46,

  offsideChance: 0.09,
  longShotOnFailure: 0.17,
  edgeShotShare: 0.34,
  gkClaimShare: 0.22,
  ownGoalChance: 0.006,

  // Shot resolution.
  shotK: 0.014,
  shotBias: 0.05,
  blockChance: 0.25,
  onTargetSaved: 0.33,
  woodworkChance: 0.022,
  cornerFromBlock: 0.4,
  cornerFromSave: 0.4,
  cornerFromCross: 0.3,
  reboundChance: 0.1,

  // Discipline.
  foulBuildUp: 0.05,
  foulProgression: 0.14,
  foulCounter: 0.12,
  foulAttack: 0.08,
  penaltyShare: 0.2,
  directFreeKickShare: 0.4,
  yellowPerFoul: 0.16,
  yellowCounterFactor: 1.6,
  bookedCaution: 0.14,
  straightRedPerFoul: 0.005,

  injuryPerPossession: 0.0025,
} as const;

export const PENALTY_XG = 0.76;
export const PENALTY_BASE = 0.77;
export const BIG_CHANCE_XG = 0.25;
export const HIGHLIGHT_XG = 0.08;
export const MAX_SUBS = 5;
export const MIN_PLAYERS = 7;
