import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useByValue } from '../../../r3f/hooks/useByValue';
import { useViewShow } from '../../../r3f/viewShow/ViewShowContext';
import { sameData } from '../../../utils/sameData';
import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Transform3D } from '../../../godot/math/transform3d';
import type { ParticlesCompile } from '../../../shaders/particles/compileParticles';
import type { ParticleCollisions } from '../../../shaders/particles/particleCollisions';
import type { EmissionRoles } from '../../../shaders/particles/transpileParticles';
import { useViewWork } from '../../../resources/ResourceLoaderContext';
import { useShaderTextures } from '../../../r3f/shaderTextures/shaderTextures';
import { useGlobalSamplerKey } from '../../../r3f/shaderGlobals/useGlobalTexturesKey';
import { canvasShaderTime } from '../../../r3f/shaderTime/canvasShaderTime';
import {
  useIsTranslatorLoadFailed,
  useShaderRefusalWarning,
  useShaderTranslator,
  type ShaderTranslator,
} from '../../../r3f/shaderTranslator/useShaderTranslator';
import { NO_EMISSIONS } from '../../../shaders/particles/particleEmissions';
import { warnOnce } from '../../../utils/warnOnce';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import {
  useFrameEmissionsTake,
  useSubEmitterClaim,
  useTakenEmissions,
} from '../../../r3f/subEmitters/sceneSubEmitters';
import { FrameStepper } from './frameStepper';
import type { ParticleView } from './particleView';
import type { GpuEmitter } from './emitter';
import { loadParticlesShader, type ParticlesModule } from './loadParticlesShader';
import type { ProcessMaterialSource } from './processMaterial';
import { processShaderText } from './processShaderText';
import type { SettledGpuParticles, TrailRequest } from './settle';
import { SharedCompiles } from './sharedCompiles';
import { identityKey } from '../../../utils/identityKey';
import { useSubEmitter, type GpuParticlesType } from './useSubEmitter';

/** One step for each key on a renderer: emitters of one shader text share its transpile and its programs. */
const sharedSteps = perObject((_gl: THREE.WebGLRenderer) => new SharedCompiles<ParticlesCompile>());

/** Written only by `optionsIdOf`, once for each options object it numbers. */
let optionsCount = 0;
// One object holds equal options (`projectShaderOptionsOf`), so a new number is a changed project option.
const optionsIdOf = perObject((_options: ShaderTranslator<ParticlesModule>['options']) => ++optionsCount);

const LOAD_FAILURE =
  '[material] The previewer could not load its particles shader translator, and draws no particle. Reload to try again.';

const tooManyParticles = (type: GpuParticlesType) =>
  `[${type}] The particles of this shader need a texture larger than the GPU's largest, so the previewer draws none.`;

/** What a GPU particle node settles. Keep each member stable while it holds the same value. */
export interface ParticleSettleRequest {
  readonly view: ParticleView;
  readonly type: GpuParticlesType;
  readonly process: ProcessMaterialSource;
  readonly emitter: GpuEmitter;
  readonly emissionTransform: Transform3D;
  /** Null without a trail. */
  readonly trail: TrailRequest | null;
  /** Null until the scene has paired the emitter with its attractors and colliders. */
  readonly collisions: ParticleCollisions<THREE.Texture | null> | null;
  /** The raw `sub_emitter` path; null for none. */
  readonly subEmitter: string | null;
}

/** A settled pose that each frame's advance replaces: a draw copies `pose` again whenever `version` moves. */
export interface LiveGpuPose {
  pose: SettledGpuParticles;
  version: number;
}

/** The settled pose, null until it exists, and the texture slots the caller mounts. */
export interface SettledEmitter {
  readonly settled: LiveGpuPose | null;
  readonly textureSlots: ReactNode;
}

/** A settle's live pose or its failure, for the inputs it ran on. */
type SettledJob<T> = { readonly job: T } & ({ readonly live: LiveGpuPose } | { readonly failure: unknown });

/** The pose `request` settles at, which suspends the scene until it exists. */
export function useSettledParticles(request: ParticleSettleRequest): SettledEmitter {
  const { type, process, view, emissionTransform, trail, collisions } = request;
  const { playShaders } = useViewShow();
  // A stop keeps the live buffer until the last particle dies (particles_storage.cpp:1462-1467).
  const emitter = useByValue({ ...request.emitter, emitting: true }, sameData);
  const gl = useThree((state) => state.gl);
  const shader = useMemo(() => processShaderText(process), [process]);
  const authored = 'shader' in process ? shader : null;
  const translator = useShaderTranslator(loadParticlesShader, authored, LOAD_FAILURE);
  const module = translator?.module ?? null;
  const subEmitter = useSubEmitter(type, request.subEmitter);
  const claim = useSubEmitterClaim(subEmitter?.path ?? null);
  const nodePath = useNodePath();
  const taken = useTakenEmissions(nodePath);
  const takeFrames = useFrameEmissionsTake(nodePath);
  const isParent = subEmitter !== null;
  const isSubEmitter = taken !== undefined;
  const roles = useMemo(() => ({ isParent, isSubEmitter }), [isParent, isSubEmitter]);
  const compile = useSharedCompile(translator, shader, roles);
  const compiled = compile && 'particles' in compile ? compile : null;
  const particles = compiled?.particles ?? null;
  const isRefused = compile !== null && !('particles' in compile);
  useShaderRefusalWarning(shader, isRefused ? module!.refusalOf(compile) : null);

  const samplers = compiled?.samplers ?? null;
  const [textures, textureSlots, slotStates] = useShaderTextures(
    useMemo(() => samplers && { references: shader.textures, samplers }, [samplers, shader])
  );
  const isWaiting = slotStates.outcome === 'arriving';
  const rows = emitter.amount * (trail?.sections ?? 1);
  const isTooLarge = particles !== null && !module!.fitsRenderer(gl, particles, rows);
  useEffect(() => {
    if (isTooLarge) warnOnce(shader, 'amount', tooManyParticles(type));
  }, [shader, isTooLarge, type]);
  const isLoadFailed = useIsTranslatorLoadFailed(loadParticlesShader);
  const settlesNothing = isRefused || isTooLarge || isLoadFailed;
  const emitting = request.emitter.emitting || isSubEmitter;
  const subEmitterAmount = subEmitter?.amount ?? null;
  const globalTextures = useGlobalSamplerKey(particles?.parameters);
  const inputs = useMemo(
    () =>
      particles && collisions && !isWaiting && !isTooLarge && taken !== null
        ? {
            particles,
            textures,
            globalTextures,
            emitter,
            emissionTransform,
            trail,
            collisions,
            subEmitterAmount,
            taken,
          }
        : null,
    [
      particles,
      collisions,
      isWaiting,
      isTooLarge,
      taken,
      textures,
      globalTextures,
      emitter,
      emissionTransform,
      trail,
      subEmitterAmount,
    ]
  );
  const ready = useMemo(() => (inputs && emitting ? { inputs } : null), [inputs, emitting]);
  const [done, setDone] = useState<SettledJob<NonNullable<typeof ready>> | null>(null);
  const job = done && done.job.inputs === inputs && (emitting || playShaders) ? done.job : ready;
  const work = useViewWork()?.resources;
  /** Written only by the settle effect: set once its settle lands, cleared by its cleanup. */
  const stepper = useRef<FrameStepper | null>(null);
  useEffect(() => {
    if (isSubEmitter || !view.run) return;
    // Resuming during the tail keeps the same buffer. A sleeping run restarts with a clear settle.
    if (emitting && view.run.inactive) setDone(null);
    else view.run.setEmitting(emitting);
  }, [view, emitting, isSubEmitter]);
  useEffect(() => {
    if (settlesNothing) claim.publish(NO_EMISSIONS);
    else if (!emitting && !job) claim.defer();
  }, [settlesNothing, claim, emitting, job]);
  useEffect(() => {
    if (!job) {
      if (!isWaiting) setDone(null);
      return undefined;
    }
    const { inputs } = job;
    const controller = new AbortController();
    let endWork: (() => void) | undefined;
    const begin = async () => {
      if (controller.signal.aborted) return;
      try {
        const input = {
          parameters: { ...module!.parameterVariants(shader.parameters), ...inputs.textures },
          emitter: inputs.emitter,
          emissionTransform: inputs.emissionTransform,
          time: canvasShaderTime(gl).time,
          trail: inputs.trail,
          collisions: inputs.collisions,
          subEmitterAmount: inputs.subEmitterAmount,
          takenEmissions: inputs.taken ?? null,
        };
        const settle = await module!.settleShaderParticles(gl, inputs.particles, input, controller.signal);
        if (!settle) return;
        if (controller.signal.aborted) return settle.run.dispose();
        if (settle.emissions) claim.publish(settle.emissions);
        const live = { pose: settle.pose, version: 0 };
        view.run = settle.run;
        setDone({ job, live });
        // A pose moves the live one with no React render: the draw copies it in its own frame callback.
        stepper.current = new FrameStepper(settle.run, {
          onPose: ({ pose, emissions }) => {
            if (emissions && inputs.subEmitterAmount !== null)
              claim.pushFrame(emissions, inputs.subEmitterAmount);
            live.pose = pose;
            live.version++;
          },
          onFailure: (failure) => setDone({ job, failure }),
        });
      } catch (failure) {
        if (controller.signal.aborted) return;
        claim.publish(NO_EMISSIONS);
        setDone({ job, failure });
      } finally {
        endWork?.();
      }
    };
    // An unseen emitter holds no work open. Start its GPU work outside the frame that requests it.
    view.isSubEmitter = inputs.taken !== undefined;
    view.isParent = inputs.subEmitterAmount !== null;
    view.onFirstRequest = () => {
      endWork = work?.begin();
      queueMicrotask(begin);
    };
    if (view.isParent) {
      view.onCulledParent = () => {
        if (!controller.signal.aborted && view.onFirstRequest) claim.defer();
      };
    }
    return () => {
      view.onFirstRequest = null;
      view.onCulledParent = null;
      controller.abort();
      endWork?.();
      stepper.current?.dispose();
      stepper.current = null;
      view.run = null;
    };
  }, [module, gl, shader, job, claim, view, isWaiting, work]);
  useFrame(({ gl: renderer }) => {
    if (!view.take() || !job || done?.job !== job || view.asleep) return;
    const { step, time } = canvasShaderTime(renderer);
    if (step > 0) stepper.current?.frame(renderer, step, time, takeFrames);
  });
  if (done && 'failure' in done) throw done.failure;
  // The last pose stays while textures arrive, and goes once the inputs settle nothing.
  const settled = job !== null || (isWaiting && emitting) ? (done?.live ?? null) : null;
  return { settled, textureSlots };
}

/** The step of `shader` for these roles, shared with every emitter of its text while the caller mounts. */
function useSharedCompile(
  translator: ShaderTranslator<ParticlesModule> | null,
  { code, file }: ReturnType<typeof processShaderText>,
  roles: EmissionRoles
): ParticlesCompile | null {
  const gl = useThree((state) => state.gl);
  const [held, setHeld] = useState<{ readonly key: string; readonly compile: ParticlesCompile } | null>(null);
  // Keyed on the text, not the shader object: a parameter edit keeps the step it compiled.
  const key =
    translator &&
    JSON.stringify([
      roles,
      translator.sampling,
      optionsIdOf(translator.options),
      code,
      translator.globals && identityKey(translator.globals),
    ]);
  useEffect(() => {
    if (!translator || !key) return setHeld(null);
    const { module, options, sampling, globals } = translator;
    const { value, release } = sharedSteps(gl).hold(
      key,
      () => module.compileParticles(code, { ...options, file, sampling, roles, globals }),
      (compile) => 'particles' in compile && module.disposeParticles(compile.particles)
    );
    setHeld({ key, compile: value });
    return release;
  }, [gl, translator, key, code, file, roles]);
  // A text edit releases the old step before the state holds the new one, so no settle runs on it.
  return held?.key === key ? held.compile : null;
}
