/**
 * Finance and transfer-market check over many seasons.
 * Usage: npx tsx scripts/finance.ts [--seed=N] [--seasons=N]
 */
import { createWorld, runOffseason, simToSeasonEnd } from '../src/engine';

const arg = (name: string, fallback: number): number => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback);
const world = createWorld({ seed: arg('seed', 2026) });
const m = (v: number): string => (v / 1e6).toFixed(1).padStart(7);

console.log('Start of   balance (M): min  median     max | negative | wages/budget: max  over 1.05 | deals summer + winter');
for (let s = 1; s <= arg('seasons', 10); s++) {
  simToSeasonEnd(world);
  const lowest = Math.min(...Object.values(world.clubs).map((c) => c.finances.balance));
  const done = Object.values(world.transferOffers).filter((o) => o.status === 'COMPLETED');
  const summer = done.filter((o) => o.createdDate.slice(5) > '07').length;
  const fees = done.map((o) => o.fee);
  const sizes = Object.values(world.clubs).map((c) => c.squadIds.length);
  const deals = `${summer} + ${done.length - summer} (${fees.filter((v) => v === 0).length} free, top fee ${m(Math.max(0, ...fees)).trim()}M) squads ${Math.min(...sizes)}-${Math.max(...sizes)}`;
  runOffseason(world);
  const f = Object.values(world.clubs).map((c) => c.finances);
  const cash = f.map((x) => x.balance).sort((a, b) => a - b);
  const use = f.map((x) => x.currentWagesWeekly / x.wageBudgetWeekly);
  console.log(`season ${String(s + 1).padEnd(3)} ${m(cash[0]!)} ${m(cash[10]!)} ${m(cash[19]!)} | ${cash.filter((c) => c < 0).length} (season-end low ${m(lowest)}) | ${Math.max(...use).toFixed(2)}  ${use.filter((u) => u > 1.05).length} | ${deals}`);
}
