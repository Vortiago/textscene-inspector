import { useEffect, useMemo, useState } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Transform3D } from '../../../../godot/math/transform3d';
import type { ParticlesCompile } from '../../../../shaders/particles/compileParticles';
import type { EmissionRoles } from '../../../../shaders/particles/transpileParticles';
import { usePendingWhile } from '../../../../resources/usePendingWhile';
import type { SettledGpuParticles } from '../../../shared/gpuparticles/settle';
import { useShaderTextures } from '../../../../r3f/shaderTextures/shaderTextures';
import { canvasShaderTime } from '../../../../r3f/shaderTime/canvasShaderTime';
import {
  useShaderRefusalWarning,
  useShaderTranslator,
  type ShaderTranslator,
} from '../../../../r3f/shaderTranslator/useShaderTranslator';
import { warnOnce } from '../../../../utils/warnOnce';
import { useNodePath } from '../../../../r3f/contexts/NodePathContext';
import { useSubEmitterClaim, useTakenEmissions } from '../../../../r3f/subEmitters/sceneSubEmitters';
import { ParticleDraws } from './ParticleDraws';
import type { ProcessMaterialSource } from './processMaterial';
import { processShaderText } from './processShaderText';
import { useEmitterCollisions } from './useEmitterCollisions';
import { useSubEmitter } from './useSubEmitter';
import { useParticleTrailPoses } from './useTrailBindPoses';
import { loadParticlesShader, type ParticlesModule } from './loadParticlesShader';
import { SharedCompiles } from './sharedCompiles';
import type { GPUParticles3DProperties } from './types';

/** One step for each key on a renderer: emitters of one shader text share its transpile and its programs. */
const sharedSteps = perObject((_gl: THREE.WebGLRenderer) => new SharedCompiles<ParticlesCompile>());

const LOAD_FAILURE =
  '[material] The previewer could not load its particles shader translator, and draws no particle. Reload to try again.';

const TOO_MANY_PARTICLES =
  "[GPUParticles3D] The particles of this shader need a texture larger than the GPU's largest, so the previewer draws none.";

/** A settle's pose or its failure, for the inputs it ran on. */
type SettledJob = { readonly job: object } & (
  { readonly settled: SettledGpuParticles } | { readonly failure: unknown }
);

interface ParticleEmitterProps {
  properties: GPUParticles3DProperties;
  process: ProcessMaterialSource;
  emissionTransform: Transform3D;
}

export function ParticleEmitter({ properties, process, emissionTransform }: ParticleEmitterProps) {
  const gl = useThree((state) => state.gl);
  const shader = useMemo(() => processShaderText(process), [process]);
  // A generated text calls no decoder of the project.
  const fileCode = 'shader' in process ? shader.code : null;
  const translator = useShaderTranslator(loadParticlesShader, fileCode, LOAD_FAILURE);
  const module = translator?.module ?? null;
  const subEmitter = useSubEmitter(properties);
  const publishEmissions = useSubEmitterClaim(subEmitter?.path ?? null);
  const taken = useTakenEmissions(useNodePath());
  const isParent = subEmitter !== null;
  const isSubEmitter = taken !== undefined;
  const roles = useMemo(() => ({ isParent, isSubEmitter }), [isParent, isSubEmitter]);
  const compile = useSharedCompile(translator, shader, roles);
  const compiled = compile && 'particles' in compile ? compile : null;
  const particles = compiled?.particles ?? null;
  useShaderRefusalWarning(shader, compile && !('particles' in compile) ? module!.refusalOf(compile) : null);

  const samplers = compiled?.samplers ?? null;
  const [textures, textureSlots, slotStates] = useShaderTextures(
    useMemo(() => samplers && { references: shader.textures, samplers }, [samplers, shader])
  );
  const { emitter, trailLifetime } = properties;
  const bindPoses = useParticleTrailPoses(properties);
  const sections = bindPoses?.length;
  const trail = useMemo(
    () => (sections === undefined ? null : { sections, lifetime: trailLifetime }),
    [sections, trailLifetime]
  );
  const isWaiting = slotStates.outcome === 'arriving';
  const isTooLarge =
    particles !== null && !module!.fitsRenderer(gl, particles, emitter.amount * (sections ?? 1));
  useEffect(() => {
    if (isTooLarge) warnOnce(shader, 'amount', TOO_MANY_PARTICLES);
  }, [shader, isTooLarge]);
  const collisions = useEmitterCollisions(properties, emissionTransform);
  const subEmitterAmount = subEmitter?.amount ?? null;
  const job = useMemo(
    () =>
      particles && collisions && !isWaiting && !isTooLarge && taken !== null
        ? { particles, textures, emitter, emissionTransform, trail, collisions, subEmitterAmount, taken }
        : null,
    [
      particles,
      collisions,
      isWaiting,
      isTooLarge,
      taken,
      textures,
      emitter,
      emissionTransform,
      trail,
      subEmitterAmount,
    ]
  );
  const [done, setDone] = useState<SettledJob | null>(null);
  useEffect(() => {
    if (!job) return undefined;
    const input = {
      parameters: { ...module!.parameterVariants(shader.parameters), ...job.textures },
      emitter: job.emitter,
      emissionTransform: job.emissionTransform,
      time: canvasShaderTime(gl).time,
      trail: job.trail,
      collisions: job.collisions,
      subEmitterAmount: job.subEmitterAmount,
      takenEmissions: job.taken ?? null,
    };
    const controller = new AbortController();
    module!
      .settleShaderParticles(gl, job.particles, input, controller.signal)
      .then((settle) => {
        if (!settle) return;
        if (settle.emissions) publishEmissions(settle.emissions);
        setDone({ job, settled: settle.pose });
      })
      .catch((failure: unknown) => controller.signal.aborted || setDone({ job, failure }));
    return () => controller.abort();
  }, [module, gl, shader, job, publishEmissions]);
  usePendingWhile(taken === null || (job !== null && done?.job !== job));
  if (done && 'failure' in done) throw done.failure;
  // The last pose stays while textures arrive, and goes once the inputs settle nothing.
  const settled = job !== null || isWaiting ? (done?.settled ?? null) : null;

  return (
    <>
      {settled && (
        <ParticleDraws
          properties={properties}
          settled={settled}
          emissionTransform={emissionTransform}
          bindPoses={bindPoses}
        />
      )}
      {textureSlots}
    </>
  );
}

/** The step of `shader` for these roles, shared with every emitter of its text while the caller mounts. */
function useSharedCompile(
  translator: ShaderTranslator<ParticlesModule> | null,
  { code, file }: ReturnType<typeof processShaderText>,
  roles: EmissionRoles
): ParticlesCompile | null {
  const gl = useThree((state) => state.gl);
  const [compile, setCompile] = useState<ParticlesCompile | null>(null);
  // Keyed on the text, not the shader object: a parameter edit keeps the step it compiled.
  useEffect(() => {
    if (!translator) return setCompile(null);
    const { module, options, sampling } = translator;
    const key = JSON.stringify([roles, sampling, code]);
    const { value, release } = sharedSteps(gl).hold(
      key,
      () => module.compileParticles(code, { ...options, file, sampling, roles }),
      (held) => 'particles' in held && module.disposeParticles(held.particles)
    );
    setCompile(value);
    return release;
  }, [gl, translator, code, file, roles]);
  return compile;
}
