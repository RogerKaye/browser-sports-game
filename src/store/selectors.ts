import type { Club, Fixture, Player, WorldState } from '../engine';
import { useApp } from './index';

/** Only call below the career shell, which renders nothing until a world is loaded. */
export function useWorld(): WorldState {
  const world = useApp((s) => s.world);
  if (!world) throw new Error('No career loaded');
  return world;
}

export function myClub(world: WorldState): Club {
  const clubId = world.managers[world.humanManagerId]?.clubId;
  const club = clubId ? world.clubs[clubId] : undefined;
  if (!club) throw new Error('No club');
  return club;
}

export const squadOf = (world: WorldState, club: Club): Player[] =>
  club.squadIds.map((id) => world.players[id]).filter((p): p is Player => p !== undefined);

export function clubFixtures(world: WorldState, clubId: string): Fixture[] {
  return Object.values(world.fixtures)
    .filter((f) => f.homeClubId === clubId || f.awayClubId === clubId)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

export const nextFixture = (world: WorldState, clubId: string): Fixture | undefined =>
  clubFixtures(world, clubId).find((f) => f.status === 'SCHEDULED');

export interface NextAction {
  label: string;
  short: string;
  run(): Promise<void> | void;
}

/** The one obvious thing to do next, shared by the header and the home screen. */
export function nextAction(world: WorldState): NextAction {
  const app = useApp.getState();
  if (world.seasonPhase === 'OFFSEASON') {
    return { label: `Start Season ${world.seasonNumber + 1}`, short: 'New season', run: () => app.startNextSeason() };
  }
  const next = nextFixture(world, myClub(world).id);
  if (!next) return { label: 'Finish Season', short: 'Finish', run: app.simSeason };
  return next.date === world.currentDate
    ? { label: 'Play Live Match', short: 'Play', run: () => app.go({ screen: 'live', id: next.id }) }
    : { label: 'Sim to Next Match', short: 'Next', run: app.simToNextMatch };
}

/** The open sub-tab of a screen; an unknown or missing one falls back to the first. */
export function useSubTab<T extends string>(screen: 'squad' | 'league' | 'market', options: ReadonlyArray<{ value: T }>): [T, (tab: T) => void] {
  const id = useApp((s) => (s.route.saveId !== null && s.route.screen === screen ? s.route.id : undefined));
  const tab = (options.find((o) => o.value === id) ?? options[0]!).value;
  return [tab, (next) => useApp.getState().go({ screen, id: next }, true)];
}
