import type { Competition, Fixture } from '../types';
import type { Rng } from '../rng';
import { addDays, daysBetween, weekday } from './dates';

const FIRST_YEAR = 2026;
const SATURDAY = 6;

export const seasonYear = (seasonNumber: number): number => FIRST_YEAR + seasonNumber - 1;
export const seasonStartDate = (seasonNumber: number): string => `${seasonYear(seasonNumber)}-07-15`;

/**
 * Matchday 1 is the first Saturday on or after August 15 (exactly August 15 in season 1).
 * Rounds are mostly Saturdays with ~13% midweek Wednesdays, spread so the last one lands near May 20.
 */
export function generateMatchdayDates(totalMatchdays: number, seasonNumber: number): string[] {
  const year = seasonYear(seasonNumber);
  let first = `${year}-08-15`;
  while (weekday(first) !== SATURDAY) first = addDays(first, 1);
  const saturdays = Math.floor(daysBetween(first, `${year + 1}-05-22`) / 7) + 1;

  const midweeks = Math.max(Math.round(totalMatchdays * 0.13), totalMatchdays - saturdays);
  const weekends = totalMatchdays - midweeks;
  if (midweeks > saturdays - 1) throw new Error(`Cannot schedule ${totalMatchdays} matchdays in one season`);

  const dates: string[] = [];
  for (let i = 0; i < weekends; i++) {
    const week = weekends > 1 ? Math.round((i * (saturdays - 1)) / (weekends - 1)) : 0;
    dates.push(addDays(first, week * 7));
  }
  for (let i = 0; i < midweeks; i++) {
    const week = Math.floor(((i + 0.5) * (saturdays - 1)) / midweeks);
    dates.push(addDays(first, week * 7 + 4));
  }
  return dates.sort();
}

/** One full round-robin by the circle method, as [home, away] pairs per round. */
function singleRoundRobin(ids: readonly string[]): Array<Array<[string, string]>> {
  const n = ids.length;
  if (n < 2 || n % 2 !== 0) throw new Error('Round-robin needs an even number of clubs');
  const fixed = ids[n - 1] as string;
  const ring = ids.slice(0, n - 1);
  const m = ring.length;
  return Array.from({ length: m }, (_, round) => {
    const at = (i: number): string => ring[(((round + i) % m) + m) % m] as string;
    const pairs: Array<[string, string]> = [round % 2 === 0 ? [fixed, at(0)] : [at(0), fixed]];
    // Alternating by distance from the pivot gives each club the Berger home/away pattern.
    for (let i = 1; i < n / 2; i++) pairs.push(i % 2 === 1 ? [at(i), at(-i)] : [at(-i), at(i)]);
    return pairs;
  });
}

export function generateFixtures(competition: Competition, seasonNumber: number, rng: Rng): Fixture[] {
  const order = rng.shuffle(competition.clubIds);
  const firstHalf = singleRoundRobin(order);
  const rounds = [...firstHalf, ...firstHalf.map((r) => r.map(([h, a]): [string, string] => [a, h]))];
  const dates = generateMatchdayDates(rounds.length, seasonNumber);
  let counter = 0;
  return rounds.flatMap((pairs, r) =>
    pairs.map(([homeClubId, awayClubId]): Fixture => ({
      id: `fix_${competition.id}_s${seasonNumber}_${String(++counter).padStart(4, '0')}`,
      competitionId: competition.id,
      seasonNumber,
      matchday: r + 1,
      date: dates[r] as string,
      homeClubId,
      awayClubId,
      status: 'SCHEDULED',
      resultId: null,
    })),
  );
}
