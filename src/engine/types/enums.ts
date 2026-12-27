export type Position =
  | 'GK'
  | 'LB'
  | 'CB'
  | 'RB'
  | 'CDM'
  | 'CM'
  | 'CAM'
  | 'LW'
  | 'RW'
  | 'ST';

export type PositionGroup = 'GK' | 'DEF' | 'MID' | 'ATT';

export type Foot = 'L' | 'R' | 'BOTH';

export type SeasonPhase =
  | 'PRESEASON'
  | 'REGULAR_SEASON'
  | 'OFFSEASON';

export type CompetitionType = 'LEAGUE' | 'DOMESTIC_CUP' | 'CONTINENTAL_CUP';

export type FormationId =
  | '4-4-2'
  | '4-3-3'
  | '4-2-3-1'
  | '3-5-2'
  | '5-3-2'
  | '4-1-4-1';

export type Mentality =
  | 'PARK_THE_BUS'
  | 'DEFENSIVE'
  | 'BALANCED'
  | 'ATTACKING'
  | 'ALL_OUT_ATTACK';

export type Pressing = 'LOW' | 'MEDIUM' | 'HIGH';
export type Tempo = 'SLOW' | 'NORMAL' | 'FAST';
export type Width = 'NARROW' | 'NORMAL' | 'WIDE';
