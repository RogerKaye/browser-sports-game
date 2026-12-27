import { Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Club, MatchEvent, MatchPlayerRating, MatchResult, MatchTeamStats, WorldState } from '../../engine';
import { sim, useApp } from '../../store';
import { myClub, useWorld } from '../../store/selectors';
import { readMatchLog } from '../../storage';
import { BackButton } from '../components/BackButton';
import { Card, Empty, KitDot, PosTag, Segmented } from '../components/basics';
import { Commentary } from '../components/Commentary';
import { formatDate, matchRatingColor, shortName } from '../lib/format';

export function MatchReportScreen({ fixtureId }: { fixtureId: string }) {
  const world = useWorld();
  const [report, setReport] = useState<MatchResult | null | undefined>(undefined);
  const [log, setLog] = useState<MatchEvent[] | null>(null);
  const [tab, setTab] = useState<'report' | 'commentary'>('report');
  const { saveId } = world;
  useEffect(() => {
    let current = true;
    // Only matches the user watched have one.
    readMatchLog(saveId, fixtureId).then((events) => current && setLog(events), () => undefined);
    sim.call('getMatchReport', fixtureId).then((r) => current && setReport(r), () => current && setReport(null));
    return () => { current = false; };
  }, [saveId, fixtureId]);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <BackButton />
      {report === null && <Empty>This report is no longer available. Match reports are kept until the season ends.</Empty>}
      {report && log && <Segmented label="Match view" value={tab} onChange={setTab} options={[{ value: 'report', label: 'Report' }, { value: 'commentary', label: 'Commentary' }]} />}
      {report && (log && tab === 'commentary' ? <MatchLog events={log} /> : <Report world={world} report={report} />)}
    </div>
  );
}

function MatchLog({ events }: { events: MatchEvent[] }) {
  const [show, setShow] = useState<'key' | 'all'>('key');
  const shown = show === 'all' ? events : events.filter((e) => e.isHighlight);
  return (
    <Card className="space-y-2">
      <Segmented label="Events shown" value={show} onChange={setShow} options={[{ value: 'key', label: 'Key Events' }, { value: 'all', label: 'All' }]} />
      {shown.length === 0 ? <Empty>No key events in this match.</Empty> : <Commentary events={shown} />}
    </Card>
  );
}

export function Report({ world, report: r, linked = true }: { world: WorldState; report: MatchResult; linked?: boolean }) {
  const home = world.clubs[r.homeClubId]!;
  const away = world.clubs[r.awayClubId]!;
  const [shown, setShown] = useState(myClub(world).id === away.id ? away.id : home.id);
  const name = (id: string): string => { const p = world.players[id]; return p ? shortName(p) : 'Unknown'; };
  const goals = (side: 'HOME' | 'AWAY') => (
    <ul className={`min-w-0 flex-1 space-y-1 text-xs text-muted ${side === 'HOME' ? 'text-right' : ''}`}>
      {r.goalScorers.filter((g) => g.side === side).map((g, i) => (
        <li key={i}>{name(g.scorerId)} {g.minute}{g.stoppageMinute > 0 && `+${g.stoppageMinute}`}'{g.isPenalty && ' (pen)'}{g.isOwnGoal && ' (og)'}</li>
      ))}
    </ul>
  );
  const team = (club: Club) => (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
      <KitDot club={club} size={32} />
      <span className="w-full text-sm font-semibold leading-tight">{club.name}</span>
    </div>
  );
  return (
    <>
      <Card>
        <p className="text-center text-sm tabular-nums text-muted">Matchday {r.matchday} · {formatDate(r.date)}</p>
        <h1 className="sr-only">{home.name} {r.homeGoals}, {away.name} {r.awayGoals}</h1>
        <div className="mt-3 flex items-center gap-2" aria-hidden>
          {team(home)}
          <span className="shrink-0 text-4xl font-bold tabular-nums">{r.homeGoals} - {r.awayGoals}</span>
          {team(away)}
        </div>
        {r.goalScorers.length > 0 && <div className="mt-4 flex gap-6">{goals('HOME')}{goals('AWAY')}</div>}
        <p className="mt-4 flex items-center justify-center gap-1.5 text-sm"><Star size={16} className="text-solid" aria-hidden /> Player of the match: {name(r.mvpPlayerId)}</p>
      </Card>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <TeamStats home={r.stats.home} away={r.stats.away} />
        <div className="min-w-0 space-y-3">
          <Segmented label="Team ratings" value={shown} onChange={setShown} options={[home, away].map((c) => ({ value: c.id, label: c.name }))} />
          <Ratings rows={r.playerRatings.filter((p) => p.clubId === shown)} name={name} linked={linked} />
        </div>
      </div>
    </>
  );
}

export function TeamStats({ home, away }: { home: MatchTeamStats; away: MatchTeamStats }) {
  const possession = Math.round((100 * home.possessionTicks) / Math.max(1, home.possessionTicks + away.possessionTicks));
  const accuracy = (s: MatchTeamStats): number => Math.round((100 * s.passesCompleted) / Math.max(1, s.passesAttempted));
  const rows: Array<[string, number, number, string?]> = [
    ['Possession', possession, 100 - possession, '%'], ['Expected goals', home.xg, away.xg], ['Shots', home.shots, away.shots],
    ['On target', home.shotsOnTarget, away.shotsOnTarget], ['Big chances', home.bigChances, away.bigChances], ['Corners', home.corners, away.corners],
    ['Pass accuracy', accuracy(home), accuracy(away), '%'], ['Tackles won', home.tacklesWon, away.tacklesWon], ['Saves', home.saves, away.saves],
    ['Fouls', home.fouls, away.fouls], ['Offsides', home.offsides, away.offsides], ['Yellow cards', home.yellowCards, away.yellowCards], ['Red cards', home.redCards, away.redCards],
  ];
  return (
    <Card title="Team stats">
      <ul className="space-y-3 text-sm tabular-nums">
        {rows.map(([label, h, a, unit = '']) => {
          const show = (v: number): string => (label === 'Expected goals' ? v.toFixed(2) : `${v}${unit}`);
          const share = h + a === 0 ? 50 : (100 * h) / (h + a);
          return (
            <li key={label}>
              <div className="mb-1 flex justify-between"><span className="font-semibold">{show(h)}</span><span className="text-muted">{label}</span><span className="font-semibold">{show(a)}</span></div>
              <div aria-hidden className="flex h-1.5 gap-0.5">
                <span className="rounded-full bg-accent" style={{ width: `${share}%` }} /><span className="flex-1 rounded-full bg-slate-500" />
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Rows open the player's profile unless `linked` is off, as during a live match, where leaving would end it. */
export function Ratings({ rows, name, linked = true }: { rows: MatchPlayerRating[]; name: (id: string) => string; linked?: boolean }) {
  const go = useApp((s) => s.go);
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
      {rows.map((p) => {
        const notes = [
          !p.started && `on ${p.minuteIn}'`, p.minuteOut < 90 && `off ${p.minuteOut}'`, p.goals > 0 && `${p.goals} G`, p.assists > 0 && `${p.assists} A`,
          p.saves > 0 && `${p.saves} saves`, p.yellowCards > 0 && 'booked', p.redCards > 0 && 'sent off',
        ].filter(Boolean).join(' · ');
        return (
          <li key={p.playerId}>
            <button type="button" disabled={!linked} onClick={() => go({ screen: 'player', id: p.playerId })} className="flex min-h-12 w-full items-center gap-3 px-3 text-left text-sm enabled:hover:bg-raised">
              <PosTag position={p.positionPlayed} />
              <span className="min-w-0 flex-1"><span className="block truncate">{name(p.playerId)}</span>{notes && <span className="block truncate text-xs text-muted">{notes}</span>}</span>
              <span className="font-bold tabular-nums" style={{ color: matchRatingColor(p.rating) }}>{p.rating.toFixed(1)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
