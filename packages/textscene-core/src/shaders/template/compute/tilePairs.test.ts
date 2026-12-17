import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { pairBytes, TilePairs } from './tilePairs.js';

const plain = (columns: number, rows: number) => new THREE.WebGLRenderTarget(columns, rows);

describe('TilePairs', () => {
  it('counts the bytes its pairs hold, so a holder of several programs can bound them together', () => {
    const pairs = new TilePairs();
    pairs.pairFor('cache', [4, 2], undefined, plain);
    pairs.pairFor('cache', [2, 2], 3, plain);
    expect(pairs.heldBytes).toBe(2 * 8 * 16 + 2 * 12 * 16);
  });

  it('keeps a pair per extent, so a dispatch run at alternating sizes reuses its targets', () => {
    const pairs = new TilePairs();
    const large = pairs.pairFor('cache', [64, 32], undefined, plain);
    const small = pairs.pairFor('cache', [32, 16], undefined, plain);
    expect(pairs.pairFor('cache', [64, 32], undefined, plain)).toBe(large);
    expect(pairs.pairFor('cache', [32, 16], undefined, plain)).toBe(small);
  });

  it('frees the pair of the extent used longest ago past its bound', () => {
    const pairs = new TilePairs();
    const first = pairs.pairFor('cache', [1, 1], undefined, plain);
    let disposed = 0;
    first[0].addEventListener('dispose', () => disposed++);
    for (let size = 2; size <= 9; size++) pairs.pairFor('cache', [size, size], undefined, plain);
    expect(disposed).toBe(1);
  });

  it('refreshes the used extent without evicting a different array and distinguishes layer counts', () => {
    const pairs = new TilePairs();
    const first = pairs.pairFor('a', [2, 2], undefined, plain);
    const second = pairs.pairFor('a', [3, 3], undefined, plain);
    const other = pairs.pairFor('a:other', [3, 3], undefined, plain);
    let disposed = 0;
    for (const target of second) target.addEventListener('dispose', () => disposed++);
    for (let i = 4; i <= 9; i++) pairs.pairFor('a', [i, i], undefined, plain);
    expect(pairs.pairFor('a', [2, 2], undefined, plain)).toBe(first);
    pairs.pairFor('a', [10, 10], undefined, plain);
    expect(disposed).toBe(2);
    expect(pairs.pairFor('a:other', [3, 3], undefined, plain)).toBe(other);
    const array = (w: number, h: number, n: number) => new THREE.WebGLArrayRenderTarget(w, h, n);
    const layered = pairs.pairFor('a', [2, 2], 4, array);
    expect(layered[0].depth).toBe(4);
    expect(pairs.pairFor('a', [2, 2], 2, array)[0].depth).toBe(2);
    expect(pairs.pairFor('a', [2, 2], 4, array)).toBe(layered);
    pairs.dispose();
  });

  it('frees the pair used longest ago once the pairs of every extent pass the tile memory', () => {
    const pairs = new TilePairs();
    pairs.startRun();
    const [first] = pairs.pairFor('cache', [2048, 2048], undefined, plain);
    let disposed = 0;
    first.addEventListener('dispose', () => disposed++);
    pairs.startRun();
    pairs.pairFor('cache', [2048, 2047], undefined, plain);
    pairs.startRun();
    pairs.pairFor('cache', [2047, 2047], undefined, plain);
    expect(disposed).toBe(1);
  });

  it('keeps a pair the current run uses, past the tile memory', () => {
    const pairs = new TilePairs();
    pairs.startRun();
    const [first] = pairs.pairFor('a', [2048, 2048], undefined, plain);
    let disposed = 0;
    first.addEventListener('dispose', () => disposed++);
    pairs.pairFor('b', [2048, 2047], undefined, plain);
    pairs.pairFor('c', [2047, 2047], undefined, plain);
    expect(disposed).toBe(0);
  });

  it('frees every pair on dispose', () => {
    const pairs = new TilePairs();
    const [a, b] = pairs.pairFor('cache', [4, 4], undefined, plain);
    let disposed = 0;
    a.addEventListener('dispose', () => disposed++);
    b.addEventListener('dispose', () => disposed++);
    pairs.dispose();
    expect(disposed).toBe(2);
  });
});

describe('pairBytes', () => {
  const TEXEL_BYTES = 16;

  it('counts two targets of four floats for each texel', () => {
    expect(pairBytes(4, 2, undefined)).toBe(2 * 4 * 2 * TEXEL_BYTES);
  });

  it('multiplies by the layers', () => {
    expect(pairBytes(4, 2, 3)).toBe(3 * pairBytes(4, 2, undefined));
  });

  it('counts no bytes for an empty tile', () => {
    expect(pairBytes(0, 8, 2)).toBe(0);
  });
});
