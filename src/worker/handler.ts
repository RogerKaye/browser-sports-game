import {
  advanceDay, autoPick, bestElevenOvr, commitMatch, createWorld, humanClubId, openMatch, runOffseason, scheduledOn, setDials, setFormation, setTaker,
  simDays, simToNextHumanMatch, simToSeasonEnd, swapPlayers,
} from '../engine';
import type {
  FormationId, MatchEvent, MatchResult, MatchSession, MatchStepResult, SetPieceTakers, TacticalDials, Tactics, TacticsPatch, WorldState,
} from '../engine';

export interface ClubPreview {
  id: string;
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
  textColor: string;
  tier: string;
  ovr: number;
  transferBudget: number;
  expectedFinish: number;
}

export interface WorldUpdate {
  /**
   * The full world except `results[*].playerRatings`, which are emptied because they are by far the
   * largest part. Fetch them for one match with `getMatchReport`.
   */
  world: WorldState;
  /** The change was applied but could not be stored. */
  saveError: string | null;
  /** The human club's match, when this command played one. */
  playedFixtureId: string | null;
}

/** Where careers are kept; injected so tests can run without a browser. */
export interface SaveStore {
  read(saveId: string): Promise<WorldState>;
  write(world: WorldState, name?: string): Promise<unknown>;
  writeMatchLog(saveId: string, fixtureId: string, events: MatchEvent[]): Promise<unknown>;
}

export interface LiveUpdate {
  /** `events` holds only what this command produced, so nothing is ever delivered twice. */
  step: MatchStepResult;
  /** Set once, when the match has ended and the whole matchday is stored. */
  update: WorldUpdate | null;
}

export interface LiveChange {
  ok: boolean;
  error?: string;
  step: MatchStepResult;
}

interface LiveMatch {
  fixtureId: string;
  side: 'HOME' | 'AWAY';
  session: MatchSession;
  events: MatchEvent[];
  /** Opening a match re-picks both lineups; these undo that if it is abandoned. */
  tacticsBefore: Array<[clubId: string, tactics: Tactics]>;
}

export interface NewCareer {
  saveId: string;
  seed: number;
  managerName: string;
  clubId: string | 'RANDOM';
}

const TIER_NAMES = ['Title contender', 'Upper mid-table', 'Lower mid-table', 'Relegation battler'];
const tierName = (reputation: number): string =>
  TIER_NAMES[reputation >= 82 ? 0 : reputation >= 66 ? 1 : reputation >= 50 ? 2 : 3] as string;

function toClient(world: WorldState): WorldState {
  const results: Record<string, MatchResult> = {};
  for (const [id, r] of Object.entries(world.results)) results[id] = { ...r, playerRatings: [] };
  return { ...world, results };
}

/** The human club's unplayed match today, if any. */
function pendingMatch(world: WorldState, clubId: string): string | null {
  return scheduledOn(world, world.currentDate).find((f) => f.homeClubId === clubId || f.awayClubId === clubId)?.id ?? null;
}

/** Plays today's whole matchday, including the human club's match. */
function playPending(world: WorldState, clubId: string): string {
  const fixtureId = pendingMatch(world, clubId);
  if (fixtureId === null) throw new Error('You have no match today');
  advanceDay(world);
  return fixtureId;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The simulation API. Runs in the Web Worker, or directly on the calling thread where workers are missing. */
export function createSimApi(store: SaveStore) {
  let active: WorldState | null = null;
  let live: LiveMatch | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  /** Commands run strictly one after another, so a save can never interleave with the next change. */
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job);
    queue = run.catch(() => undefined);
    return run;
  };

  const requireWorld = (): WorldState => {
    if (!active) throw new Error('No career is open');
    return active;
  };

  /** Drops the live match and leaves its fixture unplayed. */
  const abandon = (): void => {
    for (const [clubId, tactics] of live?.tacticsBefore ?? []) {
      const club = active?.clubs[clubId];
      if (club) club.tactics = tactics;
    }
    live = null;
  };

  const requireLive = (): LiveMatch => {
    if (!live) throw new Error('No live match is in progress');
    return live;
  };

  const saveWorld = async (world: WorldState): Promise<string | null> => {
    try {
      await store.write(world);
      return null;
    } catch (e) {
      return message(e);
    }
  };

  /** Records a step and, at full time, commits the result, plays the rest of the matchday and saves. */
  const settleStep = async (match: LiveMatch, step: MatchStepResult): Promise<LiveUpdate> => {
    match.events.push(...step.events);
    if (!step.done || !step.result) return { step, update: null };
    const world = requireWorld();
    live = null;
    try {
      commitMatch(world, step.result, match.session.getInjuries());
      if (scheduledOn(world, world.currentDate).length > 0) advanceDay(world);
    } catch (e) {
      active = await store.read(world.saveId).catch(() => null);
      throw e;
    }
    let saveError = await saveWorld(world);
    if (saveError === null) {
      await store.writeMatchLog(world.saveId, match.fixtureId, match.events).catch((e: unknown) => {
        saveError = `match log: ${message(e)}`;
      });
    }
    return { step, update: { world: toClient(world), saveError, playedFixtureId: match.fixtureId } };
  };

  const mutate = (change: (world: WorldState, clubId: string) => string | null | void): Promise<WorldUpdate> =>
    enqueue(async () => {
      const world = requireWorld();
      const clubId = humanClubId(world);
      if (clubId === null) throw new Error('You are not managing a club');
      abandon();
      let playedFixtureId: string | null;
      try {
        playedFixtureId = change(world, clubId) ?? null;
      } catch (e) {
        // A failed command may have stopped halfway: fall back to the last stored state.
        active = await store.read(world.saveId).catch(() => null);
        throw e;
      }
      const saveError = await saveWorld(world);
      return { world: toClient(world), saveError, playedFixtureId };
    });

  return {
    previewClubs: async (seed: number): Promise<ClubPreview[]> => {
      const world = createWorld({ seed });
      return Object.values(world.clubs).map((c) => ({
        id: c.id, name: c.name, shortName: c.shortName, primaryColor: c.primaryColor, secondaryColor: c.secondaryColor,
        textColor: c.textColor, tier: tierName(c.reputation), ovr: Math.round(bestElevenOvr(c, world.players)),
        transferBudget: c.finances.transferBudget, expectedFinish: c.expectedFinish,
      }));
    },

    createCareer: (career: NewCareer): Promise<WorldUpdate> =>
      enqueue(async () => {
        const world = createWorld({
          seed: career.seed, saveId: career.saveId, humanManagerName: career.managerName, humanClubId: career.clubId,
        });
        const clubId = humanClubId(world)!;
        await store.write(world, `${career.managerName} · ${world.clubs[clubId]?.name}`);
        live = null;
        active = world;
        return { world: toClient(world), saveError: null, playedFixtureId: null };
      }),

    openCareer: (saveId: string): Promise<WorldUpdate> =>
      enqueue(async () => {
        live = null;
        active = await store.read(saveId);
        return { world: toClient(active), saveError: null, playedFixtureId: null };
      }),

    closeCareer: (): Promise<void> => enqueue(async () => { live = null; active = null; }),

    /** Plays today's match if one is waiting, otherwise moves on one day (stopping before a match). */
    simDay: () => mutate((w, club) => {
      if (pendingMatch(w, club)) return playPending(w, club);
      advanceDay(w, { pauseForHumanMatch: true });
      return null;
    }),
    simToNextMatch: () => mutate((w) => { simToNextHumanMatch(w); }),
    quickSimMatch: () => mutate((w, club) => playPending(w, club)),
    simMonth: () => mutate((w) => simDays(w, 30)),
    simSeason: () => mutate((w) => simToSeasonEnd(w)),
    startNextSeason: () => mutate((w) => runOffseason(w)),

    setDials: (dials: TacticalDials) => mutate((w, club) => setDials(w, club, dials)),
    setFormation: (formation: FormationId) => mutate((w, club) => setFormation(w, club, formation)),
    setTaker: (role: keyof SetPieceTakers, playerId: string) => mutate((w, club) => setTaker(w, club, role, playerId)),
    swapPlayers: (a: string, b: string) => mutate((w, club) => swapPlayers(w, club, a, b)),
    autoPick: () => mutate((w, club) => autoPick(w, club)),

    /** Opens today's match to be stepped through; one at a time. */
    startLiveMatch: (fixtureId: string): Promise<LiveUpdate> =>
      enqueue(async () => {
        const world = requireWorld();
        abandon();
        const clubId = humanClubId(world);
        const fixture = world.fixtures[fixtureId];
        if (clubId === null || !fixture || pendingMatch(world, clubId) !== fixtureId) throw new Error('This match cannot be played now');
        const tacticsBefore = [fixture.homeClubId, fixture.awayClubId].map((id): [string, Tactics] => [id, structuredClone(world.clubs[id]!.tactics)]);
        const session = openMatch(world, fixtureId, { recordEvents: true, humanControls: true });
        live = { fixtureId, session, side: fixture.homeClubId === clubId ? 'HOME' : 'AWAY', events: [], tacticsBefore };
        return { step: session.getSnapshot(), update: null };
      }),
    stepLiveMatch: (): Promise<LiveUpdate> =>
      enqueue(async () => {
        const match = requireLive();
        return settleStep(match, match.session.step());
      }),
    /** Plays the rest at once; the returned step carries all remaining events. */
    finishLiveMatch: (): Promise<LiveUpdate> =>
      enqueue(async () => {
        const match = requireLive();
        const events: MatchEvent[] = [];
        let step: MatchStepResult;
        do {
          step = match.session.step();
          events.push(...step.events);
        } while (!step.done);
        return settleStep(match, { ...step, events });
      }),
    applyLiveTactics: (patch: TacticsPatch): Promise<LiveChange> =>
      enqueue(async () => {
        const { session, side } = requireLive();
        session.applyTactics(side, patch);
        return { ok: true, step: { ...session.getSnapshot(), events: [] } };
      }),
    substituteLive: (playerOutId: string, playerInId: string): Promise<LiveChange> =>
      enqueue(async () => {
        const { session, side } = requireLive();
        const outcome = session.substitute(side, playerOutId, playerInId);
        return { ...outcome, step: { ...session.getSnapshot(), events: [] } };
      }),
    abandonLiveMatch: (): Promise<void> => enqueue(async () => abandon()),

    getMatchReport: (fixtureId: string): Promise<MatchResult | null> =>
      enqueue(async () => {
        const world = requireWorld();
        const resultId = world.fixtures[fixtureId]?.resultId;
        return resultId ? (world.results[resultId] ?? null) : null;
      }),
  };
}

export type SimApi = ReturnType<typeof createSimApi>;
export type SimMethod = keyof SimApi;

export interface SimRequest {
  id: number;
  method: SimMethod;
  args: unknown[];
}
export type SimResponse = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string };

export async function dispatch(api: SimApi, request: SimRequest): Promise<SimResponse> {
  try {
    const method = api[request.method] as (...args: unknown[]) => Promise<unknown>;
    return { id: request.id, ok: true, value: await method(...request.args) };
  } catch (e) {
    return { id: request.id, ok: false, error: message(e) };
  }
}
