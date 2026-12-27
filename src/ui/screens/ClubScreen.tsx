import { getLeagueTable } from '../../engine';
import { squadOf, useWorld } from '../../store/selectors';
import { Empty, KitDot } from '../components/basics';
import { BackButton } from '../components/BackButton';
import { PlayerTable } from '../components/PlayerTables';
import { ordinal } from '../lib/format';

export function ClubScreen({ clubId }: { clubId: string }) {
  const world = useWorld();
  const club = world.clubs[clubId];
  if (!club) return <><BackButton /><Empty>This club does not exist.</Empty></>;
  const row = getLeagueTable(world, club.leagueId).find((r) => r.clubId === clubId);
  return (
    <div className="space-y-4">
      <BackButton />
      <div className="flex items-center gap-3">
        <KitDot club={club} size={40} />
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold">{club.name}</h1>
          <p className="text-sm text-muted">
            {row && row.played > 0 && `${ordinal(row.position)} · `}{club.stadiumName}, {club.stadiumCapacity.toLocaleString('en-GB')} seats
          </p>
        </div>
      </div>
      <PlayerTable players={squadOf(world, club)} view="attributes" />
    </div>
  );
}
