import { FastForward, Pause, Play, Star, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { FORMATIONS, getClashFreeKit } from '../../engine';
import type { Club, FormationId, Kit, MatchStepResult, Player, TacticalDials, WorldState } from '../../engine';
import { sim, useApp } from '../../store';
import { myClub, useWorld } from '../../store/selectors';
import { Bar, Button, Empty, PosTag, Segmented } from '../components/basics';
import { TacticControls } from '../components/TacticControls';
import { matchRatingColor, shortName } from '../lib/format';
import type { Banner } from '../match/choreography';
import { PitchRenderer } from '../match/pitchRenderer';
import type { PitchDot, PitchOptions } from '../match/pitchRenderer';
import { LiveMatchPlayer } from '../match/playback';
import type { LiveView, Speed } from '../match/playback';
import { Ratings, Report, TeamStats } from './MatchReportScreen';

const DESKTOP = '(min-width: 1024px)';

/**
 * The match on screen. It is kept outside React because React may unmount and remount a screen without
 * the user having left, which must not end the match.
 */
let current: { fixtureId: string; player: LiveMatchPlayer; leaving?: ReturnType<typeof setTimeout> } | null = null;

function openPlayer(fixtureId: string): LiveMatchPlayer {
  if (current?.fixtureId === fixtureId) {
    clearTimeout(current.leaving);
    return current.player;
  }
  const player = new LiveMatchPlayer(
    {
      start: () => sim.call('startLiveMatch', fixtureId),
      step: () => sim.call('stepLiveMatch'),
      finish: () => sim.call('finishLiveMatch'),
      tactics: (patch) => sim.call('applyLiveTactics', patch),
      substitute: (outId, inId) => sim.call('substituteLive', outId, inId),
    },
    useApp.getState().acceptLive,
  );
  current = { fixtureId, player };
  return player;
}

/** Stops watching. The assistant finishes a match that is not over yet. */
function leaveMatch(fixtureId: string): Promise<void> {
  if (current?.fixtureId !== fixtureId) return Promise.resolve();
  clearTimeout(current.leaving);
  current.player.close();
  current = null;
  return useApp.getState().leaveLive();
}

/** Leaving this screen in any way, including Back, leaves the match. */
export function LiveScreen({ fixtureId }: { fixtureId: string }) {
  const [player, setPlayer] = useState<LiveMatchPlayer | null>(null);
  useEffect(() => {
    setPlayer(openPlayer(fixtureId));
    return () => {
      if (current?.fixtureId === fixtureId) current.leaving = setTimeout(() => void leaveMatch(fixtureId), 0);
    };
  }, [fixtureId]);
  return player ? <LiveMatch player={player} fixtureId={fixtureId} /> : null;
}

type Tab = 'feed' | 'tactics' | 'stats' | 'ratings';
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'feed', label: 'Commentary' }, { value: 'tactics', label: 'Tactics & Subs' }, { value: 'stats', label: 'Stats' }, { value: 'ratings', label: 'Ratings' },
];

function LiveMatch({ player, fixtureId }: { player: LiveMatchPlayer; fixtureId: string }) {
  const world = useWorld();
  const view = useSyncExternalStore(player.subscribe, player.getView);
  const [tab, setTab] = useState<Tab>('feed');
  const [leaving, setLeaving] = useState(false);
  const [leavingBusy, setLeavingBusy] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const { go, showToast } = useApp.getState();
  const fixture = world.fixtures[fixtureId];
  const failed = view.status === 'FAILED' ? view.error : null;

  useEffect(() => {
    if (failed === null) return;
    // An already played match has a report to show instead.
    if (fixture?.status === 'COMPLETED') go({ screen: 'match', id: fixtureId }, true);
    else {
      showToast(failed, 'error');
      go({ screen: 'home' }, true);
    }
  }, [failed, fixture?.status, fixtureId, go, showToast]);

  if (!fixture || !view.step) return <p className="py-16 text-center text-sm text-muted">Teams are coming out…</p>;
  const home = world.clubs[fixture.homeClubId]!;
  const away = world.clubs[fixture.awayClubId]!;
  const kits = getClashFreeKit(home, away);
  const mySide = myClub(world).id === home.id ? 'home' : 'away';
  const continueOn = (): void => go({ screen: 'match', id: fixtureId }, true);
  const leave = async (): Promise<void> => {
    setLeavingBusy(true);
    await leaveMatch(fixtureId);
    const played = useApp.getState().world?.fixtures[fixtureId]?.status === 'COMPLETED';
    go(played ? { screen: 'match', id: fixtureId } : { screen: 'home' }, true);
  };
  const resume = (): void => {
    setAdjusting(false);
    player.startSecondHalf();
  };

  return (
    <div className="fixed inset-0 flex flex-col bg-app pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] lg:grid lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
      <div className="flex min-h-0 flex-[5] flex-col">
        <Scoreboard view={view} home={home} away={away} kits={kits} onLeave={() => { if (view.status === 'PLAYING') player.togglePause(); setLeaving(true); }} />
        {view.status === 'HALFTIME'
          ? <div className="px-2 pb-2"><Button variant="primary" className="w-full" onClick={resume}>Start Second Half</Button></div>
          : <SpeedBar view={view} player={player} />}
        <Pitch player={player} world={world} view={view} kits={kits} flipped={mySide === 'away'} />
      </div>

      <div className="flex min-h-0 flex-[3] flex-col border-t border-line bg-panel lg:border-l lg:border-t-0">
        <div className="p-1.5"><Segmented label="Match details" options={TABS} value={tab} onChange={setTab} /></div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
          {tab === 'feed' && <Feed view={view} />}
          {tab === 'tactics' && <LiveTactics player={player} world={world} step={view.step} side={mySide} over={view.status === 'FINISHED'} />}
          {tab === 'stats' && <TeamStats home={view.step.stats.home} away={view.step.stats.away} />}
          {tab === 'ratings' && <LiveRatings world={world} step={view.step} home={home} away={away} mine={mySide} />}
        </div>
      </div>

      {view.status === 'HALFTIME' && !adjusting && (
        <Dialog label="Half-time">
          <p className="text-center text-sm text-muted">Half-time</p>
          <p className="mb-4 mt-1 text-center text-2xl font-bold tabular-nums">{home.shortName} {view.homeScore} - {view.awayScore} {away.shortName}</p>
          <HalftimeStats step={view.step} />
          <Button variant="primary" className="mt-4 min-h-12 w-full" autoFocus onClick={resume}>Start Second Half</Button>
          <Button className="mt-2 w-full" onClick={() => { setTab('tactics'); setAdjusting(true); }}>Adjust Tactics</Button>
        </Dialog>
      )}
      {view.status === 'FINISHED' && view.step.result && (
        <Dialog label="Full-time" wide>
          <p className="mb-3 text-center text-sm text-muted">Full-time</p>
          <div className="space-y-4"><Report world={world} report={view.step.result} linked={false} /></div>
          <div className="sticky -bottom-4 -mx-4 mt-4 border-t border-line bg-panel p-4">
            <Button variant="primary" className="min-h-12 w-full" autoFocus onClick={continueOn}>Continue</Button>
          </div>
        </Dialog>
      )}
      {leaving && view.status !== 'FINISHED' && (
        <Dialog label="Leave match">
          <p className="font-semibold">Leave this match?</p>
          <p className="mt-1 text-sm text-muted">Your assistant will finish it for you, and the result will count.</p>
          <div className="mt-4 flex gap-2">
            <Button variant="danger" className="flex-1" disabled={leavingBusy} onClick={() => void leave()}>Leave</Button>
            <Button className="flex-1" autoFocus disabled={leavingBusy} onClick={() => setLeaving(false)}>Stay</Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Dialog({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-app/80 p-3">
      <div role="dialog" aria-modal="true" aria-label={label} className={`max-h-full w-full overflow-y-auto rounded-xl border border-line bg-panel p-4 ${wide ? 'max-w-3xl' : 'max-w-sm'}`}>
        {children}
      </div>
    </div>
  );
}

function Swatch({ kit }: { kit: Kit }) {
  return <span aria-hidden className="size-3.5 shrink-0 rounded-full border border-muted" style={{ background: kit.color }} />;
}

function Scoreboard({ view, home, away, kits, onLeave }: { view: LiveView; home: Club; away: Club; kits: { home: Kit; away: Kit }; onLeave: () => void }) {
  const { stats } = view.step!;
  const clock = `${view.minute}${view.stoppageMinute > 0 ? `+${view.stoppageMinute}` : ''}'`;
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 pl-3 pr-1 tabular-nums">
      <h1 className="flex min-w-0 items-center gap-2 font-bold" aria-label={`${home.name} ${view.homeScore}, ${away.name} ${view.awayScore}`}>
        <Swatch kit={kits.home} />{home.shortName}
        <span className="whitespace-nowrap rounded bg-raised px-2 py-0.5 text-lg">{view.homeScore} - {view.awayScore}</span>
        {away.shortName}<Swatch kit={kits.away} />
      </h1>
      <span className="ml-auto min-w-11 text-right font-semibold text-accent">{clock}</span>
      <span className="whitespace-nowrap text-xs text-muted">xG {stats.home.xg.toFixed(1)}-{stats.away.xg.toFixed(1)}</span>
      <Button variant="ghost" className="px-0" aria-label="Leave match" onClick={onLeave}><X size={20} aria-hidden /></Button>
    </header>
  );
}

function SpeedBar({ view, player }: { view: LiveView; player: LiveMatchPlayer }) {
  const paused = view.status === 'PAUSED';
  const pill = (speed: Speed, label: ReactNode, grow = false): ReactNode => {
    const on = view.speed === speed && !paused;
    return (
      <button
        key={speed} type="button" aria-pressed={on} onClick={() => player.setSpeed(speed)}
        className={`flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-colors ${grow ? 'flex-[2.5]' : 'flex-1'} ${
          on ? 'bg-accent text-emerald-950' : 'bg-raised text-muted hover:text-ink'}`}
      >
        {label}
      </button>
    );
  };
  return (
    <div role="group" aria-label="Playback speed" className="flex shrink-0 gap-1.5 px-2 pb-2">
      <Button className="px-0" aria-label={paused ? 'Resume' : 'Pause'} onClick={() => player.togglePause()}>
        {paused ? <Play size={18} aria-hidden /> : <Pause size={18} aria-hidden />}
      </Button>
      {pill(1, '1×')}{pill(4, '4×')}{pill(8, '8×')}
      {pill('HIGHLIGHTS', <><Star size={15} aria-hidden /> Highlights</>, true)}
      <Button className="px-0" aria-label="Skip to full-time" title="Skip to full-time" onClick={() => void player.skipToEnd()}><FastForward size={18} aria-hidden /></Button>
    </div>
  );
}

/** Shirt numbers for the day: the starting eleven by position, then the bench. */
function useDots(step: MatchStepResult, world: WorldState, kits: { home: Kit; away: Kit }): Record<string, PitchDot> {
  const [opening] = useState(step);
  return useMemo(() => {
    const dots: Record<string, PitchDot> = {};
    for (const side of ['home', 'away'] as const) {
      const { lineupIds, benchIds } = opening.activeTactics[side];
      [...lineupIds, ...benchIds].forEach((id, i) => { dots[id] = { kit: kits[side], number: i + 1, name: world.players[id]?.lastName ?? '' }; });
    }
    return dots;
    // Names and kits cannot change during a match.
  }, [opening]);
}

function Pitch({ player, world, view, kits, flipped }: { player: LiveMatchPlayer; world: WorldState; view: LiveView; kits: { home: Kit; away: Kit }; flipped: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dots = useDots(view.step!, world, kits);

  useEffect(() => {
    const media = window.matchMedia(DESKTOP);
    const options = (): PitchOptions => ({ portrait: !media.matches, flipped, dots });
    const renderer = new PitchRenderer(canvas.current!, options());
    const turn = (): void => renderer.configure(options());
    media.addEventListener('change', turn);
    let request = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      const { clientWidth, clientHeight } = box.current!;
      renderer.resize(clientWidth, clientHeight, window.devicePixelRatio || 1);
      // After a pause in rendering (hidden tab) carry on from where it stopped instead of jumping ahead.
      const scene = player.frame(Math.min(100, Math.max(0, now - last)));
      last = now;
      if (scene) renderer.draw(scene);
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(request);
      media.removeEventListener('change', turn);
    };
  }, [player, flipped, dots]);

  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-hidden">
      <canvas ref={canvas} role="img" aria-label="Live pitch" className="absolute inset-0 size-full" />
      {view.banner && <PitchBanner banner={view.banner} world={world} />}
      {view.status === 'PAUSED' && <span className="absolute left-1/2 top-3 -translate-x-1/2 rounded bg-app/80 px-3 py-1 text-sm font-semibold">Paused</span>}
    </div>
  );
}

function PitchBanner({ banner, world }: { banner: Banner; world: WorldState }) {
  const p = banner.playerId ? world.players[banner.playerId] : undefined;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-1/4 flex justify-center">
      <p className={`rounded-lg bg-app/85 px-6 py-2 text-center ${banner.tone === 'good' ? 'text-accent' : 'text-poor'}`}>
        <span className="block text-2xl font-extrabold">{banner.text}</span>
        {p && <span className="block text-sm text-ink">{shortName(p)}</span>}
      </p>
    </div>
  );
}

const FEED_LENGTH = 80;

function Feed({ view }: { view: LiveView }) {
  if (view.feed.length === 0) return <Empty>Waiting for kick-off.</Empty>;
  return (
    <ol className="divide-y divide-line px-1">
      {view.feed.slice(-FEED_LENGTH).reverse().map((e) => (
        <li key={e.id} className={`flex gap-3 py-2 text-sm ${e.type === 'GOAL' ? 'font-bold text-accent' : e.isHighlight ? 'font-medium text-ink' : 'text-muted'}`}>
          <span className="w-10 shrink-0 text-right tabular-nums">{e.minute}{e.stoppageMinute > 0 && `+${e.stoppageMinute}`}'</span>
          <span className="min-w-0">{e.commentary}{e.xg !== undefined && e.type.startsWith('SHOT') && <span className="tabular-nums"> ({e.xg.toFixed(2)} xG)</span>}</span>
        </li>
      ))}
    </ol>
  );
}

function LiveTactics({ player, world, step, side, over }: {
  player: LiveMatchPlayer; world: WorldState; step: MatchStepResult; side: 'home' | 'away'; over: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [outId, setOutId] = useState<string | null>(null);
  const showToast = useApp((s) => s.showToast);
  const tactics = step.activeTactics[side];
  const on = step.activeLineups[side];
  const left = step.subsRemaining[side];
  const find = (id: string): Player => world.players[id]!;
  // Someone selected here may be injured or sent off while the match runs on.
  const out = outId !== null && on.includes(outId) ? find(outId) : null;

  const apply = async (change: () => Promise<string | null>, done: string): Promise<void> => {
    setBusy(true);
    const error = await change();
    setBusy(false);
    showToast(error ?? done, error ? 'error' : 'info');
  };
  const tune = (patch: TacticalDials & { formation?: FormationId }): void =>
    void apply(() => player.changeTactics(patch), 'New instructions from the next possession');
  const bringOn = (incoming: Player): void => {
    if (!out) return;
    setOutId(null);
    void apply(() => player.substitute(out.id, incoming.id), `${incoming.lastName} on for ${out.lastName}`);
  };

  return (
    <div className="space-y-4 px-1 pt-1">
      <section>
        <div className="mb-2 flex min-h-11 items-center justify-between gap-2">
          <h2 className="min-w-0 text-sm font-semibold">
            {out ? <>Who replaces {out.lastName}?</> : <>Substitutions <span className="font-normal tabular-nums text-muted">{left}/5 left</span></>}
          </h2>
          {out && <Button onClick={() => setOutId(null)}>Cancel</Button>}
        </div>
        <ul className="overflow-hidden rounded-xl border border-line bg-app">
          {out
            ? tactics.benchIds.map(find).map((p) => (
                <SubRow key={p.id} player={p} stamina={p.fitness} value={p.ovr} disabled={busy} onTap={() => bringOn(p)} />
              ))
            : on.map((id) => (
                <SubRow
                  key={id} player={find(id)} position={FORMATIONS[tactics.formation][tactics.lineupIds.indexOf(id)]?.role} stamina={step.activeStamina[id] ?? 0} rating={step.ratings[id]?.rating}
                  disabled={busy || over || left === 0} onTap={() => setOutId(id)}
                />
              ))}
          {out && tactics.benchIds.length === 0 && <li><Empty>Nobody is left on the bench.</Empty></li>}
        </ul>
      </section>
      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Tactics</h2>
        <TacticControls tactics={tactics} disabled={busy || over} onFormation={(formation) => tune({ formation })} onDials={tune} />
      </section>
    </div>
  );
}

function SubRow({ player: p, position, stamina, rating, value, disabled, onTap }: {
  player: Player; position?: Player['primaryPosition']; stamina: number; rating?: number; value?: number; disabled: boolean; onTap: () => void;
}) {
  return (
    <li className="border-b border-line last:border-0">
      <button type="button" disabled={disabled} onClick={onTap} className="flex min-h-12 w-full items-center gap-3 px-3 text-left text-sm enabled:hover:bg-raised">
        <PosTag position={position ?? p.primaryPosition} />
        <span className="min-w-0 flex-1 truncate">{shortName(p)}</span>
        <span className="flex w-24 items-center gap-2"><Bar value={stamina} label="Stamina" /><span className="w-6 text-right text-xs tabular-nums text-muted">{Math.round(stamina)}</span></span>
        {rating !== undefined && <span className="w-8 text-right font-bold tabular-nums" style={{ color: matchRatingColor(rating) }}>{rating.toFixed(1)}</span>}
        {value !== undefined && <span className="w-8 text-right font-bold tabular-nums">{value}</span>}
      </button>
    </li>
  );
}

function LiveRatings({ world, step, home, away, mine }: { world: WorldState; step: MatchStepResult; home: Club; away: Club; mine: 'home' | 'away' }) {
  const [shown, setShown] = useState(mine === 'home' ? home.id : away.id);
  const name = (id: string): string => (world.players[id] ? shortName(world.players[id]) : 'Unknown');
  return (
    <div className="space-y-2">
      <Segmented label="Team" value={shown} onChange={setShown} options={[home, away].map((c) => ({ value: c.id, label: c.name }))} />
      <Ratings rows={Object.values(step.ratings).filter((r) => r.clubId === shown)} name={name} linked={false} />
    </div>
  );
}

function HalftimeStats({ step }: { step: MatchStepResult }) {
  const { home, away } = step.stats;
  const possession = Math.round((100 * home.possessionTicks) / Math.max(1, home.possessionTicks + away.possessionTicks));
  const rows: Array<[string, string | number, string | number]> = [
    ['Expected goals', home.xg.toFixed(2), away.xg.toFixed(2)], ['Shots', home.shots, away.shots],
    ['On target', home.shotsOnTarget, away.shotsOnTarget], ['Possession', `${possession}%`, `${100 - possession}%`],
  ];
  return (
    <ul className="space-y-1.5 text-sm tabular-nums">
      {rows.map(([label, h, a]) => (
        <li key={label} className="flex justify-between">
          <span className="w-14 font-semibold">{h}</span><span className="text-muted">{label}</span><span className="w-14 text-right font-semibold">{a}</span>
        </li>
      ))}
    </ul>
  );
}
