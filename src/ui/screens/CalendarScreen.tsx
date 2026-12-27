import type { Fixture } from '../../engine';
import { clubFixtures, myClub, nextFixture, useWorld } from '../../store/selectors';
import { FixtureRow } from '../components/FixtureRow';
import { formatDate, formatMonth } from '../lib/format';

export function CalendarScreen() {
  const world = useWorld();
  const club = myClub(world);
  const next = nextFixture(world, club.id);
  const months = new Map<string, Fixture[]>();
  for (const f of clubFixtures(world, club.id)) {
    const key = f.date.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), f]);
  }
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-xl font-bold">Calendar</h1>
      {[...months].map(([month, fixtures]) => (
        <section key={month}>
          <h2 className="mb-2 text-sm font-semibold">{formatMonth(`${month}-01`)}</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {fixtures.map((f) => (
              <li key={f.id} className={f === next ? 'bg-raised' : ''}>
                <p className="px-3 pt-2 text-center text-xs tabular-nums text-muted">
                  {formatDate(f.date)} · Matchday {f.matchday}{f === next && ' · Next'}
                </p>
                <FixtureRow world={world} fixture={f} highlightId={club.id} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
