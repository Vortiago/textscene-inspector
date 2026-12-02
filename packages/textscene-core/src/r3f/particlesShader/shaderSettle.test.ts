import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../godot/math/transform3d';
import type { GpuEmitter } from '../../nodes/shared/gpuparticles/emitter';
import type { TranspiledParticles } from '../../shaders/particles/transpileParticles';
import { settleShaderParticles } from './shaderSettle';

const EMITTER: GpuEmitter = {
  emitting: true,
  amount: 4096,
  amountRatio: 1,
  lifetime: 1,
  oneShot: false,
  preprocess: 0,
  explosiveness: 0,
  randomness: 0,
  fixedFps: 30,
  fractDelta: true,
  localCoords: false,
  useFixedSeed: true,
  seed: 1,
  interpToEnd: 0,
};

/** Seven texels a particle, as `ParticleData` fills them, so 4,096 particles need 28 rows. */
const PARTICLES = {
  element: { kind: 'element', buffer: 'particles', texels: 7, firstTexel: 0 },
} as unknown as TranspiledParticles;

const rendererOf = (maxTextureSize: number) =>
  ({ capabilities: { maxTextureSize } }) as unknown as THREE.WebGLRenderer;

describe('settleShaderParticles', () => {
  it('settles nothing when the row texture would pass the largest texture of the GPU (edge case)', () => {
    const input = { emitter: EMITTER, emissionTransform: identityTransform3D(), time: 0 };
    expect(settleShaderParticles(rendererOf(27), PARTICLES, input)).toBeNull();
  });
});
