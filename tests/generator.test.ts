import { describe, expect, it } from 'vitest';
import {
  bestElevenOvr, calculateOvr, CLUB_TIERS, colorDistance, contrastRatio, createWorld, getClashFreeKit, KIT_CLASH_DISTANCE,
  POSITION_GROUP, SQUAD_TEMPLATE,
} from '../src/engine';

describe('world generator', () => {
  const world = createWorld({ seed: 77, humanClubId: 'RANDOM' });
  const clubs = Object.values(world.clubs);

  it('is deterministic and JSON-serializable', () => {
    expect(createWorld({ seed: 77, humanClubId: 'RANDOM' })).toEqual(world);
    expect(JSON.parse(JSON.stringify(world))).toEqual(world);
  });

  it('builds 20 clubs in four tiers with on-target XIs', () => {
    expect(clubs).toHaveLength(20);
    let i = 0;
    for (const tier of CLUB_TIERS) {
      for (let k = 0; k < tier.clubs; k++) {
        const club = clubs[i++]!;
        const strength = bestElevenOvr(club, world.players);
        expect(strength).toBeGreaterThanOrEqual(tier.xiOvr[0] - 1);
        expect(strength).toBeLessThanOrEqual(tier.xiOvr[1] + 1);
        expect(club.reputation).toBeGreaterThanOrEqual(tier.reputation[0]);
        expect(club.reputation).toBeLessThanOrEqual(tier.reputation[1]);
      }
    }
    expect(new Set(clubs.map((c) => c.shortName)).size).toBe(20);
  });

  it('gives each club the 24-man template and age pyramid', () => {
    for (const club of clubs) {
      const squad = club.squadIds.map((id) => world.players[id]!);
      expect(squad).toHaveLength(24);
      for (const [pos, n] of Object.entries(SQUAD_TEMPLATE)) {
        expect(squad.filter((p) => p.primaryPosition === pos)).toHaveLength(n);
      }
      const ages = (lo: number, hi: number) => squad.filter((p) => p.age >= lo && p.age <= hi).length;
      expect([ages(17, 20), ages(21, 23), ages(24, 28), ages(29, 32), ages(33, 35)]).toEqual([4, 6, 9, 4, 1]);
    }
  });

  it('starts every club comfortably inside its wage budget', () => {
    for (const seed of [77, 2026, 42, 5555]) {
      for (const { finances } of Object.values(createWorld({ seed }).clubs)) {
        expect(finances.currentWagesWeekly).toBeGreaterThan(0);
        expect(finances.currentWagesWeekly).toBeLessThanOrEqual(finances.wageBudgetWeekly * 0.95);
      }
    }
  });

  it('keeps every rating valid, with POT never below OVR', () => {
    for (const p of Object.values(world.players)) {
      for (const v of Object.values(p.attributes)) {
        expect(Number.isInteger(v) && v >= 1 && v <= 99).toBe(true);
      }
      expect(p.ovr).toBe(calculateOvr(p.attributes, p.primaryPosition));
      expect(p.pot).toBeGreaterThanOrEqual(p.ovr);
      expect(p.pot).toBeLessThanOrEqual(96);
      if (p.primaryPosition === 'GK') expect(p.secondaryPositions).toEqual([]);
    }
  });

  it('creates 40 free agents and places the human manager', () => {
    expect(world.freeAgentIds).toHaveLength(40);
    for (const id of world.freeAgentIds) expect(world.players[id]!.contract.clubId).toBeNull();
    const human = world.managers[world.humanManagerId]!;
    expect(world.clubs[human.clubId!]!.managerId).toBe(human.id);
    expect(createWorld({ seed: 77 }).managers[world.humanManagerId]!.clubId).toBeNull();
  });

  it('fields valid lineups with a real goalkeeper', () => {
    for (const club of clubs) {
      const { lineupIds, benchIds } = club.tactics;
      expect(new Set(lineupIds).size).toBe(11);
      expect(benchIds.length).toBeLessThanOrEqual(9);
      expect(benchIds.some((id) => lineupIds.includes(id))).toBe(false);
      expect(POSITION_GROUP[world.players[lineupIds[0]!]!.primaryPosition]).toBe('GK');
    }
  });

  it('resolves every kit pairing without a clash and with readable numbers', () => {
    for (const h of clubs) {
      expect(contrastRatio(h.primaryColor, h.textColor)).toBeGreaterThan(4.5);
      for (const a of clubs) {
        if (h === a) continue;
        const kits = getClashFreeKit(h, a);
        expect(kits.home.color).toBe(h.primaryColor);
        expect(colorDistance(kits.home.color, kits.away.color)).toBeGreaterThanOrEqual(KIT_CLASH_DISTANCE);
        expect(contrastRatio(kits.away.color, kits.away.textColor)).toBeGreaterThan(4.5);
      }
    }
  });
});
