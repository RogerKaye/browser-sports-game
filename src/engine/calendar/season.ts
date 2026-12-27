import type { Fixture, WorldState } from '../types';
import { addDays, weekday } from './dates';
import { humanClubId, simulateFixture } from './matchday';
import { addNews } from './news';

export interface AdvanceOptions {
  /** Stop on the human club's matchday instead of simming it, so it can be played live. */
  pauseForHumanMatch?: boolean;
}

export interface AdvanceResult {
  playedFixtureIds: string[];
  /** Set when paused. Play it (`openMatch` → `commitMatch`), then advance again to finish the day. */
  pendingHumanFixtureId: string | null;
  seasonEnded: boolean;
}

export function scheduledOn(world: WorldState, date: string): Fixture[] {
  return Object.values(world.fixtures).filter((f) => f.date === date && f.status === 'SCHEDULED');
}

function healAndRecover(world: WorldState): void {
  for (const id in world.players) {
    const p = world.players[id];
    if (!p) continue;
    if (p.injury && --p.injury.daysRemaining <= 0) {
      p.injury = null;
      p.fitness = Math.max(p.fitness, 75);
    }
    // Runs before today's games; anyone who plays has fitness overwritten with their end stamina.
    if (p.fitness < 100) p.fitness = Math.min(100, p.fitness + (p.fitness < 50 ? 6 : 9));
  }
}

function payWages(world: WorldState): void {
  for (const club of Object.values(world.clubs)) {
    let wages = 0;
    for (const id of club.squadIds) wages += world.players[id]?.contract.wageWeekly ?? 0;
    club.finances.currentWagesWeekly = wages;
    club.finances.balance -= wages;
  }
}

/** Plays whatever is still scheduled for the current date and closes the season if nothing is left. */
function playToday(world: WorldState, options: AdvanceOptions): AdvanceResult {
  const today = scheduledOn(world, world.currentDate);
  const human = options.pauseForHumanMatch ? humanClubId(world) : null;
  const pending = human === null ? undefined : today.find((f) => f.homeClubId === human || f.awayClubId === human);
  if (today.length > 0) world.seasonPhase = 'REGULAR_SEASON';
  if (pending) return { playedFixtureIds: [], pendingHumanFixtureId: pending.id, seasonEnded: false };

  for (const f of today) simulateFixture(world, f.id);

  let seasonEnded = false;
  if (world.seasonPhase === 'REGULAR_SEASON' && Object.values(world.fixtures).every((f) => f.status === 'COMPLETED')) {
    world.seasonPhase = 'OFFSEASON';
    seasonEnded = true;
    notifyExpiringContracts(world);
  }
  return { playedFixtureIds: today.map((f) => f.id), pendingHumanFixtureId: null, seasonEnded };
}

// TODO(M4): turn this into the renew/release prompt once contract tools exist.
function notifyExpiringContracts(world: WorldState): void {
  const human = humanClubId(world);
  const club = human === null ? undefined : world.clubs[human];
  if (!club) return;
  const names = club.squadIds
    .map((id) => world.players[id])
    .filter((p) => p !== undefined && p.contract.yearsRemaining <= 1)
    .map((p) => `${p?.firstName} ${p?.lastName}`);
  if (names.length === 0) return;
  addNews(world, {
    category: 'BOARD',
    headline: `${names.length} expiring contract${names.length === 1 ? '' : 's'} will be renewed`,
    body: `Renewed automatically, unless the player retires, until contract tools are enabled: ${names.join(', ')}.`,
    relatedClubId: club.id,
  });
}

/**
 * Advances one calendar day: heal → recover → fixtures → weekly wages → season-end check.
 * If a previous call paused on the current date, this call finishes that date instead of moving on.
 */
export function advanceDay(world: WorldState, options: AdvanceOptions = {}): AdvanceResult {
  // The calendar stands still until `runOffseason` rolls the world into the next preseason.
  if (world.seasonPhase === 'OFFSEASON') return { playedFixtureIds: [], pendingHumanFixtureId: null, seasonEnded: true };
  if (scheduledOn(world, world.currentDate).length === 0) {
    world.currentDate = addDays(world.currentDate, 1);
    healAndRecover(world);
    if (weekday(world.currentDate) === 1) payWages(world);
  }
  return playToday(world, options);
}

/** Sims every remaining day until the league is finished and the world is in its offseason. */
export function simToSeasonEnd(world: WorldState): void {
  for (let guard = 0; world.seasonPhase !== 'OFFSEASON'; guard++) {
    if (guard > 400) throw new Error('Season did not finish');
    advanceDay(world);
  }
}

/** Advances until the human club has a match to play today, or the season ends. Returns that fixture's ID. */
export function simToNextHumanMatch(world: WorldState): string | null {
  for (let guard = 0; guard <= 400; guard++) {
    const day = advanceDay(world, { pauseForHumanMatch: true });
    if (day.pendingHumanFixtureId !== null) return day.pendingHumanFixtureId;
    if (day.seasonEnded) return null;
  }
  throw new Error('No match found');
}

/** Sims `days` calendar days, playing every match on the way. Stops early if the season ends. */
export function simDays(world: WorldState, days: number): void {
  const target = addDays(world.currentDate, days);
  // The first call may only finish today's paused fixtures, so count dates rather than calls.
  while (world.currentDate < target || scheduledOn(world, world.currentDate).length > 0) {
    if (advanceDay(world).seasonEnded) return;
  }
}
