import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { Club, Player, Position } from '../../engine';
import { ratingColor } from '../lib/format';

const cx = (...parts: Array<string | false | undefined>): string => parts.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-emerald-950 hover:bg-emerald-400',
  secondary: 'bg-raised text-ink border border-line hover:border-muted',
  ghost: 'text-muted hover:text-ink',
  danger: 'bg-raised text-poor border border-line hover:border-poor',
};

export function Button({ variant = 'secondary', className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-50',
        VARIANTS[variant], className,
      )}
    />
  );
}

export function Card({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('min-w-0 rounded-xl border border-line bg-panel p-4', className)}>
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Segmented<T extends string>({ label, options, value, onChange, disabled, wrap }: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Lays options out three to a row instead of squeezing them onto one line. */
  wrap?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className={cx('gap-1 rounded-lg bg-app p-1', wrap ? 'grid grid-cols-3' : 'flex')}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={disabled}
          onClick={() => o.value !== value && onChange(o.value)}
          className={cx(
            'min-h-11 min-w-11 flex-1 rounded-md px-1 text-xs font-semibold leading-tight transition-colors sm:text-sm',
            o.value === value ? 'bg-raised text-accent' : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function KitDot({ club, size = 14 }: { club: Pick<Club, 'primaryColor' | 'secondaryColor'>; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full border-2"
      style={{ width: size, height: size, background: club.primaryColor, borderColor: club.secondaryColor }}
    />
  );
}

export function RatingBadge({ value, label, large }: { value: number; label?: string; large?: boolean }) {
  return (
    <span className="inline-flex flex-col items-center" aria-label={label ? `${label} ${value}` : undefined}>
      <span
        className={cx('rounded-md bg-app text-center font-bold tabular-nums', large ? 'min-w-14 px-2 py-1 text-3xl' : 'min-w-8 px-1.5 py-0.5 text-sm')}
        style={{ color: ratingColor(value) }}
      >
        {value}
      </span>
      {label && <span className="mt-1 text-xs text-muted">{label}</span>}
    </span>
  );
}

export function PosTag({ position }: { position: Position }) {
  return <span className="inline-block w-10 shrink-0 rounded bg-raised py-0.5 text-center text-xs font-semibold text-muted">{position}</span>;
}

export function Bar({ value, color, label }: { value: number; color?: string; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <span role="meter" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} className="block h-1.5 w-full overflow-hidden rounded-full bg-line">
      <span className="block h-full rounded-full" style={{ width: `${v}%`, background: color ?? ratingColor(v) }} />
    </span>
  );
}

const FORM_STYLE = { W: 'bg-accent text-emerald-950', D: 'bg-slate-600 text-ink', L: 'bg-rose-700 text-ink' };
export function FormChips({ form }: { form: ReadonlyArray<'W' | 'D' | 'L'> }) {
  return (
    <span className="inline-flex gap-0.5">
      {form.map((r, i) => (
        <span key={i} className={cx('inline-flex size-5 items-center justify-center rounded text-xs font-bold', FORM_STYLE[r])}>{r}</span>
      ))}
    </span>
  );
}

export function StatusBadges({ player }: { player: Player }) {
  return (
    <>
      {player.injury && (
        <span className="rounded bg-rose-950 px-1 text-xs font-semibold text-poor" title={player.injury.name}>INJ {player.injury.daysRemaining}d</span>
      )}
      {player.suspension && (
        <span className="rounded bg-amber-950 px-1 text-xs font-semibold text-solid">SUS {player.suspension.matchesRemaining}m</span>
      )}
    </>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted">{children}</p>;
}
