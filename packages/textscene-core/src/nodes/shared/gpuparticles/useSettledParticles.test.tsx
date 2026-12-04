import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { useTakenEmissions } from '../../../r3f/subEmitters/sceneSubEmitters';
import { NO_EMISSIONS } from '../../../shaders/particles/particleEmissions';
import type { GpuEmitter } from './emitter';
import { useSettledParticles, type ParticleSettleRequest } from './useSettledParticles';

vi.mock('../../../r3f/shaderTranslator/useShaderTranslator', () => ({
  useShaderTranslator: () => null,
  useIsTranslatorLoadFailed: () => true,
  useShaderRefusalWarning: () => undefined,
}));
vi.mock('./useSubEmitter', () => ({
  useSubEmitter: (_type: string, path: string | null) => path && { path, amount: 4 },
}));

const SUB = 'Root/Sub';

const EMITTER: GpuEmitter = {
  emitting: true,
  amount: 4,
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

const REQUEST: ParticleSettleRequest = {
  type: 'GPUParticles3D',
  process: {
    shader: { code: 'shader_type particles;', file: 'res://process.gdshader', parameters: {}, textures: {} },
  },
  emitter: EMITTER,
  emissionTransform: identityTransform3D(),
  trail: null,
  collisions: null,
  subEmitter: SUB,
};

function Parent() {
  useSettledParticles(REQUEST);
  return null;
}

function Child({ taken }: { taken: unknown[] }) {
  taken.push(useTakenEmissions(SUB));
  return null;
}

describe('useSettledParticles', () => {
  it('hands its sub-emitter no emissions when its translator never loads (error case)', async () => {
    const taken: unknown[] = [];
    await ReactThreeTestRenderer.create(
      <>
        <Parent />
        <Child taken={taken} />
      </>
    );
    expect(taken.at(-1)).toBe(NO_EMISSIONS);
  });
});
