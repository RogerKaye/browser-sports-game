import { describe, expect, it } from 'vitest';
import { createWorld, MIN_BY_GROUP, POSITION_GROUP, runOffseason, simToSeasonEnd } from '../src/engine';
import type { PositionGroup } from '../src/engine';

function assertFinite(value: unknown, path = 'world'): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path} is ${value}`);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertFinite(v, `${path}.${k}`);
  } else if (value === undefined) {
    throw new Error(`${path} is undefined`);
  }
}

describe('multi-season soak', () => {
  it.each([[101, null], [102, 'club_12']])('runs 6 clean seasons (seed %i, human %s)', (seed, humanClubId) => {
    const world = createWorld({ seed: seed as number, humanClubId: humanClubId as string | null });
    for (let s = 0; s < 6; s++) {
      simToSeasonEnd(world);
      expect(Object.keys(world.results)).toHaveLength(380);
      runOffseason(world);
      assertFinite(world);
      const owned = Object.values(world.clubs).flatMap((c) => c.squadIds);
      expect(new Set(owned).size).toBe(owned.length);
      expect(new Set([...owned, ...world.freeAgentIds]).size).toBe(Object.keys(world.players).length);
      for (const club of Object.values(world.clubs)) {
        const squad = club.squadIds.map((id) => world.players[id]!);
        expect(squad.every((p) => p.contract.clubId === club.id)).toBe(true);
        expect(squad.length).toBeGreaterThanOrEqual(22);
        expect(squad.length).toBeLessThanOrEqual(club.id === humanClubId ? 30 : 26);
        for (const g of Object.keys(MIN_BY_GROUP) as PositionGroup[]) {
          expect(squad.filter((p) => POSITION_GROUP[p.primaryPosition] === g).length).toBeGreaterThanOrEqual(MIN_BY_GROUP[g]);
        }
      }
      expect(world.news.length).toBeLessThanOrEqual(80);
    }
  });

  it('produces identical tables and top scorers for the same seed', () => {
    const run = () => {
      const w = createWorld({ seed: 103 });
      for (let s = 0; s < 2; s++) { simToSeasonEnd(w); runOffseason(w); }
      return w;
    };
    const a = run();
    const b = run();
    expect(b.seasonArchives).toEqual(a.seasonArchives);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
