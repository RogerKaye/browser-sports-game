import type { MatchEvent, SaveMeta, WorldState } from '../engine';
import { getDb } from './db';
import type { LiveJournal, SoccerDB } from './db';
import { migrateWorld } from './migrations';

const EXPORT_FORMAT = 'browser-soccer-manager-save';

interface SaveFile {
  format: typeof EXPORT_FORMAT;
  exportedAt: string;
  meta: SaveMeta;
  world: WorldState;
}

export const newSaveId = (): string => `save_${crypto.randomUUID()}`;

/** The list entry is derived from the world, so the two can never disagree. */
export function describeSave(world: WorldState, previous: Pick<SaveMeta, 'name' | 'createdAt'>, now: string): SaveMeta {
  const manager = world.managers[world.humanManagerId];
  const club = manager?.clubId ? world.clubs[manager.clubId] : undefined;
  return {
    id: world.saveId,
    name: previous.name,
    schemaVersion: world.schemaVersion,
    createdAt: previous.createdAt,
    updatedAt: now,
    humanManagerName: manager?.name ?? '',
    clubName: club?.name ?? null,
    leagueName: world.competitions[world.activeCompetitionId]?.name ?? '',
    seasonNumber: world.seasonNumber,
    currentDate: world.currentDate,
  };
}

export async function listSaves(db: SoccerDB = getDb()): Promise<SaveMeta[]> {
  return db.saves.orderBy('updatedAt').reverse().toArray();
}

export async function writeSave(world: WorldState, name?: string, db: SoccerDB = getDb()): Promise<SaveMeta> {
  const now = new Date().toISOString();
  return db.transaction('rw', db.saves, db.saveSnapshots, db.liveMatches, async () => {
    const existing = await db.saves.get(world.saveId);
    // Deleted in another tab: writing now would bring it back.
    if (!existing && name === undefined) throw new Error('This save was deleted');
    const meta = describeSave(world, { name: name ?? existing?.name ?? '', createdAt: existing?.createdAt ?? now }, now);
    await db.saves.put(meta);
    await db.saveSnapshots.put({ saveId: world.saveId, world });
    // The world only moves on once a live match is over, so its journal ends in the same write.
    await db.liveMatches.delete(world.saveId);
    return meta;
  });
}

export async function readSave(saveId: string, db: SoccerDB = getDb()): Promise<WorldState> {
  const snapshot = await db.saveSnapshots.get(saveId);
  if (!snapshot) throw new Error('Save not found');
  return migrateWorld(snapshot.world);
}

export async function deleteSave(saveId: string, db: SoccerDB = getDb()): Promise<void> {
  await db.transaction('rw', db.saves, db.saveSnapshots, db.matchLogs, db.liveMatches, async () => {
    await db.saves.delete(saveId);
    await db.saveSnapshots.delete(saveId);
    await db.liveMatches.delete(saveId);
    await db.matchLogs.where('saveId').equals(saveId).delete();
  });
}

export async function writeLive(saveId: string, journal: LiveJournal, db: SoccerDB = getDb()): Promise<void> {
  await db.liveMatches.put({ saveId, ...journal });
}

/** The match that was being watched when the game was last closed, if any. */
export async function readLive(saveId: string, db: SoccerDB = getDb()): Promise<LiveJournal | null> {
  return (await db.liveMatches.get(saveId)) ?? null;
}

export const MAX_MATCH_LOGS = 30;

/** Stores a watched match and drops the oldest ones beyond `MAX_MATCH_LOGS` for that save. */
export async function writeMatchLog(
  saveId: string, fixtureId: string, events: MatchEvent[], db: SoccerDB = getDb(), now: Date = new Date(),
): Promise<void> {
  await db.transaction('rw', db.matchLogs, async () => {
    await db.matchLogs.put({ saveId, fixtureId, createdAt: now.toISOString(), events });
    const logs = await db.matchLogs.where('saveId').equals(saveId).sortBy('createdAt');
    const excess = logs.slice(0, Math.max(0, logs.length - MAX_MATCH_LOGS));
    await db.matchLogs.bulkDelete(excess.map((l): [string, string] => [l.saveId, l.fixtureId]));
  });
}

/** The events of a watched match, or null if it was simmed or its log has been dropped. */
export async function readMatchLog(saveId: string, fixtureId: string, db: SoccerDB = getDb()): Promise<MatchEvent[] | null> {
  return (await db.matchLogs.get([saveId, fixtureId]))?.events ?? null;
}

export async function exportSave(saveId: string, db: SoccerDB = getDb()): Promise<string> {
  const [meta, world] = await Promise.all([db.saves.get(saveId), readSave(saveId, db)]);
  if (!meta) throw new Error('Save not found');
  const file: SaveFile = { format: EXPORT_FORMAT, exportedAt: new Date().toISOString(), meta, world };
  return JSON.stringify(file);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parseSaveFile(json: string): SaveFile {
  const invalid = new Error('That file is not a valid save');
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw invalid;
  }
  if (!isRecord(data) || data.format !== EXPORT_FORMAT || !isRecord(data.world) || !isRecord(data.meta)) throw invalid;
  const w = data.world;
  const maps = ['competitions', 'clubs', 'managers', 'players', 'fixtures', 'results'];
  const lists = ['freeAgentIds', 'news', 'seasonArchives'];
  const numbers = ['schemaVersion', 'seed', 'rngState', 'seasonNumber', 'nextIdCounter'];
  if (
    !maps.every((k) => isRecord(w[k])) || !lists.every((k) => Array.isArray(w[k])) ||
    !numbers.every((k) => Number.isFinite(w[k])) || typeof w.currentDate !== 'string'
  ) throw invalid;
  const world = w as unknown as WorldState;
  // Broken references would only surface later as crashes, so reject them here.
  const ok =
    world.managers[world.humanManagerId] !== undefined &&
    world.competitions[world.activeCompetitionId] !== undefined &&
    Object.values(world.clubs).every(
      (c) => Array.isArray(c?.squadIds) && c.squadIds.every((id) => isRecord(world.players[id]?.attributes)) && isRecord(c.tactics),
    ) &&
    Object.values(world.fixtures).every((f) => world.clubs[f?.homeClubId] && world.clubs[f?.awayClubId]);
  if (!ok) throw invalid;
  return data as unknown as SaveFile;
}

/** Always imports as a new save, so an old backup can never overwrite current progress. */
export async function importSave(json: string, db: SoccerDB = getDb()): Promise<SaveMeta> {
  const file = parseSaveFile(json);
  const world = migrateWorld({ ...file.world, saveId: newSaveId() });
  return writeSave(world, String(file.meta.name || 'Imported career'), db);
}
