import { readSave, writeMatchLog, writeSave } from '../storage';
import type { SaveStore } from './handler';

export const browserStore: SaveStore = {
  read: (id) => readSave(id),
  write: (world, name) => writeSave(world, name),
  writeMatchLog: (saveId, fixtureId, events) => writeMatchLog(saveId, fixtureId, events),
};
