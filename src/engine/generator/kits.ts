import type { Club } from '../types';

export interface Kit {
  color: string;
  textColor: string;
}

const LIGHT_INK = '#ffffff';
const DARK_INK = '#0f172a';
/** Below this perceptual distance two dots are hard to tell apart on a small pitch. */
export const KIT_CLASH_DISTANCE = 190;

export const KIT_COLORS: ReadonlyArray<readonly [primary: string, secondary: string]> = [
  ['#1d4ed8', '#f8fafc'], ['#dc2626', '#f8fafc'], ['#7dd3fc', '#1e293b'], ['#111827', '#fbbf24'],
  ['#15803d', '#fef9c3'], ['#7c3aed', '#f8fafc'], ['#f97316', '#111827'], ['#facc15', '#1e3a8a'],
  ['#9f1239', '#bae6fd'], ['#f8fafc', '#1e3a8a'], ['#0f766e', '#fde68a'], ['#ea580c', '#f8fafc'],
  ['#1e3a8a', '#fda4af'], ['#be185d', '#f1f5f9'], ['#7f1d1d', '#fcd34d'], ['#4ade80', '#14532d'],
  ['#0369a1', '#fef08a'], ['#e2e8f0', '#b91c1c'], ['#4c1d95', '#fdba74'], ['#b45309', '#e0f2fe'],
];

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio, 1..21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function getReadableTextColor(background: string): string {
  return contrastRatio(background, LIGHT_INK) >= contrastRatio(background, DARK_INK) ? LIGHT_INK : DARK_INK;
}

/** "Redmean" weighted RGB distance: 0 (identical) to ~765 (black vs white). */
export function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const rm = (r1 + r2) / 2;
  return Math.sqrt(
    (2 + rm / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - rm) / 256) * (b1 - b2) ** 2,
  );
}

type KitClub = Pick<Club, 'primaryColor' | 'secondaryColor'>;

/** Home always keeps its primary; away uses primary, then secondary, then a neutral white/slate. */
export function getClashFreeKit(home: KitClub, away: KitClub): { home: Kit; away: Kit } {
  const kit = (color: string): Kit => ({ color, textColor: getReadableTextColor(color) });
  const base = home.primaryColor;
  let awayColor = [away.primaryColor, away.secondaryColor].find((c) => colorDistance(base, c) >= KIT_CLASH_DISTANCE);
  if (!awayColor) {
    const white = '#f8fafc';
    const slate = '#334155';
    awayColor = colorDistance(base, white) >= colorDistance(base, slate) ? white : slate;
  }
  return { home: kit(base), away: kit(awayColor) };
}
