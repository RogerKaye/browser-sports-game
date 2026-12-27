/**
 * Headless calibration gate for docs/MATCH_ENGINE.md §8.
 * Usage: npx tsx scripts/calibrate.ts [--seed=N] [--seasons=N] [--no-repeat]
 * Exits with code 1 if any target is missed.
 */
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createWorld, runOffseason, simToSeasonEnd } from '../src/engine';
import type { WorldState } from '../src/engine';

const arg = (name: string, fallback: number): number => {
  const raw = process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`Invalid --${name}`);
  return value;
};
const seed = arg('seed', 2026);
const seasons = Math.max(1, arg('seasons', 10));

interface SeasonRow {
  matches: number; goals: number; home: number; draw: number; away: number;
  shots: number; xg: number; yellows: number; reds: number; fouls: number; onTarget: number;
  boot: number; bootName: string; champion: number; championName: string; cutline: number;
  ovr: number; age: number; squadMin: number; squadMax: number; ms: number;
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

function squadProfile(world: WorldState): { ovr: number; age: number; min: number; max: number } {
  const clubs = Object.values(world.clubs);
  const players = clubs.flatMap((c) => c.squadIds.map((id) => world.players[id]!));
  const sizes = clubs.map((c) => c.squadIds.length);
  return { ovr: mean(players.map((p) => p.ovr)), age: mean(players.map((p) => p.age)), min: Math.min(...sizes), max: Math.max(...sizes) };
}

function run(): { rows: SeasonRow[]; start: ReturnType<typeof squadProfile>; end: ReturnType<typeof squadProfile>; digest: string } {
  const world = createWorld({ seed });
  const start = squadProfile(world);
  const rows: SeasonRow[] = [];
  for (let s = 0; s < seasons; s++) {
    const profile = squadProfile(world);
    const t0 = performance.now();
    simToSeasonEnd(world);
    const ms = performance.now() - t0;
    const results = Object.values(world.results);
    const both = (k: 'shots' | 'xg' | 'yellowCards' | 'redCards' | 'fouls' | 'shotsOnTarget'): number =>
      results.reduce((n, r) => n + r.stats.home[k] + r.stats.away[k], 0);
    runOffseason(world);
    const archive = world.seasonArchives.at(-1)!;
    const boot = archive.awards.find((a) => a.title === 'GOLDEN_BOOT')!;
    rows.push({
      matches: results.length,
      goals: results.reduce((n, r) => n + r.homeGoals + r.awayGoals, 0),
      home: results.filter((r) => r.homeGoals > r.awayGoals).length,
      draw: results.filter((r) => r.homeGoals === r.awayGoals).length,
      away: results.filter((r) => r.homeGoals < r.awayGoals).length,
      shots: both('shots'), xg: both('xg'), yellows: both('yellowCards'), reds: both('redCards'), fouls: both('fouls'),
      onTarget: both('shotsOnTarget'),
      boot: boot.value, bootName: boot.playerName,
      champion: archive.table[0]!.points, championName: world.clubs[archive.championClubId]!.name,
      cutline: archive.table[17]!.points,
      ovr: profile.ovr, age: profile.age, squadMin: profile.min, squadMax: profile.max, ms,
    });
  }
  const digest = createHash('sha256').update(JSON.stringify(world)).digest('hex').slice(0, 16);
  return { rows, start, end: squadProfile(world), digest };
}

const { rows, start, end, digest } = run();
// --no-repeat skips the determinism re-run, for quick tuning passes over many seeds.
const repeat = process.argv.includes('--no-repeat') ? null : run().digest;
const sum = (f: (r: SeasonRow) => number): number => rows.reduce((n, r) => n + f(r), 0);
const matches = sum((r) => r.matches);
const n = (v: number, d = 2): string => v.toFixed(d);

console.log(`\nCalibration: ${seasons} seasons, ${matches} matches, seed ${seed}\n`);
console.log('Season  G/match  H%    D%    A%    Shots  xG/sh  Yel   Red   Boot  Champ  18th  OVR    Age    Squad  ms');
rows.forEach((r, i) => {
  const pct = (v: number): string => n((100 * v) / r.matches, 1).padEnd(5);
  console.log([
    String(i + 1).padEnd(7), n(r.goals / r.matches).padEnd(8), pct(r.home), pct(r.draw), pct(r.away),
    n(r.shots / r.matches, 1).padEnd(6), n(r.xg / r.shots, 3).padEnd(6), n(r.yellows / r.matches).padEnd(5),
    n(r.reds / r.matches).padEnd(5), String(r.boot).padEnd(5), String(r.champion).padEnd(6), String(r.cutline).padEnd(5),
    n(r.ovr, 1).padEnd(6), n(r.age, 1).padEnd(6), `${r.squadMin}-${r.squadMax}`.padEnd(6), n(r.ms, 0),
  ].join(' ') + `  ${r.championName} / ${r.bootName}`);
});

interface Metric { name: string; value: number; lo: number; hi: number; digits: number; range?: number[] }
const metrics: Metric[] = [
  { name: 'Goals / match', value: sum((r) => r.goals) / matches, lo: 2.55, hi: 2.95, digits: 2 },
  { name: 'Home win %', value: (100 * sum((r) => r.home)) / matches, lo: 43, hi: 48, digits: 1 },
  { name: 'Draw %', value: (100 * sum((r) => r.draw)) / matches, lo: 24, hi: 28, digits: 1 },
  { name: 'Away win %', value: (100 * sum((r) => r.away)) / matches, lo: 26, hi: 31, digits: 1 },
  { name: 'Shots / match', value: sum((r) => r.shots) / matches, lo: 22, hi: 28, digits: 1 },
  { name: 'xG / shot', value: sum((r) => r.xg) / sum((r) => r.shots), lo: 0.09, hi: 0.13, digits: 3 },
  { name: 'Golden Boot goals (mean)', value: mean(rows.map((r) => r.boot)), lo: 18, hi: 30, digits: 1, range: rows.map((r) => r.boot) },
  { name: 'Champion points (mean)', value: mean(rows.map((r) => r.champion)), lo: 78, hi: 94, digits: 1, range: rows.map((r) => r.champion) },
  { name: '18th place points (mean)', value: mean(rows.map((r) => r.cutline)), lo: 30, hi: 40, digits: 1, range: rows.map((r) => r.cutline) },
  { name: 'Yellow cards / match', value: sum((r) => r.yellows) / matches, lo: 3.2, hi: 4.5, digits: 2 },
  { name: 'Red cards / match', value: sum((r) => r.reds) / matches, lo: 0.1, hi: 0.18, digits: 3 },
  { name: 'OVR drift', value: end.ovr - start.ovr, lo: -2.5, hi: 2.5, digits: 2 },
  { name: 'Mean age after final season', value: end.age, lo: 24.5, hi: 27, digits: 2 },
  { name: 'Slowest season (ms)', value: Math.max(...rows.map((r) => r.ms)), lo: 0, hi: 1000, digits: 0 },
];

console.log('\nMetric                        Value    Target         Result  Season range (outside target)');
let failed = 0;
for (const m of metrics) {
  const ok = m.value >= m.lo && m.value <= m.hi;
  if (!ok) failed++;
  const range = m.range
    ? `  ${Math.min(...m.range)}-${Math.max(...m.range)} (${m.range.filter((v) => v < m.lo || v > m.hi).length} of ${m.range.length})`
    : '';
  console.log(`${m.name.padEnd(29)} ${n(m.value, m.digits).padEnd(8)} ${`${m.lo} - ${m.hi}`.padEnd(14)} ${ok ? 'PASS' : 'FAIL'}  ${range}`);
}
const deterministic = repeat === null || digest === repeat;
if (!deterministic) failed++;
console.log(`${'Same seed, same world'.padEnd(29)} ${digest} vs ${repeat ?? '(skipped)'}  ${repeat === null ? 'SKIP' : deterministic ? 'PASS' : 'FAIL'}`);
console.log(`\nContext: ${n(sum((r) => r.fouls) / matches, 1)} fouls/match, ${n((100 * sum((r) => r.onTarget)) / sum((r) => r.shots), 1)}% shots on target, ${n(sum((r) => r.goals) / sum((r) => r.xg))} goals per xG`);
console.log(failed === 0 ? '\nALL TARGETS MET\n' : `\n${failed} TARGET(S) MISSED\n`);
process.exitCode = failed === 0 ? 0 : 1;
