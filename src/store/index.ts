import { create } from 'zustand';
import { expiringPlayers } from '../engine';
import type { DealResult, FormationId, SaveMeta, SetPieceTakers, TacticalDials, WorldState } from '../engine';
import { deleteSave, exportSave, importSave, listSaves, newSaveId } from '../storage';
import { SimClient } from '../worker/client';
import type { DealUpdate, WorldUpdate } from '../worker/handler';
import { parseRoute, routeHash } from './route';
import type { CareerRoute, Route } from './route';

export type { CareerRoute, Route } from './route';

export const sim = new SimClient();

interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

interface AppState {
  route: Route;
  saves: SaveMeta[] | null;
  /** Read-only mirror of the worker's world; every change goes through a command below. */
  world: WorldState | null;
  /** Label of the running command; the UI blocks further commands while set. */
  pendingOp: string | null;
  toast: Toast | null;
  /** Screens opened in this visit that Back can return to without leaving the app. */
  historyDepth: number;

  navigate(route: Route, replace?: boolean): void;
  go(route: CareerRoute, replace?: boolean): void;
  showToast(text: string, tone?: Toast['tone']): void;
  dismissToast(): void;

  refreshSaves(): Promise<void>;
  createCareer(seed: number, managerName: string, clubId: string): Promise<void>;
  openCareer(saveId: string): Promise<void>;
  removeSave(saveId: string): Promise<void>;
  downloadSave(meta: SaveMeta): Promise<void>;
  importFile(file: File): Promise<void>;

  simDay(): Promise<void>;
  simToNextMatch(): Promise<void>;
  quickSimMatch(): Promise<void>;
  simMonth(): Promise<void>;
  simSeason(): Promise<void>;
  /** Asks first if contracts are about to run out, unless `confirmed`. */
  startNextSeason(confirmed?: boolean): Promise<void>;
  askNewSeason: boolean;
  closeNewSeason(): void;
  /** Runs one negotiation, e.g. `deal(() => sim.call('makeOffer', …))`. Success is announced; a refusal is for the caller to show. */
  deal(call: () => Promise<DealUpdate>): Promise<DealResult>;
  /** Has the assistant finish the live match, if one is still in progress. */
  leaveLive(): Promise<void>;
  /** Takes over the world a live match has just stored. */
  acceptLive(update: WorldUpdate): void;
  setDials(dials: TacticalDials): Promise<void>;
  setFormation(formation: FormationId): Promise<void>;
  setTaker(role: keyof SetPieceTakers, playerId: string): Promise<void>;
  swapPlayers(a: string, b: string): Promise<void>;
  autoPick(): Promise<void>;
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const useApp = create<AppState>()((set, get) => {
  let toastId = 0;

  /** Runs one operation at a time, showing its label and turning failures into a toast. */
  const run = async (label: string, job: () => Promise<void>): Promise<void> => {
    if (get().pendingOp !== null) return;
    set({ pendingOp: label });
    try {
      await job();
    } catch (e) {
      get().showToast(errorText(e), 'error');
    } finally {
      set({ pendingOp: null });
    }
  };

  const accept = (update: WorldUpdate): void => {
    set({ world: update.world });
    if (update.saveError) get().showToast(`Not saved: ${update.saveError}`, 'error');
  };

  const command = (label: string, call: () => Promise<WorldUpdate>, done?: (update: WorldUpdate) => void): Promise<void> =>
    run(label, async () => {
      const update = await call();
      accept(update);
      done?.(update);
    });

  /** Tells the user how a match ended that they did not see to the end. */
  const assistantDone = ({ world, playedFixtureId, saveError }: WorldUpdate): void => {
    const fixture = playedFixtureId ? world.fixtures[playedFixtureId] : undefined;
    const result = fixture?.resultId ? world.results[fixture.resultId] : undefined;
    if (!result || saveError) return;
    const [home, away] = [world.clubs[result.homeClubId], world.clubs[result.awayClubId]];
    get().showToast(`Your assistant finished the match: ${home?.shortName} ${result.homeGoals}-${result.awayGoals} ${away?.shortName}`);
  };

  const showMatch = (update: WorldUpdate): void => {
    if (update.playedFixtureId) get().go({ screen: 'match', id: update.playedFixtureId });
  };

  return {
    route: parseRoute(window.location.hash),
    saves: null,
    world: null,
    pendingOp: null,
    toast: null,
    historyDepth: 0,
    askNewSeason: false,

    navigate(route, replace = false) {
      window.history[replace ? 'replaceState' : 'pushState'](null, '', routeHash(route));
      set((s) => ({ route, historyDepth: replace ? s.historyDepth : s.historyDepth + 1 }));
      window.scrollTo(0, 0);
    },
    go(route, replace) {
      const saveId = get().world?.saveId;
      if (saveId) get().navigate({ saveId, ...route }, replace);
    },
    showToast(text, tone = 'info') {
      set({ toast: { id: ++toastId, text, tone } });
    },
    dismissToast: () => set({ toast: null }),

    refreshSaves: async () => {
      try {
        set({ saves: await listSaves() });
      } catch (e) {
        set({ saves: [] });
        get().showToast(`Saves cannot be read: ${errorText(e)}`, 'error');
      }
    },
    createCareer: (seed, managerName, clubId) =>
      run('Creating your world', async () => {
        const update = await sim.call('createCareer', { saveId: newSaveId(), seed, managerName, clubId });
        accept(update);
        get().navigate({ saveId: update.world.saveId, screen: 'home' });
      }),
    openCareer: (saveId) =>
      run('Loading career', async () => {
        try {
          const update = await sim.call('openCareer', saveId);
          // Go to the report before the career shows, or the live screen would try to open the finished match.
          if (update.playedFixtureId) get().navigate({ saveId, screen: 'match', id: update.playedFixtureId }, true);
          accept(update);
          assistantDone(update);
        } catch (e) {
          get().navigate({ saveId: null }, true);
          throw e;
        }
      }),
    removeSave: (saveId) =>
      run('Deleting save', async () => {
        if (get().world?.saveId === saveId) {
          await sim.call('closeCareer');
          set({ world: null });
        }
        await deleteSave(saveId);
        await get().refreshSaves();
      }),
    downloadSave: (meta) =>
      run('Exporting save', async () => {
        const url = URL.createObjectURL(new Blob([await exportSave(meta.id)], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `${meta.name.replace(/[^\p{L}\p{N}]+/gu, '-')}-s${meta.seasonNumber}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }),
    importFile: (file) =>
      run('Importing save', async () => {
        const meta = await importSave(await file.text());
        await get().refreshSaves();
        get().showToast(`Imported ${meta.name}`);
      }),

    simDay: () => command('Simulating day', () => sim.call('simDay'), showMatch),
    simToNextMatch: () => command('Simulating to next match', () => sim.call('simToNextMatch')),
    quickSimMatch: () => command('Playing match', () => sim.call('quickSimMatch'), showMatch),
    simMonth: () => command('Simulating month', () => sim.call('simMonth')),
    simSeason: () => command('Simulating season', () => sim.call('simSeason')),
    startNextSeason: async (confirmed = false) => {
      const { world } = get();
      const clubId = world?.managers[world.humanManagerId]?.clubId;
      const club = clubId ? world?.clubs[clubId] : undefined;
      if (!confirmed && world && club && expiringPlayers(world, club).length > 0) {
        set({ askNewSeason: true });
        return;
      }
      set({ askNewSeason: false });
      await command('Starting new season', () => sim.call('startNextSeason'));
    },
    closeNewSeason: () => set({ askNewSeason: false }),
    deal: async (call) => {
      let result: DealResult = { ok: false, message: 'Please wait for the current action to finish' };
      await run('Negotiating', async () => {
        try {
          const update = await call();
          accept(update);
          result = update.deal;
          if (result.ok && !update.saveError) get().showToast(result.message);
        } catch (e) {
          result = { ok: false, message: errorText(e) };
        }
      });
      return result;
    },
    // Not through `run`: it drops commands while another one runs, and this one must not be lost.
    // The worker queues it behind whatever is running.
    leaveLive: async () => {
      try {
        const update = await sim.call('leaveLiveMatch');
        if (!update) return;
        accept(update);
        assistantDone(update);
      } catch (e) {
        get().showToast(errorText(e), 'error');
      }
    },
    acceptLive: accept,
    setDials: (dials) => command('Updating tactics', () => sim.call('setDials', dials)),
    setFormation: (formation) => command('Changing formation', () => sim.call('setFormation', formation)),
    setTaker: (role, playerId) => command('Updating takers', () => sim.call('setTaker', role, playerId)),
    swapPlayers: (a, b) => command('Swapping players', () => sim.call('swapPlayers', a, b)),
    autoPick: () => command('Picking best XI', () => sim.call('autoPick')),
  };
});

window.addEventListener('popstate', () =>
  useApp.setState((s) => ({ route: parseRoute(window.location.hash), historyDepth: Math.max(0, s.historyDepth - 1) })),
);
window.addEventListener('hashchange', () => useApp.setState({ route: parseRoute(window.location.hash) }));
