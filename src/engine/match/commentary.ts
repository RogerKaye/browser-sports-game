import type { MatchEvent, MatchEventType, Mentality } from '../types';

export interface CommentaryContext {
  club: string;
  primary: string;
  secondary: string;
  mentality: Mentality;
  homeName: string;
  awayName: string;
}

const score = (e: MatchEvent, c: CommentaryContext): string =>
  `${c.homeName} ${e.homeScoreAfter}-${e.awayScoreAfter} ${c.awayName}`;

type Line = (c: CommentaryContext, e: MatchEvent) => string;

const LINES: Record<MatchEventType, readonly Line[]> = {
  KICKOFF: [(c) => `${c.club} get us under way.`],
  PASS: [
    (c) => (c.secondary ? `${c.primary} finds ${c.secondary} in midfield.` : `${c.primary} moves it into the final third.`),
    (c) => (c.secondary ? `Tidy from ${c.primary}, forward to ${c.secondary}.` : `${c.primary} plays it forward.`),
  ],
  THROUGH_BALL: [(c) => `Through ball from ${c.primary} for ${c.secondary}!`, (c) => `${c.primary} slides ${c.secondary} in behind!`],
  DRIBBLE: [(c) => `${c.primary} drives past ${c.secondary}.`, (c) => `Lovely feet from ${c.primary}, away from ${c.secondary}.`],
  CROSS: [(c) => `${c.primary} swings it in towards ${c.secondary}.`, (c) => `Delivery from ${c.primary}, looking for ${c.secondary}.`],
  TACKLE: [(c) => `Strong tackle by ${c.primary} on ${c.secondary}.`, (c) => `${c.primary} wins it cleanly from ${c.secondary}.`],
  INTERCEPTION: [(c) => `${c.primary} reads it and cuts out the ball from ${c.secondary}.`],
  CLEARANCE: [(c) => `${c.primary} clears the danger.`, (c) => `Headed away by ${c.primary}.`],
  SHOT_ON_TARGET: [(c) => `${c.primary} shoots on target!`, (c) => `${c.primary} gets it on goal!`],
  SHOT_OFF_TARGET: [(c) => `${c.primary} fires wide.`, (c) => `Off target from ${c.primary}.`],
  SHOT_BLOCKED: [(c) => `${c.primary}'s effort is blocked by ${c.secondary}.`],
  SAVE: [(c) => `Saved by ${c.primary}!`, (c) => `${c.primary} keeps out ${c.secondary}!`],
  WOODWORK: [(c) => `${c.primary} hits the woodwork!`],
  GOAL: [
    (c, e) =>
      // Own goals are the only goals without an xG value.
      e.xg === undefined
        ? `OWN GOAL! ${c.primary} turns it into the wrong net. ${score(e, c)}.`
        : `GOAL! ${c.primary} for ${c.club}${c.secondary ? `, set up by ${c.secondary}` : ''}. ${score(e, c)}.`,
  ],
  FOUL: [(c) => `Foul by ${c.primary} on ${c.secondary}.`],
  YELLOW_CARD: [(c) => `Yellow card for ${c.primary}.`],
  RED_CARD: [(c) => `RED CARD! ${c.primary} is sent off, ${c.club} are down a player.`],
  CORNER: [(c) => `Corner to ${c.club}, ${c.primary} to take.`],
  FREE_KICK: [(c) => `Free kick to ${c.club}. ${c.primary} stands over it.`],
  PENALTY_AWARDED: [(c) => `PENALTY to ${c.club}! ${c.primary} steps up.`],
  INJURY: [(c) => `${c.primary} is down injured and cannot continue.`],
  SUBSTITUTION: [(c) => `${c.club} change: ${c.primary} on for ${c.secondary}.`],
  TACTIC_CHANGE: [(c) => `${c.club} adjust their approach (${c.mentality.toLowerCase().replaceAll('_', ' ')}).`],
  HALFTIME: [(c, e) => `Half-time: ${score(e, c)}.`],
  FULLTIME: [(c, e) => `Full-time: ${score(e, c)}.`],
};

/** Variants are chosen by event id, never by the RNG, so recording events cannot change a result. */
export function describeEvent(event: MatchEvent, context: CommentaryContext): string {
  const lines = LINES[event.type];
  return (lines[event.id % lines.length] as Line)(context, event);
}
