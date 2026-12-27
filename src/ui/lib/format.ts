import type { Player } from '../../engine';

const date = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options });
  return (iso: string): string => f.format(new Date(`${iso}T00:00:00Z`));
};
export const formatDate = date({ weekday: 'short', day: 'numeric', month: 'short' });
export const formatFullDate = date({ day: 'numeric', month: 'short', year: 'numeric' });
export const formatMonth = date({ month: 'long', year: 'numeric' });

export function money(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1e6) return `${sign}€${(abs / 1e6).toFixed(abs >= 1e8 ? 0 : 1)}M`;
  if (abs >= 1e3) return `${sign}€${(abs / 1e3).toFixed(abs >= 1e5 ? 0 : 1)}K`;
  return `${sign}€${abs}`;
}

export const ordinal = (n: number): string => {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
};
export const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));
export const shortName = (p: Pick<Player, 'firstName' | 'lastName'>): string => `${p.firstName[0]}. ${p.lastName}`;
export const fullName = (p: Pick<Player, 'firstName' | 'lastName'>): string => `${p.firstName} ${p.lastName}`;

export function ratingColor(v: number): string {
  return v >= 85 ? 'var(--color-elite)' : v >= 75 ? 'var(--color-strong)' : v >= 65 ? 'var(--color-solid)' : v >= 50 ? 'var(--color-depth)' : 'var(--color-poor)';
}
/** Match ratings (3-10) mapped onto the same colour bands. */
export const matchRatingColor = (v: number): string => ratingColor(v >= 8 ? 90 : v >= 7 ? 80 : v >= 6.3 ? 70 : v >= 5.5 ? 55 : 0);
