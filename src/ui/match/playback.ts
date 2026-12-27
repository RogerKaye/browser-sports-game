import type { MatchEvent, MatchStepResult, TacticsPatch } from '../../engine';
import type { LiveChange, LiveUpdate, WorldUpdate } from '../../worker/handler';
import { applyShapeEvents, buildClip, buildSkip, finalPose, highlightWindow, kickoffPose, replaceInClip, sampleClip, shapesOf, syncPose } from './choreography';
import type { Banner, Clip, Pose, Scene, Shapes } from './choreography';

export type Speed = 1 | 4 | 8 | 'HIGHLIGHTS';
export type LiveStatus = 'LOADING' | 'PLAYING' | 'PAUSED' | 'HALFTIME' | 'FINISHED' | 'FAILED';

/** The commands a live match needs; the app passes the worker, tests pass the API directly. */
export interface LiveApi {
  start(): Promise<LiveUpdate>;
  step(): Promise<LiveUpdate>;
  finish(): Promise<LiveUpdate>;
  tactics(patch: TacticsPatch): Promise<LiveChange>;
  substitute(outId: string, inId: string): Promise<LiveChange>;
}

export interface LiveView {
  status: LiveStatus;
  error: string | null;
  speed: Speed;
  /** True once the second half kicks off so the pitch switches ends. */
  secondHalf: boolean;
  /** What the viewer has seen so far; the engine is up to one possession ahead. */
  minute: number;
  stoppageMinute: number;
  homeScore: number;
  awayScore: number;
  feed: MatchEvent[];
  banner: Banner | null;
  /** Stats, ratings and line-ups as of the last fully shown possession. Null until the match has loaded. */
  step: MatchStepResult | null;
}

/**
 * Steps the match one possession at a time and plays each one as an animated clip. The next possession
 * is only requested once the current one has been shown, so a change made now counts from the next one.
 */
export class LiveMatchPlayer {
  private view: LiveView = {
    status: 'LOADING', error: null, speed: 'HIGHLIGHTS', secondHalf: false, minute: 0, stoppageMinute: 0, homeScore: 0, awayScore: 0,
    feed: [], banner: null, step: null,
  };
  private readonly listeners = new Set<() => void>();
  private latest: MatchStepResult | null = null;
  private shapes: Shapes | null = null;
  private pose: Pose | null = null;
  private clips: Array<{ clip: Clip; highlight: boolean }> = [];
  private time = 0;
  private cue = 0;
  private busy = false;
  private closed = false;
  /** Skip was asked for while a request was running; it follows as soon as that is done. */
  private pendingSkip = false;

  constructor(private readonly api: LiveApi, private readonly onWorld: (update: WorldUpdate) => void) {
    void this.guard(async () => {
      const { step } = await api.start();
      this.latest = step;
      this.shapes = shapesOf(step);
      this.pose = kickoffPose(this.shapes);
      this.set({ status: 'PLAYING', step, minute: 0 });
    });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getView = (): LiveView => this.view;

  /** Stops playback for good; late answers are ignored. */
  close(): void {
    this.closed = true;
    this.listeners.clear();
  }

  setSpeed(speed: Speed): void {
    this.set({ speed, status: this.view.status === 'PAUSED' ? 'PLAYING' : this.view.status });
  }
  togglePause(): void {
    if (this.view.status === 'PLAYING') this.set({ status: 'PAUSED' });
    else if (this.view.status === 'PAUSED') this.set({ status: 'PLAYING' });
  }
  startSecondHalf(): void {
    if (this.view.status === 'HALFTIME' && this.shapes) {
      this.pose = kickoffPose(this.shapes);
      this.set({ status: 'PLAYING', secondHalf: true });
    }
  }

  /** Moves playback on by `ms` of real time and returns what the pitch should show. */
  frame(ms: number): Scene | null {
    if (!this.pose) return null;
    const current = this.clips[0];
    if (!current) {
      if (this.view.status === 'PLAYING') void this.next();
      return { players: Object.entries(this.pose.players).map(([id, p]) => ({ id, ...p })), ball: { ...this.pose.ball, lift: 0 }, carrierId: null, pulse: null, banner: null };
    }
    if (this.view.status === 'PLAYING') {
      const { speed } = this.view;
      // Switching to highlights in the middle of an ordinary possession hurries through the rest of it.
      this.time += ms * (speed === 'HIGHLIGHTS' ? (current.highlight ? 1 : 8) : speed);
      this.showCues(current.clip);
    }
    const scene = sampleClip(current.clip, this.time);
    if (scene.banner?.text !== this.view.banner?.text || scene.banner?.playerId !== this.view.banner?.playerId) this.set({ banner: scene.banner });
    if (this.time >= current.clip.duration) this.endClip(current.clip);
    return scene;
  }

  async changeTactics(patch: TacticsPatch): Promise<string | null> {
    return this.change(() => this.api.tactics(patch));
  }

  async substitute(outId: string, inId: string): Promise<string | null> {
    return this.change(() => this.api.substitute(outId, inId), () => {
      for (const { clip } of this.clips) replaceInClip(clip, outId, inId);
    });
  }

  /** Jumps to the final whistle. */
  async skipToEnd(): Promise<void> {
    if (this.closed || this.view.status === 'FINISHED' || this.view.status === 'FAILED') return;
    if (this.busy) {
      this.pendingSkip = true;
      return;
    }
    if (!this.latest) return;
    if (!this.latest.done) {
      await this.guard(async () => {
        const { step, update } = await this.api.finish();
        this.latest = step;
        if (update && !this.closed) this.onWorld(update);
        this.set({ feed: [...this.view.feed, ...this.unseen(), ...step.events] });
      });
      if (!this.latest.done) return; // failed
    } else {
      this.set({ feed: [...this.view.feed, ...this.unseen()] });
    }
    this.clips = [];
    this.shapes = shapesOf(this.latest);
    this.pose = kickoffPose(this.shapes);
    this.showStep();
    this.set({ status: 'FINISHED', secondHalf: true, banner: null });
  }

  // ---------------------------------------------------------------- internals

  private set(patch: Partial<LiveView>): void {
    if (this.closed) return;
    this.view = { ...this.view, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** Runs one request at a time; an engine failure ends the match view. */
  private async guard(job: () => Promise<void>): Promise<void> {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      await job();
    } catch (e) {
      this.set({ status: 'FAILED', error: e instanceof Error ? e.message : String(e) });
    } finally {
      this.busy = false;
      if (this.pendingSkip) {
        this.pendingSkip = false;
        void this.skipToEnd();
      }
    }
  }

  private next(): Promise<void> {
    return this.guard(async () => {
      const { step, update } = await this.api.step();
      // The result is already stored at this point, even if the viewer has just left.
      if (update) this.onWorld(update);
      if (this.closed || !this.pose || !this.shapes) return;
      this.latest = step;
      const before = this.shapes;
      const after = shapesOf(step);
      const window = this.view.speed === 'HIGHLIGHTS' ? highlightWindow(step.events) : null;
      this.time = 0;
      this.cue = 0;
      if (this.view.speed !== 'HIGHLIGHTS') {
        this.clips = [{ clip: buildClip(step.events, this.pose, before, after), highlight: false }];
      } else if (!window) {
        this.clips = [{ clip: buildSkip(step.events, this.pose, before, after), highlight: true }];
      } else {
        // A change made just before the highlight must already show in it.
        const mid = applyShapeEvents(before, window.skipped);
        const lead = window.skipped.length > 0 ? buildSkip(window.skipped, this.pose, before, mid) : null;
        const shown = buildClip(window.shown, lead ? finalPose(lead) : this.pose, mid, after);
        const tail = window.rest.length > 0 ? buildSkip(window.rest, finalPose(shown), after, after) : null;
        this.clips = [lead, shown, tail].filter((clip) => clip !== null).map((clip) => ({ clip, highlight: true }));
      }
      this.shapes = after;
    });
  }

  private showCues(clip: Clip): void {
    const from = this.cue;
    while (this.cue < clip.cues.length && clip.cues[this.cue]!.t <= this.time) this.cue++;
    if (this.cue === from) return;
    const events = clip.cues.slice(from, this.cue).map((c) => c.event);
    const last = events[events.length - 1]!;
    this.set({
      feed: [...this.view.feed, ...events], minute: last.minute, stoppageMinute: last.stoppageMinute,
      homeScore: last.homeScoreAfter, awayScore: last.awayScoreAfter,
    });
  }

  /** Events of the current possession that have not been shown yet. */
  private unseen(): MatchEvent[] {
    return this.clips.flatMap(({ clip }, i) => clip.cues.slice(i === 0 ? this.cue : 0).map((c) => c.event));
  }

  private showStep(): void {
    const step = this.latest!;
    this.set({ step, minute: step.minute, stoppageMinute: step.stoppageMinute, homeScore: step.homeScore, awayScore: step.awayScore });
  }

  private endClip(clip: Clip): void {
    this.time = Number.MAX_VALUE; // whatever is left of the cues
    this.showCues(clip);
    this.time = 0;
    this.cue = 0;
    this.pose = finalPose(clip);
    this.clips.shift();
    if (this.clips.length > 0) return;
    this.showStep();
    if (this.latest!.done) this.set({ status: 'FINISHED' });
    else if (this.latest!.period === 'HALFTIME') this.set({ status: 'HALFTIME' });
  }

  private async change(call: () => Promise<LiveChange>, applied?: () => void): Promise<string | null> {
    if (this.closed || !this.latest || this.latest.done) return 'The match is over';
    try {
      const { ok, error, step } = await call();
      if (this.closed) return null;
      if (!ok) return error ?? 'That change is not possible';
      applied?.();
      const before = this.shapes!;
      this.latest = { ...step, events: this.latest.events };
      this.shapes = shapesOf(step);
      this.pose = syncPose(this.pose!, before, this.shapes);
      const { activeTactics, activeLineups, activeStamina, subsRemaining, redCardedIds } = step;
      // Adds the newcomer; everyone else keeps the rating the viewer has seen.
      const ratings = { ...step.ratings, ...this.view.step!.ratings };
      // Only what the change touched: the score and stats may not have been shown yet.
      this.set({ step: { ...this.view.step!, activeTactics, activeLineups, activeStamina, subsRemaining, redCardedIds, ratings } });
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }
}
