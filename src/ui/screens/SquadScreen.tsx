import { Info, WandSparkles } from 'lucide-react';
import { useState } from 'react';
import { FORMATIONS, getPositionEffectiveness, slotRating } from '../../engine';
import type { Club, FormationId, Mentality, Player, Position, Pressing, SetPieceTakers, Tempo, Width, WorldState } from '../../engine';
import { useApp } from '../../store';
import { myClub, squadOf, useSubTab, useWorld } from '../../store/selectors';
import { Bar, Button, Card, PosTag, RatingBadge, Segmented, StatusBadges } from '../components/basics';
import { PlayerTable } from '../components/PlayerTables';
import { fullName, money, ratingColor, shortName } from '../lib/format';

type Tab = 'lineup' | 'stats' | 'attributes' | 'contracts';
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'lineup', label: 'Lineup' }, { value: 'stats', label: 'Stats' },
  { value: 'attributes', label: 'Attributes' }, { value: 'contracts', label: 'Contracts' },
];

export function SquadScreen() {
  const world = useWorld();
  const club = myClub(world);
  const [tab, setTab] = useSubTab('squad', TABS);
  return (
    <div className="space-y-4">
      <h1 className="sr-only">Squad</h1>
      <Segmented label="Squad view" options={TABS} value={tab} onChange={setTab} />
      {tab === 'contracts' && <ClubFinances club={club} />}
      {tab === 'lineup' ? <Lineup world={world} club={club} /> : <PlayerTable players={squadOf(world, club)} view={tab} />}
    </div>
  );
}

function ClubFinances({ club }: { club: Club }) {
  const { balance, transferBudget, currentWagesWeekly: wages, wageBudgetWeekly: budget } = club.finances;
  const usage = budget > 0 ? Math.min(100, Math.max(0, (100 * wages) / budget)) : 100;
  return (
    <Card title="Club Finances">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm tabular-nums sm:grid-cols-3">
        <div><dt className="mb-1 text-xs text-muted">Cash balance</dt><dd className="font-semibold">{money(balance)}</dd></div>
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

function Lineup({ world, club }: { world: WorldState; club: Club }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const swapPlayers = useApp((s) => s.swapPlayers);
  const autoPick = useApp((s) => s.autoPick);
  const busy = useApp((s) => s.pendingOp !== null);
  const { tactics } = club;
  const slots = FORMATIONS[tactics.formation];
  const player = (id: string): Player | undefined => world.players[id];
  const find = (ids: string[]) => ids.map(player).filter((p): p is Player => p !== undefined);
  const chosen = new Set([...tactics.lineupIds, ...tactics.benchIds]);
  const bench = find(tactics.benchIds);
  const reserves = squadOf(world, club).filter((p) => !chosen.has(p.id)).sort((a, b) => b.ovr - a.ovr);
  const selected = selectedId ? player(selectedId) : undefined;

  const tap = (id: string): void => {
    if (busy) return;
    if (selectedId === null) setSelectedId(id);
    else {
      setSelectedId(null);
      if (selectedId !== id) void swapPlayers(selectedId, id);
    }
  };
  const row = (p: Player, slot?: Position) => (
    <PlayerRow key={p.id} player={p} slot={slot} selected={p.id === selectedId} onTap={() => tap(p.id)} />
  );

  return (
    <div className="space-y-4">
      <div
        className="sticky z-20 -mx-3 flex min-h-14 items-center gap-2 bg-app px-3 py-1.5 sm:mx-0 sm:px-0"
        style={{ top: 'calc(57px + env(safe-area-inset-top))' }}
      >
        <p className="min-w-0 flex-1 truncate text-sm text-muted" aria-live="polite">
          {selected ? <>Swap <strong className="text-ink">{selected.lastName}</strong> with…</> : 'Tap two players to swap them.'}
        </p>
        {selected
          ? <Button onClick={() => setSelectedId(null)}>Cancel</Button>
          : <Button disabled={busy} onClick={() => void autoPick()}><WandSparkles size={16} aria-hidden /> Best XI</Button>}
      </div>
      {/* On phones the player lists follow the pitch directly, so a swap needs little scrolling. */}
      <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
        <MiniPitch club={club} players={tactics.lineupIds.map(player)} selectedId={selectedId} onTap={tap} />
        <div className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <RowGroup title="Starting XI">
            {tactics.lineupIds.map((id, i) => { const p = player(id); return p && row(p, slots[i]?.role); })}
          </RowGroup>
          <RowGroup title={`Bench (${bench.length}/9)`}>{bench.map((p) => row(p))}</RowGroup>
          {reserves.length > 0 && <RowGroup title="Reserves">{reserves.map((p) => row(p))}</RowGroup>}
        </div>
        <TacticsPanel club={club} starters={find(tactics.lineupIds)} busy={busy} />
      </div>
    </div>
  );
}

function RowGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      <ul className="overflow-hidden rounded-xl border border-line bg-panel">{children}</ul>
    </section>
  );
}

function PlayerRow({ player, slot, selected, onTap }: { player: Player; slot: Position | undefined; selected: boolean; onTap: () => void }) {
  const go = useApp((s) => s.go);
  const outOfPosition = slot !== undefined && getPositionEffectiveness(player, slot) < 0.94;
  return (
    <li className={`flex items-stretch border-b border-line last:border-0 ${selected ? 'bg-raised outline-2 -outline-offset-2 outline-accent' : ''}`}>
      <button type="button" aria-pressed={selected} onClick={onTap} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 pl-3 text-left">
        <PosTag position={slot ?? player.primaryPosition} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium" title={fullName(player)}>{shortName(player)}</span>
            {outOfPosition && (
              <span className="shrink-0 rounded bg-orange-950 px-1 text-xs font-semibold text-depth" title={`Out of position: natural ${player.primaryPosition}`}>OOP</span>
            )}
            <StatusBadges player={player} />
          </span>
          <span className="mt-1.5 flex items-center gap-2 text-xs text-muted">
            <span className="whitespace-nowrap">{[player.primaryPosition, ...player.secondaryPositions].join('/')}</span>
            <span className="w-16"><Bar value={player.fitness} label="Fitness" /></span>
          </span>
        </span>
        <RatingBadge value={slot ? Math.round(slotRating(player, slot)) : player.ovr} />
      </button>
      <button
        type="button" aria-label={`${fullName(player)} profile`} onClick={() => go({ screen: 'player', id: player.id })}
        className="flex w-11 shrink-0 items-center justify-center text-muted hover:text-ink"
      >
        <Info size={18} aria-hidden />
      </button>
    </li>
  );
}

function MiniPitch({ club, players, selectedId, onTap }: {
  club: Club; players: Array<Player | undefined>; selectedId: string | null; onTap: (id: string) => void;
}) {
  const slots = FORMATIONS[club.tactics.formation];
  return (
    <div
      className="relative h-[440px] overflow-hidden rounded-xl border border-line"
      style={{ background: 'repeating-linear-gradient(var(--color-turf-a) 0 40px, var(--color-turf-b) 40px 80px)' }}
    >
      <div aria-hidden className="absolute inset-2 rounded border border-chalk/60">
        <div className="absolute inset-x-0 top-1/2 border-t border-chalk/60" />
        <div className="absolute left-1/2 top-1/2 size-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-chalk/60" />
        <div className="absolute inset-x-1/4 bottom-0 h-14 border border-b-0 border-chalk/60" />
        <div className="absolute inset-x-1/4 top-0 h-14 border border-t-0 border-chalk/60" />
      </div>
      {slots.map((slot, i) => {
        const p = players[i];
        if (!p) return null;
        const rating = Math.round(slotRating(p, slot.role));
        return (
          <button
            key={slot.slotIndex} type="button" onClick={() => onTap(p.id)} aria-pressed={p.id === selectedId}
            aria-label={`${slot.role} ${fullName(p)}, rating ${rating}, fitness ${Math.round(p.fitness)}`}
            className="absolute flex w-[56px] -translate-x-1/2 -translate-y-1/2 flex-col items-center"
            // The pitch runs upwards; its 79-unit playing range is stretched over the visible height.
            style={{ left: `${7 + slot.baseY * 0.86}%`, top: `${91 - ((slot.baseX - 6) / 71) * 80}%` }}
          >
            <span
              className={`flex size-11 items-center justify-center rounded-full ${p.id === selectedId ? 'ring-4 ring-accent' : ''}`}
              style={{ background: `conic-gradient(${ratingColor(p.fitness)} ${p.fitness}%, #0b1120 0)` }}
            >
              <span className="flex size-9 flex-col items-center justify-center rounded-full leading-none" style={{ background: club.primaryColor, color: club.textColor }}>
                <span className="text-[10px] font-semibold">{slot.role}</span>
                <span className="text-sm font-bold tabular-nums">{rating}</span>
              </span>
            </span>
            <span className="mt-0.5 max-w-full truncate rounded bg-app/80 px-1 text-[11px] text-ink">{p.lastName}</span>
          </button>
        );
      })}
    </div>
  );
}

const FORMATION_OPTIONS = (Object.keys(FORMATIONS) as FormationId[]).map((f) => ({ value: f, label: f }));
const MENTALITIES: Array<{ value: Mentality; label: string }> = [
  { value: 'PARK_THE_BUS', label: 'Park bus' }, { value: 'DEFENSIVE', label: 'Def' }, { value: 'BALANCED', label: 'Bal' },
  { value: 'ATTACKING', label: 'Att' }, { value: 'ALL_OUT_ATTACK', label: 'All out' },
];
const PRESSING: Array<{ value: Pressing; label: string }> = [{ value: 'LOW', label: 'Low' }, { value: 'MEDIUM', label: 'Medium' }, { value: 'HIGH', label: 'High' }];
const TEMPO: Array<{ value: Tempo; label: string }> = [{ value: 'SLOW', label: 'Slow' }, { value: 'NORMAL', label: 'Normal' }, { value: 'FAST', label: 'Fast' }];
const WIDTH: Array<{ value: Width; label: string }> = [{ value: 'NARROW', label: 'Narrow' }, { value: 'NORMAL', label: 'Normal' }, { value: 'WIDE', label: 'Wide' }];
const TAKERS: Array<[keyof SetPieceTakers, string]> = [['penaltyTakerId', 'Penalties'], ['freeKickTakerId', 'Free kicks'], ['cornerTakerId', 'Corners']];

function TacticsPanel({ club, starters, busy }: { club: Club; starters: Player[]; busy: boolean }) {
  const { setFormation, setDials, setTaker } = useApp.getState();
  const t = club.tactics;
  const bySetPieces = starters.slice().sort((a, b) => b.attributes.setPieces - a.attributes.setPieces);
  const dial = (label: string, control: React.ReactNode) => (
    <div><p className="mb-1 text-sm text-muted">{label}</p>{control}</div>
  );
  return (
    <Card title="Tactics">
      <div className="space-y-3">
        {dial('Formation', <Segmented wrap label="Formation" options={FORMATION_OPTIONS} value={t.formation} disabled={busy} onChange={(f) => void setFormation(f)} />)}
        {dial('Mentality', <Segmented label="Mentality" options={MENTALITIES} value={t.mentality} disabled={busy} onChange={(mentality) => void setDials({ mentality })} />)}
        {dial('Pressing', <Segmented label="Pressing" options={PRESSING} value={t.pressing} disabled={busy} onChange={(pressing) => void setDials({ pressing })} />)}
        {dial('Tempo', <Segmented label="Tempo" options={TEMPO} value={t.tempo} disabled={busy} onChange={(tempo) => void setDials({ tempo })} />)}
        {dial('Width', <Segmented label="Width" options={WIDTH} value={t.width} disabled={busy} onChange={(width) => void setDials({ width })} />)}
        {TAKERS.map(([role, label]) => (
          <label key={role} className="flex items-center gap-3 text-sm">
            <span className="w-20 shrink-0 text-muted">{label}</span>
            <select
              value={t.setPieceTakers[role] ?? ''} disabled={busy} onChange={(e) => void setTaker(role, e.target.value)}
              className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-raised px-2 text-base text-ink sm:text-sm"
            >
              {bySetPieces.map((p) => <option key={p.id} value={p.id}>{shortName(p)} ({p.attributes.setPieces})</option>)}
            </select>
          </label>
        ))}
      </div>
    </Card>
  );
}
