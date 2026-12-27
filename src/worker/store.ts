import { readLive, readSave, writeLive, writeMatchLog, writeSave } from '../storage';
import type { SaveStore } from './handler';

export const browserStore: SaveStore = {
  read: (id) => readSave(id),
  write: (world, name) => writeSave(world, name),
  readLive: (saveId) => readLive(saveId),
  writeLive: (saveId, journal) => writeLive(saveId, journal),
  writeMatchLog: (saveId, fixtureId, events) => writeMatchLog(saveId, fixtureId, events),
};
