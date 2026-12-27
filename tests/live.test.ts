import { describe, expect, it } from 'vitest';
import { advanceDay, commitMatch, createWorld, openMatch, simToNextHumanMatch } from '../src/engine';
import type { MatchEvent, MatchStepResult, WorldState } from '../src/engine';
import { applyShapeEvents, buildClip, distance, finalPose, highlightWindow, kickoffPose, sampleClip, shapesOf } from '../src/ui/match/choreography';
import type { Clip } from '../src/ui/match/choreography';
import { LiveMatchPlayer } from '../src/ui/match/playback';
import type { Speed } from '../src/ui/match/playback';
import { createSimApi } from '../src/worker/handler';
import type { LiveJournal } from '../src/storage';
import type { SaveStore, WorldUpdate } from '../src/worker/handler';

function playable(seed: number, clubId = 'club_08'): { world: WorldState; fixtureId: string } {
  const world = createWorld({ seed, saveId: 'live', humanClubId: clubId });
  return { world, fixtureId: simToNextHumanMatch(world)! };
}

/** Every possession of a match as a clip, exactly as 1x playback would show it. */
function choreograph(seed: number): Array<{ clip: Clip; step: MatchStepResult }> {
  const { world, fixtureId } = playable(seed);
  const session = openMatch(world, fixtureId, { recordEvents: true, humanControls: true });
  let shapes = shapesOf(session.getSnapshot());
  let pose = kickoffPose(shapes);
  const out: Array<{ clip: Clip; step: MatchStepResult }> = [];
  for (let step = session.step(); ; step = session.step()) {
    const clip = buildClip(step.events, pose, shapes, shapesOf(step));
    out.push({ clip, step });
    pose = finalPose(clip);
    shapes = shapesOf(step);
    if (step.done) return out;
  }
}

describe('choreography', () => {
  const matches = Array.from({ length: 12 }, (_, i) => choreograph(i + 1));

  it('keeps every dot and the ball on the pitch at all times', () => {
    for (const { clip } of matches.flat()) {
      for (let t = 0; t <= clip.duration; t += 110) {
        const scene = sampleClip(clip, t);
        for (const { x, y } of [...scene.players, scene.ball]) {
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
          expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
          expect(Math.max(x, y)).toBeLessThanOrEqual(100);
        }
        expect(scene.ball.lift).toBeGreaterThanOrEqual(0);
        expect(scene.ball.lift).toBeLessThanOrEqual(1);
      }
    }
  });

  it('never stacks dots or swarms the ball', () => {
    let poses = 0;
    let crowd = 0;
    for (const { clip } of matches.flat()) {
      for (const { players, ball } of clip.keyframes.slice(1)) {
        const dots = Object.values(players);
        for (let i = 0; i < dots.length; i++) {
          for (let j = i + 1; j < dots.length; j++) expect(distance(dots[i]!, dots[j]!)).toBeGreaterThan(3);
        }
        poses++;
        crowd += dots.filter((d) => distance(d, ball) < 10).length;
      }
    }
    expect(crowd / poses).toBeLessThan(5);
  });

  it('shows exactly the players who are on the pitch', () => {
    for (const { clip, step } of matches.flat()) {
      const on = [...step.activeLineups.home, ...step.activeLineups.away].sort();
      expect(Object.keys(finalPose(clip).players).sort()).toEqual(on);
      expect(sampleClip(clip, clip.duration).players.map((p) => p.id).sort()).toEqual(on);
    }
  });

  it('brings the acting player to the ball', () => {
    let checked = 0;
    for (const { clip } of matches.flat()) {
      for (const { t, event } of clip.cues) {
        if (!['PASS', 'THROUGH_BALL', 'CROSS', 'SHOT_ON_TARGET', 'SHOT_OFF_TARGET'].includes(event.type)) continue;
        const scene = sampleClip(clip, t);
        const actor = scene.players.find((p) => p.id === event.primaryPlayerId)!;
        expect(distance(actor, scene.ball)).toBeLessThan(2);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('shows two events of build-up and the outcome around highlights', () => {
    const e = (id: number, isHighlight = false): MatchEvent => ({ id, isHighlight }) as MatchEvent;
    const window = highlightWindow([e(1), e(2), e(3), e(4, true), e(5), e(6)])!;
    expect(window.skipped.map((x) => x.id)).toEqual([1]);
    expect(window.shown.map((x) => x.id)).toEqual([2, 3, 4, 5]);
    expect(window.rest.map((x) => x.id)).toEqual([6]);
    expect(highlightWindow([e(1)])).toBeNull();
  });
});

function liveSetup(seed: number) {
  const { world, fixtureId } = playable(seed);
  const disk = { world, log: null as MatchEvent[] | null, live: null as LiveJournal | null };
  const store: SaveStore = {
    read: async () => structuredClone(disk.world),
    write: async (w) => { disk.world = structuredClone(w); disk.live = null; },
    readLive: async () => structuredClone(disk.live),
    writeLive: async (_, journal) => { disk.live = structuredClone(journal); },
    writeMatchLog: async (_, __, events) => { disk.log = structuredClone(events); },
  };
  return { api: createSimApi(store), store, fixtureId, disk };
}

describe('live match API', () => {
  it('commits the match and the rest of the matchday like the engine would', async () => {
    const { api, fixtureId, disk } = liveSetup(5);
    const expected = structuredClone(disk.world);
    const session = openMatch(expected, fixtureId, { humanControls: true });
    commitMatch(expected, session.runToCompletion(), session.getInjuries());
    advanceDay(expected);

    await api.openCareer('live');
    await api.startLiveMatch(fixtureId);
    let live = await api.stepLiveMatch();
    const events = [...live.step.events];
    for (; !live.update; events.push(...live.step.events)) live = await api.stepLiveMatch();
    expect(live.update.saveError).toBeNull();
    expect(disk.world).toEqual(expected);
    expect(Object.keys(disk.world.results)).toHaveLength(10);
    expect(disk.log).toEqual(events);
    await expect(api.stepLiveMatch()).rejects.toThrow('No live match');
    await expect(api.startLiveMatch(fixtureId)).rejects.toThrow('cannot be played');
  });

  it('has the assistant finish a match the user leaves', async () => {
    const { api, fixtureId, disk } = liveSetup(9);
    await api.openCareer('live');
    await api.startLiveMatch(fixtureId);
    for (let i = 0; i < 20; i++) await api.stepLiveMatch();
    await api.applyLiveTactics({ mentality: 'ALL_OUT_ATTACK' });
    const left = (await api.leaveLiveMatch())!;
    expect(left).toMatchObject({ playedFixtureId: fixtureId, saveError: null });
    expect(disk.world.fixtures[fixtureId]!.status).toBe('COMPLETED');
    expect(Object.keys(disk.world.results)).toHaveLength(10);
    // Unlike a user who never acts, the assistant makes substitutions.
    const mine = disk.world.clubs['club_08']!.squadIds;
    expect(disk.log!.some((e) => e.type === 'SUBSTITUTION' && mine.includes(e.primaryPlayerId!))).toBe(true);
    expect(await api.leaveLiveMatch()).toBeNull();
    await expect(api.startLiveMatch(fixtureId)).rejects.toThrow('cannot be played');
  });

  it('finishes the match before any other command runs', async () => {
    const { api, fixtureId, disk } = liveSetup(6);
    await api.openCareer('live');
    await api.startLiveMatch(fixtureId);
    await api.setDials({ tempo: 'FAST' });
    expect(disk.world.fixtures[fixtureId]!.status).toBe('COMPLETED');
    expect(disk.world.clubs['club_08']!.tactics.tempo).toBe('FAST');
  });

  it.each([0, 1, 60, 110])('resumes a match closed after %i possessions exactly where the user stopped', async (steps) => {
    const watch = async (close: boolean) => {
      const { api, fixtureId, disk, store } = liveSetup(7);
      const side = disk.world.fixtures[fixtureId]!.homeClubId === 'club_08' ? 'home' : 'away';
      await api.openCareer('live');
      let { step } = await api.startLiveMatch(fixtureId);
      const seen: MatchEvent[] = [];
      for (let i = 0; i < steps; i++) {
        if (i === 30) {
          await api.applyLiveTactics({ formation: '3-5-2', mentality: 'ATTACKING' });
          await api.substituteLive(step.activeLineups[side][10]!, step.activeTactics[side].benchIds[8]!);
        }
        ({ step } = await api.stepLiveMatch());
        seen.push(...step.events);
      }
      if (close) {
        expect(disk.world.fixtures[fixtureId]!.status).toBe('SCHEDULED');
        const reopened = await createSimApi(store).openCareer('live');
        expect(reopened.playedFixtureId).toBe(fixtureId);
      } else await api.leaveLiveMatch();
      expect(disk.log!.slice(0, seen.length)).toEqual(seen);
      expect((await createSimApi(store).openCareer('live')).playedFixtureId).toBeNull();
      return { world: disk.world, log: disk.log };
    };
    expect(await watch(true)).toEqual(await watch(false));
  });

  it('still opens a career whose unfinished match cannot be rebuilt', async () => {
    const { api, fixtureId, disk } = liveSetup(7);
    disk.live = { fixtureId, steps: 5, changes: [{ step: 2, tactics: { formation: 'nonsense' as never } }] };
    const opened = await api.openCareer('live');
    expect(opened.playedFixtureId).toBeNull();
    expect(opened.world.fixtures[fixtureId]!.status).toBe('SCHEDULED');
    await api.startLiveMatch(fixtureId);
  });

  it('applies changes from the next possession and never sends an event twice', async () => {
    const { api, fixtureId } = liveSetup(7);
    const opened = await api.openCareer('live');
    const side = opened.world.fixtures[fixtureId]!.homeClubId === 'club_08' ? 'home' : 'away';
    let { step } = await api.startLiveMatch(fixtureId);
    const seen: number[] = [];
    for (let i = 0; i < 10; i++) ({ step } = await api.stepLiveMatch()), seen.push(...step.events.map((e) => e.id));
    const { lineupIds, benchIds } = step.activeTactics[side];
    const changed = await api.applyLiveTactics({ mentality: 'ALL_OUT_ATTACK' });
    expect(changed.step.events).toEqual([]);
    const sub = await api.substituteLive(lineupIds[10]!, benchIds[8]!);
    expect(sub).toMatchObject({ ok: true });
    expect(sub.step.activeLineups[side]).toContain(benchIds[8]);
    expect(sub.step.subsRemaining[side]).toBe(4);
    expect(await api.substituteLive(lineupIds[10]!, benchIds[7]!)).toMatchObject({ ok: false });
    ({ step } = await api.stepLiveMatch());
    expect(step.events.slice(0, 2).map((e) => e.type)).toEqual(['TACTIC_CHANGE', 'SUBSTITUTION']);
    const end = await api.finishLiveMatch();
    seen.push(...step.events.map((e) => e.id), ...end.step.events.map((e) => e.id));
    expect(seen).toEqual(seen.map((_, i) => i + 1));
    expect(end.update!.world.fixtures[fixtureId]!.status).toBe('COMPLETED');
    // In-match changes are for this match only.
    expect(end.update!.world.clubs['club_08']!.tactics.mentality).toBe(opened.world.clubs['club_08']!.tactics.mentality);
  });
});

/** Plays with a fake 60 fps clock, letting pending requests settle between frames. */
async function watch(player: LiveMatchPlayer, until: () => boolean, ms = 16): Promise<number> {
  let shown = 0;
  for (let frames = 0; !until(); frames++) {
    if (frames > 60_000) throw new Error('Playback got stuck');
    player.frame(ms);
    shown += ms;
    await new Promise<void>((r) => setImmediate(r));
  }
  return shown;
}

describe('live playback', () => {
  const begin = async (seed: number) => {
    const setup = liveSetup(seed);
    await setup.api.openCareer('live');
    const { api, fixtureId } = setup;
    const updates: WorldUpdate[] = [];
    const player = new LiveMatchPlayer({
      start: () => api.startLiveMatch(fixtureId), step: () => api.stepLiveMatch(), finish: () => api.finishLiveMatch(),
      tactics: (p) => api.applyLiveTactics(p), substitute: (a, b) => api.substituteLive(a, b),
    }, (u) => updates.push(u));
    return { ...setup, player, updates, status: () => player.getView().status };
  };

  it.each<Speed>(['HIGHLIGHTS', 8])('plays a whole match at %s, pausing at half-time', async (speed) => {
    const { player, status, updates, disk } = await begin(8);
    player.setSpeed(speed);
    let goalsAhead = 0;
    player.subscribe(() => {
      const v = player.getView();
      const goals = v.feed.filter((e) => e.type === 'GOAL').length;
      if (v.homeScore + v.awayScore !== goals) goalsAhead++;
    });
    const first = await watch(player, () => status() === 'HALFTIME');
    expect(player.getView().feed.at(-1)!.type).toBe('HALFTIME');
    expect(player.getView().secondHalf).toBe(false);
    await watch(player, () => true);
    player.startSecondHalf();
    expect(player.getView().secondHalf).toBe(true);
    const second = await watch(player, () => status() === 'FINISHED');
    const view = player.getView();
    expect(goalsAhead).toBe(0); // the score never gives a goal away before it is shown
    expect(view.feed).toEqual(disk.log);
    expect(updates).toHaveLength(1);
    expect([view.homeScore, view.awayScore]).toEqual([view.step!.result!.homeGoals, view.step!.result!.awayGoals]);
    expect((first + second) / 1000).toBeGreaterThan(25);
    expect((first + second) / 1000).toBeLessThan(240);
  });

  it('puts a substitute on the pitch at once, even in the middle of a move', async () => {
    const { player, disk } = await begin(9);
    player.setSpeed(1);
    await watch(player, () => player.getView().feed.length >= 6);
    player.togglePause();
    const { home, away } = player.getView().step!.activeTactics;
    const side = disk.world.clubs['club_08']!.squadIds.includes(home.lineupIds[5]!) ? home : away;
    const [out, inn] = [side.lineupIds[5]!, side.benchIds[2]!];
    const before = player.frame(0)!.players.find((p) => p.id === out)!;
    expect(await player.substitute(out, inn)).toBeNull();
    const scene = player.frame(0)!;
    expect(scene.players.some((p) => p.id === out)).toBe(false);
    expect(scene.players.find((p) => p.id === inn)).toMatchObject({ x: before.x, y: before.y });
    expect(await player.substitute(out, side.benchIds[3]!)).toMatch(/not on the pitch/);
    const events = player.getView().feed.length;
    await watch(player, () => true);
    for (let i = 0; i < 50; i++) player.frame(100);
    expect(player.getView().feed).toHaveLength(events); // paused
    player.togglePause();
    await watch(player, () => player.getView().feed.some((e) => e.type === 'SUBSTITUTION' && e.primaryPlayerId === inn));
  });

  it('shows a substitute in a highlight that follows the change', async () => {
    const { world, fixtureId } = playable(4);
    const session = openMatch(world, fixtureId, { recordEvents: true, humanControls: true });
    const before = session.step();
    const side = world.fixtures[fixtureId]!.homeClubId === 'club_08' ? 'HOME' : 'AWAY';
    const { lineupIds, benchIds } = before.activeTactics[side === 'HOME' ? 'home' : 'away'];
    const [out, inn] = [lineupIds[10]!, benchIds[8]!];
    session.substitute(side, out, inn);
    const after = session.step();
    // The first possession long enough to hide the change: mark its last event as the only highlight.
    const change = after.events.find((e) => e.type === 'SUBSTITUTION')!;
    const play = [...after.events.filter((e) => e !== change), ...before.events].slice(0, 5).map((e) => ({ ...e, isHighlight: false }));
    play[play.length - 1] = { ...play.at(-1)!, isHighlight: true };
    const step = { ...after, events: [change, ...play] };
    expect(highlightWindow(step.events)!.skipped).toContain(change);

    let sent = false;
    const player = new LiveMatchPlayer({
      start: async () => ({ step: before, update: null }),
      step: async () => { if (sent) return new Promise(() => undefined); sent = true; return { step, update: null }; },
    } as never, () => undefined);
    let shown = 0;
    await watch(player, () => {
      const seen = player.getView().feed;
      if (!seen.includes(change) || seen.length === step.events.length) return seen.length === step.events.length;
      const ids = player.frame(0)!.players.map((p) => p.id);
      if (seen.length > 1) {
        shown++;
        expect(ids).toContain(inn);
        expect(ids).not.toContain(out);
      }
      return false;
    });
    expect(shown).toBeGreaterThan(10);
    const shapes = shapesOf(before);
    expect(applyShapeEvents(shapes, [change])[side].slots).toContain(inn);
  });

  it('honours a skip asked for while a possession is loading', async () => {
    const { player, status, disk } = await begin(10);
    void player.skipToEnd(); // the match itself is still being opened
    for (let i = 0; i < 20 && status() !== 'FINISHED'; i++) await new Promise((r) => setImmediate(r));
    expect(status()).toBe('FINISHED');
    expect(player.getView().feed).toEqual(disk.log);
  });

  it('skips to the end with a complete feed', async () => {
    const { player, status, disk, updates } = await begin(10);
    player.setSpeed(1);
    await watch(player, () => player.getView().feed.length >= 9);
    await player.skipToEnd();
    expect(status()).toBe('FINISHED');
    expect(player.getView().feed).toEqual(disk.log);
    expect(updates).toHaveLength(1);
  });

  it('reports a match that cannot be opened', async () => {
    const player = new LiveMatchPlayer({ start: () => Promise.reject(new Error('nope')) } as never, () => undefined);
    await new Promise((r) => setImmediate(r));
    expect(player.getView()).toMatchObject({ status: 'FAILED', error: 'nope' });
  });
});
