import type * as THREE from 'three';
import { storedReal as f } from '../../godot/math/real';
import { identityTransform3D, type Transform3D } from '../../godot/math/transform3d';
import type { GpuEmitter } from '../../nodes/shared/gpuparticles/emitter';
import { advanceClock, startClock } from '../../nodes/shared/gpuparticles/frames';
import { poseOfElements } from '../../nodes/shared/gpuparticles/pose';
import {
  gpuFrameTime,
  gpuSettleSeconds,
  trailDepth,
  type SettledGpuParticles,
  type TrailRequest,
} from '../../nodes/shared/gpuparticles/settle';
import { settleStepCount } from '../../nodes/shared/gpuparticles/settleLoop';
import { FrameHistory } from '../../shaders/particles/frameHistory';
import type { ParticleCollisions } from '../../shaders/particles/particleCollisions';
import {
  appendedEmissions,
  emissionLimits,
  NO_EMISSIONS,
  type ParticleEmissions,
} from '../../shaders/particles/particleEmissions';
import { ParticleProcess, particleRows } from '../../shaders/particles/particleProcess';
import type { TranspiledParticles } from '../../shaders/particles/transpileParticles';
import type { ParameterValue } from '../../shaders/uniforms/transpiledUniform';
import { inFrameTurn } from './frameBudget';
import { particleFrame, particlesOfWords } from './particleWords';

export interface ShaderSettleInput {
  /** The material's uniform values, set at every step, as emitters of one shader share its uniforms. */
  readonly parameters: Readonly<Record<string, ParameterValue>>;
  readonly emitter: GpuEmitter;
  /** The node's global transform: where a world-space particle starts. */
  readonly emissionTransform: Transform3D;
  /** `TIME`, which the server holds still through one frame's steps. */
  readonly time: number;
  /** Null without a trail. */
  readonly trail: TrailRequest | null;
  /** The attractors and colliders paired with the emitter, the same at every step of a still scene. */
  readonly collisions: ParticleCollisions<THREE.Texture | null>;
  /** The amount of the sub-emitter the emitter emits into, or null for none. */
  readonly subEmitterAmount: number | null;
  /** The parent's emissions, for a sub-emitter; else null. */
  readonly takenEmissions: ParticleEmissions | null;
}

/** The settled particles, and what the last step appended for the sub-emitter. */
export interface ShaderSettle {
  readonly pose: SettledGpuParticles;
  /** Null without a sub-emitter. */
  readonly emissions: ParticleEmissions | null;
}

/** Whether the row texture of the emitter's particles fits the largest texture of `renderer`. */
export function fitsRenderer(
  renderer: THREE.WebGLRenderer,
  particles: TranspiledParticles,
  elements: number
): boolean {
  return particleRows(particles.element, elements) <= renderer.capabilities.maxTextureSize;
}

/** A sub-emitter steps after its parent, with its own emitting off (`particles_storage.cpp:1135-1151`). */
export async function settleShaderParticles(
  renderer: THREE.WebGLRenderer,
  particles: TranspiledParticles,
  input: ShaderSettleInput,
  signal: AbortSignal
): Promise<ShaderSettle | null> {
  const { emissionTransform, time, trail, collisions, subEmitterAmount, takenEmissions } = input;
  const emitter = takenEmissions ? { ...input.emitter, emitting: false } : input.emitter;
  const sections = trail?.sections ?? 1;
  const { textures3D, heightfield, ...frameCollisions } = collisions;
  const process = new ParticleProcess(particles, emitter.amount, sections, {
    collisionTextures: { textures3D, heightfield },
    sourceEmissions: takenEmissions ?? NO_EMISSIONS,
    parameters: input.parameters,
  });
  let emissions: ParticleEmissions | null = null;
  try {
    await process.compile(renderer);
    if (signal.aborted) return null;
    const frameTime = gpuFrameTime(emitter, trail !== null);
    const invocations = emitter.amount * sections * particles.element.texels;
    const steps = settleStepCount(gpuSettleSeconds(emitter), frameTime);
    const clock = startClock(emitter);
    const history = new FrameHistory(trail ? trailDepth(emitter, trail) : 1);
    const push = {
      lifetime: f(emitter.lifetime),
      total_particles: emitter.amount,
      use_fractional_delta: emitter.fractDelta,
      can_emit: subEmitterAmount !== null,
    };
    for (let frame = 0; frame < steps; frame++) {
      const params = advanceClock(clock, emitter, frameTime);
      history.push({
        ...particleFrame(params, emitter, { frame, time, emissionTransform }),
        ...frameCollisions,
      });
      const frames = history.trailFrames(sections);
      const stepPush = { ...push, ...stepFlags(frame, takenEmissions !== null) };
      // Each step resets the sub-emitter's buffer, so only the last step's emissions reach it.
      const isLast = frame === steps - 1;
      if (subEmitterAmount !== null && (isLast || particles.readsEmitResult)) {
        const rounds = await process.captureRounds(renderer, frames, stepPush, subEmitterAmount);
        if (particles.readsEmitResult)
          process.setEmissionLimits(emissionLimits(rounds, emitter.amount, subEmitterAmount));
        if (isLast) emissions = appendedEmissions(rounds, subEmitterAmount);
      }
      await inFrameTurn(() => signal.aborted || process.step(renderer, frames, stepPush), invocations);
      if (signal.aborted) return null;
    }
    const words = await process.readAsync(renderer);
    if (signal.aborted) return null;
    const pose = poseOfElements(particlesOfWords(words, particles.particleLayout), {
      phase: clock.phase,
      simulationTransform: emitter.localCoords ? identityTransform3D() : emissionTransform,
      layout: trail && { sections, depth: trailDepth(emitter, trail), frameDelta: f(frameTime) },
    });
    return { pose, emissions };
  } finally {
    process.dispose();
  }
}

/** Taken in the clearing step, where every particle is inactive (`particles_storage.cpp:1130,1145`). */
export function stepFlags(
  frame: number,
  takesEmissions: boolean
): { clear: boolean; sub_emitter_mode: boolean } {
  return { clear: frame === 0, sub_emitter_mode: frame === 0 && takesEmissions };
}
