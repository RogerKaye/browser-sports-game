import type {
  AttributeKey, Club, FormationSlot, InjuryState, MatchEvent, MatchEventType, MatchPlayerRating, MatchResult,
  MatchTeamStats, Mentality, Player, Position, Tactics,
} from '../types';
import type { Rng } from '../rng';
import { clamp, fatigueMultiplier, getPositionEffectiveness, HOME_ADVANTAGE, POSITION_GROUP } from '../ratings';
import { assignToSlots, chooseSetPieceTakers, slotRating } from '../ai/lineup';
import { describeEvent } from './commentary';
import {
  BIG_CHANCE_XG, HIGHLIGHT_XG, MAX_SUBS, MENTALITY_MODS, MIN_PLAYERS, PENALTY_BASE, PENALTY_XG, PRESS_FORCED_ERROR,
  PRESSING_MODS, TEMPO_COUNTER_BONUS, TEMPO_DURATION, TEMPO_MODS, TEMPO_PASS_BONUS, TUNING, WIDTH_COVER, WIDTH_DRAIN,
  WIDTH_WING_BIAS,
} from './constants';
import { FORMATIONS, toPitchCoords } from './formations';

export type Side = 'HOME' | 'AWAY';
export type MatchPeriod = 'FIRST_HALF' | 'HALFTIME' | 'SECOND_HALF' | 'FULLTIME';
export type TacticsPatch = Partial<Pick<Tactics, 'mentality' | 'pressing' | 'tempo' | 'width' | 'formation'>>;

export interface MatchInput {
  fixtureId: string;
  competitionId: string;
  seasonNumber: number;
  matchday: number;
  date: string;
  homeClub: Club;
  awayClub: Club;
  homePlayers: Record<string, Player>;
  awayPlayers: Record<string, Player>;
  recordEvents: boolean;
  humanSide: Side | null;
}

export interface MatchStepResult {
  done: boolean;
  minute: number;
  stoppageMinute: number;
  period: MatchPeriod;
  homeScore: number;
  awayScore: number;
  events: MatchEvent[];
  stats: { home: MatchTeamStats; away: MatchTeamStats };
  ratings: Record<string, MatchPlayerRating>;
  activeLineups: { home: string[]; away: string[] };
  activeStamina: Record<string, number>;
  activeTactics: { home: Tactics; away: Tactics };
  subsRemaining: { home: number; away: number };
  redCardedIds: string[];
  result?: MatchResult;
}

export interface MatchInjury {
  playerId: string;
  injury: InjuryState;
}

export interface MatchSession {
  step(): MatchStepResult;
  applyTactics(side: Side, patch: TacticsPatch): void;
  substitute(side: Side, playerOutId: string, playerInId: string): { ok: boolean; error?: string };
  /** Lets the AI manager run a side from the next possession, e.g. when the human leaves. */
  handOver(side: Side): void;
  getSnapshot(): MatchStepResult;
  runToCompletion(): MatchResult;
  /** Injuries suffered so far. `MatchResult` has no field for them, so the calendar reads them here. */
  getInjuries(): MatchInjury[];
}

export function winProb(attackScore: number, defenseScore: number, k: number = TUNING.duelK, baseBias = 0): number {
  return 1 / (1 + Math.exp(-(k * (attackScore - defenseScore) + baseBias)));
}

interface MatchPlayer {
  player: Player;
  slot: FormationSlot;
  posMult: number;
  /** posMult × fatigue × home advantage; refreshed after every possession. */
  mult: number;
  stamina: number;
  row: MatchPlayerRating;
  raw: number;
  onPitch: boolean;
}

interface Team {
  side: Side;
  club: Club;
  tactics: Tactics;
  active: MatchPlayer[];
  bench: Player[];
  everyone: MatchPlayer[];
  stats: MatchTeamStats;
  goals: number;
  subsUsed: number;
  isAi: boolean;
  aiChecks: number;
  chasedAt65: boolean;
  chasedAt80: boolean;
  protectedLead: boolean;
  // Derived from tactics + players on the pitch.
  attack: number;
  solidity: number;
  turnover: number;
  transition: number;
  manpower: number;
}

type RoleWeights = Partial<Record<Position, number>>;
type Lane = 0 | 1 | 2;
type RestartKind = 'KICKOFF' | 'BUILD_UP' | 'COUNTER' | 'FREE_KICK';
type ShotKind = 'CLOSE' | 'CUTBACK' | 'HEADER' | 'EDGE' | 'LONG' | 'FREE_KICK' | 'PENALTY';

const CIRCULATE: RoleWeights = { GK: 0.6, LB: 1.1, CB: 1.2, RB: 1.1, CDM: 1.4, CM: 1.4, CAM: 1, LW: 0.7, RW: 0.7, ST: 0.4 };
const BUILDERS: RoleWeights = { GK: 0.5, LB: 1, CB: 1.3, RB: 1, CDM: 1.4, CM: 0.8 };
const PRESSERS: RoleWeights = { ST: 1.3, CAM: 1.1, LW: 0.9, RW: 0.9, CM: 0.9, CDM: 0.4 };
const CREATORS: RoleWeights = { CM: 1.4, CDM: 0.9, CAM: 1.5, LW: 0.4, RW: 0.4, LB: 0.3, RB: 0.3, ST: 0.2 };
const MID_DEFENDERS: RoleWeights = { CDM: 1.7, CM: 1.2, CAM: 0.4, CB: 0.7, LB: 0.4, RB: 0.4 };
const CENTRE_BACKS: RoleWeights = { CB: 1.8, CDM: 0.5, LB: 0.3, RB: 0.3 };
const WINGERS: [RoleWeights, RoleWeights] = [
  { LW: 2, LB: 0.9, CAM: 0.2, CM: 0.15, ST: 0.1 },
  { RW: 2, RB: 0.9, CAM: 0.2, CM: 0.15, ST: 0.1 },
];
/** Indexed by the attacking lane: an attack down the left meets the right back. */
const FLANK_DEFENDERS: [RoleWeights, RoleWeights] = [
  { RB: 2, RW: 0.4, CB: 0.4, CM: 0.2 },
  { LB: 2, LW: 0.4, CB: 0.4, CM: 0.2 },
];
const FINISHERS: RoleWeights = { ST: 1.02, CAM: 1.05, LW: 1.1, RW: 1.1, CM: 0.8, CDM: 0.25, LB: 0.18, RB: 0.18 };
const DRIBBLERS: RoleWeights = { LW: 1.2, RW: 1.2, CAM: 1.2, ST: 1.1, CM: 0.6 };
const LONG_SHOOTERS: RoleWeights = { CAM: 1.3, CM: 1.4, CDM: 0.8, LW: 0.8, RW: 0.8, ST: 0.6, LB: 0.25, RB: 0.25 };
const AERIAL_OPEN: RoleWeights = { ST: 1.3, CAM: 0.65, LW: 0.8, RW: 0.8, CM: 0.8, CDM: 0.3 };
const AERIAL_CORNER: RoleWeights = { CB: 2, ST: 1.2, CDM: 0.8, CM: 0.4, CAM: 0.3, LW: 0.25, RW: 0.25 };
const ANY_OUTFIELD: RoleWeights = { LB: 1, CB: 1, RB: 1, CDM: 1, CM: 1, CAM: 1, LW: 1, RW: 1, ST: 1 };

const XG_BANDS: Record<Exclude<ShotKind, 'PENALTY'>, [number, number]> = {
  CUTBACK: [0.28, 0.5],
  CLOSE: [0.12, 0.28],
  HEADER: [0.07, 0.18],
  EDGE: [0.04, 0.1],
  LONG: [0.02, 0.06],
  FREE_KICK: [0.05, 0.11],
};
const SHOT_X: Record<ShotKind, [number, number]> = {
  CUTBACK: [90, 95], CLOSE: [85, 93], HEADER: [88, 94], EDGE: [78, 84], LONG: [68, 77], FREE_KICK: [74, 81], PENALTY: [89, 89],
};

const ROLE_DRAIN: Record<Position, number> = {
  GK: 0.15, CB: 0.75, ST: 0.88, CM: 1.05, CDM: 1.05, CAM: 1.05, LB: 1.1, RB: 1.1, LW: 1.1, RW: 1.1,
};

const MENTALITY_LADDER: readonly Mentality[] = ['PARK_THE_BUS', 'DEFENSIVE', 'BALANCED', 'ATTACKING', 'ALL_OUT_ATTACK'];
const AI_SUB_MINUTES = [58, 68, 78, 84] as const;

const INJURY_NAMES: Record<InjuryState['severity'], readonly string[]> = {
  MINOR: ['Dead Leg', 'Ankle Knock', 'Bruised Ribs', 'Tight Calf'],
  MODERATE: ['Hamstring Strain', 'Groin Strain', 'Ankle Sprain', 'Calf Tear'],
  MAJOR: ['Knee Ligament Damage', 'Broken Metatarsal', 'Torn Hamstring', 'Fractured Ankle'],
};

function emptyTeamStats(): MatchTeamStats {
  return {
    possessionTicks: 0, shots: 0, shotsOnTarget: 0, xg: 0, bigChances: 0, corners: 0, fouls: 0, yellowCards: 0,
    redCards: 0, offsides: 0, passesAttempted: 0, passesCompleted: 0, tacklesWon: 0, interceptions: 0, saves: 0,
  };
}

const cloneTactics = (t: Tactics): Tactics => ({
  ...t,
  lineupIds: t.lineupIds.slice(),
  benchIds: t.benchIds.slice(),
  setPieceTakers: { ...t.setPieceTakers },
});

/** Effective attribute of a player right now. */
function eff(p: MatchPlayer, key: AttributeKey): number {
  const v = p.player.attributes[key] * p.mult;
  return v > 99 ? 99 : v < 1 ? 1 : v;
}

// docs/MATCH_ENGINE.md §4 — attribute-to-action formulas.
const SCORE = {
  buildUp: (p: MatchPlayer) => 0.45 * eff(p, 'passing') + 0.25 * eff(p, 'decisions') + 0.15 * eff(p, 'vision') + 0.15 * eff(p, 'agility'),
  press: (p: MatchPlayer) => 0.4 * eff(p, 'positioning') + 0.35 * eff(p, 'tackling') + 0.25 * eff(p, 'pace'),
  create: (p: MatchPlayer) => 0.4 * eff(p, 'vision') + 0.35 * eff(p, 'passing') + 0.25 * eff(p, 'decisions'),
  screen: (p: MatchPlayer) => 0.4 * eff(p, 'positioning') + 0.3 * eff(p, 'tackling') + 0.3 * eff(p, 'decisions'),
  dribble: (p: MatchPlayer) => 0.45 * eff(p, 'dribbling') + 0.25 * eff(p, 'agility') + 0.2 * eff(p, 'pace') + 0.1 * eff(p, 'decisions'),
  tackle: (p: MatchPlayer) => 0.45 * eff(p, 'tackling') + 0.25 * eff(p, 'pace') + 0.2 * eff(p, 'positioning') + 0.1 * eff(p, 'strength'),
  cross: (p: MatchPlayer) => 0.5 * eff(p, 'crossing') + 0.2 * eff(p, 'vision') + 0.15 * eff(p, 'pace') + 0.15 * eff(p, 'dribbling'),
  blockCross: (p: MatchPlayer) => 0.45 * eff(p, 'positioning') + 0.35 * eff(p, 'pace') + 0.2 * eff(p, 'tackling'),
  aerialAttack: (p: MatchPlayer) => 0.45 * eff(p, 'heading') + 0.35 * eff(p, 'strength') + 0.2 * eff(p, 'positioning'),
  aerialDefend: (p: MatchPlayer) => 0.4 * eff(p, 'heading') + 0.35 * eff(p, 'strength') + 0.25 * eff(p, 'positioning'),
  claim: (p: MatchPlayer) => 0.5 * eff(p, 'handling') + 0.3 * eff(p, 'positioning') + 0.2 * eff(p, 'strength'),
  boxShot: (p: MatchPlayer) => 0.5 * eff(p, 'finishing') + 0.2 * eff(p, 'positioning') + 0.15 * eff(p, 'decisions') + 0.15 * eff(p, 'agility'),
  header: (p: MatchPlayer) => 0.5 * eff(p, 'heading') + 0.2 * eff(p, 'positioning') + 0.15 * eff(p, 'decisions') + 0.15 * eff(p, 'agility'),
  longShot: (p: MatchPlayer) => 0.55 * eff(p, 'longShots') + 0.2 * eff(p, 'finishing') + 0.15 * eff(p, 'decisions') + 0.1 * eff(p, 'strength'),
  freeKick: (p: MatchPlayer) => 0.6 * eff(p, 'setPieces') + 0.25 * eff(p, 'longShots') + 0.15 * eff(p, 'finishing'),
  corner: (p: MatchPlayer) => 0.55 * eff(p, 'setPieces') + 0.3 * eff(p, 'crossing') + 0.15 * eff(p, 'vision'),
  penalty: (p: MatchPlayer) => 0.55 * eff(p, 'setPieces') + 0.35 * eff(p, 'finishing') + 0.1 * eff(p, 'decisions'),
  loose: (p: MatchPlayer) => 0.4 * eff(p, 'positioning') + 0.3 * eff(p, 'pace') + 0.3 * eff(p, 'agility'),
  gkBox: (p: MatchPlayer) => 0.45 * eff(p, 'reflexes') + 0.25 * eff(p, 'positioning') + 0.15 * eff(p, 'agility') + 0.15 * eff(p, 'handling'),
  gkLong: (p: MatchPlayer) => 0.45 * eff(p, 'reflexes') + 0.25 * eff(p, 'handling') + 0.2 * eff(p, 'positioning') + 0.1 * eff(p, 'agility'),
  gkFreeKick: (p: MatchPlayer) => 0.45 * eff(p, 'reflexes') + 0.3 * eff(p, 'positioning') + 0.25 * eff(p, 'agility'),
  gkPenalty: (p: MatchPlayer) => 0.55 * eff(p, 'reflexes') + 0.25 * eff(p, 'positioning') + 0.2 * eff(p, 'agility'),
};

/** Typical dead-ball score of a designated taker; centres set-piece multipliers around 1. */
const TAKER_REFERENCE = 72;

class MatchSim implements MatchSession {
  private readonly home: Team;
  private readonly away: Team;
  private readonly firstKickoff: Side;
  private readonly endClock: { FIRST_HALF: number; SECOND_HALF: number };
  private period: MatchPeriod = 'FIRST_HALF';
  private clock = 0;
  private possessionId = 0;
  private next: { side: Side; kind: RestartKind; x: number; y: number };
  private events: MatchEvent[] = [];
  /** Tactic changes and substitutions made between steps; delivered with the next step's events. */
  private pendingEvents: MatchEvent[] = [];
  private advancing = false;
  private eventId = 0;
  private readonly injuries: MatchInjury[] = [];
  private readonly redCarded: string[] = [];
  private readonly goalLog: MatchResult['goalScorers'] = [];
  private result: MatchResult | undefined;

  constructor(private readonly input: MatchInput, private readonly rng: Rng) {
    this.home = this.createTeam('HOME', input.homeClub, input.homePlayers);
    this.away = this.createTeam('AWAY', input.awayClub, input.awayPlayers);
    this.firstKickoff = rng.chance(0.5) ? 'HOME' : 'AWAY';
    this.next = { side: this.firstKickoff, kind: 'KICKOFF', x: 50, y: 50 };
    this.endClock = { FIRST_HALF: 45 + rng.int(1, 3), SECOND_HALF: 90 + rng.int(2, 6) };
  }

  // ---------------------------------------------------------------- setup

  private createTeam(side: Side, club: Club, players: Record<string, Player>): Team {
    const tactics = cloneTactics(club.tactics);
    const slots = FORMATIONS[tactics.formation];
    if (tactics.lineupIds.length !== slots.length) {
      throw new Error(`${club.name}: lineup has ${tactics.lineupIds.length} players, expected ${slots.length}`);
    }
    const find = (id: string): Player => {
      const p = players[id];
      if (!p) throw new Error(`${club.name}: unknown player ${id}`);
      return p;
    };
    const active = slots.map((slot, i) => this.enterPitch(side, club.id, find(tactics.lineupIds[i] as string), slot, 0));
    const team: Team = {
      side, club, tactics, active,
      bench: tactics.benchIds.map(find),
      everyone: active.slice(),
      stats: emptyTeamStats(),
      goals: 0, subsUsed: 0,
      isAi: this.input.humanSide !== side,
      aiChecks: 0, chasedAt65: false, chasedAt80: false, protectedLead: false,
      attack: 0, solidity: 0, turnover: 0, transition: 0, manpower: 1,
    };
    this.refreshTeam(team);
    return team;
  }

  private enterPitch(side: Side, clubId: string, player: Player, slot: FormationSlot, minute: number): MatchPlayer {
    const mp: MatchPlayer = {
      player, slot,
      posMult: getPositionEffectiveness(player, slot.role),
      mult: 1,
      stamina: clamp(player.fitness, 0, 100),
      raw: 6.5,
      onPitch: true,
      row: {
        playerId: player.id, clubId, positionPlayed: slot.role, started: minute === 0, minuteIn: minute, minuteOut: 90,
        goals: 0, assists: 0, shots: 0, shotsOnTarget: 0, xg: 0, keyPasses: 0, passesAttempted: 0, passesCompleted: 0,
        tacklesWon: 0, interceptions: 0, saves: 0, yellowCards: 0, redCards: 0, endStamina: player.fitness, rating: 6.5,
      },
    };
    this.refreshPlayer(mp, side);
    return mp;
  }

  private refreshPlayer(p: MatchPlayer, side: Side): void {
    p.mult = p.posMult * fatigueMultiplier(p.stamina) * (side === 'HOME' ? HOME_ADVANTAGE : 1);
  }

  private refreshTeam(t: Team): void {
    const men = MENTALITY_MODS[t.tactics.mentality];
    const pre = PRESSING_MODS[t.tactics.pressing];
    const tem = TEMPO_MODS[t.tactics.tempo];
    let defenders = 0;
    let forwards = 0;
    for (const p of t.active) {
      const group = POSITION_GROUP[p.slot.role];
      if (group === 'DEF') defenders++;
      else if (group === 'ATT' || p.slot.role === 'CAM') forwards++;
    }
    t.attack = men.attack + pre.attack + tem.attack + (forwards - 3) * 0.02;
    t.solidity = men.solidity + pre.solidity + tem.solidity + (defenders - 4) * 0.04;
    t.turnover = men.turnover + pre.turnover + tem.turnover;
    t.transition = men.transition + pre.transition + tem.transition;
    t.manpower = (t.active.length / 11) ** 1.4;
  }

  // ---------------------------------------------------------------- public API

  step(): MatchStepResult {
    this.events = this.pendingEvents;
    this.pendingEvents = [];
    this.advance();
    return this.getSnapshot();
  }

  runToCompletion(): MatchResult {
    while (this.period !== 'FULLTIME') {
      this.events = [];
      this.advance();
    }
    return this.finalResult();
  }

  getInjuries(): MatchInjury[] {
    return this.injuries.map((i) => ({ playerId: i.playerId, injury: { ...i.injury } }));
  }

  applyTactics(side: Side, patch: TacticsPatch): void {
    if (this.period === 'FULLTIME') return;
    const t = this.team(side);
    const { formation, ...dials } = patch;
    for (const [key, value] of Object.entries(dials)) {
      if (value !== undefined) Object.assign(t.tactics, { [key]: value });
    }
    if (formation && formation !== t.tactics.formation) {
      t.tactics.formation = formation;
      this.reshape(t);
    }
    this.refreshTeam(t);
    this.emit('TACTIC_CHANGE', t, null, null, 50, 50, 50, 50);
  }

  substitute(side: Side, playerOutId: string, playerInId: string): { ok: boolean; error?: string } {
    if (this.period === 'FULLTIME') return { ok: false, error: 'The match is over' };
    const t = this.team(side);
    if (t.subsUsed >= MAX_SUBS) return { ok: false, error: 'No substitutions remaining' };
    const out = t.active.find((p) => p.player.id === playerOutId);
    if (!out) return { ok: false, error: 'Player is not on the pitch' };
    const incoming = t.bench.find((p) => p.id === playerInId);
    if (!incoming) return { ok: false, error: 'Replacement is not available on the bench' };
    this.swapIn(t, out, incoming);
    return { ok: true };
  }

  handOver(side: Side): void {
    const t = this.team(side);
    if (t.isAi) return;
    t.isAi = true;
    // Of the substitution windows already gone by, only the latest is still worth using.
    t.aiChecks = Math.max(0, AI_SUB_MINUTES.filter((m) => m <= this.clock).length - 1);
  }

  getSnapshot(): MatchStepResult {
    const ratings: Record<string, MatchPlayerRating> = {};
    const activeStamina: Record<string, number> = {};
    for (const t of [this.home, this.away]) {
      for (const p of t.everyone) ratings[p.player.id] = this.ratingRow(p, t);
      for (const p of t.active) activeStamina[p.player.id] = p.stamina;
    }
    const { minute, stoppageMinute } = this.time();
    const snapshot: MatchStepResult = {
      done: this.period === 'FULLTIME',
      minute, stoppageMinute,
      period: this.period,
      homeScore: this.home.goals,
      awayScore: this.away.goals,
      events: this.events.slice(),
      stats: { home: { ...this.home.stats }, away: { ...this.away.stats } },
      ratings,
      activeLineups: {
        home: this.home.active.map((p) => p.player.id),
        away: this.away.active.map((p) => p.player.id),
      },
      activeStamina,
      activeTactics: { home: cloneTactics(this.home.tactics), away: cloneTactics(this.away.tactics) },
      subsRemaining: { home: MAX_SUBS - this.home.subsUsed, away: MAX_SUBS - this.away.subsUsed },
      redCardedIds: this.redCarded.slice(),
    };
    if (snapshot.done) snapshot.result = this.finalResult();
    return snapshot;
  }

  // ---------------------------------------------------------------- clock & flow

  private advance(): void {
    if (this.period === 'FULLTIME') return;
    this.advancing = true;
    this.playNext();
    this.advancing = false;
  }

  private playNext(): void {
    if (this.period === 'HALFTIME') {
      this.period = 'SECOND_HALF';
      this.clock = 45;
      this.next = { side: this.firstKickoff === 'HOME' ? 'AWAY' : 'HOME', kind: 'KICKOFF', x: 50, y: 50 };
    }

    const half = this.period as 'FIRST_HALF' | 'SECOND_HALF';
    this.possessionId++;
    const attackers = this.team(this.next.side);
    const defenders = this.opponent(attackers);
    const minutes =
      TUNING.possessionMinutes *
      this.rng.float(0.6, 1.4) *
      (this.next.kind === 'COUNTER' ? 0.75 : 1) *
      ((TEMPO_DURATION[attackers.tactics.tempo] + TEMPO_DURATION[defenders.tactics.tempo]) / 2);

    this.playPossession(attackers, defenders);

    this.clock += minutes;
    this.drain(this.home, minutes);
    this.drain(this.away, minutes);
    this.rollInjury();
    for (const t of [this.home, this.away]) if (t.isAi) this.manageAi(t);

    if (this.clock >= this.endClock[half]) {
      this.clock = this.endClock[half];
      if (half === 'FIRST_HALF') {
        this.emit('HALFTIME', this.home, null, null, 50, 50, 50, 50);
        this.period = 'HALFTIME';
      } else {
        this.finish();
      }
    }
  }

  private time(): { minute: number; stoppageMinute: number } {
    const cap = this.period === 'FIRST_HALF' || this.period === 'HALFTIME' ? 45 : 90;
    const m = Math.floor(this.clock) + 1;
    return m <= cap ? { minute: m, stoppageMinute: 0 } : { minute: cap, stoppageMinute: Math.max(1, Math.ceil(this.clock - cap)) };
  }

  private drain(t: Team, minutes: number): void {
    const base =
      0.52 * minutes *
      MENTALITY_MODS[t.tactics.mentality].drain *
      PRESSING_MODS[t.tactics.pressing].drain *
      TEMPO_MODS[t.tactics.tempo].drain *
      WIDTH_DRAIN[t.tactics.width];
    for (const p of t.active) {
      p.stamina = Math.max(0, p.stamina - base * (1.28 - 0.5 * (p.player.attributes.stamina / 100)) * ROLE_DRAIN[p.slot.role]);
      this.refreshPlayer(p, t.side);
    }
  }

  private restart(side: Side, kind: RestartKind = 'BUILD_UP', x = 15, y = 50): void {
    this.next = { side, kind, x, y };
  }

  private team(side: Side): Team {
    return side === 'HOME' ? this.home : this.away;
  }

  private opponent(t: Team): Team {
    return t === this.home ? this.away : this.home;
  }

  // ---------------------------------------------------------------- actor selection & duels

  private pick(t: Team, weights: RoleWeights, exclude: MatchPlayer | null = null): MatchPlayer {
    let total = 0;
    for (const p of t.active) if (p !== exclude) total += weights[p.slot.role] ?? 0;
    if (total <= 0) {
      const others = t.active.filter((p) => p !== exclude && p.slot.role !== 'GK');
      return this.rng.pick(others.length > 0 ? others : t.active);
    }
    let roll = this.rng.next() * total;
    let last: MatchPlayer | undefined;
    for (const p of t.active) {
      const w = p === exclude ? 0 : (weights[p.slot.role] ?? 0);
      if (w <= 0) continue;
      last = p;
      roll -= w;
      if (roll < 0) return p;
    }
    return last as MatchPlayer;
  }

  private keeper(t: Team): MatchPlayer {
    return t.active.find((p) => p.slot.role === 'GK') ?? (t.active[0] as MatchPlayer);
  }

  private duel(att: Team, def: Team, attack: number, defence: number, bias: number, lane: Lane | null = null): number {
    const cover = lane === null ? 0 : WIDTH_COVER[def.tactics.width][lane === 1 ? 'center' : 'flank'];
    const edge = att.attack - def.solidity - cover;
    const urgency = Math.sign(def.goals - att.goals) * TUNING.trailingPush;
    const home = att.side === 'HOME' ? TUNING.homeEdge : -TUNING.homeEdge;
    return winProb(attack * att.manpower, defence * def.manpower, TUNING.duelK, bias + edge * TUNING.tacticScale + urgency + home);
  }

  // ---------------------------------------------------------------- possession state machine

  private playPossession(att: Team, def: Team): void {
    const { kind, x, y } = this.next;
    this.restart(def.side); // default: the other side starts from the back
    if (kind === 'KICKOFF') this.emit('KICKOFF', att, this.pick(att, FINISHERS), null, 50, 50, 50, 50);

    if (kind === 'COUNTER') {
      att.stats.possessionTicks += 2;
      this.counterAttack(att, def, x, y);
      return;
    }
    const passerX = kind === 'BUILD_UP' ? this.rng.float(12, 30) : x;
    if (!this.buildUp(att, def, passerX, y)) return;
    if (!this.progress(att, def)) return;
    this.openAttack(att, def, false);
  }

  private pass(t: Team, p: MatchPlayer, completed: boolean): void {
    t.stats.passesAttempted++;
    p.row.passesAttempted++;
    if (completed) {
      t.stats.passesCompleted++;
      p.row.passesCompleted++;
    }
  }

  private buildUp(att: Team, def: Team, x: number, y: number): boolean {
    const passer = this.pick(att, BUILDERS);
    const presser = this.pick(def, PRESSERS);
    const risk = att.turnover + PRESS_FORCED_ERROR[def.tactics.pressing] - TEMPO_PASS_BONUS[att.tactics.tempo];
    const p = this.duel(att, def, SCORE.buildUp(passer), SCORE.press(presser), TUNING.buildUpBias - risk * TUNING.turnoverScale);

    // Routine circulation: counted in the stats, too mundane to be an event.
    const touches = Math.max(1, Math.round(this.rng.float(2, 6.5) * (0.35 + 0.8 * p)));
    att.stats.possessionTicks += touches;
    for (let i = 0; i < touches; i++) {
      const who = this.pick(att, CIRCULATE);
      this.pass(att, who, this.rng.chance(clamp(0.72 + 0.0022 * SCORE.buildUp(who) - risk * 0.15, 0.5, 0.97)));
    }

    if (this.rollFoul(att, def, passer, presser, TUNING.foulBuildUp, x, y, false)) return false;
    const receiver = this.pick(att, CREATORS, passer);
    const toX = this.rng.float(42, 55);
    const toY = this.rng.float(20, 80);
    const ok = this.rng.chance(p);
    this.pass(att, passer, ok);
    if (ok) {
      this.emit('PASS', att, passer, receiver, x, y, toX, toY);
      return true;
    }
    this.loseBall(att, def, passer, presser, x + 8, y, TUNING.counterFromBuildUp);
    return false;
  }

  private progress(att: Team, def: Team): boolean {
    const passer = this.pick(att, CREATORS);
    const marker = this.pick(def, MID_DEFENDERS);
    const x = this.rng.float(45, 58);
    const y = this.rng.float(25, 75);
    if (this.rollFoul(att, def, passer, marker, TUNING.foulProgression, x, y, false)) return false;

    const p = this.duel(att, def, SCORE.create(passer), SCORE.screen(marker), TUNING.progressionBias - att.turnover * TUNING.turnoverScale * 0.5);
    if (this.rng.chance(p)) {
      this.pass(att, passer, true);
      att.stats.possessionTicks += 2;
      this.emit('PASS', att, passer, null, x, y, Math.min(72, x + 16), y);
      return true;
    }
    if (this.rng.chance(TUNING.longShotOnFailure)) {
      const shooter = this.pick(att, LONG_SHOOTERS, passer);
      this.pass(att, passer, true);
      this.shoot(att, def, shooter, 'LONG', passer, false);
      return false;
    }
    this.pass(att, passer, false);
    this.loseBall(att, def, passer, marker, x, y, TUNING.counterFromProgression);
    return false;
  }

  private counterAttack(att: Team, def: Team, x: number, y: number): void {
    const carrier = this.pick(att, CREATORS);
    const chaser = this.pick(def, MID_DEFENDERS);
    if (this.rollFoul(att, def, carrier, chaser, TUNING.foulCounter, x, y, true)) return;
    const bias = TUNING.counterBias + att.transition + TEMPO_COUNTER_BONUS[att.tactics.tempo];
    const p = this.duel(att, def, SCORE.create(carrier), SCORE.screen(chaser), bias);
    const ok = this.rng.chance(p);
    this.pass(att, carrier, ok);
    if (!ok) {
      this.loseBall(att, def, carrier, chaser, x, y, 0);
      return;
    }
    this.emit('DRIBBLE', att, carrier, chaser, x, y, Math.min(76, x + 14), y);
    this.openAttack(att, def, true);
  }

  /** The ball is with the attackers in the final third. */
  private openAttack(att: Team, def: Team, counter: boolean): void {
    const wide = clamp(TUNING.wingShare + WIDTH_WING_BIAS[att.tactics.width] - (counter ? 0.1 : 0), 0.1, 0.9);
    if (this.rng.chance(wide)) this.wingAttack(att, def, this.rng.chance(0.5) ? 0 : 2, counter);
    else this.centralAttack(att, def, counter);
  }

  private wingAttack(att: Team, def: Team, lane: 0 | 2, counter: boolean): void {
    const flank = lane === 0 ? 0 : 1;
    const winger = this.pick(att, WINGERS[flank]);
    const fullback = this.pick(def, FLANK_DEFENDERS[flank]);
    const y = lane === 0 ? this.rng.float(6, 20) : this.rng.float(80, 94);
    const x = this.rng.float(70, 80);

    if (this.rng.chance(0.5)) {
      if (this.rollFoul(att, def, winger, fullback, TUNING.foulAttack, x, y, counter)) return;
      if (!this.rng.chance(this.duel(att, def, SCORE.dribble(winger), SCORE.tackle(fullback), TUNING.dribbleBias, lane))) {
        this.winTackle(def, fullback, winger, x, y);
        this.maybeCounter(def, TUNING.counterFromProgression, x, y);
        return;
      }
      this.emit('DRIBBLE', att, winger, fullback, x, y, x + 12, y);
      // Beating the full back can open the byline for a cutback.
      if (this.rng.chance(0.3)) {
        const target = this.pick(att, FINISHERS, winger);
        this.pass(att, winger, true);
        this.shoot(att, def, target, this.rng.chance(0.3) ? 'CUTBACK' : 'CLOSE', winger, counter);
        return;
      }
    }

    const delivered = this.rng.chance(this.duel(att, def, SCORE.cross(winger), SCORE.blockCross(fullback), TUNING.crossBias, lane));
    this.pass(att, winger, delivered);
    if (!delivered) {
      if (this.rng.chance(TUNING.cornerFromCross)) {
        this.takeCorner(att, def, lane);
        return;
      }
      fullback.row.interceptions++;
      def.stats.interceptions++;
      fullback.raw += 0.08;
      this.emit('INTERCEPTION', def, fullback, winger, 100 - x - 6, 100 - y, 100 - x - 6, 100 - y);
      return;
    }
    this.aerial(att, def, winger, this.pick(att, AERIAL_OPEN, winger), x + 10, y);
  }

  private takeCorner(att: Team, def: Team, lane: Lane): void {
    att.stats.corners++;
    const taker = this.taker(att, 'cornerTakerId', SCORE.corner);
    const y = lane === 0 ? 0 : lane === 2 ? 100 : this.rng.chance(0.5) ? 0 : 100;
    this.emit('CORNER', att, taker, null, 99, y, 92, 50);
    // Delivery is contested by the average of the defending aerial unit.
    let unit = 0;
    for (const p of def.active) if (p.slot.role !== 'GK') unit += SCORE.aerialDefend(p);
    unit /= Math.max(1, def.active.length - 1);
    const good = this.rng.chance(this.duel(att, def, SCORE.corner(taker), unit, -0.1));
    this.pass(att, taker, good);
    if (!good) {
      this.clear(def, this.pick(def, CENTRE_BACKS), 92, 50);
      return;
    }
    this.aerial(att, def, taker, this.pick(att, AERIAL_CORNER, taker), 99, y);
  }

  private aerial(att: Team, def: Team, crosser: MatchPlayer, target: MatchPlayer, x: number, y: number): void {
    const gk = this.keeper(def);
    const landX = this.rng.float(88, 94);
    const landY = this.rng.float(40, 60);
    this.emit('CROSS', att, crosser, target, x, y, landX, landY);
    if (this.rng.chance(TUNING.gkClaimShare * clamp(SCORE.claim(gk) / 72, 0.3, 1.4))) {
      gk.raw += 0.05;
      return;
    }
    const marker = this.pick(def, CENTRE_BACKS);
    if (this.rng.chance(this.duel(att, def, SCORE.aerialAttack(target), SCORE.aerialDefend(marker), TUNING.aerialBias))) {
      this.shoot(att, def, target, 'HEADER', crosser, false, landX, landY);
      return;
    }
    if (this.rng.chance(TUNING.ownGoalChance)) {
      this.scoreGoal(att, def, marker, null, landX, landY, undefined, true);
      return;
    }
    this.clear(def, marker, landX, landY);
  }

  private clear(def: Team, by: MatchPlayer, x: number, y: number): void {
    by.raw += 0.03;
    this.emit('CLEARANCE', def, by, null, 100 - x, 100 - y, 100 - x + 30, 100 - y);
  }

  private centralAttack(att: Team, def: Team, counter: boolean): void {
    const x = this.rng.float(66, 76);
    const y = this.rng.float(36, 64);

    if (this.rng.chance(0.55)) {
      const passer = this.pick(att, CREATORS);
      const runner = this.pick(att, FINISHERS, passer);
      const marker = this.pick(def, CENTRE_BACKS);
      if (this.rng.chance(TUNING.offsideChance)) {
        att.stats.offsides++;
        this.pass(att, passer, false);
        return;
      }
      const p = this.duel(att, def, SCORE.create(passer), SCORE.screen(marker), TUNING.throughBallBias + (counter ? 0.2 : 0), 1);
      if (this.rng.chance(p)) {
        this.pass(att, passer, true);
        this.emit('THROUGH_BALL', att, passer, runner, x, y, 86, clamp(y, 38, 62));
        if (this.rollFoul(att, def, runner, marker, TUNING.foulAttack, 88, y, counter)) return;
        const big = counter ? 0.26 : 0.13;
        this.shoot(att, def, runner, this.rng.chance(big) ? 'CUTBACK' : 'CLOSE', passer, counter);
        return;
      }
      if (this.rng.chance(TUNING.edgeShotShare)) {
        this.pass(att, passer, true);
        this.shoot(att, def, this.pick(att, LONG_SHOOTERS, passer), 'EDGE', passer, counter);
        return;
      }
      this.pass(att, passer, false);
      this.loseBall(att, def, passer, marker, x, y, TUNING.counterFromProgression);
      return;
    }

    const dribbler = this.pick(att, DRIBBLERS);
    const marker = this.pick(def, CENTRE_BACKS);
    if (this.rollFoul(att, def, dribbler, marker, TUNING.foulAttack * 1.4, this.rng.float(76, 90), y, counter)) return;
    if (this.rng.chance(this.duel(att, def, SCORE.dribble(dribbler), SCORE.tackle(marker), TUNING.dribbleBias, 1))) {
      this.emit('DRIBBLE', att, dribbler, marker, x, y, x + 12, y);
      const helper = this.rng.chance(0.6) ? this.pick(att, CREATORS, dribbler) : null;
      this.shoot(att, def, dribbler, this.rng.chance(0.35) ? 'CLOSE' : 'EDGE', helper, counter);
      return;
    }
    this.winTackle(def, marker, dribbler, x, y);
    this.maybeCounter(def, TUNING.counterFromProgression, x, y);
  }

  // ---------------------------------------------------------------- losing the ball

  private winTackle(def: Team, by: MatchPlayer, from: MatchPlayer, x: number, y: number): void {
    by.row.tacklesWon++;
    def.stats.tacklesWon++;
    by.raw += 0.08;
    this.emit('TACKLE', def, by, from, 100 - x, 100 - y, 100 - x, 100 - y);
  }

  private loseBall(att: Team, def: Team, from: MatchPlayer, by: MatchPlayer, x: number, y: number, counterChance: number): void {
    if (this.rng.chance(0.45)) {
      this.winTackle(def, by, from, x, y);
    } else {
      by.row.interceptions++;
      def.stats.interceptions++;
      by.raw += 0.08;
      this.emit('INTERCEPTION', def, by, from, 100 - x, 100 - y, 100 - x, 100 - y);
    }
    this.maybeCounter(def, counterChance * (1 + att.turnover * 2), x, y);
  }

  /** `x`/`y` are where the ball was lost, from the losing side's perspective. */
  private maybeCounter(winner: Team, chance: number, x: number, y: number): void {
    if (this.rng.chance(chance * (1 + winner.transition))) {
      this.restart(winner.side, 'COUNTER', clamp(100 - x, 35, 70), 100 - y);
    }
  }

  // ---------------------------------------------------------------- fouls & cards

  private rollFoul(
    att: Team, def: Team, victim: MatchPlayer, fouler: MatchPlayer, base: number, x: number, y: number, counter: boolean,
  ): boolean {
    if (fouler.slot.role === 'GK') return false;
    const discipline = 0.5 * fouler.player.attributes.decisions + 0.5 * fouler.player.attributes.tackling;
    const booked = fouler.row.yellowCards > 0;
    const chance = base * clamp(1 + (68 - discipline) / 60, 0.55, 1.7) * (def.tactics.pressing === 'HIGH' ? 1.12 : 1) * (booked ? 0.75 : 1);
    if (!this.rng.chance(chance)) return false;

    const inBox = x >= 84 && y > 21 && y < 79;
    // Most contact inside the box is waved away or avoided; only a share becomes a penalty.
    if (inBox && !this.rng.chance(TUNING.penaltyShare)) return false;

    def.stats.fouls++;
    this.emit('FOUL', def, fouler, victim, 100 - x, 100 - y, 100 - x, 100 - y);
    this.rollCard(def, fouler, counter || inBox, x, y);

    if (inBox) {
      this.takePenalty(att, def);
    } else if (x >= 60) {
      this.takeFreeKick(att, def, x, y);
    } else {
      this.emit('FREE_KICK', att, victim, null, x, y, x, y);
      this.restart(att.side, 'FREE_KICK', x, y);
    }
    return true;
  }

  private rollCard(t: Team, p: MatchPlayer, cynical: boolean, x: number, y: number): void {
    const canSendOff = t.active.length > MIN_PLAYERS;
    const at = [100 - x, 100 - y, 100 - x, 100 - y] as const;
    if (canSendOff && this.rng.chance(TUNING.straightRedPerFoul * (cynical ? 1.5 : 1))) {
      this.sendOff(t, p, at);
      return;
    }
    const booked = p.row.yellowCards > 0;
    const chance = TUNING.yellowPerFoul * (cynical ? TUNING.yellowCounterFactor : 1) * (booked ? TUNING.bookedCaution : 1);
    if ((booked && !canSendOff) || !this.rng.chance(chance)) return;
    p.row.yellowCards++;
    p.raw -= 0.35;
    t.stats.yellowCards++;
    this.emit('YELLOW_CARD', t, p, null, ...at);
    if (booked) this.sendOff(t, p, at);
  }

  private sendOff(t: Team, p: MatchPlayer, at: readonly [number, number, number, number]): void {
    p.row.redCards = 1;
    p.raw -= 1.5;
    t.stats.redCards++;
    this.redCarded.push(p.player.id);
    this.emit('RED_CARD', t, p, null, ...at);
    this.leavePitch(t, p);
    if (t.isAi) {
      this.shiftMentality(t, -1);
      t.tactics.width = 'NARROW';
      this.refreshTeam(t);
    }
  }

  // ---------------------------------------------------------------- set pieces

  private taker(t: Team, key: keyof Tactics['setPieceTakers'], score: (p: MatchPlayer) => number): MatchPlayer {
    const chosen = t.active.find((p) => p.player.id === t.tactics.setPieceTakers[key]);
    if (chosen) return chosen;
    let best = this.pick(t, ANY_OUTFIELD);
    for (const p of t.active) if (p.slot.role !== 'GK' && score(p) > score(best)) best = p;
    return best;
  }

  private takePenalty(att: Team, def: Team): void {
    const taker = this.taker(att, 'penaltyTakerId', SCORE.penalty);
    this.emit('PENALTY_AWARDED', att, taker, this.keeper(def), 89, 50, 89, 50);
    this.shoot(att, def, taker, 'PENALTY', null, false, 89, 50);
  }

  private takeFreeKick(att: Team, def: Team, x: number, y: number): void {
    const taker = this.taker(att, 'freeKickTakerId', SCORE.freeKick);
    const central = y > 25 && y < 75;
    if (central && x >= 68 && this.rng.chance(TUNING.directFreeKickShare)) {
      this.emit('FREE_KICK', att, taker, null, x, y, 100, 50, undefined, true);
      this.shoot(att, def, taker, 'FREE_KICK', null, false, x, y);
      return;
    }
    this.emit('FREE_KICK', att, taker, null, x, y, 90, 50);
    const deliverer = this.taker(att, 'cornerTakerId', SCORE.corner);
    const good = this.rng.chance(winProb(SCORE.corner(deliverer), TAKER_REFERENCE, TUNING.duelK, -0.2));
    this.pass(att, deliverer, good);
    if (good) this.aerial(att, def, deliverer, this.pick(att, AERIAL_CORNER, deliverer), x, y);
    else this.clear(def, this.pick(def, CENTRE_BACKS), 90, 50);
  }

  // ---------------------------------------------------------------- shots

  private shoot(
    att: Team, def: Team, shooter: MatchPlayer, kind: ShotKind, creator: MatchPlayer | null, counter: boolean,
    fromX?: number, fromY?: number, isRebound = false,
  ): void {
    const gk = this.keeper(def);
    const x = fromX ?? this.rng.float(...SHOT_X[kind]);
    const y = fromY ?? this.rng.float(38, 62);

    let xg: number;
    let goalProb: number;
    if (kind === 'PENALTY') {
      xg = PENALTY_XG;
      goalProb = clamp(PENALTY_BASE + (SCORE.penalty(shooter) - SCORE.gkPenalty(gk)) * 0.004, 0.5, 0.92);
    } else {
      const [lo, hi] = XG_BANDS[kind];
      // Squared so that most shots sit in the lower part of their band and clear openings stay rare.
      xg = clamp((lo + (hi - lo) * this.rng.next() ** 2) * (counter ? 1.08 : 1), lo, hi);
      const [shot, save] =
        kind === 'HEADER' ? [SCORE.header(shooter), SCORE.gkBox(gk)]
        : kind === 'LONG' || kind === 'EDGE' ? [SCORE.longShot(shooter), SCORE.gkLong(gk)]
        : kind === 'FREE_KICK' ? [SCORE.freeKick(shooter), SCORE.gkFreeKick(gk)]
        : [SCORE.boxShot(shooter), SCORE.gkBox(gk)];
      goalProb = clamp(xg * Math.exp(TUNING.shotK * (shot - save) + TUNING.shotBias), 0.01, 0.92);
    }

    att.stats.shots++;
    att.stats.xg += xg;
    shooter.row.shots++;
    shooter.row.xg += xg;
    const big = xg >= BIG_CHANCE_XG;
    if (big) att.stats.bigChances++;
    if (creator) {
      creator.row.keyPasses++;
      creator.raw += 0.15;
    }
    const highlight = xg >= HIGHLIGHT_XG || kind === 'FREE_KICK';
    const targetY = this.rng.float(45, 55);

    if (this.rng.chance(goalProb)) {
      att.stats.shotsOnTarget++;
      shooter.row.shotsOnTarget++;
      this.emit('SHOT_ON_TARGET', att, shooter, gk, x, y, 100, targetY, xg, true);
      this.scoreGoal(att, def, shooter, creator, x, y, xg, false, kind === 'PENALTY');
      return;
    }
    if (big) shooter.raw -= 0.3;

    // Outcome of a shot that does not go in. Penalties cannot be blocked.
    let roll = this.rng.next();
    if (kind !== 'PENALTY') {
      if (roll < TUNING.blockChance) {
        const blocker = this.pick(def, CENTRE_BACKS);
        blocker.raw += 0.05;
        this.emit('SHOT_BLOCKED', att, shooter, blocker, x, y, Math.min(98, x + 4), y, xg, highlight);
        this.looseBall(att, def, TUNING.cornerFromBlock, isRebound);
        return;
      }
      roll = (roll - TUNING.blockChance) / (1 - TUNING.blockChance);
    }
    if (roll < TUNING.woodworkChance) {
      this.emit('WOODWORK', att, shooter, gk, x, y, 100, this.rng.chance(0.5) ? 44 : 56, xg, true);
      this.looseBall(att, def, 0, isRebound);
      return;
    }
    if (roll < TUNING.woodworkChance + (kind === 'PENALTY' ? 0.65 : TUNING.onTargetSaved)) {
      att.stats.shotsOnTarget++;
      shooter.row.shotsOnTarget++;
      def.stats.saves++;
      gk.row.saves++;
      gk.raw += 0.22;
      this.emit('SHOT_ON_TARGET', att, shooter, gk, x, y, 99, targetY, xg, highlight);
      this.emit('SAVE', def, gk, shooter, 1, 100 - targetY, 1, 100 - targetY, xg, highlight);
      // Good handling turns parries into clean catches.
      if (this.rng.chance(clamp(0.95 - eff(gk, 'handling') / 120, 0.1, 0.8))) {
        this.looseBall(att, def, TUNING.cornerFromSave, isRebound);
      }
      return;
    }
    const wideY = this.rng.chance(0.5) ? this.rng.float(30, 43) : this.rng.float(57, 70);
    this.emit('SHOT_OFF_TARGET', att, shooter, gk, x, y, 100, wideY, xg, highlight);
  }

  private looseBall(att: Team, def: Team, cornerChance: number, isRebound: boolean): void {
    if (this.rng.chance(cornerChance)) {
      this.takeCorner(att, def, 1);
      return;
    }
    if (isRebound) return;
    const poacher = this.pick(att, FINISHERS);
    const marker = this.pick(def, CENTRE_BACKS);
    const edge = winProb(SCORE.loose(poacher), SCORE.loose(marker));
    if (this.rng.chance(TUNING.reboundChance * 2 * edge)) {
      this.shoot(att, def, poacher, 'CLOSE', null, false, undefined, undefined, true);
    } else {
      this.clear(def, marker, 92, 50);
    }
  }

  private scoreGoal(
    att: Team, def: Team, scorer: MatchPlayer, creator: MatchPlayer | null, x: number, y: number,
    xg: number | undefined, ownGoal: boolean, penalty = false,
  ): void {
    att.goals++;
    if (ownGoal) {
      scorer.raw -= 0.6;
    } else {
      scorer.row.goals++;
      scorer.raw += 1;
      if (creator) {
        creator.row.assists++;
        creator.raw += 0.65;
      }
    }
    for (const p of def.active) {
      const group = POSITION_GROUP[p.slot.role];
      if (group === 'GK') p.raw -= 0.25;
      else if (group === 'DEF') p.raw -= 0.1;
    }
    this.goalLog.push({
      side: att.side, ...this.time(), scorerId: scorer.player.id, assistId: ownGoal ? null : (creator?.player.id ?? null),
      isPenalty: penalty, isOwnGoal: ownGoal,
    });
    this.emit('GOAL', att, scorer, ownGoal ? null : creator, x, y, 100, 50, xg, true);
    this.restart(def.side, 'KICKOFF', 50, 50);
  }

  // ---------------------------------------------------------------- personnel changes

  private swapIn(t: Team, out: MatchPlayer, incoming: Player): void {
    const { minute } = this.time();
    t.subsUsed++;
    t.bench = t.bench.filter((p) => p !== incoming);
    out.onPitch = false;
    out.row.minuteOut = Math.min(90, minute);
    const mp = this.enterPitch(t.side, t.club.id, incoming, out.slot, Math.max(1, minute));
    t.active[t.active.indexOf(out)] = mp;
    t.everyone.push(mp);
    t.tactics.lineupIds = t.tactics.lineupIds.map((id) => (id === out.player.id ? incoming.id : id));
    t.tactics.benchIds = t.bench.map((p) => p.id);
    this.refreshTakers(t);
    this.refreshTeam(t);
    this.emit('SUBSTITUTION', t, mp, out, 50, 100, 50, 100);
  }

  private leavePitch(t: Team, p: MatchPlayer): void {
    p.onPitch = false;
    p.row.minuteOut = Math.min(90, this.time().minute);
    t.active = t.active.filter((a) => a !== p);
    this.refreshTakers(t);
    if (p.slot.role === 'GK') this.coverGoal(t, p.slot);
    this.refreshTeam(t);
  }

  private refreshTakers(t: Team): void {
    const on = new Set(t.active.map((p) => p.player.id));
    const auto = chooseSetPieceTakers(t.active.map((p) => p.player));
    const takers = t.tactics.setPieceTakers;
    for (const key of ['penaltyTakerId', 'freeKickTakerId', 'cornerTakerId'] as const) {
      const id = takers[key];
      if (id === null || !on.has(id)) takers[key] = auto[key];
    }
  }

  /** Someone must stand in goal: sacrifice an outfielder for the reserve keeper, or as a last resort play them there. */
  private coverGoal(t: Team, slot: FormationSlot): void {
    const outfield = t.active.slice().sort((a, b) => b.slot.baseX - a.slot.baseX || a.raw - b.raw);
    const victim = outfield[0];
    if (!victim) return;
    const reserve = t.bench.find((p) => p.primaryPosition === 'GK');
    if (reserve && t.subsUsed < MAX_SUBS) this.swapIn(t, victim, reserve);
    const inGoal = reserve ? t.active.find((p) => p.player === reserve) ?? victim : victim;
    this.moveTo(t, inGoal, slot);
    // Keep slot order: the new keeper leads, the departed one inherits the vacated entry.
    const ids = t.tactics.lineupIds;
    const from = ids.indexOf(inGoal.player.id);
    if (from > 0) [ids[0], ids[from]] = [inGoal.player.id, ids[0] as string];
    t.active.sort((a, b) => a.slot.slotIndex - b.slot.slotIndex);
  }

  private moveTo(t: Team, p: MatchPlayer, slot: FormationSlot): void {
    p.slot = slot;
    p.posMult = getPositionEffectiveness(p.player, slot.role);
    p.row.positionPlayed = slot.role;
    this.refreshPlayer(p, t.side);
  }

  private reshape(t: Team): void {
    const slots = FORMATIONS[t.tactics.formation];
    const gk = this.keeper(t);
    const outfield = t.active.filter((p) => p !== gk);
    const placed = assignToSlots(outfield, slots.slice(1), (p, role) => slotRating(p.player, role));
    const ordered: MatchPlayer[] = [gk];
    this.moveTo(t, gk, slots[0] as FormationSlot);
    placed.forEach((p, i) => {
      if (!p) return;
      this.moveTo(t, p, slots[i + 1] as FormationSlot);
      ordered.push(p);
    });
    // Dismissed players keep the vacant slots so `lineupIds` always has eleven entries.
    const gone = t.tactics.lineupIds.filter((id) => !ordered.some((p) => p.player.id === id));
    t.active = ordered;
    t.tactics.lineupIds = slots.map((s) => ordered.find((p) => p.slot === s)?.player.id ?? (gone.shift() as string));
  }

  private rollInjury(): void {
    if (!this.rng.chance(TUNING.injuryPerPossession)) return;
    const t = this.rng.chance(0.5) ? this.home : this.away;
    if (t.active.length <= MIN_PLAYERS) return;
    // Tired players are likelier to break down; keepers rarely do.
    const victim = this.rng.weightedPick(
      t.active.map((p) => ({ item: p, weight: (p.slot.role === 'GK' ? 0.25 : 1) * (p.stamina < 40 ? 1.8 : 1) })),
    );
    const roll = this.rng.next();
    const [severity, days]: [InjuryState['severity'], number] =
      roll < 0.55 ? ['MINOR', this.rng.int(3, 7)]
      : roll < 0.9 ? ['MODERATE', this.rng.int(10, 28)]
      : ['MAJOR', this.rng.int(35, 90)];
    this.injuries.push({
      playerId: victim.player.id,
      injury: { name: this.rng.pick(INJURY_NAMES[severity]), daysRemaining: days, severity },
    });
    this.emit('INJURY', t, victim, null, 50, 50, 50, 50, undefined, true);
    const replacement = t.subsUsed < MAX_SUBS ? this.bestReplacement(t, victim.slot.role) : null;
    if (replacement) this.swapIn(t, victim, replacement);
    else this.leavePitch(t, victim);
  }

  // ---------------------------------------------------------------- AI manager

  private bestReplacement(t: Team, role: Position): Player | null {
    let best: Player | null = null;
    let bestScore = -1;
    for (const p of t.bench) {
      if ((p.primaryPosition === 'GK') !== (role === 'GK')) continue;
      const score = slotRating(p, role) * fatigueMultiplier(p.fitness);
      if (score > bestScore) {
        best = p;
        bestScore = score;
      }
    }
    return best ?? (role === 'GK' ? (t.bench[0] ?? null) : null);
  }

  private shiftMentality(t: Team, steps: number): void {
    const index = clamp(MENTALITY_LADDER.indexOf(t.tactics.mentality) + steps, 0, MENTALITY_LADDER.length - 1);
    t.tactics.mentality = MENTALITY_LADDER[index] as Mentality;
  }

  private manageAi(t: Team): void {
    if (this.period !== 'SECOND_HALF') return;
    const minute = this.clock;
    const checkAt = AI_SUB_MINUTES[t.aiChecks];
    if (checkAt !== undefined && minute >= checkAt) {
      t.aiChecks++;
      this.aiSubstitutions(t);
    }
    const opp = this.opponent(t);
    const margin = t.goals - opp.goals;
    if (margin < 0 && minute >= 65 && !t.chasedAt65) {
      t.chasedAt65 = true;
      this.aiShift(t, () => this.shiftMentality(t, 1));
    }
    if (margin < 0 && minute >= 80 && !t.chasedAt80) {
      t.chasedAt80 = true;
      this.aiShift(t, () => {
        t.tactics.mentality = 'ALL_OUT_ATTACK';
        t.tactics.pressing = 'HIGH';
      });
    }
    const cautious = t.side === 'AWAY' || t.club.reputation < opp.club.reputation;
    if (margin === 1 && minute >= 78 && cautious && !t.protectedLead) {
      t.protectedLead = true;
      this.aiShift(t, () => this.shiftMentality(t, -1));
    }
  }

  private aiShift(t: Team, change: () => void): void {
    change();
    this.refreshTeam(t);
    this.emit('TACTIC_CHANGE', t, null, null, 50, 50, 50, 50);
  }

  private aiSubstitutions(t: Team): void {
    const trailing = t.goals < this.opponent(t).goals;
    // At most two changes per window, always holding one back for an injury until the final check.
    const limit = t.aiChecks >= AI_SUB_MINUTES.length ? MAX_SUBS : MAX_SUBS - 1;
    for (let n = 0; n < 2 && t.subsUsed < limit; n++) {
      const outfield = t.active.filter((p) => p.slot.role !== 'GK' && p.row.minuteIn === 0);
      const tired = outfield.filter((p) => p.stamina < 58).sort((a, b) => a.stamina - b.stamina)[0];
      const poor = trailing
        ? outfield
            .filter((p) => POSITION_GROUP[p.slot.role] === 'ATT' && p.raw < 6.6)
            .sort((a, b) => a.raw - b.raw)[0]
        : undefined;
      const out = tired ?? poor;
      if (!out) return;
      const incoming = this.bestReplacement(t, out.slot.role);
      if (!incoming) return;
      const current = slotRating(out.player, out.slot.role) * fatigueMultiplier(out.stamina);
      if (slotRating(incoming, out.slot.role) < current * 0.92) return;
      this.swapIn(t, out, incoming);
    }
  }

  // ---------------------------------------------------------------- output

  /** Coordinates are from `t`'s attacking perspective; stored events use the home perspective. */
  private emit(
    type: MatchEventType, t: Team, primary: MatchPlayer | null, secondary: MatchPlayer | null,
    fromX: number, fromY: number, toX: number, toY: number, xg?: number, isHighlight = false,
  ): void {
    if (!this.input.recordEvents) return;
    const bound = (v: number): number => Math.round(clamp(v, 0, 100) * 10) / 10;
    const from = toPitchCoords(t.side, fromX, fromY);
    const to = toPitchCoords(t.side, toX, toY);
    const event: MatchEvent = {
      id: ++this.eventId,
      possessionId: this.possessionId,
      ...this.time(),
      type,
      side: t.side,
      primaryPlayerId: primary?.player.id ?? null,
      secondaryPlayerId: secondary?.player.id ?? null,
      fromX: bound(from.x), fromY: bound(from.y), toX: bound(to.x), toY: bound(to.y),
      isHighlight: isHighlight || type === 'RED_CARD' || type === 'PENALTY_AWARDED',
      homeScoreAfter: this.home.goals,
      awayScoreAfter: this.away.goals,
      commentary: '',
    };
    if (xg !== undefined) event.xg = Math.round(xg * 1000) / 1000;
    event.commentary = describeEvent(event, {
      club: t.club.name,
      primary: primary?.player.lastName ?? '',
      secondary: secondary?.player.lastName ?? '',
      mentality: t.tactics.mentality,
      homeName: this.home.club.shortName,
      awayName: this.away.club.shortName,
    });
    (this.advancing ? this.events : this.pendingEvents).push(event);
  }

  private ratingRow(p: MatchPlayer, t: Team): MatchPlayerRating {
    const row = { ...p.row };
    let raw = p.raw;
    if (row.passesAttempted >= 8) raw += clamp((row.passesCompleted / row.passesAttempted - 0.82) * 1.5, -0.3, 0.3);
    const group = POSITION_GROUP[row.positionPlayed];
    const played = (p.onPitch ? 90 : row.minuteOut) - row.minuteIn;
    if (this.period === 'FULLTIME' && this.opponent(t).goals === 0 && played >= 60 && (group === 'GK' || group === 'DEF')) {
      raw += 0.5;
    }
    row.xg = Math.round(row.xg * 1000) / 1000;
    row.endStamina = Math.round(p.stamina);
    row.rating = Math.round(clamp(raw, 3, 10) * 10) / 10;
    return row;
  }

  private finish(): void {
    this.period = 'FULLTIME';
    this.emit('FULLTIME', this.home, null, null, 50, 50, 50, 50);
    const { input, home, away } = this;
    const playerRatings = [home, away].flatMap((t) => t.everyone.map((p) => this.ratingRow(p, t)));
    const winnerId = home.goals === away.goals ? null : home.goals > away.goals ? home.club.id : away.club.id;
    let mvp = playerRatings[0] as MatchPlayerRating;
    const key = (r: MatchPlayerRating): number =>
      r.rating * 100 + (r.clubId === winnerId ? 5 : 0) + r.goals * 2 + r.assists;
    for (const r of playerRatings) if (key(r) > key(mvp)) mvp = r;
    const stats = (t: Team): MatchTeamStats => ({ ...t.stats, xg: Math.round(t.stats.xg * 100) / 100 });
    this.result = {
      id: `res_${input.fixtureId}`,
      fixtureId: input.fixtureId,
      competitionId: input.competitionId,
      seasonNumber: input.seasonNumber,
      matchday: input.matchday,
      date: input.date,
      homeClubId: home.club.id,
      awayClubId: away.club.id,
      homeGoals: home.goals,
      awayGoals: away.goals,
      stats: { home: stats(home), away: stats(away) },
      playerRatings,
      goalScorers: this.goalLog,
      mvpPlayerId: mvp.playerId,
    };
  }

  private finalResult(): MatchResult {
    if (!this.result) throw new Error('Match has not finished');
    return this.result;
  }
}

export function createMatchSession(input: MatchInput, rng: Rng): MatchSession {
  return new MatchSim(input, rng);
}
