import type { Club, FormationId, FormationSlot, Player, Position, SetPieceTakers, Tactics } from '../types';
import { calculateOvr, clamp, getPositionEffectiveness } from '../ratings';
import { FORMATIONS } from '../match/formations';

export const BENCH_SIZE = 9;

export function isAvailable(player: Player): boolean {
  return player.injury === null && player.suspension === null;
}

/** How good a player is in a slot, ignoring fitness. */
export function slotRating(player: Player, slotPos: Position): number {
  return calculateOvr(player.attributes, slotPos) * getPositionEffectiveness(player, slotPos);
}

/** Tired players are progressively less attractive picks, which produces natural midweek rotation. */
function readiness(fitness: number): number {
  return fitness >= 85 ? 1 : 0.7 + 0.3 * (clamp(fitness, 0, 85) / 85);
}

/**
 * Greedy best-pair assignment followed by pairwise swaps. Returns one entry per slot;
 * `null` appears only when there are fewer players than slots.
 */
export function assignToSlots<T>(
  candidates: readonly T[],
  slots: readonly FormationSlot[],
  score: (candidate: T, role: Position) => number,
): Array<T | null> {
  const n = candidates.length;
  const table = slots.map((s) => candidates.map((c) => score(c, s.role)));
  const at = (s: number, c: number): number => table[s]?.[c] ?? 0;
  const chosen: number[] = slots.map(() => -1);
  const used = new Array<boolean>(n).fill(false);

  for (let round = 0; round < Math.min(n, slots.length); round++) {
    let bestSlot = -1;
    let bestCand = -1;
    let best = -Infinity;
    for (let s = 0; s < slots.length; s++) {
      if (chosen[s] !== -1) continue;
      for (let c = 0; c < n; c++) {
        if (used[c]) continue;
        const v = at(s, c);
        if (v > best) {
          best = v;
          bestSlot = s;
          bestCand = c;
        }
      }
    }
    chosen[bestSlot] = bestCand;
    used[bestCand] = true;
  }

  for (let pass = 0, improved = true; improved && pass < 4; pass++) {
    improved = false;
    for (let a = 0; a < slots.length; a++) {
      for (let b = a + 1; b < slots.length; b++) {
        const ca = chosen[a] as number;
        const cb = chosen[b] as number;
        if (ca < 0 || cb < 0) continue;
        if (at(a, cb) + at(b, ca) > at(a, ca) + at(b, cb) + 1e-9) {
          chosen[a] = cb;
          chosen[b] = ca;
          improved = true;
        }
      }
      for (let c = 0; c < n; c++) {
        const ca = chosen[a] as number;
        if (used[c] || ca < 0 || at(a, c) <= at(a, ca) + 1e-9) continue;
        used[ca] = false;
        used[c] = true;
        chosen[a] = c;
        improved = true;
      }
    }
  }
  return chosen.map((c) => (c < 0 ? null : (candidates[c] ?? null)));
}

export interface LineupSelection {
  lineupIds: string[];
  benchIds: string[];
  setPieceTakers: SetPieceTakers;
}

export function chooseSetPieceTakers(starters: readonly Player[]): SetPieceTakers {
  const best = (score: (p: Player) => number): string | null => {
    let top: Player | null = null;
    for (const p of starters) {
      if (p.primaryPosition !== 'GK' && (top === null || score(p) > score(top))) top = p;
    }
    return top?.id ?? null;
  };
  return {
    penaltyTakerId: best((p) => 0.55 * p.attributes.setPieces + 0.35 * p.attributes.finishing + 0.1 * p.attributes.decisions),
    freeKickTakerId: best((p) => 0.6 * p.attributes.setPieces + 0.25 * p.attributes.longShots + 0.15 * p.attributes.finishing),
    cornerTakerId: best((p) => 0.55 * p.attributes.setPieces + 0.3 * p.attributes.crossing + 0.15 * p.attributes.vision),
  };
}

function pickBench(pool: readonly Player[]): string[] {
  const byRating = pool.slice().sort((a, b) => b.ovr * readiness(b.fitness) - a.ovr * readiness(a.fitness));
  const keeper = byRating.find((p) => p.primaryPosition === 'GK');
  const outfield = byRating.filter((p) => p.primaryPosition !== 'GK');
  return [...(keeper ? [keeper] : []), ...outfield].slice(0, BENCH_SIZE).map((p) => p.id);
}

/**
 * Best available XI and bench. Injured/suspended players are only drafted in if the club
 * could not otherwise field eleven.
 */
export function selectBestLineup(
  club: Pick<Club, 'squadIds' | 'tactics'>,
  players: Record<string, Player>,
  formation: FormationId = club.tactics.formation,
): LineupSelection {
  const slots = FORMATIONS[formation];
  const squad = club.squadIds.map((id) => players[id]).filter((p): p is Player => p !== undefined);
  let pool = squad.filter(isAvailable);
  if (pool.length < slots.length) {
    const reserves = squad
      .filter((p) => !isAvailable(p))
      .sort((a, b) => (a.injury?.daysRemaining ?? 0) - (b.injury?.daysRemaining ?? 0));
    pool = [...pool, ...reserves.slice(0, slots.length - pool.length)];
  }
  const xi = assignToSlots(pool, slots, (p, role) => slotRating(p, role) * readiness(p.fitness));
  const starters = xi.filter((p): p is Player => p !== null);
  if (starters.length !== slots.length) throw new Error(`Club cannot field ${slots.length} players`);
  const startIds = new Set(starters.map((p) => p.id));
  return {
    lineupIds: starters.map((p) => p.id),
    benchIds: pickBench(pool.filter((p) => !startIds.has(p.id) && isAvailable(p))),
    setPieceTakers: chooseSetPieceTakers(starters),
  };
}

/** Mean OVR of the strongest eleven when everyone is fit: the club's "strength". */
export function bestElevenOvr(club: Pick<Club, 'squadIds' | 'tactics'>, players: Record<string, Player>): number {
  const squad = club.squadIds.map((id) => players[id]).filter((p): p is Player => p !== undefined);
  const xi = assignToSlots(squad, FORMATIONS[club.tactics.formation], slotRating);
  let sum = 0;
  for (const p of xi) sum += p?.ovr ?? 0;
  return sum / xi.length;
}

/**
 * Keeps the human manager's choices, replacing only players who cannot play
 * (injured, suspended, sold) with the best available alternative for that slot.
 */
export function repairLineup(club: Pick<Club, 'squadIds' | 'tactics'>, players: Record<string, Player>): Tactics {
  const t = club.tactics;
  const slots = FORMATIONS[t.formation];
  const squad = new Set(club.squadIds);
  const seen = new Set<string>();
  const usable = (id: string | undefined): id is string => {
    const p = id === undefined ? undefined : players[id];
    if (!p || !squad.has(p.id) || !isAvailable(p) || seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  };
  const kept = slots.map((_, i) => (usable(t.lineupIds[i]) ? (t.lineupIds[i] as string) : null));
  const benchIds = t.benchIds.filter((id) => usable(id));
  const inXi = new Set(kept.filter((id): id is string => id !== null));

  const holes = slots.filter((_, i) => kept[i] === null);
  if (holes.length > 0) {
    const pool = club.squadIds
      .map((id) => players[id])
      .filter((p): p is Player => p !== undefined && isAvailable(p) && !inXi.has(p.id));
    if (pool.length < holes.length) return { ...t, ...selectBestLineup(club, players) };
    const fills = assignToSlots(pool, holes, (p, role) => slotRating(p, role) * readiness(p.fitness));
    holes.forEach((slot, i) => {
      kept[slot.slotIndex] = fills[i]?.id ?? null;
    });
  }

  const lineupIds = kept.filter((id): id is string => id !== null);
  const starters = lineupIds.map((id) => players[id]).filter((p): p is Player => p !== undefined);
  const starting = new Set(lineupIds);
  const bench = benchIds.filter((id) => !starting.has(id)).slice(0, BENCH_SIZE);
  const listed = new Set([...lineupIds, ...bench]);
  const extras = pickBench(
    club.squadIds
      .map((id) => players[id])
      .filter((p): p is Player => p !== undefined && isAvailable(p) && !listed.has(p.id)),
  );
  const auto = chooseSetPieceTakers(starters);
  const taker = (id: string | null, fallback: string | null): string | null =>
    id !== null && starting.has(id) ? id : fallback;
  return {
    ...t,
    lineupIds,
    benchIds: [...bench, ...extras].slice(0, BENCH_SIZE),
    setPieceTakers: {
      penaltyTakerId: taker(t.setPieceTakers.penaltyTakerId, auto.penaltyTakerId),
      freeKickTakerId: taker(t.setPieceTakers.freeKickTakerId, auto.freeKickTakerId),
      cornerTakerId: taker(t.setPieceTakers.cornerTakerId, auto.cornerTakerId),
    },
  };
}
