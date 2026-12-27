import Dexie from 'dexie';
import type { EntityTable, Table } from 'dexie';
import type { MatchEvent, SaveMeta, TacticsPatch, WorldState } from '../engine';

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

/**
 * A live match in progress. Matches are deterministic, so what the user has seen can be rebuilt from
 * the number of possessions played and the changes made, without storing the match itself.
 */
export interface LiveJournal {
  fixtureId: string;
  /** Possessions played so far. */
  steps: number;
  /** The user's changes, each made once `step` possessions had been played. */
  changes: Array<{ step: number } & ({ tactics: TacticsPatch } | { outId: string; inId: string })>;
}

export class SoccerDB extends Dexie {
  saves!: EntityTable<SaveMeta, 'id'>;
  saveSnapshots!: EntityTable<SaveSnapshot, 'saveId'>;
  matchLogs!: Table<MatchLog, [string, string]>;
  liveMatches!: EntityTable<LiveJournal & { saveId: string }, 'saveId'>;

  constructor(name = 'SoccerGMDB') {
    super(name);
    this.version(1).stores({
      saves: 'id, updatedAt',
      saveSnapshots: 'saveId',
      matchLogs: '[saveId+fixtureId], saveId, createdAt',
    });
    this.version(2).stores({ liveMatches: 'saveId' });
  }
}

let shared: SoccerDB | null = null;
export function getDb(): SoccerDB {
  shared ??= new SoccerDB();
  return shared;
}
