import { useState } from 'react';
import type { AttributeKey, Player, PlayerSeasonStats } from '../../engine';
import { useApp } from '../../store';
import { useWorld } from '../../store/selectors';
import { BackButton } from '../components/BackButton';
import { Bar, Card, Empty, KitDot, RatingBadge, Segmented, StatusBadges } from '../components/basics';
import { PlayerActions } from '../components/Deals';
import { ATTRIBUTE_LABELS } from '../components/PlayerTables';
import { fullName, money, ratingColor } from '../lib/format';

const GROUPS: Array<[string, AttributeKey[]]> = [
  ['Physical', ['pace', 'stamina', 'strength', 'agility']],
  ['Technical', ['finishing', 'longShots', 'heading', 'passing', 'crossing', 'dribbling', 'tackling', 'setPieces']],
  ['Mental', ['vision', 'positioning', 'decisions']],
  ['Goalkeeping', ['reflexes', 'handling']],
];
const FEET = { L: 'Left foot', R: 'Right foot', BOTH: 'Both feet' };

export function PlayerScreen({ playerId }: { playerId: string }) {
  const world = useWorld();
  const go = useApp((s) => s.go);
  const [tab, setTab] = useState<'season' | 'career'>('season');
  const p = world.players[playerId];
  if (!p) return <><BackButton /><Empty>This player has retired or left the game.</Empty></>;
  const club = p.contract.clubId ? world.clubs[p.contract.clubId] : undefined;
  return (
    <div className="space-y-4">
      <BackButton />
      <Card>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold">{fullName(p)}</h1>
            <p className="mt-1 text-sm text-muted">
              {[p.primaryPosition, ...p.secondaryPositions].join(' / ')} · {p.age} · {p.nationality} · {FEET[p.preferredFoot]}
            </p>
            {club ? (
              <button type="button" onClick={() => go({ screen: 'club', id: club.id })} className="flex min-h-11 items-center gap-2 text-sm hover:text-accent">
                <KitDot club={club} /> {club.name}
              </button>
            ) : <p className="mt-2 text-sm">Free agent</p>}
            <span className="flex gap-1"><StatusBadges player={p} /></span>
          </div>
          <RatingBadge value={p.ovr} label="OVR" large />
          <RatingBadge value={p.pot} label="POT" large />
        </div>
      </Card>

      <PlayerActions world={world} player={p} />

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {GROUPS.map(([title, keys]) => (
          <Card key={title} title={title}>
            <ul className="space-y-2.5">
              {keys.map((k) => (
                <li key={k} className="flex items-center gap-3 text-sm">
                  <span className="w-24 shrink-0 text-muted">{ATTRIBUTE_LABELS[k][1]}</span>
                  <Bar value={p.attributes[k]} label={ATTRIBUTE_LABELS[k][1]} />
                  <span className="w-6 shrink-0 text-right font-bold tabular-nums" style={{ color: ratingColor(p.attributes[k]) }}>{p.attributes[k]}</span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>

      <Card title="Current status">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
          <Fact label={`Fitness ${Math.round(p.fitness)}`}><Bar value={p.fitness} label="Fitness" /></Fact>
          <Fact label={`Morale ${p.morale}`}><Bar value={p.morale} label="Morale" /></Fact>
          <Fact label="Availability">
            {p.injury ? `${p.injury.name}, ${p.injury.daysRemaining} days` : p.suspension ? `Suspended, ${p.suspension.matchesRemaining} to serve` : 'Available'}
          </Fact>
          <Fact label="Market value">{club ? money(p.marketValue) : 'None'}</Fact>
          <Fact label="Weekly wage">{club ? money(p.contract.wageWeekly) : 'None'}</Fact>
          <Fact label="Contract">{club ? `${p.contract.yearsRemaining} ${p.contract.yearsRemaining === 1 ? 'year' : 'years'} left` : 'None'}</Fact>
        </dl>
      </Card>

      <Segmented label="Statistics" value={tab} onChange={setTab} options={[{ value: 'season', label: 'Season stats' }, { value: 'career', label: 'Career history' }]} />
      {tab === 'season' ? <SeasonStats stats={p.seasonStats} /> : <Career player={p} clubName={(id) => (id ? (world.clubs[id]?.shortName ?? '–') : '–')} />}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="mb-1 text-xs text-muted">{label}</dt><dd className="font-medium tabular-nums">{children}</dd></div>;
}

const average = (s: { ratingSum: number; appearances: number }): string => (s.appearances ? (s.ratingSum / s.appearances).toFixed(2) : '–');

function SeasonStats({ stats: s }: { stats: PlayerSeasonStats }) {
  if (s.appearances === 0) return <Card><Empty>No appearances this season.</Empty></Card>;
  const accuracy = s.passesAttempted ? `${Math.round((100 * s.passesCompleted) / s.passesAttempted)}%` : '–';
  const facts: Array<[string, string | number]> = [
    ['Appearances', `${s.appearances} (${s.starts} starts)`], ['Minutes', s.minutes], ['Average rating', average(s)], ['Goals', s.goals], ['Assists', s.assists],
    ['xG', s.xg.toFixed(1)], ['Shots (on target)', `${s.shots} (${s.shotsOnTarget})`], ['Key passes', s.keyPasses], ['Pass accuracy', accuracy],
    ['Tackles won', s.tacklesWon], ['Interceptions', s.interceptions], ['Saves', s.saves], ['Clean sheets', s.cleanSheets], ['Cards', `${s.yellowCards} yellow, ${s.redCards} red`],
  ];
  return (
    <Card>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">{facts.map(([label, value]) => <Fact key={label} label={label}>{value}</Fact>)}</dl>
    </Card>
  );
}

function Career({ player, clubName }: { player: Player; clubName: (id: string | null) => string }) {
  const seasons = [...player.pastSeasons, ...(player.seasonStats.appearances ? [player.seasonStats] : [])].reverse();
  if (seasons.length === 0) return <Card><Empty>No appearances yet.</Empty></Card>;
  const t = player.careerTotals;
  const cell = 'px-2 py-2.5 text-right';
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-panel">
      <table className="w-full text-sm tabular-nums">
        <thead className="text-xs text-muted">
          <tr>{['Season', 'Club', 'Apps', 'G', 'A', 'CS', 'Avg'].map((h, i) => <th key={h} scope="col" className={`${cell} font-medium ${i < 2 ? 'text-left' : ''}`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {seasons.map((s) => (
            <tr key={s.seasonNumber} className="border-t border-line">
              <td className={`${cell} text-left`}>{s.seasonNumber}</td><td className={`${cell} text-left`}>{clubName(s.clubId)}</td>
              <td className={cell}>{s.appearances}</td><td className={cell}>{s.goals}</td><td className={cell}>{s.assists}</td><td className={cell}>{s.cleanSheets}</td><td className={cell}>{average(s)}</td>
            </tr>
          ))}
          <tr className="border-t border-line font-bold">
            <td className={`${cell} text-left`} colSpan={2}>Total</td>
            <td className={cell}>{t.appearances}</td><td className={cell}>{t.goals}</td><td className={cell}>{t.assists}</td><td className={cell}>{t.cleanSheets}</td><td className={cell}>{average(t)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
