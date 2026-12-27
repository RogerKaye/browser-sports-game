import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createWorld, SCHEMA_VERSION } from '../src/engine';
import type { MatchEvent, WorldState } from '../src/engine';
import { deleteSave, exportSave, importSave, listSaves, migrateWorld, readSave, readLive, readMatchLog, SoccerDB, writeLive, writeMatchLog, writeSave } from '../src/storage';
import { createSimApi, dispatch } from '../src/worker/handler';
import type { SaveStore } from '../src/worker/handler';

let count = 0;
const open: SoccerDB[] = [];
function setup() {
  const db = new SoccerDB(`test_${++count}`);
  open.push(db);
  const store: SaveStore = { read: (id) => readSave(id, db), write: (w, name) => writeSave(w, name, db),
    readLive: (id) => readLive(id, db), writeLive: (id, journal) => writeLive(id, journal, db),
    writeMatchLog: (id, fixtureId, events) => writeMatchLog(id, fixtureId, events, db),
  };
  return { db, store, api: createSimApi(store) };
}
const career = { saveId: 'save_a', seed: 31, managerName: 'Sam', clubId: 'club_08' };
afterEach(() => { for (const db of open.splice(0)) db.close(); });

describe('save slots', () => {
  it('ends a live journal with the next save, and deletes it with the career', async () => {
    const { db } = setup();
    const world = createWorld({ seed: 1, saveId: 'one', humanClubId: 'club_01' });
    const journal = { fixtureId: 'f', steps: 3, changes: [] };
    await writeSave(world, 'First', db);
    await writeLive('one', journal, db);
    expect(await readLive('one', db)).toMatchObject(journal);
    await writeSave(world, undefined, db);
    expect(await readLive('one', db)).toBeNull();
    await writeLive('one', journal, db);
    await deleteSave('one', db);
    expect(await readLive('one', db)).toBeNull();
  });

  it('lists newest first, keeps the name and creation date, and deletes everything', async () => {
    const { db } = setup();
    const world = createWorld({ seed: 1, saveId: 'one', humanClubId: 'club_01' });
    const first = await writeSave(world, 'First', db);
    await writeSave({ ...world, saveId: 'two' }, 'Second', db);
    await new Promise((r) => setTimeout(r, 5));
    const again = await writeSave({ ...world, currentDate: '2026-09-01' }, undefined, db);
    expect(again).toMatchObject({ name: 'First', createdAt: first.createdAt, currentDate: '2026-09-01' });
    expect((await listSaves(db)).map((s) => s.id)).toEqual(['one', 'two']);

    await db.matchLogs.put({ saveId: 'one', fixtureId: 'f', createdAt: 'x', events: [] });
    await deleteSave('one', db);
    expect((await listSaves(db)).map((s) => s.id)).toEqual(['two']);
    expect(await db.matchLogs.count()).toBe(0);
    await expect(readSave('one', db)).rejects.toThrow('not found');
    // A tab that still has the deleted career open must not resurrect it.
    await expect(writeSave(world, undefined, db)).rejects.toThrow('deleted');
  });

  it('exports and re-imports an identical world as a separate save', async () => {
    const { db } = setup();
    const world = createWorld({ seed: 2, saveId: 'one', humanClubId: 'club_01' });
    await writeSave(world, 'Mine', db);
    const meta = await importSave(await exportSave('one', db), db);
    expect(meta.id).not.toBe('one');
    expect(meta.name).toBe('Mine');
    expect({ ...(await readSave(meta.id, db)), saveId: 'one' }).toEqual(world);
    expect(await listSaves(db)).toHaveLength(2);
  });

  it('keeps the 30 newest match logs of each save', async () => {
    const { db } = setup();
    const event = { id: 1, type: 'KICKOFF' } as MatchEvent;
    const at = (i: number): Date => new Date(Date.UTC(2026, 0, 1, 0, i));
    await writeMatchLog('other', 'f0', [event], db, at(0));
    for (let i = 0; i < 33; i++) await writeMatchLog('one', `f${i}`, [{ ...event, id: i }], db, at(i));
    expect(await db.matchLogs.where('saveId').equals('one').count()).toBe(30);
    expect(await readMatchLog('one', 'f2', db)).toBeNull();
    expect(await readMatchLog('one', 'f3', db)).toEqual([{ ...event, id: 3 }]);
    expect(await readMatchLog('one', 'f32', db)).toEqual([{ ...event, id: 32 }]);
    expect(await readMatchLog('other', 'f0', db)).toEqual([event]);
  });

  it('rejects files that are not usable saves', async () => {
    const { db } = setup();
    const world = createWorld({ seed: 3, saveId: 'one', humanClubId: 'club_01' });
    await writeSave(world, 'Mine', db);
    const good = JSON.parse(await exportSave('one', db)) as { world: WorldState };
    const broken = structuredClone(good);
    delete broken.world.players[broken.world.clubs['club_01']!.squadIds[0]!];
    for (const text of ['nope', '{}', '[]', JSON.stringify({ ...good, world: {} }), JSON.stringify(broken)]) {
      await expect(importSave(text, db)).rejects.toThrow('not a valid save');
    }
    const newer = { ...good, world: { ...good.world, schemaVersion: SCHEMA_VERSION + 1 } };
    await expect(importSave(JSON.stringify(newer), db)).rejects.toThrow('newer version');
    expect(await listSaves(db)).toHaveLength(1);
    expect(migrateWorld(world)).toBe(world);
  });
});

describe('simulation worker API', () => {
  it('survives a season, a rollover and a reload unchanged', async () => {
    const { store, api } = setup();
    await api.createCareer(career);
    const before = structuredClone((await api.setFormation('4-4-2')).world.clubs['club_08']!.tactics);
    const swapped = await api.swapPlayers(before.lineupIds[9]!, before.benchIds[3]!);
    expect(swapped.world.clubs['club_08']!.tactics.lineupIds[9]).toBe(before.benchIds[3]);
    expect((await api.simSeason()).world.seasonPhase).toBe('OFFSEASON');
    const { world } = await api.startNextSeason();
    expect(world).toMatchObject({ seasonNumber: 2, seasonPhase: 'PRESEASON' });

    const reloaded = await createSimApi(store).openCareer('save_a');
    expect(reloaded.world).toEqual(world);
  });

  it('continues exactly the same after a mid-season reload', async () => {
    const { store, api } = setup();
    await api.createCareer(career);
    await api.simMonth();
    await api.simMonth();
    const other = createSimApi(store);
    await other.openCareer('save_a');
    expect((await other.simSeason()).world).toEqual((await api.simSeason()).world);
  });

  it('stops at the match, plays it, and serves the full report on request', async () => {
    const { api } = setup();
    await api.createCareer(career);
    const ready = await api.simToNextMatch();
    expect(ready.world.currentDate).toBe('2026-08-15');
    expect(Object.keys(ready.world.results)).toHaveLength(0);
    // Asking again does not skip the waiting match.
    expect((await api.simToNextMatch()).world.currentDate).toBe('2026-08-15');

    const played = await api.simDay();
    expect(played.world.currentDate).toBe('2026-08-15');
    expect(Object.values(played.world.results)).toHaveLength(10);
    expect(Object.values(played.world.results).every((r) => r.playerRatings.length === 0)).toBe(true);
    const report = await api.getMatchReport(played.playedFixtureId!);
    expect([report!.homeClubId, report!.awayClubId]).toContain('club_08');
    expect(report!.playerRatings.length).toBeGreaterThanOrEqual(22);
    expect((await api.simDay()).world.currentDate).toBe('2026-08-16');
    await expect(api.quickSimMatch()).rejects.toThrow('no match today');
  });

  it('rejects invalid commands without changing the career', async () => {
    const { store, api } = setup();
    await expect(api.simDay()).rejects.toThrow('No career');
    const { world } = await api.createCareer(career);
    await expect(api.swapPlayers(world.clubs['club_08']!.squadIds[0]!, 'plr_nobody')).rejects.toThrow('not in this squad');
    await expect(api.startNextSeason()).rejects.toThrow('in progress');
    expect(await store.read('save_a')).toEqual((await api.openCareer('save_a')).world);
    expect(await dispatch(api, { id: 9, method: 'startNextSeason', args: [] })).toMatchObject({ id: 9, ok: false });
  });

  it('reports a failed write but keeps the change', async () => {
    const world = { current: null as WorldState | null };
    let fail = false;
    const api = createSimApi({
      read: async () => world.current!,
      write: async (w) => { if (fail) throw new Error('disk full'); world.current = structuredClone(w); },
      writeMatchLog: async () => undefined, readLive: async () => null, writeLive: async () => undefined,
    });
    await api.createCareer(career);
    fail = true;
    const update = await api.setDials({ mentality: 'ATTACKING' });
    expect(update.saveError).toBe('disk full');
    expect(update.world.clubs['club_08']!.tactics.mentality).toBe('ATTACKING');
  });

  it('picks the same random club for the same seed', async () => {
    const pick = async (seed: number): Promise<string> => {
      const { world } = await setup().api.createCareer({ ...career, seed, clubId: 'RANDOM' });
      return world.managers[world.humanManagerId]!.clubId!;
    };
    expect(await pick(77)).toBe(await pick(77));
    const clubs = new Set(await Promise.all([1, 2, 3, 4, 5, 6].map(pick)));
    expect(clubs.size).toBeGreaterThan(1);
  });

  it('previews the same clubs the career will have', async () => {
    const { api } = setup();
    const clubs = await api.previewClubs(career.seed);
    const { world } = await api.createCareer(career);
    expect(clubs.map((c) => c.name)).toEqual(Object.values(world.clubs).map((c) => c.name));
  });
});

describe('milestone 4', () => {
  it('upgrades a version 1 save to the new economy', () => {
    const old = createWorld({ seed: 3, humanClubId: 'club_08' });
    old.schemaVersion = 1;
    old.transferListings = {};
    old.competitions['comp_01']!.leagueConfig!.prizeMoneyByPosition = Array.from({ length: 20 }, () => 40e6);
    old.clubs['club_01']!.finances.annualBroadcastRevenue = 80e6;
    const world = migrateWorld(old);
    expect(world.schemaVersion).toBe(SCHEMA_VERSION);
    expect(world.clubs['club_01']!.finances.annualBroadcastRevenue).toBe(52e6);
    const prizes = world.competitions['comp_01']!.leagueConfig!.prizeMoneyByPosition;
    expect([prizes[0], prizes[19], prizes.length]).toEqual([32e6, 4e6, 20]);
    expect(Object.keys(world.transferListings).length).toBeGreaterThan(15);
  });

  it('stores deals and reports refusals without failing the command', async () => {
    const { db, api } = setup();
    const { world } = await api.createCareer(career);
    const p = world.players[world.freeAgentIds[0]!]!;
    const low = await api.signFreeAgent(p.id, { wage: 1, years: 2 });
    expect(low.deal.ok).toBe(false);
    expect(low.deal.message).not.toBe('');
    const mine = world.clubs['club_08']!.squadIds[5]!;
    const listed = await api.setListing(mine, 5e6);
    expect(listed.deal.ok).toBe(true);
    expect((await readSave('save_a', db)).transferListings[mine]).toMatchObject({ clubId: 'club_08', askingPrice: 5e6 });
    expect((await api.setListing(mine, null)).world.transferListings[mine]).toBeUndefined();
    await expect(api.signFreeAgent(p.id, { wage: 9000, years: 9 })).rejects.toThrow('1 to 4 years');
  });
});
