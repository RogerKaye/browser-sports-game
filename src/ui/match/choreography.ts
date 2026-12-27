import { FORMATIONS, toPitchCoords } from '../../engine';
import type { FormationId, MatchEvent, MatchStepResult, Mentality, Position, Width } from '../../engine';

/**
 * Turns match events into dot movement. Pure: no DOM, no canvas, no randomness.
 * Everyone follows their formation anchor, which shifts with the ball; only the one to three players
 * involved in an event leave it. All coordinates are on the engine's 0..100 home-perspective pitch.
 */

export type Side = 'HOME' | 'AWAY';
export interface Point { x: number; y: number }

/** A side as the pitch needs it: who stands in which formation slot (null after a dismissal). */
export interface TeamShape {
  formation: FormationId;
  mentality: Mentality;
  width: Width;
  slots: ReadonlyArray<string | null>;
}
export interface Shapes { HOME: TeamShape; AWAY: TeamShape }

export interface Pose {
  players: Record<string, Point>;
  ball: Point;
}
interface Keyframe extends Pose { t: number }

export interface Banner { text: 'GOAL!' | 'OWN GOAL!' | 'PENALTY!' | 'RED CARD!' | 'INJURY'; playerId: string | null; tone: 'good' | 'bad' }

/** What happens between keyframe `i` and `i + 1`. */
interface Segment {
  /** Peak height of the ball, 0 (rolling) to 1 (high cross). */
  lift: number;
  fastBall: boolean;
  carrierId: string | null;
  pulseId: string | null;
  banner: Banner | null;
}

export interface Clip {
  keyframes: Keyframe[];
  segments: Segment[];
  /** When each event starts, for feed, clock and score. */
  cues: Array<{ t: number; event: MatchEvent }>;
  duration: number;
}

export interface Scene {
  players: Array<Point & { id: string }>;
  ball: Point & { lift: number };
  carrierId: string | null;
  pulse: { id: string; progress: number } | null;
  banner: Banner | null;
}

const PITCH_LENGTH = 105;
const PITCH_WIDTH = 68;
/** Dots nearer than this (metres) would touch on a phone-sized pitch. */
export const MIN_GAP = 4.5;
const BESIDE = MIN_GAP / (PITCH_WIDTH / 100) + 0.1;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const other = (side: Side): Side => (side === 'HOME' ? 'AWAY' : 'HOME');
export const distance = (a: Point, b: Point): number =>
  Math.hypot(((a.x - b.x) * PITCH_LENGTH) / 100, ((a.y - b.y) * PITCH_WIDTH) / 100);

export function shapesOf(step: Pick<MatchStepResult, 'activeTactics' | 'activeLineups'>): Shapes {
  const shape = (key: 'home' | 'away'): TeamShape => {
    const { formation, mentality, width, lineupIds } = step.activeTactics[key];
    const on = new Set(step.activeLineups[key]);
    return { formation, mentality, width, slots: lineupIds.map((id) => (on.has(id) ? id : null)) };
  };
  return { HOME: shape('home'), AWAY: shape('away') };
}

const replaceId = (shapes: Shapes, from: string, to: string | null): Shapes => {
  const swap = (s: TeamShape): TeamShape => (s.slots.includes(from) ? { ...s, slots: s.slots.map((id) => (id === from ? to : id)) } : s);
  return { HOME: swap(shapes.HOME), AWAY: swap(shapes.AWAY) };
};

/** Who is on the pitch once these events have happened. */
export function applyShapeEvents(shapes: Shapes, events: readonly MatchEvent[]): Shapes {
  let next = shapes;
  for (const { type, primaryPlayerId: p, secondaryPlayerId: q } of events) {
    if (type === 'SUBSTITUTION' && p && q) next = replaceId(next, q, p);
    else if (type === 'RED_CARD' && p) next = replaceId(next, p, null);
  }
  return next;
}

// ------------------------------------------------------------------ team shape

type Phase = 'OPEN' | 'KICKOFF' | 'SET_PIECE' | 'PENALTY';

const MENTALITY_PUSH: Record<Mentality, number> = { PARK_THE_BUS: -4, DEFENSIVE: -2, BALANCED: 0, ATTACKING: 2, ALL_OUT_ATTACK: 4 };
const COMPACTNESS: Record<Width, number> = { NARROW: 0.72, NORMAL: 0.85, WIDE: 0.96 };
/** Attackers and defenders around the box at a corner or wide free kick, from the attackers' perspective. */
const BOX_RUNS: readonly Point[] = [{ x: 90, y: 42 }, { x: 90, y: 58 }, { x: 86, y: 50 }, { x: 84, y: 38 }, { x: 84, y: 62 }, { x: 78, y: 50 }];
const BOX_MARKS: readonly Point[] = [{ x: 94, y: 46 }, { x: 94, y: 55 }, { x: 91, y: 50 }, { x: 88, y: 38 }, { x: 88, y: 62 }, { x: 87, y: 45 }, { x: 87, y: 55 }, { x: 80, y: 44 }];
const AERIAL_ORDER: readonly Position[] = ['CB', 'ST', 'CAM', 'CDM', 'CM', 'LW', 'RW', 'LB', 'RB', 'GK'];

function anchors(shapes: Shapes, side: Side, ball: Point, inPossession: Side, phase: Phase): Record<string, Point> {
  const shape = shapes[side];
  const attacking = side === inPossession;
  const own = toPitchCoords(side, ball.x, ball.y); // the ball as this side sees it, attacking towards x = 100
  const out: Record<string, Point> = {};
  const outfield: Array<{ id: string; role: Position; at: Point }> = [];

  FORMATIONS[shape.formation].forEach((slot, i) => {
    const id = shape.slots[i];
    if (!id) return;
    if (slot.role === 'GK') {
      const line = phase === 'PENALTY' && !attacking ? 1.5 : 5 + 7 * (own.x / 100);
      out[id] = toPitchCoords(side, line, clamp(50 + (own.y - 50) * 0.35, 38, 62));
      return;
    }
    let x = slot.baseX;
    let y = slot.baseY;
    if (phase === 'KICKOFF') x = clamp(x * 0.58 + 3, 8, 46);
    else if (attacking) x = clamp(x + clamp(15 + 0.06 * own.x + MENTALITY_PUSH[shape.mentality], 12, 22), 14, 92);
    else {
      x = clamp(x - clamp(18 - 0.1 * own.x - MENTALITY_PUSH[shape.mentality], 8, 18), 11, 80);
      y = own.y + (y - own.y) * COMPACTNESS[shape.width];
    }
    outfield.push({ id, role: slot.role, at: { x, y } });
  });

  if (phase === 'SET_PIECE') {
    const spots = attacking ? BOX_RUNS : BOX_MARKS;
    outfield.sort((a, b) => AERIAL_ORDER.indexOf(a.role) - AERIAL_ORDER.indexOf(b.role));
    outfield.forEach((p, i) => {
      const spot = spots[i];
      if (spot) p.at = attacking ? spot : { x: 100 - spot.x, y: 100 - spot.y };
    });
  } else if (phase === 'PENALTY') {
    // Everyone but the taker and the keeper waits outside the box.
    for (const p of outfield) p.at.x = attacking ? Math.min(p.at.x, 80) : Math.max(p.at.x, 20);
  }
  for (const p of outfield) out[p.id] = toPitchCoords(side, p.at.x, p.at.y);
  return out;
}

const inBounds = (p: Point): Point => ({ x: clamp(p.x, 1, 99), y: clamp(p.y, 1.5, 98.5) });

/** Pushes players apart until no two dots touch. Pinned players (the event's actors) hold their ground. */
function spreadOut(players: Record<string, Point>, pinned: ReadonlySet<string>): void {
  const ids = Object.keys(players);
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const [idA, idB] = [ids[i]!, ids[j]!];
        const [a, b] = [players[idA]!, players[idB]!];
        const gap = distance(a, b);
        const [holdA, holdB] = [pinned.has(idA), pinned.has(idB)];
        if (gap >= MIN_GAP || (holdA && holdB)) continue;
        moved = true;
        // Coincident dots part along an angle fixed by their index, so the result never depends on chance.
        const angle = i * 2.4 + j;
        const ux = gap > 0.01 ? ((b.x - a.x) * PITCH_LENGTH) / 100 / gap : Math.cos(angle);
        const uy = gap > 0.01 ? ((b.y - a.y) * PITCH_WIDTH) / 100 / gap : Math.sin(angle);
        const push = MIN_GAP - gap + 0.05;
        const shift = (p: Point, metres: number): Point =>
          inBounds({ x: p.x + (ux * metres * 100) / PITCH_LENGTH, y: p.y + (uy * metres * 100) / PITCH_WIDTH });
        if (!holdA) players[idA] = shift(a, holdB ? -push : -push / 2);
        if (!holdB) players[idB] = shift(b, holdA ? push : push / 2);
      }
    }
    if (!moved) return;
  }
}

function makePose(shapes: Shapes, ball: Point, inPossession: Side, phase: Phase, actors: Record<string, Point>): Pose {
  const players = { ...anchors(shapes, 'HOME', ball, inPossession, phase), ...anchors(shapes, 'AWAY', ball, inPossession, phase) };
  const pinned = new Set<string>();
  for (const [id, at] of Object.entries(actors)) {
    if (!players[id]) continue; // no longer on the pitch
    players[id] = inBounds(at);
    pinned.add(id);
  }
  spreadOut(players, pinned);
  return { players, ball };
}

/** Both teams lined up for a kick-off. */
export const kickoffPose = (shapes: Shapes): Pose => makePose(shapes, { x: 50, y: 50 }, 'HOME', 'KICKOFF', {});

// ------------------------------------------------------------------ events

const SHOTS: ReadonlySet<string> = new Set(['SHOT_ON_TARGET', 'SHOT_OFF_TARGET', 'SHOT_BLOCKED', 'WOODWORK']);
/** Events that say nothing about where the ball is. */
const OFF_BALL: ReadonlySet<string> = new Set(['SUBSTITUTION', 'TACTIC_CHANGE', 'HALFTIME', 'FULLTIME', 'INJURY']);
/** The box stays crowded through these after a corner, free kick or penalty. */
const KEEPS_SET_PIECE: ReadonlySet<string> = new Set([...SHOTS, 'CROSS', 'SAVE', 'GOAL', 'CLEARANCE']);
const WON_BALL: ReadonlySet<string> = new Set(['TACKLE', 'INTERCEPTION', 'CLEARANCE', 'SAVE']);

const beside = (p: Point): Point => ({ x: p.x, y: p.y + (p.y < 50 ? BESIDE : -BESIDE) });

function nearest(pose: Record<string, Point>, ids: ReadonlyArray<string | null>, to: Point, skip: ReadonlyArray<string | null>): string | null {
  let best: string | null = null;
  for (const id of ids.slice(1)) { // slot 0 is the goalkeeper
    const at = id && !skip.includes(id) ? pose[id] : undefined;
    if (at && (best === null || distance(at, to) < distance(pose[best]!, to))) best = id;
  }
  return best;
}

/** Fits a pose to a changed team: a new player starts where the one they replace stood. */
export function syncPose(pose: Pose, before: Shapes, after: Shapes): Pose {
  const players: Record<string, Point> = {};
  const fallback = kickoffPose(after).players;
  for (const side of ['HOME', 'AWAY'] as const) {
    after[side].slots.forEach((id, i) => {
      if (id) players[id] = pose.players[id] ?? pose.players[before[side].slots[i] ?? ''] ?? fallback[id]!;
    });
  }
  return { players, ball: pose.ball };
}

export function buildClip(events: readonly MatchEvent[], start: Pose, shapesBefore: Shapes, shapesAfter: Shapes): Clip {
  let shapes = shapesBefore;
  let phase: Phase = 'OPEN';
  let setPieceSide: Side = 'HOME';
  const clip: Clip = { keyframes: [{ t: 0, ...start }], segments: [], cues: [], duration: 0 };
  const last = (): Keyframe => clip.keyframes[clip.keyframes.length - 1]!;
  const add = (pose: Pose, ms: number, segment: Partial<Segment> = {}): void => {
    clip.keyframes.push({ ...pose, t: last().t + ms });
    clip.segments.push({ lift: 0, fastBall: false, carrierId: null, pulseId: null, banner: null, ...segment });
  };
  const changeShapes = (next: Shapes): void => {
    // Swap identities in place so that the change itself takes no time.
    Object.assign(last(), syncPose(last(), shapes, next));
    shapes = next;
  };

  events.forEach((e, index) => {
    const from = { x: e.fromX, y: e.fromY };
    const to = { x: e.toX, y: e.toY };
    const [p, q] = [e.primaryPlayerId, e.secondaryPlayerId];
    const previous = events[index - 1]?.type;
    const cue = (): void => { clip.cues.push({ t: last().t, event: e }); };

    if (OFF_BALL.has(e.type)) {
      cue();
      if (e.type === 'SUBSTITUTION' && p && q) changeShapes(replaceId(shapes, q, p));
      const banner: Banner | null = e.type === 'INJURY' ? { text: 'INJURY', playerId: p, tone: 'bad' } : null;
      add(last(), e.type === 'INJURY' ? 900 : 400, { pulseId: e.type === 'INJURY' || e.type === 'SUBSTITUTION' ? p : null, banner });
      return;
    }

    if (e.type === 'KICKOFF') phase = 'KICKOFF';
    else if (e.type === 'PENALTY_AWARDED') { phase = 'PENALTY'; setPieceSide = e.side; }
    else if (e.type === 'CORNER' || (e.type === 'FREE_KICK' && toPitchCoords(e.side, to.x, to.y).x > 85)) { phase = 'SET_PIECE'; setPieceSide = e.side; }
    else if (!KEEPS_SET_PIECE.has(e.type)) phase = 'OPEN';

    // Who shapes up to attack before and after the event.
    const settled = phase === 'SET_PIECE' || phase === 'PENALTY';
    const holderBefore = settled ? setPieceSide : WON_BALL.has(e.type) || e.type === 'FOUL' || e.type.endsWith('_CARD') ? other(e.side) : e.side;
    const holderAfter = settled ? setPieceSide : e.type === 'FOUL' || e.type.endsWith('_CARD') ? other(e.side) : e.side;

    const deadBall = e.type === 'KICKOFF' || e.type === 'CORNER' || e.type === 'FREE_KICK' || e.type === 'PENALTY_AWARDED';
    const inNet = e.type === 'GOAL' && previous === 'SHOT_ON_TARGET';
    const cards = e.type === 'YELLOW_CARD' || e.type === 'RED_CARD';
    const ballStart = inNet || cards ? last().ball : from;
    const ballEnd = deadBall || inNet || cards ? ballStart : to;

    // --- actors when the event starts
    const at: Record<string, Point> = {};
    const defending = shapes[other(e.side)].slots;
    const keeper = defending[0] ?? null;
    const shot = SHOTS.has(e.type) || e.type === 'GOAL';
    const goalX = e.side === 'HOME' ? 98.5 : 1.5;
    if (q && (e.type === 'TACKLE' || e.type === 'FOUL')) {
      at[q] = ballStart;
      if (p) at[p] = beside(ballStart);
    } else {
      if (p) at[p] = inNet ? from : ballStart;
      if (q && e.type === 'DRIBBLE') at[q] = beside(ballStart);
    }
    if (shot && keeper && keeper !== p) at[keeper] = { x: goalX, y: clamp(50 + (from.y - 50) * 0.3, 45, 55) };
    if (e.type === 'PENALTY_AWARDED' && keeper) at[keeper] = { x: goalX, y: 50 };

    // --- bring the ball (and everyone else) to where the event starts
    const travel = distance(last().ball, ballStart);
    const setUp = makePose(shapes, ballStart, holderBefore, phase, at);
    if (!inNet && !cards) {
      const delivery = previous === 'CORNER' || previous === 'FREE_KICK' || travel > 35;
      const ms = deadBall ? 700 : travel < 1 && index > 0 ? 120 : clamp(180 + travel * 9, 250, 750);
      add(setUp, ms, { carrierId: p, lift: delivery ? 0.8 : 0 });
    }
    cue();

    // --- actors when it ends
    const end: Record<string, Point> = {};
    let ms = 650;
    let hold = 0;
    let lift = 0;
    let banner: Banner | null = null;
    let pulseId: string | null = null;
    let receiver: string | null = null;
    switch (e.type) {
      case 'PASS':
      case 'THROUGH_BALL':
        receiver = q ?? nearest(setUp.players, shapes[e.side].slots, to, [p]);
        if (receiver) end[receiver] = to;
        break;
      case 'DRIBBLE':
        if (p) end[p] = { x: to.x + (e.side === 'HOME' ? -1.5 : 1.5), y: to.y };
        if (q && p) end[q] = beside(end[p]!);
        break;
      case 'CROSS': {
        lift = 1;
        ms = 800;
        if (q) end[q] = to;
        const marker = nearest(setUp.players, defending, to, []);
        if (marker) end[marker] = beside(to);
        break;
      }
      case 'SHOT_ON_TARGET':
      case 'SHOT_OFF_TARGET':
      case 'WOODWORK':
        ms = 380;
        hold = e.type === 'SHOT_ON_TARGET' ? 0 : 350;
        lift = e.type === 'SHOT_OFF_TARGET' ? 0.5 : 0.25;
        if (p) end[p] = from;
        if (keeper) end[keeper] = { x: goalX, y: clamp(to.y, 42, 58) };
        break;
      case 'SHOT_BLOCKED':
        ms = 300;
        hold = 250;
        if (p) end[p] = from;
        if (q) end[q] = to;
        break;
      case 'SAVE':
        ms = 200;
        hold = 350;
        if (p) end[p] = to;
        break;
      case 'GOAL':
        ms = inNet ? 1200 : 500;
        hold = inNet ? 0 : 1000;
        pulseId = p;
        banner = { text: e.xg === undefined ? 'OWN GOAL!' : 'GOAL!', playerId: p, tone: 'good' };
        if (p) end[p] = from;
        // The beaten keeper stays down.
        if (inNet && keeper) end[keeper] = last().players[keeper] ?? { x: goalX, y: 50 };
        break;
      case 'CLEARANCE':
        lift = 0.9;
        if (p) end[p] = from;
        break;
      case 'TACKLE':
        ms = 450;
        if (p) end[p] = to;
        if (q) end[q] = beside(to);
        break;
      case 'INTERCEPTION':
        ms = 350;
        if (p) end[p] = to;
        break;
      case 'PENALTY_AWARDED':
        ms = 1000;
        banner = { text: 'PENALTY!', playerId: p, tone: 'good' };
        Object.assign(end, at);
        break;
      case 'RED_CARD':
        ms = 1100;
        pulseId = p;
        banner = { text: 'RED CARD!', playerId: p, tone: 'bad' };
        break;
      default: // KICKOFF, CORNER, FREE_KICK, FOUL, YELLOW_CARD: a short pause
        ms = 450;
        Object.assign(end, at);
    }
    const finish = cards ? { ...last() } : makePose(shapes, ballEnd, holderAfter, phase, end);
    const carrierId = e.type === 'TACKLE' ? q : p;
    add(finish, ms, { lift, fastBall: SHOTS.has(e.type) || e.type === 'GOAL', carrierId, pulseId, banner });
    if (hold > 0) add(finish, hold, { carrierId: receiver ?? null, pulseId, banner });
    if (e.type === 'RED_CARD' && p) changeShapes(replaceId(shapes, p, null));
  });

  changeShapes(shapesAfter);
  clip.duration = last().t;
  return clip;
}

/** A fast-forwarded possession: the block drifts towards where play ended up instead of racing after it. */
export function buildSkip(events: readonly MatchEvent[], start: Pose, before: Shapes, after: Shapes, ms = 90): Clip {
  const pose = syncPose(start, before, after);
  const lastOnBall = events.filter((e) => !OFF_BALL.has(e.type)).at(-1);
  const target = lastOnBall ? makePose(after, { x: lastOnBall.toX, y: lastOnBall.toY }, lastOnBall.side, 'OPEN', {}) : pose;
  const mix = (a: Point, b: Point): Point => ({ x: a.x + (b.x - a.x) * 0.2, y: a.y + (b.y - a.y) * 0.2 });
  const players: Record<string, Point> = {};
  for (const [id, p] of Object.entries(pose.players)) players[id] = mix(p, target.players[id] ?? p);
  spreadOut(players, new Set());
  return {
    keyframes: [{ t: 0, ...pose }, { t: ms, players, ball: mix(pose.ball, target.ball) }],
    segments: [{ lift: 0, fastBall: false, carrierId: null, pulseId: null, banner: null }],
    cues: events.map((event) => ({ t: 0, event })),
    duration: ms,
  };
}

/** Splits a possession into the part to skip and the part to show: two events of build-up, the highlights and their outcome. */
export function highlightWindow(events: readonly MatchEvent[]): { skipped: MatchEvent[]; shown: MatchEvent[]; rest: MatchEvent[] } | null {
  const first = events.findIndex((e) => e.isHighlight);
  if (first < 0) return null;
  const from = Math.max(0, first - 2);
  const to = events.findLastIndex((e) => e.isHighlight) + 2;
  return { skipped: events.slice(0, from), shown: events.slice(from, to), rest: events.slice(to) };
}

/** Puts a substitute into a clip that is already playing. */
export function replaceInClip(clip: Clip, outId: string, inId: string): void {
  for (const frame of clip.keyframes) {
    const at = frame.players[outId];
    if (!at) continue;
    frame.players = { ...frame.players, [inId]: at };
    delete frame.players[outId];
  }
}

// ------------------------------------------------------------------ playback

/** Monotone cubic interpolation: smooth through keyframes and never beyond them, so dots cannot leave the pitch. */
function interpolate(frames: readonly Keyframe[], i: number, t: number, value: (k: Keyframe) => number | undefined): number {
  const k = (n: number): { t: number; v: number } | null => {
    const frame = frames[n];
    const v = frame && value(frame);
    return frame && v !== undefined ? { t: frame.t, v } : null;
  };
  const a = k(i)!;
  const b = k(i + 1);
  if (!b || b.t <= a.t) return b?.v ?? a.v;
  const span = b.t - a.t;
  const slope = (b.v - a.v) / span;
  const tangent = (left: { t: number; v: number } | null, mid: { t: number; v: number }, right: { t: number; v: number } | null): number => {
    if (!left || !right || right.t <= mid.t || mid.t <= left.t) return 0;
    const s1 = (mid.v - left.v) / (mid.t - left.t);
    const s2 = (right.v - mid.v) / (right.t - mid.t);
    return s1 * s2 <= 0 ? 0 : Math.sign(s1) * Math.min(Math.abs(s1 + s2) / 2, 3 * Math.min(Math.abs(s1), Math.abs(s2)));
  };
  const u = clamp((t - a.t) / span, 0, 1);
  if (slope === 0) return a.v;
  const m0 = tangent(k(i - 1), a, b) * span;
  const m1 = tangent(a, b, k(i + 2)) * span;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a.v + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b.v + (u3 - u2) * m1;
}

export function sampleClip(clip: Clip, time: number): Scene {
  const { keyframes, segments } = clip;
  const t = clamp(time, 0, clip.duration);
  let i = 0;
  while (i < segments.length - 1 && keyframes[i + 1]!.t <= t) i++;
  const frame = keyframes[i]!;
  const next = keyframes[i + 1];
  const segment = segments[i];
  const players = Object.keys(frame.players)
    // The final keyframe decides who is still on once the clip has run out.
    .filter((id) => t < clip.duration || !next || next.players[id])
    .map((id) => ({
      id,
      x: interpolate(keyframes, i, t, (k) => k.players[id]?.x),
      y: interpolate(keyframes, i, t, (k) => k.players[id]?.y),
    }));
  if (!next || !segment) return { players, ball: { ...frame.ball, lift: 0 }, carrierId: null, pulse: null, banner: null };
  const u = next.t > frame.t ? (t - frame.t) / (next.t - frame.t) : 1;
  const eased = segment.fastBall ? 1 - (1 - u) ** 2 : u;
  return {
    players,
    ball: {
      x: frame.ball.x + (next.ball.x - frame.ball.x) * eased,
      y: frame.ball.y + (next.ball.y - frame.ball.y) * eased,
      lift: segment.lift * 4 * u * (1 - u),
    },
    carrierId: segment.carrierId,
    pulse: segment.pulseId ? { id: segment.pulseId, progress: u } : null,
    banner: segment.banner,
  };
}

export const finalPose = (clip: Clip): Pose => {
  const { players, ball } = clip.keyframes[clip.keyframes.length - 1]!;
  return { players, ball };
};
