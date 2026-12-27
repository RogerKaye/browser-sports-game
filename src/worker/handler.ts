import {
  advanceDay, answerBid, answerCounter, autoPick, bestElevenOvr, commitMatch, createWorld, extendContract, humanClubId, makeOffer, openMatch, releaseFromContract, renewExpiring, runOffseason, scheduledOn, setDials, setFormation, setListing, setTaker, signFreeAgent,
  simDays, simToNextHumanMatch, simToSeasonEnd, swapPlayers,
} from '../engine';
import type {
  ContractTerms, DealResult, FormationId, MatchEvent, MatchResult, MatchSession, MatchStepResult, SetPieceTakers, TacticalDials, TacticsPatch, WorldState,
} from '../engine';
import type { LiveJournal } from '../storage';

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

/** The answer to an offer. The world is included even when the answer is no, because talks change it too. */
export interface DealUpdate extends WorldUpdate {
  deal: DealResult;
}

/** Where careers are kept; injected so tests can run without a browser. */
export interface SaveStore {
  read(saveId: string): Promise<WorldState>;
  /** Also ends the save's live journal. */
  write(world: WorldState, name?: string): Promise<unknown>;
  readLive(saveId: string): Promise<LiveJournal | null>;
  writeLive(saveId: string, journal: LiveJournal): Promise<unknown>;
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
  side: 'HOME' | 'AWAY';
  session: MatchSession;
  events: MatchEvent[];
  journal: LiveJournal;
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

  const openLive = (world: WorldState, fixtureId: string): LiveMatch => {
    const clubId = humanClubId(world);
    const fixture = world.fixtures[fixtureId];
    if (clubId === null || !fixture || pendingMatch(world, clubId) !== fixtureId) throw new Error('This match cannot be played now');
    const session = openMatch(world, fixtureId, { recordEvents: true, humanControls: true });
    return { session, side: fixture.homeClubId === clubId ? 'HOME' : 'AWAY', events: [], journal: { fixtureId, steps: 0, changes: [] } };
  };

  /** Without a journal the match can still be played; it just would not survive a reload. */
  const keepJournal = async (match: LiveMatch): Promise<void> => {
    await store.writeLive(requireWorld().saveId, match.journal).catch(() => undefined);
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
    match.journal.steps++;
    if (!step.done || !step.result) {
      await keepJournal(match);
      return { step, update: null };
    }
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
      await store.writeMatchLog(world.saveId, match.journal.fixtureId, match.events).catch((e: unknown) => {
        saveError = `match log: ${message(e)}`;
      });
    }
    return { step, update: { world: toClient(world), saveError, playedFixtureId: match.journal.fixtureId } };
  };

  /** Plays the rest of the match in one go. */
  const playOut = (match: LiveMatch): Promise<LiveUpdate> => {
    const events: MatchEvent[] = [];
    let step: MatchStepResult;
    do {
      step = match.session.step();
      events.push(...step.events);
    } while (!step.done);
    return settleStep(match, { ...step, events });
  };

  /** The user has left: the assistant takes over and the result counts. */
  const leave = async (): Promise<WorldUpdate | null> => {
    if (!live) return null;
    live.session.handOver(live.side);
    return (await playOut(live)).update;
  };

  /** Rebuilds the match the user was watching when the game was closed, and has the assistant finish it. */
  const finishInterrupted = async (world: WorldState): Promise<WorldUpdate | null> => {
    const journal = await store.readLive(world.saveId).catch(() => null);
    const clubId = humanClubId(world);
    if (!journal || clubId === null || pendingMatch(world, clubId) !== journal.fixtureId) return null;
    const match = openLive(world, journal.fixtureId);
    for (let step = 0; step <= journal.steps; step++) {
      for (const change of journal.changes.filter((c) => c.step === step)) {
        if ('tactics' in change) match.session.applyTactics(match.side, change.tactics);
        else match.session.substitute(match.side, change.outId, change.inId);
      }
      if (step < journal.steps) match.events.push(...match.session.step().events);
    }
    match.journal = journal;
    live = match;
    return leave();
  };

  const mutate = (change: (world: WorldState, clubId: string) => string | null | void): Promise<WorldUpdate> =>
    enqueue(async () => {
      await leave();
      const world = requireWorld();
      const clubId = humanClubId(world);
      if (clubId === null) throw new Error('You are not managing a club');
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

  const deal = async (negotiate: (world: WorldState, clubId: string) => DealResult): Promise<DealUpdate> => {
    let result: DealResult = { ok: false, message: '' };
    const update = await mutate((w, club) => { result = negotiate(w, club); });
    return { ...update, deal: result };
  };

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

    /** `playedFixtureId` is set if a match was left unfinished when the game was last closed; it has now been played. */
    openCareer: (saveId: string): Promise<WorldUpdate> =>
      enqueue(async () => {
        live = null;
        active = await store.read(saveId);
        try {
          const finished = await finishInterrupted(active);
          if (finished) return finished;
        } catch {
          // A match that cannot be rebuilt must not lock the career: start from the stored state.
          live = null;
          active = await store.read(saveId);
        }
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

    signFreeAgent: (playerId: string, terms: ContractTerms) => deal((w, club) => signFreeAgent(w, club, playerId, terms)),
    makeOffer: (playerId: string, fee: number, terms: ContractTerms) => deal((w, club) => makeOffer(w, club, playerId, fee, terms)),
    answerCounter: (offerId: string, fee: number | null) => deal((w, club) => answerCounter(w, club, offerId, fee)),
    answerBid: (offerId: string, accept: boolean) => deal((w, club) => answerBid(w, club, offerId, accept)),
    setListing: (playerId: string, askingPrice: number | null) => deal((w, club) => setListing(w, club, playerId, askingPrice)),
    releasePlayer: (playerId: string) => deal((w, club) => releaseFromContract(w, club, playerId)),
    renewPlayer: (playerId: string, terms: ContractTerms) => deal((w, club) => extendContract(w, club, playerId, terms)),
    renewExpiring: () => deal((w, club) => renewExpiring(w, club)),

    /** Opens today's match to be stepped through; one at a time. */
    startLiveMatch: (fixtureId: string): Promise<LiveUpdate> =>
      enqueue(async () => {
        await leave();
        live = openLive(requireWorld(), fixtureId);
        await keepJournal(live);
        return { step: live.session.getSnapshot(), update: null };
      }),
    stepLiveMatch: (): Promise<LiveUpdate> =>
      enqueue(async () => {
        const match = requireLive();
        return settleStep(match, match.session.step());
      }),
    /** Plays the rest at once; the returned step carries all remaining events. */
    finishLiveMatch: (): Promise<LiveUpdate> =>
      enqueue(async () => playOut(requireLive())),
    applyLiveTactics: (patch: TacticsPatch): Promise<LiveChange> =>
      enqueue(async () => {
        const match = requireLive();
        const { session, side, journal } = match;
        session.applyTactics(side, patch);
        journal.changes.push({ step: journal.steps, tactics: patch });
        await keepJournal(match);
        return { ok: true, step: { ...session.getSnapshot(), events: [] } };
      }),
    substituteLive: (playerOutId: string, playerInId: string): Promise<LiveChange> =>
      enqueue(async () => {
        const match = requireLive();
        const { session, side, journal } = match;
        const outcome = session.substitute(side, playerOutId, playerInId);
        if (outcome.ok) {
          journal.changes.push({ step: journal.steps, outId: playerOutId, inId: playerInId });
          await keepJournal(match);
        }
        return { ...outcome, step: { ...session.getSnapshot(), events: [] } };
      }),
    /** The assistant finishes the match and the result counts. Null if no match is in progress. */
    leaveLiveMatch: (): Promise<WorldUpdate | null> => enqueue(leave),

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
