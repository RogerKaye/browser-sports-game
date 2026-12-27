import { Minus, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { calculateMarketValue, estimatedPrice, MAX_CONTRACT_YEARS, mustKeep, severance, transferWindow, usualYears, wageAsk, wantsClub } from '../../engine';
import type { DealResult, Player, TransferOffer, WorldState } from '../../engine';
import { sim, useApp } from '../../store';
import { myClub } from '../../store/selectors';
import type { DealUpdate } from '../../worker/handler';
import { fullName, money } from '../lib/format';
import { Button, Card, Segmented } from './basics';
import { Dialog } from './Dialog';

/** Runs a deal and keeps its refusal on screen; closes the dialog on success. */
function useDeal(onDone: () => void) {
  const deal = useApp((s) => s.deal);
  const busy = useApp((s) => s.pendingOp !== null);
  const [refused, setRefused] = useState<string | null>(null);
  const submit = async (call: () => Promise<DealUpdate>): Promise<void> => {
    const result: DealResult = await deal(call);
    if (result.ok) onDone();
    else setRefused(result.message);
  };
  return { submit, busy, refused };
}

const Refusal = ({ text }: { text: string | null }) => (
  <p role="status" className="min-h-5 text-sm font-medium text-solid">{text}</p>
);

function Facts({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm tabular-nums">
      {rows.map(([label, value]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
    </dl>
  );
}

function Amount({ label, value, step, onChange }: { label: string; value: number; step: number; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm"><label htmlFor={id} className="text-muted">{label}</label><span className="font-semibold tabular-nums">{money(value)}</span></div>
      <div className="flex gap-2">
        <Button className="px-0" aria-label={`Lower ${label.toLowerCase()}`} onClick={() => onChange(Math.max(0, value - step))}><Minus size={18} aria-hidden /></Button>
        <input
          id={id} inputMode="numeric" value={value.toLocaleString('en-GB')}
          onChange={(e) => onChange(Math.min(999_999_999, Number(e.target.value.replace(/\D/g, ''))))}
          className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-raised px-3 text-center text-base tabular-nums text-ink"
        />
        <Button className="px-0" aria-label={`Raise ${label.toLowerCase()}`} onClick={() => onChange(value + step)}><Plus size={18} aria-hidden /></Button>
      </div>
    </div>
  );
}

const ProfileLink = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} className="min-h-11 text-sm font-semibold text-accent">View profile</button>
);

export function InfoDialog({ title, onClose, onProfile, children }: { title: string; onClose: () => void; onProfile: () => void; children: ReactNode }) {
  return (
    <Dialog label={title} onClose={onClose}>
      <h2 className="text-lg font-bold">{title}</h2>
      <ProfileLink onClick={onProfile} />
      {children}
      <Button className="mt-4 w-full" onClick={onClose}>Close</Button>
    </Dialog>
  );
}

const feeStep = (v: number): number => (v >= 20e6 ? 1e6 : v >= 2e6 ? 250_000 : 50_000);
const YEARS = ['1', '2', '3', '4'] as const;

/** Buy, sign or renew: the three deals that end in a contract. */
export function ContractDialog({ world, player, onClose, onProfile }: { world: WorldState; player: Player; onClose: () => void; onProfile?: () => void }) {
  const club = myClub(world);
  const seller = player.contract.clubId ? world.clubs[player.contract.clubId] : undefined;
  const mode = !seller ? 'sign' : seller.id === club.id ? 'renew' : 'buy';
  const price = estimatedPrice(world, player);
  const ask = wageAsk(club, player);
  const maxYears = mode === 'renew' ? Math.min(4, MAX_CONTRACT_YEARS - player.contract.yearsRemaining) : 4;
  const [fee, setFee] = useState(price);
  const [wage, setWage] = useState(ask);
  const [years, setYears] = useState(Math.min(maxYears, usualYears(player)));
  const { submit, busy, refused } = useDeal(onClose);
  const { transferBudget, wageBudgetWeekly, currentWagesWeekly } = club.finances;
  const title = mode === 'sign' ? 'Sign free agent' : mode === 'renew' ? 'Renew contract' : 'Make an offer';
  const terms = { wage, years };
  const send = (): void => void submit(() =>
    mode === 'sign' ? sim.call('signFreeAgent', player.id, terms)
      : mode === 'renew' ? sim.call('renewPlayer', player.id, terms)
        : sim.call('makeOffer', player.id, fee, terms));
  return (
    <Dialog label={title} onClose={onClose}>
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="text-sm text-muted">{fullName(player)} · {player.primaryPosition} · {player.age} · OVR {player.ovr} / POT {player.pot}</p>
      {onProfile ? <ProfileLink onClick={onProfile} /> : <div className="h-4" />}
      <div className="space-y-4">
        <Facts rows={[
          ...(mode === 'buy' ? [
            ['Market value', money(player.marketValue)], [world.transferListings[player.id] ? 'Asking price' : 'Est. price', money(price)],
            ['Transfer budget left', money(transferBudget)],
          ] as Array<[string, ReactNode]> : []),
          ...(mode === 'renew' ? [['Wage now', money(player.contract.wageWeekly)], ['Contract now', `${player.contract.yearsRemaining} yr`]] as Array<[string, ReactNode]> : []),
          ['Wage budget left', <span className={wageBudgetWeekly < currentWagesWeekly ? 'text-poor' : ''}>{money(wageBudgetWeekly - currentWagesWeekly)}</span>],
          ['Player asks for', `${money(ask)}/wk`],
        ]} />
        {!wantsClub(club, player) && <p className="text-sm text-solid">This player prefers a higher-reputation club.</p>}
        {mode === 'buy' && <Amount label="Transfer fee" value={fee} step={feeStep(price)} onChange={setFee} />}
        <Amount label="Weekly wage" value={wage} step={ask >= 50_000 ? 5000 : 1000} onChange={setWage} />
        <div>
          <p className="mb-1 text-sm text-muted">{mode === 'renew' ? 'Years to add' : 'Contract years'}</p>
          <Segmented label="Contract years" value={String(years) as (typeof YEARS)[number]} options={YEARS.slice(0, Math.max(1, maxYears)).map((y) => ({ value: y, label: y }))} onChange={(y) => setYears(Number(y))} />
        </div>
        <Refusal text={refused} />
        <div className="flex gap-2">
          <Button className="flex-1" onClick={onClose}>Cancel</Button>
          <Button variant="primary" className="flex-1" disabled={busy || maxYears < 1} onClick={send}>{mode === 'buy' ? 'Send offer' : mode === 'sign' ? 'Sign' : 'Renew'}</Button>
        </div>
      </div>
    </Dialog>
  );
}

function ListingDialog({ world, player, onClose }: { world: WorldState; player: Player; onClose: () => void }) {
  const value = calculateMarketValue(player);
  const [price, setPrice] = useState(world.transferListings[player.id]?.askingPrice ?? value);
  const { submit, busy, refused } = useDeal(onClose);
  return (
    <Dialog label="List for transfer" onClose={onClose}>
      <h2 className="text-lg font-bold">List {player.lastName} for transfer</h2>
      <p className="mb-4 mt-1 text-sm text-muted">Clubs bid between 85% and 115% of the market value, {money(value)}, and never above your asking price. Bids arrive while the transfer window is open.</p>
      <Amount label="Asking price" value={price} step={feeStep(value)} onChange={setPrice} />
      <Refusal text={refused} />
      <div className="mt-2 flex gap-2">
        <Button className="flex-1" onClick={onClose}>Cancel</Button>
        <Button variant="primary" className="flex-1" disabled={busy} onClick={() => void submit(() => sim.call('setListing', player.id, price))}>List player</Button>
      </div>
    </Dialog>
  );
}

export function ConfirmDeal({ title, text, action, danger, call, onClose }: {
  title: string; text: string; action: string; danger?: boolean; call: () => Promise<DealUpdate>; onClose: () => void;
}) {
  const { submit, busy, refused } = useDeal(onClose);
  return (
    <Dialog label={title} onClose={onClose}>
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="mt-1 text-sm text-muted">{text}</p>
      <Refusal text={refused} />
      <div className="mt-2 flex gap-2">
        <Button className="flex-1" onClick={onClose}>Cancel</Button>
        <Button variant={danger ? 'danger' : 'primary'} className="flex-1" disabled={busy} onClick={() => void submit(call)}>{action}</Button>
      </div>
    </Dialog>
  );
}

/** The seller has named a price for a player the user bid for. */
export function CounterOffer({ world, offer }: { world: WorldState; offer: TransferOffer }) {
  const [refused, setRefused] = useState<string | null>(null);
  const deal = useApp((s) => s.deal);
  const busy = useApp((s) => s.pendingOp !== null);
  const seller = offer.fromClubId ? world.clubs[offer.fromClubId] : undefined;
  const price = offer.counterFee ?? 0;
  const answer = async (fee: number | null): Promise<void> => {
    const r = await deal(() => sim.call('answerCounter', offer.id, fee));
    setRefused(r.ok ? null : r.message);
  };
  return (
    <div className="space-y-2">
      <p className="text-sm">{seller?.name} want <strong className="tabular-nums">{money(price)}</strong>. You offered {money(offer.fee)}.</p>
      {refused && <Refusal text={refused} />}
      <div className="flex gap-2">
        <Button className="flex-1" disabled={busy} onClick={() => void answer(null)}>Walk away</Button>
        <Button variant="primary" className="flex-1" disabled={busy} onClick={() => void answer(price)}>Pay {money(price)}</Button>
      </div>
    </div>
  );
}

/** Everything the user can do with this player, on the player's profile. */
export function PlayerActions({ world, player }: { world: WorldState; player: Player }) {
  const [open, setOpen] = useState<'contract' | 'list' | 'release' | null>(null);
  const deal = useApp((s) => s.deal);
  const busy = useApp((s) => s.pendingOp !== null);
  const club = myClub(world);
  const window = transferWindow(world);
  const close = (): void => setOpen(null);
  const listing = world.transferListings[player.id];
  const mine = player.contract.clubId === club.id;
  const free = player.contract.clubId === null;
  const counter = Object.values(world.transferOffers).find((o) => o.playerId === player.id && o.toClubId === club.id && o.status === 'COUNTERED');
  const keep = mine ? mustKeep(world, club, player) : null;
  return (
    <Card title="Actions">
      {mine ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Button className="px-2" disabled={busy || player.contract.yearsRemaining >= MAX_CONTRACT_YEARS} onClick={() => setOpen('contract')}>Renew</Button>
            {listing
              ? <Button className="px-2" disabled={busy} onClick={() => void deal(() => sim.call('setListing', player.id, null))}>Unlist</Button>
              : <Button className="px-2" disabled={busy} onClick={() => setOpen('list')}>List</Button>}
            <Button variant="danger" className="px-2" disabled={busy || keep !== null} onClick={() => setOpen('release')}>Release</Button>
          </div>
          {listing && <p className="mt-2 text-sm text-muted">For sale at {money(listing.askingPrice)}.</p>}
          {keep && <p className="mt-2 text-sm text-muted">{keep}.</p>}
        </>
      ) : counter ? <CounterOffer world={world} offer={counter} /> : (
        <>
          <Button variant="primary" className="w-full" disabled={busy || (!free && !window.open)} onClick={() => setOpen('contract')}>{free ? 'Sign Free Agent' : 'Make Offer'}</Button>
          <p className="mt-2 text-sm text-muted">
            {free ? `Asks for ${money(wageAsk(club, player))} a week.`
              : window.open ? `${listing ? 'Asking price' : 'Est. price'} ${money(estimatedPrice(world, player))}.` : 'The transfer window is closed.'}
          </p>
        </>
      )}
      {open === 'contract' && <ContractDialog world={world} player={player} onClose={close} />}
      {open === 'list' && <ListingDialog world={world} player={player} onClose={close} />}
      {open === 'release' && (
        <ConfirmDeal
          title={`Release ${player.lastName}?`} action="Release" danger onClose={close} call={() => sim.call('releasePlayer', player.id)}
          text={`You get no fee and pay ${money(severance(player))} in severance. This cannot be undone.`}
        />
      )}
    </Card>
  );
}
