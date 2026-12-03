import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { TranspiledParticles } from '../../shaders/particles/transpileParticles';
import { fitsRenderer, stepFlags } from './shaderSettle';

/** Seven texels a particle, as `ParticleData` fills them, so 4,096 particles need 28 rows. */
const PARTICLES = {
  element: { kind: 'element', buffer: 'particles', texels: 7, firstTexel: 0 },
} as unknown as TranspiledParticles;

const rendererOf = (maxTextureSize: number) =>
  ({ capabilities: { maxTextureSize } }) as unknown as THREE.WebGLRenderer;

describe('fitsRenderer', () => {
  it('fits a row texture as tall as the largest texture of the GPU', () => {
    expect(fitsRenderer(rendererOf(28), PARTICLES, 4096)).toBe(true);
  });

  it('refuses a row texture one row past the largest texture of the GPU (edge case)', () => {
    expect(fitsRenderer(rendererOf(27), PARTICLES, 4096)).toBe(false);
  });
});

describe('stepFlags', () => {
  it('takes the emissions only in the step that clears, where every particle is inactive', () => {
    const steps = [0, 1, 2].map((frame) => stepFlags(frame, true));
    expect(steps).toEqual([
      { clear: true, sub_emitter_mode: true },
      { clear: false, sub_emitter_mode: false },
      { clear: false, sub_emitter_mode: false },
    ]);
  });

  it('clears the first step of an emitter that takes no emissions', () => {
    expect(stepFlags(0, false)).toEqual({ clear: true, sub_emitter_mode: false });
  });
});
