import { describe, expect, it } from 'vitest';
import { createWorld, FORMATION_IDS, setFormation, setTaker, simDays, swapPlayers } from '../src/engine';
import { parseRoute, routeHash } from '../src/store/route';

function setup() {
  const world = createWorld({ seed: 41, humanClubId: 'club_06' });
  const club = world.clubs['club_06']!;
  const { lineupIds, benchIds } = structuredClone(club.tactics);
  const reserve = club.squadIds.find((id) => !lineupIds.includes(id) && !benchIds.includes(id))!;
  return { world, club, lineupIds, benchIds, reserve };
}

describe('tap-to-swap', () => {
  it('swaps between every pair of zones', () => {
    const { world, club, lineupIds: xi, benchIds: bench, reserve } = setup();
    swapPlayers(world, club.id, xi[2]!, xi[7]!);
    expect([club.tactics.lineupIds[2], club.tactics.lineupIds[7]]).toEqual([xi[7], xi[2]]);
    swapPlayers(world, club.id, bench[1]!, xi[4]!);
    expect(club.tactics.lineupIds[4]).toBe(bench[1]);
    expect(club.tactics.benchIds[1]).toBe(xi[4]);
    swapPlayers(world, club.id, xi[9]!, reserve);
    expect(club.tactics.lineupIds[9]).toBe(reserve);
    expect([...club.tactics.lineupIds, ...club.tactics.benchIds]).not.toContain(xi[9]);
    swapPlayers(world, club.id, xi[9]!, bench[0]!);
    expect(club.tactics.benchIds[0]).toBe(xi[9]);
    expect(new Set([...club.tactics.lineupIds, ...club.tactics.benchIds]).size).toBe(20);
  });

  it('keeps unavailable players out of the XI but lets them leave it', () => {
    const { world, club, lineupIds: xi, benchIds: bench } = setup();
    world.players[bench[2]!]!.injury = { name: 'x', daysRemaining: 9, severity: 'MINOR' };
    expect(() => swapPlayers(world, club.id, xi[3]!, bench[2]!)).toThrow('injured');
    expect(club.tactics.lineupIds).toEqual(xi);
    world.players[xi[3]!]!.suspension = { matchesRemaining: 1, reason: 'RED_CARD' };
    swapPlayers(world, club.id, xi[3]!, bench[3]!);
    expect(club.tactics.lineupIds[3]).toBe(bench[3]);
  });

  it('hands set pieces to someone who still starts', () => {
    const { world, club, lineupIds: xi, benchIds: bench } = setup();
    setTaker(world, club.id, 'penaltyTakerId', xi[5]!);
    swapPlayers(world, club.id, xi[5]!, bench[4]!);
    for (const id of Object.values(club.tactics.setPieceTakers)) expect(club.tactics.lineupIds).toContain(id);
    expect(() => setTaker(world, club.id, 'cornerTakerId', xi[5]!)).toThrow('starting XI');
  });

  it('keeps the same eleven through every formation, goalkeeper in goal', () => {
    const { world, club, lineupIds: xi } = setup();
    for (const f of FORMATION_IDS) {
      setFormation(world, club.id, f);
      expect(club.tactics.lineupIds.slice().sort()).toEqual(xi.slice().sort());
      expect(club.tactics.lineupIds[0]).toBe(xi[0]);
    }
  });
});

it('sims exactly the requested number of days', () => {
  const { world } = setup();
  simDays(world, 31); // 15 July to 15 August, including the opening matches
  expect(world.currentDate).toBe('2026-08-15');
  expect(Object.keys(world.results)).toHaveLength(10);
});

it('round-trips routes through the URL hash', () => {
  for (const route of [
    { saveId: null }, { saveId: 'save_1', screen: 'league' as const }, { saveId: 'save_1', screen: 'league' as const, id: 'leaders' }, { saveId: 'save_1', screen: 'player' as const, id: 'plr_0042' },
    { saveId: 'save_1', screen: 'live' as const, id: 'fix_1' },
  ]) expect(parseRoute(routeHash(route))).toEqual(route);
  expect(parseRoute('#/c/save_1/nonsense')).toEqual({ saveId: 'save_1', screen: 'home' });
});
