import type { WorldState } from '../types';
import { daysBetween } from '../calendar/dates';

export interface WindowStatus {
  open: boolean;
  name: 'SUMMER' | 'WINTER';
  /** Last day of the open window, or first day of the next one. */
  date: string;
  /** Days until `date`; 0 means today is the last day. */
  days: number;
}

/** The open transfer window, or the next one to open. Free agents can be signed at any time. */
export function transferWindow(world: WorldState): WindowStatus {
  const windows = world.competitions[world.activeCompetitionId]?.leagueConfig?.transferWindows ?? [];
  const today = world.currentDate;
  const year = Number(today.slice(0, 4));
  // The calendar stands still between seasons, so nothing can be traded then.
  if (world.seasonPhase !== 'OFFSEASON') {
    for (const w of windows) {
      const end = `${year}-${w.endDate}`;
      if (today >= `${year}-${w.startDate}` && today <= end) return { open: true, name: w.name, date: end, days: daysBetween(today, end) };
    }
  }
  const next = windows
    .flatMap((w) => [year, year + 1].map((y) => ({ name: w.name, date: `${y}-${w.startDate}` })))
    .filter((w) => w.date > today)
    .sort((a, b) => (a.date < b.date ? -1 : 1))[0];
  if (!next) throw new Error('The league has no transfer dates');
  return { open: false, ...next, days: daysBetween(today, next.date) };
}
