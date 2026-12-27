import { ArrowLeftRight, CalendarDays, House, Shirt, SkipForward, Trophy, Users } from 'lucide-react';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { expiringPlayers } from '../engine';
import { useApp } from '../store';
import { myClub, nextAction, useWorld } from '../store/selectors';
import type { CareerRoute } from '../store';
import { Button, KitDot } from './components/basics';
import { Dialog } from './components/Dialog';
import { formatFullDate } from './lib/format';
import { CalendarScreen } from './screens/CalendarScreen';
import { ClubScreen } from './screens/ClubScreen';
import { HomeScreen } from './screens/HomeScreen';
import { LiveScreen } from './screens/LiveScreen';
import { LeagueScreen } from './screens/LeagueScreen';
import { MarketScreen } from './screens/MarketScreen';
import { MatchReportScreen } from './screens/MatchReportScreen';
import { NewCareerScreen } from './screens/NewCareerScreen';
import { PlayerScreen } from './screens/PlayerScreen';
import { SquadScreen } from './screens/SquadScreen';

const TABS = [
  { screen: 'home', label: 'Home', icon: House },
  { screen: 'squad', label: 'Squad', icon: Shirt },
  { screen: 'calendar', label: 'Calendar', icon: CalendarDays },
  { screen: 'market', label: 'Market', icon: ArrowLeftRight },
  { screen: 'league', label: 'League', icon: Trophy },
] as const;

function TabButton({ tab, active, rail }: { tab: (typeof TABS)[number]; active: boolean; rail?: boolean }) {
  const go = useApp((s) => s.go);
  const Icon = tab.icon;
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={() => go({ screen: tab.screen })}
      className={`flex min-h-12 items-center font-medium transition-colors ${active ? 'text-accent' : 'text-muted hover:text-ink'} ${
        rail ? `gap-3 rounded-lg px-3 text-sm ${active ? 'bg-raised' : ''}` : 'flex-1 flex-col justify-center gap-0.5 text-xs'}`}
    >
      <Icon size={20} aria-hidden />
      {tab.label}
    </button>
  );
}

function Shell({ screen, id, children }: { screen: CareerRoute['screen']; id: string | undefined; children: ReactNode }) {
  const world = useWorld();
  const club = myClub(world);
  const busy = useApp((s) => s.pendingOp !== null);
  const navigate = useApp((s) => s.navigate);
  const action = nextAction(world);
  const activeTab = screen === 'player' ? (id !== undefined && world.players[id]?.contract.clubId !== club.id ? 'market' : 'squad') : screen === 'match' || screen === 'live' ? 'calendar' : screen === 'club' ? 'league' : screen;
  return (
    <div className="min-h-dvh lg:pl-[220px]">
      <aside className="fixed inset-y-0 left-0 hidden w-[220px] flex-col gap-1 border-r border-line bg-panel p-3 lg:flex">
        <div className="mb-3 flex items-center gap-3 px-3 py-2">
          <KitDot club={club} size={28} />
          <span className="min-w-0 truncate font-semibold">{club.name}</span>
        </div>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {TABS.map((t) => <TabButton key={t.screen} tab={t} active={activeTab === t.screen} rail />)}
        </nav>
        <Button variant="ghost" className="mt-auto justify-start px-3" onClick={() => navigate({ saveId: null })}>
          <Users size={20} aria-hidden /> Manage saves
        </Button>
      </aside>

      <header className="sticky top-0 z-30 border-b border-line bg-app/95 backdrop-blur" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <span className="flex min-w-0 items-center gap-2 lg:hidden">
            <KitDot club={club} size={22} />
            <span className="font-bold">{club.shortName}</span>
          </span>
          <span className="min-w-0 flex-1 truncate text-sm tabular-nums text-muted">
            {formatFullDate(world.currentDate)} <span className="hidden sm:inline">· Season {world.seasonNumber}</span>
          </span>
          <Button variant="primary" className="px-3" disabled={busy} aria-label={action.label} onClick={() => void action.run()}>
            <SkipForward size={16} aria-hidden /> {action.short}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3 pb-[calc(5rem+env(safe-area-inset-bottom))] pt-4 sm:px-4 lg:pb-8">{children}</main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-panel lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {TABS.map((t) => <TabButton key={t.screen} tab={t} active={activeTab === t.screen} />)}
      </nav>
    </div>
  );
}

function CareerScreen({ route }: { route: CareerRoute }) {
  switch (route.screen) {
    case 'home': return <HomeScreen />;
    case 'squad': return <SquadScreen />;
    case 'calendar': return <CalendarScreen />;
    case 'market': return <MarketScreen />;
    case 'league': return <LeagueScreen />;
    case 'player': return <PlayerScreen key={route.id} playerId={route.id} />;
    case 'match': return <MatchReportScreen key={route.id} fixtureId={route.id} />;
    case 'live': return <LiveScreen key={route.id} fixtureId={route.id} />;
    case 'club': return <ClubScreen key={route.id} clubId={route.id} />;
  }
}

/** Starting a season lets every player go whose contract was not renewed, so ask first. */
function NewSeasonDialog() {
  const world = useWorld();
  const { closeNewSeason, startNextSeason, go } = useApp.getState();
  const leaving = expiringPlayers(world, myClub(world));
  return (
    <Dialog label="Start the new season" onClose={closeNewSeason}>
      <h2 className="text-lg font-bold">{leaving.length === 1 ? '1 player' : `${leaving.length} players`} will leave</h2>
      <p className="mb-4 mt-1 text-sm text-muted">Their contracts run out: {leaving.map((p) => p.lastName).join(', ')}.</p>
      <div className="space-y-2">
        <Button
          variant="primary" className="w-full"
          onClick={() => { closeNewSeason(); go({ screen: 'home' }, true); requestAnimationFrame(() => document.getElementById('expiring')?.scrollIntoView({ block: 'center' })); }}
        >
          Review contracts
        </Button>
        <Button className="w-full" onClick={() => void startNextSeason(true)}>Let them go and start</Button>
      </div>
    </Dialog>
  );
}

function Feedback() {
  const toast = useApp((s) => s.toast);
  const pendingOp = useApp((s) => s.pendingOp);
  const dismiss = useApp((s) => s.dismissToast);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(dismiss, toast.tone === 'error' ? 6000 : 3000);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:bottom-6">
      {toast ? (
        <button
          type="button" onClick={dismiss}
          className={`pointer-events-auto min-h-11 max-w-full rounded-lg border bg-raised px-4 py-2 text-sm shadow-lg ${toast.tone === 'error' ? 'border-poor' : 'border-accent'}`}
        >
          {toast.text}
        </button>
      ) : pendingOp ? (
        // Appears only if the work takes a noticeable time, so quick taps do not flicker.
        <span className="animate-[fade_0.2s_0.25s_both] rounded-lg border border-line bg-raised px-4 py-2.5 text-sm shadow-lg">{pendingOp}…</span>
      ) : null}
    </div>
  );
}

export function App() {
  const route = useApp((s) => s.route);
  const loadedId = useApp((s) => s.world?.saveId);
  const openCareer = useApp((s) => s.openCareer);
  const askNewSeason = useApp((s) => s.askNewSeason);
  const pendingOp = useApp((s) => s.pendingOp);
  const needsLoad = route.saveId !== null && route.saveId !== loadedId;
  useEffect(() => {
    // The store drops commands while another one runs, so wait for it and try again.
    if (needsLoad && pendingOp === null && route.saveId !== null) void openCareer(route.saveId);
  }, [needsLoad, pendingOp, route.saveId, openCareer]);
  return (
    <>
      {route.saveId === null ? <NewCareerScreen /> : needsLoad ? (
        <p className="py-16 text-center text-sm text-muted">Loading career…</p>
      ) : route.screen === 'live' ? <CareerScreen route={route} /> : (
        <Shell screen={route.screen} id={route.id}><CareerScreen route={route} />{askNewSeason && <NewSeasonDialog />}</Shell>
      )}
      <Feedback />
    </>
  );
}
