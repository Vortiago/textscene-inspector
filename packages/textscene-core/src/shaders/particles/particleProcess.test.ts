import { describe, expect, it } from 'vitest';
import type { ElementTarget } from '../template/compute/elementPasses';
import { particleRows } from './particleProcess';

const element = (firstTexel: number): ElementTarget => ({
  kind: 'element',
  buffer: 'particles',
  texels: 7,
  firstTexel,
});

describe('particleRows', () => {
  it('holds every texel of every particle in rows of 1,024 texels', () => {
    expect(particleRows(element(0), 4096)).toBe(28);
  });

  it('starts the particles after the texels other buffers hold', () => {
    expect(particleRows(element(1), 4096)).toBe(29);
  });

  it('keeps one row for no particle (edge case)', () => {
    expect(particleRows(element(0), 0)).toBe(1);
  });
});
