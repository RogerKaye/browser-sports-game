import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { getLeaders, getLeagueTable } from '../../engine';
import type { LeaderCategory, LeagueTableRow, WorldState } from '../../engine';
import { useApp } from '../../store';
import { myClub, nextFixture, useSubTab, useWorld } from '../../store/selectors';
import { Button, Card, Empty, FormChips, KitDot, Segmented } from '../components/basics';
import { FixtureRow } from '../components/FixtureRow';
import { AWARD_LABELS } from '../lib/labels';
import { formatDate, fullName, ordinal, signed } from '../lib/format';

type Tab = 'table' | 'fixtures' | 'leaders' | 'history';
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'table', label: 'Table' }, { value: 'fixtures', label: 'Fixtures' },
  { value: 'leaders', label: 'Leaders' }, { value: 'history', label: 'History' },
];

export function LeagueScreen() {
  const world = useWorld();
  const [tab, setTab] = useSubTab('league', TABS);
  const leagueId = myClub(world).leagueId;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{world.competitions[leagueId]?.name}</h1>
      <Segmented label="League view" options={TABS} value={tab} onChange={setTab} />
      {tab === 'table' && <StandingsTable world={world} rows={getLeagueTable(world, leagueId)} />}
      {tab === 'fixtures' && <Fixtures key={world.seasonNumber} world={world} leagueId={leagueId} />}
      {tab === 'leaders' && <Leaders world={world} leagueId={leagueId} />}
      {tab === 'history' && <History world={world} />}
    </div>
  );
}

function StandingsTable({ world, rows }: { world: WorldState; rows: LeagueTableRow[] }) {
  const go = useApp((s) => s.go);
  const mine = myClub(world).id;
  const relegation = rows.length - (world.competitions[myClub(world).leagueId]?.leagueConfig?.relegationSlots ?? 0);
  const zone = (pos: number): string =>
    pos === 1 ? 'border-l-solid' : pos <= 4 ? 'border-l-strong' : pos > relegation ? 'border-l-poor' : 'border-l-transparent';
  const cell = 'px-1.5 text-center sm:px-3';
  return (
    <>
      <div className="overflow-x-auto rounded-xl border border-line bg-panel">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-xs text-muted">
            <tr className="h-10">
              <th scope="col" className="w-9 font-medium"><span className="sr-only">Position</span></th>
              <th scope="col" className="text-left font-medium">Club</th>
              {[['P', 'Played'], ['W', 'Won'], ['D', 'Drawn'], ['L', 'Lost'], ['GD', 'Goal difference'], ['Pts', 'Points']].map(([s, full]) => (
                <th key={s} scope="col" title={full} className={`${cell} font-medium`}>{s}</th>
              ))}
              <th scope="col" className="hidden pr-3 text-right font-medium min-[430px]:table-cell">Form</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const club = world.clubs[r.clubId]!;
              return (
                <tr key={r.clubId} className={`border-t border-line ${r.clubId === mine ? 'bg-raised' : ''}`}>
                  <td className={`border-l-4 text-center text-muted ${zone(r.position)}`}>{r.position}</td>
                  <th scope="row" className="p-0 text-left font-medium">
                    <button type="button" aria-label={club.name} onClick={() => go({ screen: 'club', id: club.id })} className="flex min-h-11 w-full items-center gap-2 hover:text-accent">
                      <KitDot club={club} /><span className="sm:hidden">{club.shortName}</span><span className="hidden sm:inline">{club.name}</span>
                    </button>
                  </th>
                  <td className={cell}>{r.played}</td><td className={cell}>{r.won}</td><td className={cell}>{r.drawn}</td><td className={cell}>{r.lost}</td>
                  <td className={cell}>{signed(r.goalDifference)}</td><td className={`${cell} font-bold`}>{r.points}</td>
                  <td className="hidden pr-3 text-right min-[430px]:table-cell"><FormChips form={r.form} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <li><span className="mr-1.5 inline-block size-2.5 rounded-sm bg-solid" />Champions</li>
        <li><span className="mr-1.5 inline-block size-2.5 rounded-sm bg-strong" />European places</li>
        <li><span className="mr-1.5 inline-block size-2.5 rounded-sm bg-poor" />Relegation zone</li>
      </ul>
    </>
  );
}

function Fixtures({ world, leagueId }: { world: WorldState; leagueId: string }) {
  const mine = myClub(world).id;
  const all = Object.values(world.fixtures).filter((f) => f.competitionId === leagueId);
  const last = all.length > 0 ? Math.max(...all.map((f) => f.matchday)) : 1;
  const [matchday, setMatchday] = useState(() => nextFixture(world, mine)?.matchday ?? last);
  const shown = all.filter((f) => f.matchday === matchday);
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-3 flex items-center justify-between">
        <Button aria-label="Previous matchday" className="px-3" disabled={matchday <= 1} onClick={() => setMatchday(matchday - 1)}><ChevronLeft size={18} aria-hidden /></Button>
        <p className="text-center tabular-nums"><span className="block font-semibold">Matchday {matchday}</span><span className="text-sm text-muted">{shown[0] && formatDate(shown[0].date)}</span></p>
        <Button aria-label="Next matchday" className="px-3" disabled={matchday >= last} onClick={() => setMatchday(matchday + 1)}><ChevronRight size={18} aria-hidden /></Button>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
        {shown.map((f) => <li key={f.id}><FixtureRow world={world} fixture={f} highlightId={mine} /></li>)}
      </ul>
    </div>
  );
}

const CATEGORIES: Array<{ value: LeaderCategory; label: string }> = [
  { value: 'goals', label: 'Goals' }, { value: 'assists', label: 'Assists' }, { value: 'cleanSheets', label: 'Clean sheets' },
  { value: 'rating', label: 'Rating' }, { value: 'xg', label: 'xG' },
];

function Leaders({ world, leagueId }: { world: WorldState; leagueId: string }) {
  const go = useApp((s) => s.go);
  const [category, setCategory] = useState<LeaderCategory>('goals');
  const rows = getLeaders(world, leagueId, category, 15);
  const digits = category === 'rating' ? 2 : category === 'xg' ? 1 : 0;
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <Segmented label="Statistic" options={CATEGORIES} value={category} onChange={setCategory} />
      {rows.length === 0 ? <Card><Empty>Leaders appear after the first matches.</Empty></Card> : (
        <ol className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
          {rows.map((r, i) => {
            const p = world.players[r.playerId]!;
            const club = world.clubs[r.clubId]!;
            return (
              <li key={r.playerId}>
                <button type="button" onClick={() => go({ screen: 'player', id: p.id })} className="flex min-h-12 w-full items-center gap-3 px-3 text-left text-sm hover:bg-raised">
                  <span className="w-5 text-right tabular-nums text-muted">{i + 1}</span>
                  <KitDot club={club} />
                  <span className="min-w-0 flex-1 truncate">{fullName(p)} <span className="text-muted">{club.shortName}</span></span>
                  <span className="font-bold tabular-nums">{r.value.toFixed(digits)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function ManagerCareer({ world }: { world: WorldState }) {
  const manager = world.managers[world.humanManagerId];
  if (!manager || manager.careerHistory.length === 0) return null;
  const cell = 'px-1.5 py-2 text-center';
  return (
    <Card title={`${manager.name}'s career`} className="md:col-span-2">
      <table className="w-full text-sm tabular-nums">
        <thead className="text-xs text-muted">
          <tr>{['Season', 'Club', 'W', 'D', 'L', 'Finish'].map((h, i) => <th key={h} scope="col" className={`${cell} font-medium ${i === 1 ? 'text-left' : ''}`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {manager.careerHistory.slice().reverse().map((s) => (
            <tr key={s.seasonNumber} className="border-t border-line">
              <td className={cell}>{s.seasonNumber}</td><td className={`${cell} text-left`}>{s.clubName}</td>
              <td className={cell}>{s.wins}</td><td className={cell}>{s.draws}</td><td className={cell}>{s.losses}</td>
              <td className={`${cell} font-semibold ${s.finalPosition === 1 ? 'text-solid' : ''}`}>{ordinal(s.finalPosition)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-sm text-muted">Reputation {manager.reputation} · {manager.trophies.length === 0 ? 'No trophies yet' : `Trophies: ${manager.trophies.join(', ')}`}</p>
    </Card>
  );
}

function History({ world }: { world: WorldState }) {
  if (world.seasonArchives.length === 0) return <Card><Empty>Finished seasons will be listed here.</Empty></Card>;
  const mine = myClub(world).id;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <ManagerCareer world={world} />
      {world.seasonArchives.slice().reverse().map((a) => {
        const champion = world.clubs[a.championClubId]!;
        const own = a.table.find((r) => r.clubId === mine);
        return (
          <Card key={`${a.competitionId}-${a.seasonNumber}`} title={`Season ${a.seasonNumber}`}>
            <p className="flex items-center gap-2 font-semibold"><KitDot club={champion} />{champion.name}<span className="font-normal text-muted">{a.table[0]?.points} pts</span></p>
            {own && <p className="mt-1 text-sm text-muted">You finished {ordinal(own.position)} with {own.points} pts</p>}
            <dl className="mt-3 space-y-1.5 text-sm">
              {a.awards.map((w) => (
                <div key={w.title} className="flex justify-between gap-3">
                  <dt className="text-muted">{AWARD_LABELS[w.title]}</dt>
                  <dd className="text-right tabular-nums">{w.playerName} · {w.value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        );
      })}
    </div>
  );
}
