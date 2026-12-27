import { BROADCAST_WEEKS, prizeMoney, refreshAiListings, SCHEMA_VERSION, transferWindow } from '../engine';
import type { WorldState } from '../engine';

type Migration = (world: WorldState) => WorldState;

/** `MIGRATIONS[n]` upgrades a world from schema version n to n + 1. */
const MIGRATIONS: Record<number, Migration> = {
  // Milestone 4: rebalanced income, and AI clubs that trade.
  1: (world) => {
    for (const club of Object.values(world.clubs)) {
      club.finances.annualBroadcastRevenue = Math.round((club.finances.annualBroadcastRevenue * BROADCAST_WEEKS) / 40 / 1e5) * 1e5;
    }
    for (const { leagueConfig, clubIds } of Object.values(world.competitions)) {
      if (leagueConfig) leagueConfig.prizeMoneyByPosition = prizeMoney(clubIds.length);
    }
    if (transferWindow(world).open) refreshAiListings(world);
    return world;
  },
};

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
