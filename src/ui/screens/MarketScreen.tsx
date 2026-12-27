import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { estimatedPrice, POSITION_GROUP, transferWindow, wageAsk } from '../../engine';
import type { Player, PositionGroup, TransferOffer, WorldState } from '../../engine';
import { sim, useApp } from '../../store';
import { myClub, useSubTab, useWorld } from '../../store/selectors';
import { Button, Card, Empty, KitDot, PosTag, RatingBadge, Segmented } from '../components/basics';
import { ConfirmDeal, ContractDialog, CounterOffer, InfoDialog } from '../components/Deals';
import { ClubFinances, SeasonIncome } from '../components/Finances';
import { formatDate, fullName, money, shortName } from '../lib/format';

type Tab = 'market' | 'free' | 'offers' | 'finances';

export function MarketScreen() {
  const world = useWorld();
  const club = myClub(world);
  const waiting = openOffers(world, club.id).length;
  const tabs: Array<{ value: Tab; label: string }> = [
    { value: 'market', label: 'Market' }, { value: 'free', label: 'Free Agents' },
    { value: 'offers', label: waiting > 0 ? `Offers (${waiting})` : 'Offers' }, { value: 'finances', label: 'Finances' },
  ];
  const [tab, setTab] = useSubTab('market', tabs);
  return (
    <div className="space-y-4">
      <h1 className="sr-only">Transfer market</h1>
      <WindowBanner world={world} />
      <Segmented label="Market view" options={tabs} value={tab} onChange={setTab} />
      {(tab === 'market' || tab === 'free') && <PlayerSearch key={tab} world={world} free={tab === 'free'} />}
      {tab === 'offers' && <Offers world={world} />}
      {tab === 'finances' && <div className="grid items-start gap-4 lg:grid-cols-2"><ClubFinances club={club} /><SeasonIncome world={world} club={club} /></div>}
    </div>
  );
}

const openOffers = (world: WorldState, clubId: string): TransferOffer[] =>
  Object.values(world.transferOffers).filter((o) => (o.fromClubId === clubId && o.status === 'PENDING') || (o.toClubId === clubId && o.status === 'COUNTERED'));

const dayMonth = (iso: string): string => formatDate(iso).replace(/^\w+,? /, '');

function WindowBanner({ world }: { world: WorldState }) {
  const w = transferWindow(world);
  const name = w.name === 'SUMMER' ? 'Summer' : 'Winter';
  return (
    <p className={`rounded-xl border px-4 py-3 text-sm font-semibold ${w.open ? 'border-accent text-accent' : 'border-line text-muted'}`}>
      {w.open
        ? `${name} Window Open · ${w.days === 0 ? 'last day' : `${w.days} ${w.days === 1 ? 'day' : 'days'} left`}`
        : `Window Closed (Opens ${dayMonth(w.date)}) · free agents can still sign`}
    </p>
  );
}

interface Filters {
  group: PositionGroup | 'ALL';
  minOvr: number;
  maxAge: number;
  name: string;
  listedOnly: boolean;
}
const NO_FILTERS: Filters = { group: 'ALL', minOvr: 50, maxAge: 40, name: '', listedOnly: false };
/** Kept while the app is open, so looking at a profile does not lose the search. */
const remembered: Record<'market' | 'free', Filters> = { market: NO_FILTERS, free: NO_FILTERS };
const GROUPS = (['ALL', 'GK', 'DEF', 'MID', 'ATT'] as const).map((value) => ({ value, label: value }));
const PAGE = 30;

function PlayerSearch({ world, free }: { world: WorldState; free: boolean }) {
  const [filters, setFilters] = useState(remembered[free ? 'free' : 'market']);
  const [limit, setLimit] = useState(PAGE);
  const [chosen, setChosen] = useState<string | null>(null);
  const clubId = myClub(world).id;
  const change = (patch: Partial<Filters>): void => {
    const next = { ...filters, ...patch };
    remembered[free ? 'free' : 'market'] = next;
    setFilters(next);
    setLimit(PAGE);
  };
  const found = useMemo(() => {
    const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const name = plain(filters.name.trim());
    return Object.values(world.players)
      .filter((p) => (free ? p.contract.clubId === null : p.contract.clubId !== null && p.contract.clubId !== clubId))
      .filter((p) => (filters.group === 'ALL' || POSITION_GROUP[p.primaryPosition] === filters.group) && p.ovr >= filters.minOvr && p.age <= filters.maxAge)
      .filter((p) => (!filters.listedOnly || world.transferListings[p.id] !== undefined) && plain(fullName(p)).includes(name))
      .sort((a, b) => b.ovr - a.ovr || b.pot - a.pot || (a.id < b.id ? -1 : 1));
  }, [world, free, filters, clubId]);
  const player = chosen === null ? undefined : world.players[chosen];
  return (
    <div className="space-y-3 lg:grid lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start lg:gap-4 lg:space-y-0">
      <Card className="space-y-3">
        <Segmented label="Position" options={GROUPS} value={filters.group} onChange={(group) => change({ group })} />
        <input
          type="search" aria-label="Search by name" placeholder="Search by name" value={filters.name} onChange={(e) => change({ name: e.target.value })}
          className="h-11 w-full rounded-lg border border-line bg-raised px-3 text-base text-ink placeholder:text-muted"
        />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-1 lg:gap-1">
          <Range label="Min OVR" value={filters.minOvr} min={50} max={90} onChange={(minOvr) => change({ minOvr })} />
          <Range label="Max age" value={filters.maxAge} min={17} max={40} onChange={(maxAge) => change({ maxAge })} />
        </div>
        {!free && (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
            <input type="checkbox" checked={filters.listedOnly} onChange={(e) => change({ listedOnly: e.target.checked })} className="size-5 accent-accent" />
            Transfer Listed Only
          </label>
        )}
      </Card>
      <section className="min-w-0 space-y-2">
        <div className="flex justify-between pr-3.5 text-sm tabular-nums text-muted">
          <h2>{found.length} {found.length === 1 ? 'player' : 'players'}</h2>
          {found.length > 0 && <span aria-hidden className="flex gap-2.5 text-xs"><span className="w-8 text-center">OVR</span><span className="w-8 text-center">POT</span></span>}
        </div>
        {found.length === 0 ? <Card><Empty>No players match these filters.</Empty></Card> : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {found.slice(0, limit).map((p) => <MarketRow key={p.id} world={world} player={p} onOpen={() => setChosen(p.id)} />)}
          </ul>
        )}
        {found.length > limit && <Button className="w-full" onClick={() => setLimit(limit + PAGE)}>Show more</Button>}
      </section>
      {player && <TargetDialog world={world} player={player} onClose={() => setChosen(null)} />}
    </div>
  );
}

function Range({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between"><span className="text-muted">{label}</span><span className="font-semibold tabular-nums">{value}</span></span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-11 w-full accent-accent" />
    </label>
  );
}

function MarketRow({ world, player: p, onOpen }: { world: WorldState; player: Player; onOpen: () => void }) {
  const club = p.contract.clubId ? world.clubs[p.contract.clubId] : undefined;
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex min-h-14 w-full items-center gap-2.5 px-3 text-left hover:bg-raised">
        <PosTag position={p.primaryPosition} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium">{shortName(p)}</span>
            {world.transferListings[p.id] && <span className="shrink-0 rounded bg-emerald-950 px-1 text-xs font-semibold text-accent">Listed</span>}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-xs tabular-nums text-muted">
            {club && <><KitDot club={club} size={12} />{club.shortName} · </>}{p.age} yrs · {club ? money(estimatedPrice(world, p)) : `${money(wageAsk(myClub(world), p))}/wk`}
          </span>
        </span>
        <RatingBadge value={p.ovr} /><RatingBadge value={p.pot} />
      </button>
    </li>
  );
}

/** Goes straight to the offer form when a deal is possible, otherwise explains why not. */
function TargetDialog({ world, player, onClose }: { world: WorldState; player: Player; onClose: () => void }) {
  const go = useApp((s) => s.go);
  const club = myClub(world);
  const counter = Object.values(world.transferOffers).find((o) => o.playerId === player.id && o.toClubId === club.id && o.status === 'COUNTERED');
  const possible = player.contract.clubId === null || transferWindow(world).open;
  if (possible && !counter) return <ContractDialog world={world} player={player} onClose={onClose} onProfile={() => go({ screen: 'player', id: player.id })} />;
  return (
    <InfoDialog title={fullName(player)} onClose={onClose} onProfile={() => go({ screen: 'player', id: player.id })}>
      {counter ? <CounterOffer world={world} offer={counter} /> : (
        <p className="text-sm text-muted">Market value {money(player.marketValue)}. Offers can be made when the next window opens on {dayMonth(transferWindow(world).date)}.</p>
      )}
    </InfoDialog>
  );
}

function Offers({ world }: { world: WorldState }) {
  const go = useApp((s) => s.go);
  const club = myClub(world);
  const [answer, setAnswer] = useState<{ offer: TransferOffer; accept: boolean } | null>(null);
  const open = openOffers(world, club.id);
  const deals = Object.values(world.transferOffers).filter((o) => o.status === 'COMPLETED').reverse()
    .sort((a, b) => (a.createdDate < b.createdDate ? 1 : a.createdDate > b.createdDate ? -1 : 0));
  const mine = deals.filter((o) => o.toClubId === club.id || o.fromClubId === club.id);
  const nameOf = (o: TransferOffer): string => { const p = world.players[o.playerId]; return p ? fullName(p) : 'Former player'; };
  const history = (rows: TransferOffer[]): ReactNode => (
    <ul className="divide-y divide-line">
      {rows.map((o) => (
        <li key={o.id}>
          <button type="button" className="flex min-h-12 w-full items-center gap-3 py-1 text-left text-sm hover:text-accent" onClick={() => go({ screen: 'player', id: o.playerId })}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{nameOf(o)}</span>
              <span className="block truncate text-xs text-muted">{o.fromClubId ? world.clubs[o.fromClubId]?.shortName : 'Free agent'} → {world.clubs[o.toClubId]?.shortName} · {formatDate(o.createdDate)}</span>
            </span>
            <span className="font-semibold tabular-nums">{o.fee > 0 ? money(o.fee) : 'Free'}</span>
          </button>
        </li>
      ))}
    </ul>
  );
  const bidder = answer && world.clubs[answer.offer.toClubId];
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title="Waiting for your answer">
        {open.length === 0 && <Empty>No open offers. List a player on their profile to attract bids.</Empty>}
        <ul className="divide-y divide-line">
          {open.map((o) => {
            const p = world.players[o.playerId];
            return (
              <li key={o.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                <button type="button" className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-medium hover:text-accent" onClick={() => go({ screen: 'player', id: o.playerId })}>
                  {p && <PosTag position={p.primaryPosition} />}<span className="min-w-0 flex-1 truncate">{nameOf(o)}</span>{p && <RatingBadge value={p.ovr} />}
                </button>
                {o.toClubId === club.id ? <CounterOffer world={world} offer={o} /> : (
                  <>
                    <p className="text-sm">{world.clubs[o.toClubId]?.name} offer <strong className="tabular-nums">{money(o.fee)}</strong>{p && <span className="text-muted"> (value {money(p.marketValue)})</span>}</p>
                    <div className="flex gap-2">
                      <Button className="flex-1" onClick={() => setAnswer({ offer: o, accept: false })}>Reject</Button>
                      <Button variant="primary" className="flex-1" onClick={() => setAnswer({ offer: o, accept: true })}>Accept</Button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
      <div className="space-y-4">
        {mine.length > 0 && <Card title="Your deals this season">{history(mine)}</Card>}
        <Card title="Latest transfers">{deals.length === 0 ? <Empty>No transfers yet this season.</Empty> : history(deals.slice(0, 15))}</Card>
      </div>
      {answer && (
        <ConfirmDeal
          title={`${answer.accept ? 'Sell' : 'Keep'} ${world.players[answer.offer.playerId]?.lastName}?`} action={answer.accept ? 'Sell' : 'Reject bid'} onClose={() => setAnswer(null)}
          text={answer.accept ? `${bidder?.name} pay ${money(answer.offer.fee)}. The player leaves at once.` : `${bidder?.name} will not bid again this season.`}
          call={() => sim.call('answerBid', answer.offer.id, answer.accept)}
        />
      )}
    </div>
  );
}
