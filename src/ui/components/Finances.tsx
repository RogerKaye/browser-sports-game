import { WAGE_TOLERANCE, getLeagueTable } from '../../engine';
import type { Club, WorldState } from '../../engine';
import { money, ordinal } from '../lib/format';
import { Bar, Card } from './basics';

export function ClubFinances({ club }: { club: Club }) {
  const { balance, transferBudget, currentWagesWeekly: wages, wageBudgetWeekly: budget } = club.finances;
  const usage = budget > 0 ? Math.min(100, Math.max(0, (100 * wages) / budget)) : 100;
  return (
    <Card title="Club Finances">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm tabular-nums sm:grid-cols-3">
        <div><dt className="mb-1 text-xs text-muted">Cash balance</dt><dd className={`font-semibold ${balance < 0 ? 'text-poor' : ''}`}>{money(balance)}</dd></div>
        <div><dt className="mb-1 text-xs text-muted">Transfer budget</dt><dd className="font-semibold">{money(transferBudget)}</dd></div>
        <div className="col-span-2 sm:col-span-1">
          <dt className="mb-1 text-xs text-muted">Weekly wages</dt>
          <dd className="font-semibold">
            {money(wages)} / {money(budget)}
            <span className="mt-1.5 block">
              <Bar value={usage} label="Wage budget used" color={wages > budget ? 'var(--color-poor)' : 'var(--color-accent)'} />
            </span>
          </dd>
        </div>
      </dl>
    </Card>
  );
}

export function SeasonIncome({ world, club }: { world: WorldState; club: Club }) {
  const table = getLeagueTable(world, club.leagueId);
  const prizes = world.competitions[club.leagueId]?.leagueConfig?.prizeMoneyByPosition ?? [];
  const row = table.find((r) => r.clubId === club.id);
  const position = row && row.played > 0 ? row.position : club.expectedFinish;
  const prize = prizes[position - 1] ?? 0;
  const tv = club.finances.annualBroadcastRevenue;
  const shown = [...new Set([1, 4, 10, position, prizes.length])].filter((p) => p >= 1 && p <= prizes.length).sort((a, b) => a - b);
  const line = 'flex justify-between gap-3 py-2';
  return (
    <Card title="Income at the end of the season">
      <dl className="divide-y divide-line text-sm tabular-nums">
        <div className={line}><dt className="text-muted">Broadcast income</dt><dd className="font-semibold">{money(tv)}</dd></div>
        <div className={line}><dt className="text-muted">Prize money for {ordinal(position)} {row && row.played > 0 ? '(now)' : '(expected)'}</dt><dd className="font-semibold">{money(prize)}</dd></div>
        <div className={line}><dt className="text-muted">Total</dt><dd className="font-bold">{money(tv + prize)}</dd></div>
      </dl>
      <h3 className="mb-1 mt-4 text-xs text-muted">Prize money by final position</h3>
      <ul className="grid grid-cols-3 gap-2 text-sm tabular-nums sm:grid-cols-5">
        {shown.map((p) => (
          <li key={p} className={`rounded-lg px-2 py-1.5 ${p === position ? 'bg-raised font-semibold text-accent' : 'bg-app'}`}>
            <span className="block text-xs text-muted">{ordinal(p)}</span>{money(prizes[p - 1] ?? 0)}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">
        Wages are paid every week. The board accepts up to {Math.round((WAGE_TOLERANCE - 1) * 100)}% over the wage budget. Both budgets are set again after each season.
      </p>
    </Card>
  );
}
