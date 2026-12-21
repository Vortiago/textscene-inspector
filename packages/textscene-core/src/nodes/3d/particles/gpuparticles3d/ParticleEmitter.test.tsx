import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { CulledInstance } from '../../../../r3f/visibilityRange/culledInstance';
import type { ProcessMaterialSource } from '../../../shared/gpuparticles/processMaterial';
import type { SettledGpuParticles } from '../../../shared/gpuparticles/settle';
import { ParticleEmitter } from './ParticleEmitter';
import type { GPUParticles3DProperties } from './types';

const state = vi.hoisted(() => ({ settledSections: 0, bindPoses: 0, draws: 0 }));

vi.mock('./useTrailBindPoses', () => ({
  useParticleTrailPoses: () => Array.from({ length: state.bindPoses }, () => ({})),
}));
vi.mock('./useEmitterCollisions', () => ({ useEmitterCollisions: () => null }));
vi.mock('../../../shared/gpuparticles/useSettledParticles', () => ({
  useSettledParticles: () => ({
    settled: {
      pose: { trail: { sections: state.settledSections } } as unknown as SettledGpuParticles,
      version: 0,
    },
    textureSlots: null,
  }),
}));
vi.mock('./ParticleDraws', () => ({
  ParticleDraws: () => {
    state.draws++;
    return null;
  },
}));

const PROCESS: ProcessMaterialSource = {
  shader: { code: 'shader_type particles;', file: 'res://process.gdshader', parameters: {}, textures: {} },
};
const PROPERTIES = {
  emitter: {},
  trailLifetime: 0.3,
  subEmitter: null,
} as unknown as GPUParticles3DProperties;

async function drawsFor(settledSections: number, bindPoses: number): Promise<number> {
  Object.assign(state, { settledSections, bindPoses, draws: 0 });
  await ReactThreeTestRenderer.create(
    <ParticleEmitter
      instance={new CulledInstance()}
      properties={PROPERTIES}
      process={PROCESS}
      emissionTransform={identityTransform3D()}
    />
  );
  return state.draws;
}

describe('ParticleEmitter', () => {
  it('draws a settled pose whose trail has the current bind poses', async () => {
    expect(await drawsFor(4, 4)).toBeGreaterThan(0);
  });

  it('draws nothing while a pose settled for another section count is held (edge case)', async () => {
    expect(await drawsFor(5, 3)).toBe(0);
  });
});
