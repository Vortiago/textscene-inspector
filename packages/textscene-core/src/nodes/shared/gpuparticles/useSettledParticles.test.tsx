import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { Data3DTexture } from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { variant } from '../../../godot/variant/value/variant';
import * as globalScope from '../../../r3f/shaderGlobals/ShaderGlobalsScope';
import * as particlesShader from '../../../r3f/particlesShader/particlesShader';
import type { SettledRun } from '../../../r3f/particlesShader/shaderSettle';
import { canvasShaderTime } from '../../../r3f/shaderTime/canvasShaderTime';
import { ViewShowProvider } from '../../../r3f/viewShow/ViewShowContext';
import type { ShaderTranslator } from '../../../r3f/shaderTranslator/useShaderTranslator';
import { useTakenEmissions } from '../../../r3f/subEmitters/sceneSubEmitters';
import { particleCollisionsOf } from '../../../shaders/particles/particleCollisions';
import { NO_EMISSIONS } from '../../../shaders/particles/particleEmissions';
import { GODOT_SAMPLING } from '../../../shaders/uniforms/samplerState';
import { ShaderGlobalsState } from '../../../shaders/uniforms/shaderGlobalsState';
import type { GpuEmitter } from './emitter';
import { ParticleView } from './particleView';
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
  view: new ParticleView(),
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
  it.each(['culled', 'stopped', 'second camera'])(
    'allows autonomous emission until the parent steps (%s)',
    async (mode) => {
      const view = new ParticleView();
      const taken: unknown[] = [];
      const settle = vi.fn<typeof particlesShader.settleShaderParticles>().mockResolvedValue({
        pose: {},
        emissions: NO_EMISSIONS,
        run: { dispose: vi.fn() },
      } as unknown as SettledRun);
      loaded.translator = {
        module: { ...particlesShader, settleShaderParticles: settle, fitsRenderer: () => true },
        globals: undefined,
        sampling: GODOT_SAMPLING,
        options: { decoders: {} },
      };
      onTestFinished(() => {
        loaded.translator = null;
      });
      const collisions: ParticleSettleRequest['collisions'] = particleCollisionsOf(
        { localCoords: true, emissionTransform: REQUEST.emissionTransform, collisionBaseSize: 1 },
        []
      );
      function Source() {
        useSettledParticles({
          ...REQUEST,
          view,
          collisions,
          emitter: { ...EMITTER, emitting: mode !== 'stopped' },
        });
        return null;
      }
      const renderer = await ReactThreeTestRenderer.create(
        <>
          <Source />
          <Child taken={taken} />
        </>
      );
      onTestFinished(() => renderer.unmount());
      await ReactThreeTestRenderer.act(async () => {
        view.deferParent();
        if (mode === 'second camera') view.request();
      });
      if (mode !== 'second camera') {
        expect(taken.at(-1)).toBeUndefined();
        expect(settle).not.toHaveBeenCalled();
        if (mode === 'stopped') return;
        await ReactThreeTestRenderer.act(async () => view.request());
      } else {
        expect(taken.slice(taken.indexOf(null))).not.toContain(undefined);
      }
      expect(taken.at(-1)).toBe(NO_EMISSIONS);
      expect(settle).toHaveBeenCalledOnce();
    }
  );

  it('holds off screen, keeps a live tail and starts clear on a visible restart', async () => {
    const frames: number[][] = [];
    const run = {
      amount: 4,
      advance: vi.fn(async (_renderer: unknown, deltas: readonly number[]) => {
        frames.push([...deltas]);
        return null;
      }),
      inactive: false,
      setEmitting: vi.fn(),
      dispose: vi.fn(),
    };
    const settle = vi.fn<typeof particlesShader.settleShaderParticles>().mockResolvedValue({
      pose: {},
      emissions: null,
      run,
    } as unknown as SettledRun);
    loaded.translator = {
      module: { ...particlesShader, settleShaderParticles: settle, fitsRenderer: () => true },
      globals: undefined,
      sampling: GODOT_SAMPLING,
      options: { decoders: {} },
    };
    onTestFinished(() => {
      loaded.translator = null;
    });
    const view = new ParticleView();
    const collisions: ParticleSettleRequest['collisions'] = particleCollisionsOf(
      { localCoords: true, emissionTransform: REQUEST.emissionTransform, collisionBaseSize: 1 },
      []
    );
    function Emitter({ emitting }: { emitting: boolean }) {
      useSettledParticles({
        ...REQUEST,
        view,
        emitter: { ...EMITTER, emitting },
        subEmitter: null,
        collisions,
      });
      return null;
    }
    const scene = (emitting: boolean) => (
      <ViewShowProvider show={{ playShaders: true }}>
        <Emitter emitting={emitting} />
      </ViewShowProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(scene(true));
    onTestFinished(() => renderer.unmount());
    async function frame(visible: boolean) {
      if (visible) view.request();
      await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 1 / 60));
    }
    await frame(false);
    expect(settle).not.toHaveBeenCalled();
    await frame(true);
    const [gl] = settle.mock.calls[0]!;
    canvasShaderTime(gl).advance(1, 0.02, 3600);
    await frame(false);
    await frame(false);
    expect(run.advance).not.toHaveBeenCalled();
    await frame(true);
    expect(frames).toEqual([[0.02]]);
    await renderer.update(scene(false));
    expect(run.setEmitting).toHaveBeenLastCalledWith(false);
    await renderer.update(scene(true));
    expect(run.setEmitting).toHaveBeenLastCalledWith(true);
    expect(settle).toHaveBeenCalledOnce();
    await renderer.update(scene(false));
    run.inactive = true;
    await frame(true);
    expect(run.advance).toHaveBeenCalledOnce();
    await renderer.update(scene(true));
    expect(run.dispose).toHaveBeenCalledOnce();
    await frame(false);
    expect(settle).toHaveBeenCalledOnce();
    await frame(true);
    expect(settle).toHaveBeenCalledTimes(2);
    expect(settle.mock.calls[1]![2].emitter.emitting).toBe(true);
  });

  it('settles the same compiled emitter again on changes to the effective global sampler alone', async () => {
    const state = new ShaderGlobalsState({
      bufferSize: 4096,
      globals: [{ name: 'volume', type: 'sampler3D', value: variant('STRING', '') }],
      linearisesInstanceColours: true,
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
    const draw = async () => {
      request.view.request();
      await ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 1 / 60));
    };
    expect(settle).not.toHaveBeenCalled();
    await draw();
    expect(settle).toHaveBeenCalledTimes(1);
    const [, particles, , signal] = settle.mock.calls[0]!;
    const project = new Data3DTexture();
    await ReactThreeTestRenderer.act(async () => state.setTextures(new Map([['volume', project]])));
    await draw();
    expect(settle).toHaveBeenCalledTimes(2);
    expect(signal.aborted).toBe(true);
    const override = new Data3DTexture();
    await ReactThreeTestRenderer.act(async () => state.setOverrides(new Map([['volume', override]])));
    await draw();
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
    await draw();
    expect(settle).toHaveBeenCalledTimes(3);
    await ReactThreeTestRenderer.act(async () => state.setOverrides(undefined));
    await draw();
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
