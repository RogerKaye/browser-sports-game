import { ChevronRight, FastForward, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { buildSeasonArchive, expiringPlayers, getLeaders, getLeagueTable, wageAsk } from '../../engine';
import type { Player, WorldState } from '../../engine';
import { sim, useApp } from '../../store';
import { clubFixtures, myClub, nextAction, nextFixture, squadOf, useWorld } from '../../store/selectors';
import { Button, Card, Empty, FormChips, KitDot, PosTag, RatingBadge } from '../components/basics';
import { ContractDialog } from '../components/Deals';
import { AWARD_LABELS } from '../lib/labels';
import { formatDate, fullName, money, ordinal, shortName } from '../lib/format';

export function HomeScreen() {
  const world = useWorld();
  const offseason = world.seasonPhase === 'OFFSEASON';
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="min-w-0 space-y-4 lg:col-span-2">
        {offseason ? <SeasonSummary world={world} /> : <NextMatch world={world} />}
        {!offseason && <SimControls />}
        <News world={world} />
      </div>
      <div className="min-w-0 space-y-4">
        <QuickGlance world={world} />
        <Alerts world={world} />
        <Button variant="ghost" className="w-full lg:hidden" onClick={() => useApp.getState().navigate({ saveId: null })}>
          <FolderOpen size={18} aria-hidden /> Manage saves
        </Button>
      </div>
    </div>
  );
}

function PrimaryAction({ world }: { world: WorldState }) {
  const busy = useApp((s) => s.pendingOp !== null);
  const action = nextAction(world);
  return <Button variant="primary" className="mt-4 min-h-12 w-full text-base" disabled={busy} onClick={() => void action.run()}>{action.label}</Button>;
}

function NextMatch({ world }: { world: WorldState }) {
  const busy = useApp((s) => s.pendingOp !== null);
  const club = myClub(world);
  const fixture = nextFixture(world, club.id);
  if (!fixture) {
    return (
      <Card title="Season nearly over">
        <p className="text-sm text-muted">Your matches are done. Finish the season to see the final table.</p>
        <PrimaryAction world={world} />
      </Card>
    );
  }
  const home = fixture.homeClubId === club.id;
  const opponent = world.clubs[home ? fixture.awayClubId : fixture.homeClubId]!;
  const table = getLeagueTable(world, fixture.competitionId);
  const row = (id: string) => table.find((r) => r.clubId === id)!;
  const total = clubFixtures(world, club.id).length;
  const started = row(club.id).played > 0;
  return (
    <Card>
      <p className="text-sm tabular-nums text-muted">
        Matchday {fixture.matchday}/{total} · {fixture.date === world.currentDate ? 'Today' : formatDate(fixture.date)}
      </p>
      <div className="mt-3 flex items-center gap-3">
        <KitDot club={opponent} size={40} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold">{opponent.name}</h1>
          <p className="text-sm text-muted">{home ? 'Home' : 'Away'}{started && ` · ${ordinal(row(opponent.id).position)} in the league`}</p>
        </div>
      </div>
      {started && (
        <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <div><dt className="mb-1 text-muted">Your form</dt><dd><FormChips form={row(club.id).form} /></dd></div>
          <div><dt className="mb-1 text-muted">Their form</dt><dd><FormChips form={row(opponent.id).form} /></dd></div>
        </dl>
      )}
      <PrimaryAction world={world} />
      {fixture.date === world.currentDate && (
        <Button className="mt-2 w-full" disabled={busy} onClick={() => void useApp.getState().quickSimMatch()}>Quick Sim</Button>
      )}
    </Card>
  );
}

function SimControls() {
  const busy = useApp((s) => s.pendingOp !== null);
  const { simDay, simMonth, simSeason } = useApp.getState();
  const options = [['Day', simDay], ['Month', simMonth], ['Season', simSeason]] as const;
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Simulate ahead">
      <FastForward size={18} className="shrink-0 text-muted" aria-hidden />
      {options.map(([label, action]) => (
        <Button key={label} className="flex-1 px-2" disabled={busy} aria-label={`Sim ${label.toLowerCase()}`} onClick={() => void action()}>
          {label === 'Day' ? 'Sim 1 day' : label === 'Month' ? '1 month' : 'Season'}
        </Button>
      ))}
    </div>
  );
}

function SeasonSummary({ world }: { world: WorldState }) {
  const go = useApp((s) => s.go);
  const club = myClub(world);
  const archive = buildSeasonArchive(world, club.leagueId);
  const mine = archive.table.find((r) => r.clubId === club.id)!;
  const champion = world.clubs[archive.championClubId]!;
  return (
    <Card>
      <p className="text-sm text-muted">Season {world.seasonNumber} complete</p>
      <h1 className="mt-1 text-xl font-bold">You finished {ordinal(mine.position)}</h1>
      <p className="mt-1 text-sm text-muted">
        {mine.points} points, {mine.won} wins. The board expected {ordinal(club.expectedFinish)}.
      </p>
      <p className="mt-3 flex items-center gap-2 font-medium"><KitDot club={champion} /> {champion.name} are champions</p>
      <ul className="mt-3 divide-y divide-line">
        {archive.awards.map((a) => (
          <li key={a.title}>
            <button type="button" className="flex min-h-11 w-full items-center gap-2 py-1 text-left text-sm hover:text-accent" onClick={() => go({ screen: 'player', id: a.playerId })}>
              <span className="min-w-0 flex-1"><span className="block text-xs text-muted">{AWARD_LABELS[a.title]}</span><span className="block truncate">{a.playerName}</span></span>
              <span className="font-semibold tabular-nums">{a.value}</span>
            </button>
          </li>
        ))}
      </ul>
      <ExpiringContracts world={world} />
      <PrimaryAction world={world} />
    </Card>
  );
}

/** Last chance to keep players: whoever is still on this list leaves when the new season starts. */
function ExpiringContracts({ world }: { world: WorldState }) {
  const [renewing, setRenewing] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const deal = useApp((s) => s.deal);
  const busy = useApp((s) => s.pendingOp !== null);
  const club = myClub(world);
  const players = expiringPlayers(world, club);
  const player = renewing === null ? undefined : world.players[renewing];
  const { wageBudgetWeekly, currentWagesWeekly } = club.finances;
  const renewAll = async (): Promise<void> => {
    const result = await deal(() => sim.call('renewExpiring'));
    setRefused(result.ok ? null : result.message);
  };
  return (
    <section id="expiring" className="mt-4 rounded-lg border border-line p-3">
      <h2 className="text-sm font-semibold">Expiring contracts</h2>
      {players.length === 0 ? <p className="mt-1 text-sm text-muted">Every contract is settled for next season.</p> : (
        <>
          <p className="mt-1 text-sm text-muted">These players leave unless you renew. Wage budget left: <span className="tabular-nums">{money(wageBudgetWeekly - currentWagesWeekly)}</span> a week.</p>
          <ul className="mt-2 divide-y divide-line">
            {players.map((p) => (
              <li key={p.id} className="flex min-h-14 items-center gap-2">
                <PosTag position={p.primaryPosition} />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block truncate font-medium">{shortName(p)}</span>
                  <span className="block whitespace-nowrap text-xs tabular-nums text-muted">{p.age} yrs · asks {money(wageAsk(club, p))}</span>
                </span>
                <RatingBadge value={p.ovr} />
                <Button className="px-3" disabled={busy} aria-label={`Renew ${fullName(p)}`} onClick={() => setRenewing(p.id)}>Renew</Button>
              </li>
            ))}
          </ul>
          {refused && <p role="status" className="mt-2 text-sm font-medium text-solid">{refused}</p>}
          <Button className="mt-2 w-full" disabled={busy} onClick={() => void renewAll()}>Renew all at asked wages</Button>
        </>
      )}
      {player && <ContractDialog world={world} player={player} onClose={() => setRenewing(null)} />}
    </section>
  );
}

function GlanceRow({ label, value, onClick }: { label: string; value: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-12 w-full items-center gap-2 text-left hover:text-accent">
      <span className="flex-1 text-sm text-muted">{label}</span>
      <span className="min-w-0 truncate font-semibold tabular-nums">{value}</span>
      <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
    </button>
  );
}

function QuickGlance({ world }: { world: WorldState }) {
  const go = useApp((s) => s.go);
  const club = myClub(world);
  const row = getLeagueTable(world, club.leagueId).find((r) => r.clubId === club.id)!;
  const top = squadOf(world, club).sort((a, b) => b.seasonStats.goals - a.seasonStats.goals)[0];
  const leader = getLeaders(world, club.leagueId, 'goals', 1)[0];
  const leaderPlayer = leader && world.players[leader.playerId];
  return (
    <Card title="At a glance" className="[&_button]:border-t [&_button]:border-line [&_button:first-of-type]:border-0">
      <GlanceRow label="League position" value={row.played ? `${ordinal(row.position)} · ${row.points} pts` : 'Not started'} onClick={() => go({ screen: 'league' })} />
      <GlanceRow label="Board target" value={ordinal(club.expectedFinish)} onClick={() => go({ screen: 'league' })} />
      {top && top.seasonStats.goals > 0 && (
        <GlanceRow label="Top scorer" value={`${shortName(top)} · ${top.seasonStats.goals}`} onClick={() => go({ screen: 'player', id: top.id })} />
      )}
      {leader && leaderPlayer && (
        <GlanceRow label="League top scorer" value={`${shortName(leaderPlayer)} · ${leader.value}`} onClick={() => go({ screen: 'player', id: leader.playerId })} />
      )}
    </Card>
  );
}

function Alerts({ world }: { world: WorldState }) {
  const go = useApp((s) => s.go);
  const club = myClub(world);
  const squad = squadOf(world, club);
  const starting = new Set(club.tactics.lineupIds);
  const alerts: Array<{ player: Player; text: string }> = [
    ...squad.filter((p) => p.injury).map((player) => ({ player, text: `${player.injury!.name}, ${player.injury!.daysRemaining} days` })),
    ...squad.filter((p) => p.suspension).map((player) => ({ player, text: `Suspended for ${player.suspension!.matchesRemaining === 1 ? '1 match' : `${player.suspension!.matchesRemaining} matches`}` })),
    ...squad.filter((p) => starting.has(p.id) && !p.injury && p.fitness < 75).map((player) => ({ player, text: `Starter at ${Math.round(player.fitness)}% fitness` })),
  ];
  const expiring = squad.filter((p) => p.contract.yearsRemaining <= 1).length;
  return (
    <Card title="Squad alerts">
      {alerts.length === 0 && expiring === 0 && <Empty>Everyone is fit and available.</Empty>}
      <ul className="divide-y divide-line">
        {alerts.map(({ player, text }) => (
          <li key={`${player.id}-${text}`}>
            <button type="button" className="min-h-12 w-full py-1 text-left text-sm hover:text-accent" onClick={() => go({ screen: 'player', id: player.id })}>
              <span className="block truncate font-medium">{fullName(player)}</span>
              <span className="block text-xs text-muted">{text}</span>
            </button>
          </li>
        ))}
      </ul>
      {expiring > 0 && (
        <p className="mt-2 text-sm text-muted">{expiring === 1 ? '1 contract runs' : `${expiring} contracts run`} out this season. Renew on the player's profile, or after the last match.</p>
      )}
    </Card>
  );
}

function News({ world }: { world: WorldState }) {
  const items = world.news.slice(-8).reverse();
  return (
    <Card title="News">
      {items.length === 0 && <Empty>Results, injuries and awards will appear here.</Empty>}
      <ul className="divide-y divide-line">
        {items.map((n) => (
          <li key={n.id} className="py-2.5 first:pt-0 last:pb-0">
            <p className="text-sm font-medium">{n.headline}</p>
            <p className="mt-0.5 text-xs text-muted">{formatDate(n.date)} · {n.body}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
