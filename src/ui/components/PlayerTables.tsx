import { ATTRIBUTE_KEYS } from '../../engine';
import type { AttributeKey, Player } from '../../engine';
import { useApp } from '../../store';
import { fullName, matchRatingColor, money, ratingColor, shortName } from '../lib/format';
import { PosTag, RatingBadge } from './basics';
import { DataTable } from './DataTable';
import type { Column } from './DataTable';

export const ATTRIBUTE_LABELS: Record<AttributeKey, [short: string, full: string]> = {
  pace: ['PAC', 'Pace'], stamina: ['STA', 'Stamina'], strength: ['STR', 'Strength'], agility: ['AGI', 'Agility'],
  finishing: ['FIN', 'Finishing'], longShots: ['LON', 'Long Shots'], heading: ['HEA', 'Heading'], passing: ['PAS', 'Passing'],
  crossing: ['CRO', 'Crossing'], dribbling: ['DRI', 'Dribbling'], tackling: ['TAC', 'Tackling'], setPieces: ['SET', 'Set Pieces'],
  vision: ['VIS', 'Vision'], positioning: ['POS', 'Positioning'], decisions: ['DEC', 'Decisions'],
  reflexes: ['REF', 'Reflexes'], handling: ['HAN', 'Handling'],
};

const ovr: Column<Player> = { key: 'ovr', label: 'OVR', title: 'Overall', value: (p) => p.ovr, render: (p) => <RatingBadge value={p.ovr} /> };
const pot: Column<Player> = { key: 'pot', label: 'POT', title: 'Potential', value: (p) => p.pot, render: (p) => <RatingBadge value={p.pot} /> };
const age: Column<Player> = { key: 'age', label: 'Age', value: (p) => p.age };

const average = (p: Player): number => (p.seasonStats.appearances ? p.seasonStats.ratingSum / p.seasonStats.appearances : 0);

const COLUMNS: Record<'stats' | 'attributes' | 'contracts', Array<Column<Player>>> = {
  stats: [
    ovr,
    { key: 'apps', label: 'Apps', title: 'Appearances', value: (p) => p.seasonStats.appearances },
    { key: 'min', label: 'Min', title: 'Minutes', value: (p) => p.seasonStats.minutes },
    { key: 'g', label: 'G', title: 'Goals', value: (p) => p.seasonStats.goals },
    { key: 'a', label: 'A', title: 'Assists', value: (p) => p.seasonStats.assists },
    { key: 'xg', label: 'xG', title: 'Expected goals', value: (p) => p.seasonStats.xg, render: (p) => p.seasonStats.xg.toFixed(1) },
    { key: 'sh', label: 'Sh', title: 'Shots', value: (p) => p.seasonStats.shots },
    { key: 'kp', label: 'KP', title: 'Key passes', value: (p) => p.seasonStats.keyPasses },
    { key: 'tkl', label: 'Tkl', title: 'Tackles won', value: (p) => p.seasonStats.tacklesWon },
    { key: 'int', label: 'Int', title: 'Interceptions', value: (p) => p.seasonStats.interceptions },
    { key: 'cs', label: 'CS', title: 'Clean sheets', value: (p) => p.seasonStats.cleanSheets },
    { key: 'sv', label: 'Sv', title: 'Saves', value: (p) => p.seasonStats.saves },
    { key: 'yc', label: 'YC', title: 'Yellow cards', value: (p) => p.seasonStats.yellowCards },
    { key: 'rc', label: 'RC', title: 'Red cards', value: (p) => p.seasonStats.redCards },
    {
      key: 'avg', label: 'Avg', title: 'Average rating', value: average,
      render: (p) => (p.seasonStats.appearances ? <span style={{ color: matchRatingColor(average(p)) }}>{average(p).toFixed(2)}</span> : '–'),
    },
  ],
  attributes: [
    ovr, pot, age,
    ...ATTRIBUTE_KEYS.map((key): Column<Player> => ({
      key, label: ATTRIBUTE_LABELS[key][0], title: ATTRIBUTE_LABELS[key][1], value: (p) => p.attributes[key],
      render: (p) => <span className="font-semibold" style={{ color: ratingColor(p.attributes[key]) }}>{p.attributes[key]}</span>,
    })),
  ],
  contracts: [
    ovr, age,
    { key: 'wage', label: 'Wage/wk', title: 'Weekly wage', value: (p) => p.contract.wageWeekly, render: (p) => money(p.contract.wageWeekly) },
    {
      key: 'years', label: 'Years', title: 'Years remaining', value: (p) => p.contract.yearsRemaining,
      render: (p) => <span className={p.contract.yearsRemaining <= 1 ? 'font-semibold text-solid' : ''}>{p.contract.yearsRemaining}</span>,
    },
    { key: 'value', label: 'Value', title: 'Market value', value: (p) => p.marketValue, render: (p) => money(p.marketValue) },
  ],
};

export function PlayerTable({ players, view }: { players: readonly Player[]; view: keyof typeof COLUMNS }) {
  const go = useApp((s) => s.go);
  return (
    <DataTable
      key={view}
      rows={players}
      rowKey={(p) => p.id}
      leadLabel="Player"
      lead={(p) => (
        <>
          <PosTag position={p.primaryPosition} />
          <span className="truncate" title={fullName(p)}>{shortName(p)}</span>
        </>
      )}
      columns={COLUMNS[view]}
      initialSort={view === 'stats' ? 'min' : view === 'contracts' ? 'wage' : 'ovr'}
      onRowClick={(p) => go({ screen: 'player', id: p.id })}
    />
  );
}
