import type { MatchEvent } from '../../engine';

/** Match events in the order given. */
export function Commentary({ events }: { events: readonly MatchEvent[] }) {
  return (
    <ol className="divide-y divide-line px-1">
      {events.map((e) => (
        <li key={e.id} className={`flex gap-3 py-2 text-sm ${e.type === 'GOAL' ? 'font-bold text-accent' : e.isHighlight ? 'font-medium text-ink' : 'text-muted'}`}>
          <span className="w-10 shrink-0 text-right tabular-nums">{e.minute}{e.stoppageMinute > 0 && `+${e.stoppageMinute}`}'</span>
          <span className="min-w-0">{e.commentary}{e.xg !== undefined && e.type.startsWith('SHOT') && <span className="tabular-nums"> ({e.xg.toFixed(2)} xG)</span>}</span>
        </li>
      ))}
    </ol>
  );
}
