import { describe, expect, it } from 'vitest';
import { createRng, createWorld, createMatchSession, openMatch, winProb } from '../src/engine';
import type { MatchEvent, MatchInput, MatchStepResult, Tactics, WorldState } from '../src/engine';
import { firstFixtureId, humanHomeSession } from './helpers';

const play = (session: { step(): MatchStepResult }, until: (s: MatchStepResult) => boolean): MatchStepResult => {
  for (let i = 0; i < 400; i++) {
    const s = session.step();
    if (until(s) || s.done) return s;
  }
  throw new Error('match never ended');
};

function input(world: WorldState, home: number, away: number, tactics: Partial<Tactics> = {}): MatchInput {
  const clubs = Object.values(world.clubs);
  const h = clubs[home]!;
  const a = clubs[away]!;
  const pick = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, world.players[id]!]));
  return {
    fixtureId: 'f', competitionId: 'c', seasonNumber: 1, matchday: 1, date: '2026-08-15',
    homeClub: { ...h, tactics: { ...h.tactics, ...tactics } }, awayClub: a,
    homePlayers: pick(h.squadIds), awayPlayers: pick(a.squadIds), recordEvents: false, humanSide: null,
  };
}

describe('MatchSession', () => {
  it('gives the same result stepped live, simmed, or with events recorded', () => {
    const world = createWorld({ seed: 5 });
    for (const f of Object.values(world.fixtures).slice(0, 12)) {
      const quick = openMatch(world, f.id).runToCompletion();
      const live = play(openMatch(world, f.id, { recordEvents: true }), () => false);
      expect(live.done).toBe(true);
      expect(live.result).toEqual(quick);
    }
  });

  it('passes through half-time and finishes with consistent totals', () => {
    const world = createWorld({ seed: 6 });
    const session = openMatch(world, firstFixtureId(world), { recordEvents: true });
    const events: MatchEvent[] = [];
    const periods = new Set<string>();
    let possessions = 0;
    const end = play(session, (s) => { events.push(...s.events); periods.add(s.period); possessions++; return false; });
    expect([...periods]).toEqual(['FIRST_HALF', 'HALFTIME', 'SECOND_HALF', 'FULLTIME']);
    expect(possessions).toBeGreaterThan(95);
    expect(possessions).toBeLessThan(150);

    const r = end.result!;
    expect(events.filter((e) => e.type === 'GOAL')).toHaveLength(r.homeGoals + r.awayGoals);
    expect(r.goalScorers).toHaveLength(r.homeGoals + r.awayGoals);
    for (const [key, club] of [['home', r.homeClubId], ['away', r.awayClubId]] as const) {
      const rows = r.playerRatings.filter((p) => p.clubId === club);
      const total = (k: 'shots' | 'yellowCards' | 'passesAttempted' | 'tacklesWon' | 'interceptions' | 'saves') =>
        rows.reduce((n, p) => n + p[k], 0);
      for (const k of ['shots', 'yellowCards', 'passesAttempted', 'tacklesWon', 'interceptions', 'saves'] as const) {
        expect(total(k)).toBe(r.stats[key][k]);
      }
      expect(rows.filter((p) => p.started)).toHaveLength(11);
    }
    for (const p of r.playerRatings) {
      expect(p.rating).toBeGreaterThanOrEqual(3);
      expect(p.rating).toBeLessThanOrEqual(10);
    }
    expect(r.playerRatings.some((p) => p.playerId === r.mvpPlayerId)).toBe(true);
    for (const e of events) {
      for (const v of [e.fromX, e.fromY, e.toX, e.toY]) expect(v >= 0 && v <= 100).toBe(true);
      expect(e.commentary.length).toBeGreaterThan(0);
      expect(e.commentary).not.toMatch(/undefined|null/);
      if (e.type === 'GOAL') expect(e.toX).toBe(e.side === 'HOME' ? 100 : 0);
    }
    session.step();
    expect(session.getSnapshot().result).toEqual(r);
  });

  it('applies live tactical changes without touching the club or the opponent', () => {
    const { world, session } = humanHomeSession();
    play(session, (s) => s.minute >= 20);
    const before = session.getSnapshot();
    session.applyTactics('HOME', { mentality: 'ALL_OUT_ATTACK', pressing: 'HIGH' });
    const s = session.step();
    expect(s.activeTactics.home.mentality).toBe('ALL_OUT_ATTACK');
    expect(s.activeTactics.home.pressing).toBe('HIGH');
    expect(s.activeTactics.away).toEqual(before.activeTactics.away);
    const human = world.managers[world.humanManagerId]!.clubId!;
    expect(world.clubs[human]!.tactics.mentality).toBe('BALANCED');
  });

  it('re-slots the same players when the formation changes', () => {
    const { session } = humanHomeSession();
    play(session, (s) => s.minute >= 10);
    const before = session.getSnapshot().activeLineups.home;
    session.applyTactics('HOME', { formation: '5-3-2' });
    const after = session.getSnapshot();
    expect(after.activeLineups.home.slice().sort()).toEqual(before.slice().sort());
    expect(after.activeTactics.home.formation).toBe('5-3-2');
    expect(after.activeTactics.home.lineupIds).toHaveLength(11);
    expect(after.activeLineups.home[0]).toBe(before[0]);
  });

  it('delivers tactic changes and substitutions with the next step, exactly once', () => {
    const { session } = humanHomeSession();
    const seen: MatchEvent[] = [];
    play(session, (s) => { seen.push(...s.events); return s.minute >= 25; });
    const before = session.getSnapshot();
    const out = before.activeLineups.home[4]!;
    const incoming = before.activeTactics.home.benchIds[2]!;
    session.applyTactics('HOME', { mentality: 'ATTACKING' });
    expect(session.substitute('HOME', out, incoming).ok).toBe(true);
    // The finished possession's events are left alone until play resumes.
    expect(session.getSnapshot().events).toEqual(before.events);

    const next = session.step();
    seen.push(...next.events);
    expect(next.events.slice(0, 2).map((e) => e.type)).toEqual(['TACTIC_CHANGE', 'SUBSTITUTION']);
    expect(next.events[1]).toMatchObject({ side: 'HOME', primaryPlayerId: incoming, secondaryPlayerId: out });
    expect(next.events.length).toBeGreaterThan(2);
    play(session, (s) => { seen.push(...s.events); return false; });
    const ids = seen.map((e) => e.id);
    expect(ids).toEqual(ids.map((_, i) => i + 1));
  });

  it('shows the ball moving through midfield, with readable commentary', () => {
    const { session } = humanHomeSession();
    const passes: MatchEvent[] = [];
    play(session, (s) => { passes.push(...s.events.filter((e) => e.type === 'PASS')); return false; });
    const forward = passes.filter((e) => e.secondaryPlayerId === null);
    expect(forward.length).toBeGreaterThan(10);
    for (const e of forward) expect(Math.abs(e.toX - e.fromX)).toBeGreaterThan(10);
    for (const e of passes) expect(e.commentary).not.toMatch(/ {2}| \.|to \.$/);
  });

  it('makes live substitutions, enforces the rules and stops at five', () => {
    const { session } = humanHomeSession();
    play(session, (s) => s.minute >= 30);
    const s0 = session.getSnapshot();
    const [, ...outfield] = s0.activeLineups.home;
    const bench = s0.activeTactics.home.benchIds.slice();
    const out = outfield[0]!;
    const incoming = bench[1]!;
    const budget = s0.subsRemaining.home;

    expect(session.substitute('HOME', 'nobody', incoming).ok).toBe(false);
    expect(session.substitute('HOME', out, outfield[1]!).ok).toBe(false);
    expect(session.substitute('HOME', out, incoming)).toEqual({ ok: true });
    const s1 = session.getSnapshot();
    expect(s1.activeLineups.home).toContain(incoming);
    expect(s1.activeLineups.home).not.toContain(out);
    expect(s1.subsRemaining.home).toBe(budget - 1);
    expect(s1.ratings[out]!.minuteOut).toBeLessThan(45);
    expect(s1.ratings[incoming]!.started).toBe(false);
    // A withdrawn player cannot return.
    expect(session.substitute('HOME', incoming, out).ok).toBe(false);

    for (let i = 1; i < budget; i++) expect(session.substitute('HOME', outfield[i]!, bench[i + 1]!).ok).toBe(true);
    expect(session.substitute('HOME', outfield[7]!, bench[7]!)).toEqual({ ok: false, error: 'No substitutions remaining' });
    const end = session.runToCompletion();
    expect(session.substitute('HOME', outfield[8]!, bench[8]!).ok).toBe(false);
    expect(end.playerRatings.find((p) => p.playerId === incoming)!.minuteOut).toBeGreaterThan(30);
  });

  it('never lets the AI manage the human side, but does manage the opponent', () => {
    let awaySubs = 0;
    for (let seed = 20; seed < 32; seed++) {
      const { session } = humanHomeSession(seed);
      const before = session.getSnapshot().activeTactics.home;
      session.runToCompletion();
      const end = session.getSnapshot();
      const injured = session.getInjuries().length;
      expect(end.activeTactics.home.mentality).toBe(before.mentality);
      expect(5 - end.subsRemaining.home).toBeLessThanOrEqual(injured + end.redCardedIds.length);
      awaySubs += 5 - end.subsRemaining.away;
    }
    expect(awaySubs).toBeGreaterThan(24);
  });

  it('keeps someone in goal and eleven lineup entries through red cards and injuries', () => {
    const world = createWorld({ seed: 9 });
    let reds = 0;
    for (const f of Object.values(world.fixtures)) {
      const session = openMatch(world, f.id);
      session.runToCompletion();
      const s = session.getSnapshot();
      reds += s.redCardedIds.length;
      for (const side of ['home', 'away'] as const) {
        const on = s.activeLineups[side];
        expect(on.length).toBeGreaterThanOrEqual(7);
        expect(new Set(on).size).toBe(on.length);
        expect(on.some((id) => s.redCardedIds.includes(id))).toBe(false);
        expect(new Set(s.activeTactics[side].lineupIds).size).toBe(11);
        expect(s.activeTactics[side].lineupIds[0]).toBe(on[0]);
        expect(s.ratings[on[0]!]!.positionPlayed).toBe('GK');
      }
    }
    expect(reds).toBeGreaterThan(20);
  });
});

describe('match balance', () => {
  const world = createWorld({ seed: 12 });
  const goals = (home: number, away: number, tactics: Partial<Tactics> = {}, n = 600) => {
    let scored = 0;
    let conceded = 0;
    let stamina = 0;
    for (let i = 0; i < n; i++) {
      const r = createMatchSession(input(world, home, away, tactics), createRng(i * 7919 + 1)).runToCompletion();
      scored += r.homeGoals;
      conceded += r.awayGoals;
      stamina += r.playerRatings.filter((p) => p.started && p.clubId === r.homeClubId).reduce((a, p) => a + p.endStamina, 0) / 11;
    }
    return { scored: scored / n, conceded: conceded / n, stamina: stamina / n };
  };

  it('rewards better squads without making them certain winners', () => {
    const strong = goals(0, 19);
    const even = goals(8, 9);
    expect(strong.scored - strong.conceded).toBeGreaterThan(1);
    expect(strong.conceded).toBeGreaterThan(0.2);
    expect(Math.abs(even.scored - even.conceded)).toBeLessThan(0.8);
  });

  it('makes mentality a real trade-off', () => {
    const attack = goals(8, 9, { mentality: 'ALL_OUT_ATTACK' });
    const bus = goals(8, 9, { mentality: 'PARK_THE_BUS' });
    expect(attack.scored).toBeGreaterThan(bus.scored + 0.3);
    expect(attack.conceded).toBeGreaterThan(bus.conceded + 0.3);
  });

  it('makes high pressing more tiring', () => {
    expect(goals(8, 9, { pressing: 'HIGH' }, 60).stamina).toBeLessThan(goals(8, 9, { pressing: 'LOW' }, 60).stamina - 5);
  });

  it('winProb is a centred, monotonic logistic', () => {
    expect(winProb(70, 70)).toBe(0.5);
    expect(winProb(80, 70)).toBeGreaterThan(winProb(75, 70));
    expect(winProb(80, 70) + winProb(70, 80)).toBeCloseTo(1);
  });
});
