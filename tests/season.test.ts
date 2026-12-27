import { describe, expect, it } from 'vitest';
import {
  advanceDay, calculateMarketValue, commitMatch, computeStandings, createRng, createWorld, daysBetween, getLeagueTable, isAvailable,
  openMatch, processContracts, renewContract, repairLineup, retirementChance, runOffseason, simToSeasonEnd,
} from '../src/engine';
import type { MatchResult, WorldState } from '../src/engine';

const result = (homeClubId: string, awayClubId: string, homeGoals: number, awayGoals: number, day: number) =>
  ({ homeClubId, awayClubId, homeGoals, awayGoals, date: `2026-09-${String(day).padStart(2, '0')}` }) as MatchResult;

describe('standings', () => {
  const clubs = { a: { name: 'Alpha' }, b: { name: 'Beta' }, c: { name: 'Gamma' }, d: { name: 'Delta' } };

  it('awards points and keeps the last five results oldest first', () => {
    const rs = [3, 0, 1, 2, 0, 1].map((g, i) => result('a', 'b', g, 1, i + 1));
    const [first, second] = computeStandings(['a', 'b'], rs, clubs);
    expect(first).toMatchObject({ clubId: 'a', played: 6, won: 2, drawn: 2, lost: 2, points: 8, goalDifference: 1 });
    expect(first!.form).toEqual(['L', 'D', 'W', 'L', 'D']);
    expect(second!.position).toBe(2);
  });

  it('breaks full ties by head-to-head, then name', () => {
    // a and b finish level on points, GD and GF; b won the meeting.
    const rs = [result('b', 'a', 1, 0, 1), result('a', 'c', 1, 0, 2), result('c', 'b', 1, 0, 3)];
    const table = computeStandings(['a', 'b', 'c'], rs, clubs);
    expect(new Set(table.map((r) => r.points))).toEqual(new Set([3]));
    // Three-way cycle: head-to-head is level as well, so names decide.
    expect(table.map((r) => r.clubId)).toEqual(['a', 'b', 'c']);

    const two = [result('b', 'a', 1, 0, 1), result('a', 'c', 1, 0, 2), result('b', 'c', 0, 1, 3), result('d', 'c', 1, 1, 4)];
    const order = computeStandings(['a', 'b', 'c', 'd'], two, clubs).map((r) => r.clubId);
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('a'));
  });
});

describe('season loop', () => {
  it('pauses for the human match and finishes the day afterwards', () => {
    const world = createWorld({ seed: 14, humanClubId: 'club_07' });
    let day = advanceDay(world, { pauseForHumanMatch: true });
    while (!day.pendingHumanFixtureId) day = advanceDay(world, { pauseForHumanMatch: true });
    const date = world.currentDate;
    expect(date).toBe('2026-08-15');
    expect(Object.keys(world.results)).toHaveLength(0);

    const session = openMatch(world, day.pendingHumanFixtureId, { recordEvents: true, humanControls: true });
    commitMatch(world, session.runToCompletion(), session.getInjuries());
    expect(advanceDay(world, { pauseForHumanMatch: true }).playedFixtureIds).toHaveLength(9);
    expect(world.currentDate).toBe(date);
    expect(Object.keys(world.results)).toHaveLength(10);
    advanceDay(world);
    expect(world.currentDate).toBe('2026-08-16');
    expect(world.news.some((n) => n.category === 'MATCH')).toBe(true);
  });

  it('never fields injured or suspended players, and bans are served', () => {
    const world = createWorld({ seed: 15 });
    let bans = 0;
    let injuries = 0;
    while (world.seasonPhase !== 'OFFSEASON') {
      const out = new Set(Object.values(world.players).filter((p) => p.suspension || (p.injury && p.injury.daysRemaining > 1)).map((p) => p.id));
      const banned = Object.values(world.players).filter((p) => p.suspension).map((p) => [p.id, p.suspension!.matchesRemaining] as const);
      const { playedFixtureIds } = advanceDay(world);
      for (const id of playedFixtureIds) {
        for (const row of world.results[`res_${id}`]!.playerRatings) expect(out.has(row.playerId)).toBe(false);
      }
      if (playedFixtureIds.length === 10) {
        for (const [id, left] of banned) {
          bans++;
          expect(world.players[id]!.suspension?.matchesRemaining ?? 0).toBe(left - 1);
        }
      }
      injuries += Object.values(world.players).filter((p) => p.injury).length > 0 ? 1 : 0;
    }
    expect(bans).toBeGreaterThan(50);
    expect(injuries).toBeGreaterThan(50);
  });

  it('keeps the human lineup and only replaces unavailable players', () => {
    const world = createWorld({ seed: 16, humanClubId: 'club_03' });
    const club = world.clubs['club_03']!;
    const original = club.tactics.lineupIds.slice();
    [original[5], original[8]] = [original[8]!, original[5]!];
    club.tactics.lineupIds = original.slice();
    expect(repairLineup(club, world.players).lineupIds).toEqual(original);
    world.players[original[3]!]!.injury = { name: 'x', daysRemaining: 9, severity: 'MINOR' };
    const repaired = repairLineup(club, world.players).lineupIds;
    expect(repaired.filter((id, i) => id !== original[i])).toHaveLength(1);
    expect(isAvailable(world.players[repaired[3]!]!)).toBe(true);
  });

  it('credits a stoppage-time substitute with at least one minute', () => {
    const world = createWorld({ seed: 21 });
    const fixture = Object.values(world.fixtures)[0]!;
    const session = openMatch(world, fixture.id);
    const result = session.runToCompletion();
    const sub = result.playerRatings.find((r) => !r.started)!;
    sub.minuteIn = 90;
    sub.minuteOut = 90;
    commitMatch(world, result, session.getInjuries());
    expect(world.players[sub.playerId]!.seasonStats).toMatchObject({ appearances: 1, minutes: 1 });
  });

  it('agrees between player stats, results and the table', () => {
    const world = createWorld({ seed: 17 });
    simToSeasonEnd(world);
    const table = getLeagueTable(world, 'comp_01');
    expect(table.every((r) => r.played === 38)).toBe(true);
    const results = Object.values(world.results);
    const scored = results.reduce((n, r) => n + r.homeGoals + r.awayGoals, 0);
    const ownGoals = results.flatMap((r) => r.goalScorers).filter((g) => g.isOwnGoal).length;
    const players = Object.values(world.players);
    expect(table.reduce((n, r) => n + r.goalsFor, 0)).toBe(scored);
    expect(players.reduce((n, p) => n + p.seasonStats.goals, 0)).toBe(scored - ownGoals);
    const apps = players.reduce((n, p) => n + p.seasonStats.appearances, 0);
    const avg = players.reduce((n, p) => n + p.seasonStats.ratingSum, 0) / apps;
    expect(avg).toBeGreaterThan(6.3);
    expect(avg).toBeLessThan(7.2);
  });
});

describe('offseason', () => {
  it('archives, resets and rolls into the next season', () => {
    const world = createWorld({ seed: 18, humanClubId: 'club_10' });
    expect(() => runOffseason(world)).toThrow();
    simToSeasonEnd(world);
    const kept = world.clubs['club_10']!.squadIds.find((id) => world.players[id]!.contract.yearsRemaining === 1 && world.players[id]!.age < 30)!;
    renewContract(world, kept, 4);
    expect(world.news.some((n) => n.category === 'BOARD')).toBe(true);
    const ages = new Map(Object.values(world.players).map((p) => [p.id, p.age]));
    runOffseason(world);
    expect(world).toMatchObject({ seasonNumber: 2, seasonPhase: 'PRESEASON', currentDate: '2027-07-15', results: {} });
    expect(Object.keys(world.fixtures)).toHaveLength(380);
    expect(world.clubs['club_10']!.squadIds).toContain(kept);
    const archive = world.seasonArchives[0]!;
    expect(archive.table).toHaveLength(20);
    expect(archive.awards.map((a) => a.title)).toEqual(['GOLDEN_BOOT', 'PLAYMAKER', 'GOLDEN_GLOVE', 'PLAYER_OF_SEASON', 'YOUNG_PLAYER']);
    for (const p of Object.values(world.players)) {
      if (ages.has(p.id)) expect(p.age).toBe(ages.get(p.id)! + 1);
      expect(p.seasonStats.minutes).toBe(0);
    }
    expect(world.managers[world.humanManagerId]!.careerHistory).toHaveLength(1);
  });

  it('charges wages for the summer weeks the calendar skips', () => {
    const world = createWorld({ seed: 18 });
    simToSeasonEnd(world);
    const club = world.clubs['club_04']!;
    const { balance, currentWagesWeekly, annualBroadcastRevenue } = club.finances;
    const position = getLeagueTable(world, 'comp_01').find((r) => r.clubId === club.id)!.position;
    const prize = world.competitions['comp_01']!.leagueConfig!.prizeMoneyByPosition[position - 1]!;
    const weeks = Math.floor(daysBetween(world.currentDate, '2027-07-15') / 7);
    expect(weeks).toBeGreaterThan(5);
    runOffseason(world);
    expect(club.finances.balance).toBe(balance + prize + annualBroadcastRevenue - weeks * currentWagesWeekly);
  });

  it('stands still during the offseason instead of running up dates and wages', () => {
    const world = createWorld({ seed: 22 });
    simToSeasonEnd(world);
    const before = JSON.stringify(world);
    for (let i = 0; i < 10; i++) {
      expect(advanceDay(world)).toEqual({ playedFixtureIds: [], pendingHumanFixtureId: null, seasonEnded: true });
    }
    expect(JSON.stringify(world)).toBe(before);
  });

  it('releases every human player whose contract was not renewed', () => {
    const world = createWorld({ seed: 23, humanClubId: 'club_10' });
    let left = 0;
    for (let season = 0; season < 3; season++) {
      simToSeasonEnd(world);
      const expiring = world.clubs['club_10']!.squadIds.filter((id) => world.players[id]!.contract.yearsRemaining === 1);
      runOffseason(world);
      for (const id of expiring) {
        const p = world.players[id];
        if (!p) continue; // retired
        left++;
        expect(world.clubs['club_10']!.squadIds).not.toContain(id);
      }
    }
    expect(left).toBeGreaterThan(3);
    // Without any help the squad shrinks, but there is always a team to field.
    expect(world.clubs['club_10']!.squadIds.length).toBeGreaterThanOrEqual(11);
  });

  it('lets AI clubs keep veterans who are still starters', () => {
    const contracts = (isHuman: boolean) => {
      const world = createWorld({ seed: 24 });
      const club = world.clubs['club_05']!;
      const squad = club.squadIds.map((id) => world.players[id]!);
      const star = squad.filter((p) => p.primaryPosition !== 'GK').sort((a, b) => b.ovr - a.ovr)[0]!;
      const fringe = squad.filter((p) => p.primaryPosition === 'CB').sort((a, b) => a.ovr - b.ovr)[0]!;
      for (const p of [star, fringe]) { p.age = 34; p.pot = p.ovr; p.contract.yearsRemaining = 1; }
      fringe.ovr = 50;
      processContracts(world, club, createRng(1), isHuman);
      return { club, star, fringe };
    };
    const ai = contracts(false);
    expect(ai.star.contract).toMatchObject({ clubId: ai.club.id, yearsRemaining: 1 });
    expect(ai.fringe.contract.clubId).toBeNull();
    expect(ai.fringe.seasonStats.clubId).toBeNull();
    expect(contracts(true).star.contract.clubId).toBeNull();
  });

  it('keeps past seasons under the club they were played for, and values current', () => {
    const world = createWorld({ seed: 25 });
    simToSeasonEnd(world);
    const playedFor = new Map(Object.values(world.players).filter((p) => p.seasonStats.appearances > 0).map((p) => [p.id, p.contract.clubId]));
    runOffseason(world);
    let moved = 0;
    for (const p of Object.values(world.players)) {
      if (playedFor.has(p.id)) expect(p.pastSeasons.at(-1)!.clubId).toBe(playedFor.get(p.id));
      if (playedFor.has(p.id) && p.contract.clubId !== playedFor.get(p.id)) moved++;
      expect(p.seasonStats.clubId).toBe(p.contract.clubId);
      expect(p.marketValue).toBe(calculateMarketValue(p));
    }
    expect(moved).toBeGreaterThan(0);
  });

  it('shifts goalkeeper retirement two years later', () => {
    expect(retirementChance({ age: 32, primaryPosition: 'ST' })).toBe(0);
    expect(retirementChance({ age: 35, primaryPosition: 'ST' })).toBe(0.35);
    expect(retirementChance({ age: 35, primaryPosition: 'GK' })).toBe(0.05);
    expect(retirementChance({ age: 38, primaryPosition: 'CB' })).toBe(1);
    expect(retirementChance({ age: 40, primaryPosition: 'GK' })).toBe(1);
  });

  it('continues identically after a mid-season JSON save and reload', () => {
    const a = createWorld({ seed: 19, humanClubId: 'club_01' });
    for (let i = 0; i < 120; i++) advanceDay(a);
    const b = JSON.parse(JSON.stringify(a)) as WorldState;
    for (const w of [a, b]) { simToSeasonEnd(w); runOffseason(w); }
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
