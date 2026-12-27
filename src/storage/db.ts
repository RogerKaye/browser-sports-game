import Dexie from 'dexie';
import type { EntityTable, Table } from 'dexie';
import type { MatchEvent, SaveMeta, WorldState } from '../engine';

export interface SaveSnapshot {
  saveId: string;
  world: WorldState;
}

/** Every event of a match that was watched live. */
export interface MatchLog {
  saveId: string;
  fixtureId: string;
  createdAt: string;
  events: MatchEvent[];
}

export class SoccerDB extends Dexie {
  saves!: EntityTable<SaveMeta, 'id'>;
  saveSnapshots!: EntityTable<SaveSnapshot, 'saveId'>;
  matchLogs!: Table<MatchLog, [string, string]>;

  constructor(name = 'SoccerGMDB') {
    super(name);
    this.version(1).stores({
      saves: 'id, updatedAt',
      saveSnapshots: 'saveId',
      matchLogs: '[saveId+fixtureId], saveId, createdAt',
    });
  }
}

let shared: SoccerDB | null = null;
export function getDb(): SoccerDB {
  shared ??= new SoccerDB();
  return shared;
}
