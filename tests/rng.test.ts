import { describe, expect, it } from 'vitest';
import { createRng, hashSeed } from '../src/engine';

describe('rng', () => {
  it('repeats the same sequence for the same seed and differs for another', () => {
    const seq = (seed: number) => { const r = createRng(seed); return Array.from({ length: 50 }, () => r.next()); };
    expect(seq(42)).toEqual(seq(42));
    expect(seq(42)).not.toEqual(seq(43));
  });

  it('matches the reference mulberry32 output', () => {
    expect(createRng(0).next()).toBeCloseTo(0.26642920868471265, 15);
  });

  it('resumes exactly from a serialized state, including mid-normal()', () => {
    const a = createRng(7);
    a.normal(0, 1);
    const b = createRng(0);
    b.setState(JSON.parse(JSON.stringify(a.getState())));
    expect([b.next(), b.normal(5, 2), b.int(1, 9)]).toEqual([a.next(), a.normal(5, 2), a.int(1, 9)]);
  });

  it('respects bounds and distribution parameters', () => {
    const r = createRng(1);
    const ints = Array.from({ length: 5000 }, () => r.int(3, 6));
    expect(new Set(ints)).toEqual(new Set([3, 4, 5, 6]));
    const normals = Array.from({ length: 20000 }, () => r.normal(10, 3));
    const mean = normals.reduce((a, b) => a + b, 0) / normals.length;
    const sd = Math.sqrt(normals.reduce((a, b) => a + (b - mean) ** 2, 0) / normals.length);
    expect(mean).toBeCloseTo(10, 0);
    expect(sd).toBeCloseTo(3, 0);
  });

  it('weightedPick honours weights; shuffle keeps every element and leaves the input alone', () => {
    const r = createRng(5);
    let a = 0;
    for (let i = 0; i < 10000; i++) {
      const got = r.weightedPick([{ item: 'a', weight: 3 }, { item: 'b', weight: 1 }, { item: 'never', weight: 0 }]);
      expect(got).not.toBe('never');
      if (got === 'a') a++;
    }
    expect(a / 10000).toBeCloseTo(0.75, 1);
    const input = [1, 2, 3, 4, 5];
    expect(r.shuffle(input).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(input).toEqual([1, 2, 3, 4, 5]);
  });

  it('derives distinct fixture streams', () => {
    const seeds = Array.from({ length: 380 }, (_, i) => hashSeed(9, `fix_${i}`));
    expect(new Set(seeds).size).toBe(380);
  });
});
