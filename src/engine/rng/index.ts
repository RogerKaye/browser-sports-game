export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [min, max], both inclusive. */
  int(min: number, max: number): number;
  float(min: number, max: number): number;
  chance(p: number): boolean;
  normal(mean: number, stdDev: number): number;
  pick<T>(arr: readonly T[]): T;
  weightedPick<T>(items: ReadonlyArray<{ item: T; weight: number }>): T;
  /** Returns a shuffled copy. */
  shuffle<T>(arr: readonly T[]): T[];
  getState(): number;
  setState(state: number): void;
}

/** mulberry32: the whole generator state is a single uint32, so it serializes into WorldState. */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));

  return {
    next,
    int,
    float: (min, max) => min + next() * (max - min),
    chance: (p) => next() < p,
    normal(mean, stdDev) {
      // Box-Muller; the second variate is discarded so no hidden state exists outside `state`.
      const u = 1 - next();
      const v = next();
      return mean + stdDev * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    pick<T>(arr: readonly T[]): T {
      if (arr.length === 0) throw new Error('rng.pick: empty array');
      return arr[int(0, arr.length - 1)] as T;
    },
    weightedPick<T>(items: ReadonlyArray<{ item: T; weight: number }>): T {
      let total = 0;
      for (const i of items) total += Math.max(0, i.weight);
      const last = items[items.length - 1];
      if (!last || total <= 0) throw new Error('rng.weightedPick: no positive weights');
      let roll = next() * total;
      for (const i of items) {
        roll -= Math.max(0, i.weight);
        if (roll < 0) return i.item;
      }
      return last.item;
    },
    shuffle<T>(arr: readonly T[]): T[] {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i);
        const tmp = out[i] as T;
        out[i] = out[j] as T;
        out[j] = tmp;
      }
      return out;
    },
    getState: () => state,
    setState: (s) => {
      state = s >>> 0;
    },
  };
}

/** FNV-1a over the key, mixed with a seed. Derives independent streams (e.g. one per fixture). */
export function hashSeed(seed: number, key: string): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x45d9f3b);
  h ^= h >>> 16;
  return h >>> 0;
}
