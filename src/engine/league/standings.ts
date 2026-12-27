import type { Club, LeagueTableRow, MatchResult, WorldState } from '../types';

export function seasonResults(world: WorldState, competitionId: string, seasonNumber = world.seasonNumber): MatchResult[] {
  return Object.values(world.results).filter((r) => r.competitionId === competitionId && r.seasonNumber === seasonNumber);
}

/** Points → goal difference → goals for → head-to-head (mini-table among those still level) → name. */
export function computeStandings(
  clubIds: readonly string[],
  results: readonly MatchResult[],
  clubs: Record<string, Pick<Club, 'name'>>,
): LeagueTableRow[] {
  const rows = new Map<string, LeagueTableRow>(
    clubIds.map((clubId) => [clubId, {
      clubId, position: 0, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, goalDifference: 0,
      points: 0, form: [],
    }]),
  );
  const ordered = results.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const add = (row: LeagueTableRow, scored: number, conceded: number): void => {
    row.played++;
    row.goalsFor += scored;
    row.goalsAgainst += conceded;
    row.goalDifference = row.goalsFor - row.goalsAgainst;
    if (scored > conceded) { row.won++; row.points += 3; row.form.push('W'); }
    else if (scored === conceded) { row.drawn++; row.points += 1; row.form.push('D'); }
    else { row.lost++; row.form.push('L'); }
    if (row.form.length > 5) row.form.shift();
  };
  for (const r of ordered) {
    const home = rows.get(r.homeClubId);
    const away = rows.get(r.awayClubId);
    if (!home || !away) continue;
    add(home, r.homeGoals, r.awayGoals);
    add(away, r.awayGoals, r.homeGoals);
  }

  const primary = (a: LeagueTableRow, b: LeagueTableRow): number =>
    b.points - a.points || b.goalDifference - a.goalDifference || b.goalsFor - a.goalsFor;
  const table = [...rows.values()].sort(primary);
  const name = (r: LeagueTableRow): string => clubs[r.clubId]?.name ?? r.clubId;

  const sorted: LeagueTableRow[] = [];
  for (let i = 0; i < table.length; ) {
    let j = i + 1;
    while (j < table.length && primary(table[i] as LeagueTableRow, table[j] as LeagueTableRow) === 0) j++;
    const group = table.slice(i, j);
    if (group.length > 1) {
      const ids = new Set(group.map((r) => r.clubId));
      const h2h = new Map<string, number>(group.map((r) => [r.clubId, 0]));
      for (const r of ordered) {
        if (!ids.has(r.homeClubId) || !ids.has(r.awayClubId)) continue;
        const home = r.homeGoals > r.awayGoals ? 3 : r.homeGoals === r.awayGoals ? 1 : 0;
        const away = home === 3 ? 0 : home === 1 ? 1 : 3;
        h2h.set(r.homeClubId, (h2h.get(r.homeClubId) ?? 0) + home);
        h2h.set(r.awayClubId, (h2h.get(r.awayClubId) ?? 0) + away);
      }
      group.sort((a, b) => (h2h.get(b.clubId) ?? 0) - (h2h.get(a.clubId) ?? 0) || (name(a) < name(b) ? -1 : 1));
    }
    sorted.push(...group);
    i = j;
  }
  sorted.forEach((row, i) => { row.position = i + 1; });
  return sorted;
}

export function getLeagueTable(world: WorldState, competitionId: string): LeagueTableRow[] {
  const competition = world.competitions[competitionId];
  if (!competition) throw new Error(`Unknown competition ${competitionId}`);
  return computeStandings(competition.clubIds, seasonResults(world, competitionId), world.clubs);
}
