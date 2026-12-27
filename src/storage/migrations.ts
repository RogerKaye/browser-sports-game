import { SCHEMA_VERSION } from '../engine';
import type { WorldState } from '../engine';

type Migration = (world: WorldState) => WorldState;

/** `MIGRATIONS[n]` upgrades a world from schema version n to n + 1. */
const MIGRATIONS: Record<number, Migration> = {};

export function migrateWorld(world: WorldState): WorldState {
  let current = world;
  if (current.schemaVersion > SCHEMA_VERSION) throw new Error('This save was made with a newer version of the game');
  while (current.schemaVersion < SCHEMA_VERSION) {
    const from = current.schemaVersion;
    const step = MIGRATIONS[from];
    if (!step) throw new Error(`Saves from version ${from} are no longer supported`);
    current = { ...step(current), schemaVersion: from + 1 };
  }
  return current;
}
