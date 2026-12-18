import { describe, expect, it } from 'vitest';
import { HIDDEN_PARTICLE_TRANSFORM } from './particlesCopy';

describe('HIDDEN_PARTICLE_TRANSFORM', () => {
  it('has no scale, so even a billboard draws nothing', () => {
    const { basis_x, basis_y, basis_z } = HIDDEN_PARTICLE_TRANSFORM;
    expect([basis_x, basis_y, basis_z]).toEqual([0, 0, 0].map(() => ({ x: 0, y: 0, z: 0 })));
  });

  it('sits at minus infinity', () => {
    expect(HIDDEN_PARTICLE_TRANSFORM.origin).toEqual({ x: -Infinity, y: -Infinity, z: -Infinity });
  });
});
