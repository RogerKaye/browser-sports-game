import type { Club, Fixture, WorldState } from '../../engine';
import { useApp } from '../../store';
import { KitDot } from './basics';

/** Home | score | away. Completed matches open their report. */
export function FixtureRow({ world, fixture, highlightId }: { world: WorldState; fixture: Fixture; highlightId?: string }) {
  const go = useApp((s) => s.go);
  const result = fixture.resultId ? world.results[fixture.resultId] : undefined;
  const side = (club: Club, align: string) => (
    <span className={`flex min-w-0 flex-1 items-center gap-2 ${align} ${club.id === highlightId ? 'font-semibold text-accent' : ''}`}>
      <KitDot club={club} />
      <span className="truncate sm:hidden">{club.shortName}</span>
      <span className="hidden truncate sm:inline">{club.name}</span>
    </span>
  );
  const content = (
    <>
      {side(world.clubs[fixture.homeClubId]!, 'flex-row-reverse text-right')}
      <span className={`w-14 shrink-0 rounded py-1 text-center font-semibold tabular-nums ${result ? 'bg-raised' : 'text-muted'}`}>
        {result ? `${result.homeGoals}-${result.awayGoals}` : 'v'}
      </span>
      {side(world.clubs[fixture.awayClubId]!, 'text-left')}
    </>
  );
  const style = 'flex min-h-12 w-full items-center gap-3 px-3 text-sm';
  return result
    ? <button type="button" className={`${style} hover:bg-raised`} onClick={() => go({ screen: 'match', id: fixture.id })}>{content}</button>
    : <div className={style}>{content}</div>;
}
