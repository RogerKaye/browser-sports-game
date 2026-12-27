import { createWorld, openMatch } from '../src/engine';
import type { MatchSession, WorldState } from '../src/engine';

export function firstFixtureId(world: WorldState): string {
  const f = Object.values(world.fixtures)[0];
  if (!f) throw new Error('no fixtures');
  return f.id;
}

/** A session whose HOME side is human-controlled, so the AI never touches it. */
export function humanHomeSession(seed = 11): { world: WorldState; session: MatchSession } {
  const probe = createWorld({ seed });
  const fixture = probe.fixtures[firstFixtureId(probe)]!;
  const world = createWorld({ seed, humanClubId: fixture.homeClubId });
  return { world, session: openMatch(world, fixture.id, { recordEvents: true, humanControls: true }) };
}
