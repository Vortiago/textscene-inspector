import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TilePairs } from './tilePairs.js';

const plain = (columns: number, rows: number) => new THREE.WebGLRenderTarget(columns, rows);

describe('TilePairs', () => {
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
