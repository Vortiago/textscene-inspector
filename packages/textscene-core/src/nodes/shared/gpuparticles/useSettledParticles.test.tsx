import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { Data3DTexture } from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { variant } from '../../../godot/variant/value/variant';
import * as globalScope from '../../../r3f/shaderGlobals/ShaderGlobalsScope';
import * as particlesShader from '../../../r3f/particlesShader/particlesShader';
import type { ShaderTranslator } from '../../../r3f/shaderTranslator/useShaderTranslator';
import { useTakenEmissions } from '../../../r3f/subEmitters/sceneSubEmitters';
import { particleCollisionsOf } from '../../../shaders/particles/particleCollisions';
import { NO_EMISSIONS } from '../../../shaders/particles/particleEmissions';
import { GODOT_SAMPLING } from '../../../shaders/uniforms/samplerState';
import { ShaderGlobalsState } from '../../../shaders/uniforms/shaderGlobalsState';
import type { GpuEmitter } from './emitter';
import { useSettledParticles, type ParticleSettleRequest } from './useSettledParticles';

const loaded = vi.hoisted(() => ({ translator: null as ShaderTranslator<typeof particlesShader> | null }));

vi.mock('../../../r3f/shaderTranslator/useShaderTranslator', () => ({
  useShaderTranslator: () => loaded.translator,
  useIsTranslatorLoadFailed: () => !loaded.translator,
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
  speedScale: 1,
  interpolate: true,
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
  it('settles the same compiled emitter again on changes to the effective global sampler alone', async () => {
    const state = new ShaderGlobalsState({
      bufferSize: 4096,
      globals: [{ name: 'volume', type: 'sampler3D', value: variant('STRING', '') }],
    });
    const scope = vi.spyOn(globalScope, 'useShaderGlobals').mockReturnValue(state);
    const settle = vi.fn<typeof particlesShader.settleShaderParticles>().mockResolvedValue(null);
    const compile = vi.fn(particlesShader.compileParticles);
    loaded.translator = {
      module: {
        ...particlesShader,
        compileParticles: compile,
        settleShaderParticles: settle,
        fitsRenderer: () => true,
      },
      globals: particlesShader.globalParametersOf({} as WebGL2RenderingContext, state),
      sampling: GODOT_SAMPLING,
      options: { decoders: {} },
    };
    onTestFinished(() => {
      loaded.translator = null;
      scope.mockRestore();
    });
    const code =
      'shader_type particles; global uniform sampler3D volume; void process(){ COLOR = texture(volume, vec3(0.5)); }';
    const request: ParticleSettleRequest = {
      ...REQUEST,
      process: { shader: { code, file: 'res://process.gdshader', parameters: {}, textures: {} } },
      collisions: particleCollisionsOf(
        { localCoords: true, emissionTransform: REQUEST.emissionTransform, collisionBaseSize: 1 },
        []
      ),
    };
    function Emitter() {
      useSettledParticles(request);
      return null;
    }
    const renderer = await ReactThreeTestRenderer.create(<Emitter />);
    onTestFinished(() => renderer.unmount());
    expect(settle).toHaveBeenCalledTimes(1);
    const [, particles, , signal] = settle.mock.calls[0]!;
    const project = new Data3DTexture();
    await ReactThreeTestRenderer.act(async () => state.setTextures(new Map([['volume', project]])));
    expect(settle).toHaveBeenCalledTimes(2);
    expect(signal.aborted).toBe(true);
    const override = new Data3DTexture();
    await ReactThreeTestRenderer.act(async () => state.setOverrides(new Map([['volume', override]])));
    expect(settle).toHaveBeenCalledTimes(3);
    expect(settle.mock.calls[2]![1]).toBe(particles);
    await ReactThreeTestRenderer.act(async () =>
      state.setTextures(
        new Map([
          ['volume', new Data3DTexture()],
          ['other', new Data3DTexture()],
        ])
      )
    );
    expect(settle).toHaveBeenCalledTimes(3);
    await ReactThreeTestRenderer.act(async () => state.setOverrides(undefined));
    expect(settle).toHaveBeenCalledTimes(4);
    expect(compile).toHaveBeenCalledTimes(1);
  });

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
