import { ArrowLeft, Dices, Download, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { SaveMeta } from '../../engine';
import { sim, useApp } from '../../store';
import type { ClubPreview } from '../../worker/handler';
import { Button, Card, Empty, KitDot, RatingBadge } from '../components/basics';
import { formatFullDate, money, ordinal } from '../lib/format';

const randomSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0] as number;

export function NewCareerScreen() {
  const [creating, setCreating] = useState(false);
  return (
    <main className="mx-auto max-w-3xl px-4 pb-10 pt-[calc(1.5rem+env(safe-area-inset-top))]">
      {creating ? <Wizard onCancel={() => setCreating(false)} /> : <SaveList onNew={() => setCreating(true)} />}
    </main>
  );
}

function SaveList({ onNew }: { onNew: () => void }) {
  const saves = useApp((s) => s.saves);
  const refresh = useApp((s) => s.refreshSaves);
  const importFile = useApp((s) => s.importFile);
  const busy = useApp((s) => s.pendingOp !== null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => void refresh(), [refresh]);
  return (
    <>
      <h1 className="text-2xl font-bold">Browser Soccer Manager</h1>
      <p className="mt-1 text-sm text-muted">Careers are saved on this device. Export one to back it up or move it.</p>
      <div className="my-5 flex flex-wrap gap-2">
        <Button variant="primary" className="flex-1" onClick={onNew}>New career</Button>
        <Button className="flex-1" disabled={busy} onClick={() => picker.current?.click()}><Upload size={16} aria-hidden /> Import save</Button>
        <input
          ref={picker} type="file" accept="application/json,.json" className="hidden" aria-label="Save file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ''; // allows picking the same file again
            if (file) void importFile(file);
          }}
        />
      </div>
      {saves?.length === 0 && <Card><Empty>No careers yet. Start one to pick your club.</Empty></Card>}
      <ul className="space-y-3">{saves?.map((s) => <li key={s.id}><SaveRow save={s} /></li>)}</ul>
    </>
  );
}

function SaveRow({ save }: { save: SaveMeta }) {
  const { navigate, downloadSave, removeSave } = useApp.getState();
  const busy = useApp((s) => s.pendingOp !== null);
  const [confirming, setConfirming] = useState(false);
  return (
    <Card>
      <p className="truncate font-semibold">{save.name}</p>
      <p className="mt-0.5 text-sm text-muted">Season {save.seasonNumber} · {formatFullDate(save.currentDate)}</p>
      {confirming ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="w-full text-sm">Delete this career for good?</span>
          <Button variant="danger" className="flex-1" disabled={busy} onClick={() => void removeSave(save.id)}>Delete</Button>
          <Button className="flex-1" onClick={() => setConfirming(false)}>Keep</Button>
        </div>
      ) : (
        <div className="mt-3 flex gap-2">
          <Button variant="primary" className="flex-1" disabled={busy} onClick={() => navigate({ saveId: save.id, screen: 'home' })}>Continue</Button>
          <Button className="px-3" aria-label={`Export ${save.name}`} title="Export JSON" disabled={busy} onClick={() => void downloadSave(save)}><Download size={18} aria-hidden /></Button>
          <Button variant="danger" className="px-3" aria-label={`Delete ${save.name}`} title="Delete" onClick={() => setConfirming(true)}><Trash2 size={18} aria-hidden /></Button>
        </div>
      )}
    </Card>
  );
}

function Wizard({ onCancel }: { onCancel: () => void }) {
  const createCareer = useApp((s) => s.createCareer);
  const showToast = useApp((s) => s.showToast);
  const busy = useApp((s) => s.pendingOp !== null);
  const [name, setName] = useState('');
  const [seedText, setSeedText] = useState('');
  const [seed, setSeed] = useState<number | null>(null);
  const [clubs, setClubs] = useState<ClubPreview[] | null>(null);

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const chosen = seedText.trim() === '' ? randomSeed() : Number(seedText);
    if (!Number.isInteger(chosen) || chosen < 0 || chosen > 0xffffffff) {
      showToast('The seed must be a whole number from 0 to 4294967295', 'error');
      return;
    }
    setSeed(chosen);
    setClubs(null);
    sim.call('previewClubs', chosen).then(setClubs, (err: Error) => {
      setSeed(null);
      showToast(err.message, 'error');
    });
  };

  if (seed === null) {
    return (
      <form onSubmit={submit}>
        <Button variant="ghost" className="-ml-3 px-3" onClick={onCancel}><ArrowLeft size={18} aria-hidden /> Back</Button>
        <h1 className="mb-5 mt-2 text-2xl font-bold">New career</h1>
        <label className="block text-sm font-medium" htmlFor="manager">Manager name</label>
        <input
          id="manager" required maxLength={40} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)}
          className="mt-1.5 h-12 w-full rounded-lg border border-line bg-panel px-3 text-base"
        />
        <details className="mt-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted">Advanced</summary>
          <label className="block text-sm font-medium" htmlFor="seed">World seed</label>
          <input
            id="seed" inputMode="numeric" autoComplete="off" value={seedText} onChange={(e) => setSeedText(e.target.value)} placeholder="Random"
            className="mt-1.5 h-12 w-full rounded-lg border border-line bg-panel px-3 text-base tabular-nums"
          />
          <p className="mt-1.5 text-xs text-muted">The same seed always creates the same clubs and players.</p>
        </details>
        <Button type="submit" variant="primary" className="mt-5 w-full" disabled={name.trim() === ''}>Choose a club</Button>
      </form>
    );
  }
  const start = (clubId: string): void => void createCareer(seed, name.trim(), clubId);
  return (
    <>
      <Button variant="ghost" className="-ml-3 px-3" onClick={() => setSeed(null)}><ArrowLeft size={18} aria-hidden /> Back</Button>
      <h1 className="mb-4 mt-2 text-2xl font-bold">Choose a club</h1>
      <Button className="mb-3 w-full" disabled={busy || !clubs} onClick={() => start('RANDOM')}><Dices size={18} aria-hidden /> Random club</Button>
      {!clubs && <Empty>Creating clubs…</Empty>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {clubs?.map((c) => (
          <li key={c.id}>
            <button
              type="button" disabled={busy} onClick={() => start(c.id)}
              className="flex w-full items-center gap-3 rounded-xl border border-line bg-panel p-3 text-left hover:border-accent disabled:opacity-50"
            >
              <KitDot club={c} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{c.name}</span>
                <span className="block text-xs text-muted">{c.tier} · target {ordinal(c.expectedFinish)}</span>
                <span className="block text-xs tabular-nums text-muted">Budget {money(c.transferBudget)}</span>
              </span>
              <RatingBadge value={c.ovr} label="OVR" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
