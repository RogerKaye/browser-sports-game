import { describe, expect, it } from 'vitest';
import { createRng, daysBetween, generateFixtures, generateMatchdayDates, weekday } from '../src/engine';
import type { Competition, Fixture } from '../src/engine';

const league = (n: number): Competition => ({
  id: 'L', name: 'L', shortName: 'L', type: 'LEAGUE', leagueConfig: null,
  clubIds: Array.from({ length: n }, (_, i) => `c${i}`),
});

describe.each([4, 10, 18, 20])('double round-robin with %i clubs', (n) => {
  const comp = league(n);
  const fixtures = generateFixtures(comp, 1, createRng(8));
  const byRound = new Map<number, Fixture[]>();
  for (const f of fixtures) byRound.set(f.matchday, [...(byRound.get(f.matchday) ?? []), f]);

  it('has every pair once at home and once away', () => {
    expect(fixtures).toHaveLength(n * (n - 1));
    expect(new Set(fixtures.map((f) => `${f.homeClubId}>${f.awayClubId}`)).size).toBe(n * (n - 1));
    expect(fixtures.every((f) => f.homeClubId !== f.awayClubId)).toBe(true);
    expect(new Set(fixtures.map((f) => f.id)).size).toBe(fixtures.length);
  });

  it('plays every club exactly once per matchday and never twice on a date', () => {
    expect(byRound.size).toBe((n - 1) * 2);
    for (const round of byRound.values()) {
      expect(new Set(round.flatMap((f) => [f.homeClubId, f.awayClubId])).size).toBe(n);
      expect(new Set(round.map((f) => f.date)).size).toBe(1);
    }
    for (const id of comp.clubIds) {
      const dates = fixtures.filter((f) => f.homeClubId === id || f.awayClubId === id).map((f) => f.date);
      expect(new Set(dates).size).toBe(dates.length);
    }
  });

  it('mirrors the first half and limits home/away streaks', () => {
    const half = n - 1;
    for (let r = 1; r <= half; r++) {
      const first = byRound.get(r)!.map((f) => `${f.homeClubId}-${f.awayClubId}`).sort();
      const second = byRound.get(r + half)!.map((f) => `${f.awayClubId}-${f.homeClubId}`).sort();
      expect(second).toEqual(first);
    }
    for (const id of comp.clubIds) {
      let run = 0;
      let last = '';
      for (let r = 1; r <= half * 2; r++) {
        const venue = byRound.get(r)!.some((f) => f.homeClubId === id) ? 'H' : 'A';
        run = venue === last ? run + 1 : 1;
        last = venue;
        expect(run).toBeLessThanOrEqual(3);
      }
    }
  });
});

describe('calendar dates', () => {
  it('opens on August 15, mixes in 4-5 midweeks and wraps up around May 20', () => {
    const dates = generateMatchdayDates(38, 1);
    expect(dates[0]).toBe('2026-08-15');
    for (let season = 1; season <= 12; season++) {
      const d = generateMatchdayDates(38, season);
      expect(new Set(d).size).toBe(38);
      const midweek = d.filter((x) => weekday(x) === 3).length;
      expect(midweek).toBeGreaterThanOrEqual(4);
      expect(midweek).toBeLessThanOrEqual(5);
      expect(d.filter((x) => weekday(x) === 6)).toHaveLength(38 - midweek);
      expect(Math.abs(daysBetween(d.at(-1)!, `${2026 + season}-05-20`))).toBeLessThanOrEqual(7);
      for (let i = 1; i < d.length; i++) expect(daysBetween(d[i - 1]!, d[i]!)).toBeGreaterThanOrEqual(3);
    }
  });
});
