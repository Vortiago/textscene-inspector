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
import { ParticleProcess, particleRows } from '../../shaders/particles/particleProcess';
import type { TranspiledParticles } from '../../shaders/particles/transpileParticles';
import { inFrameTurn } from './frameBudget';
import { particleFrame, particlesOfWords } from './particleWords';

export interface ShaderSettleInput {
  readonly emitter: GpuEmitter;
  /** The node's global transform: where a world-space particle starts. */
  readonly emissionTransform: Transform3D;
  /** `TIME`, which the server holds still through one frame's steps. */
  readonly time: number;
  /** Null without a trail. */
  readonly trail: TrailRequest | null;
  /** The attractors and colliders paired with the emitter, the same at every step of a still scene. */
  readonly collisions: ParticleCollisions<THREE.Texture | null>;
}

/** Whether the row texture of the emitter's particles fits the largest texture of `renderer`. */
export function fitsRenderer(
  renderer: THREE.WebGLRenderer,
  particles: TranspiledParticles,
  elements: number
): boolean {
  return particleRows(particles.element, elements) <= renderer.capabilities.maxTextureSize;
}

/** The particles after the first frame (`particles_storage.cpp:1542`), stepped across frames, or null. */
export async function settleShaderParticles(
  renderer: THREE.WebGLRenderer,
  particles: TranspiledParticles,
  { emitter, emissionTransform, time, trail, collisions }: ShaderSettleInput,
  signal: AbortSignal
): Promise<SettledGpuParticles | null> {
  const sections = trail?.sections ?? 1;
  const process = new ParticleProcess(particles, emitter.amount, sections);
  const { textures3D, heightfield, ...frameCollisions } = collisions;
  process.setCollisionTextures({ textures3D, heightfield });
  try {
    const frameTime = gpuFrameTime(emitter, trail !== null);
    const invocations = emitter.amount * sections * particles.element.texels;
    const steps = settleStepCount(gpuSettleSeconds(emitter), frameTime);
    const clock = startClock(emitter);
    const history = new FrameHistory(trail ? trailDepth(emitter, trail) : 1);
    const push = {
      lifetime: f(emitter.lifetime),
      total_particles: emitter.amount,
      use_fractional_delta: emitter.fractDelta,
    };
    for (let frame = 0; frame < steps; frame++) {
      await inFrameTurn(() => {
        if (signal.aborted) return;
        const params = advanceClock(clock, emitter, frameTime);
        history.push({
          ...particleFrame(params, emitter, { frame, time, emissionTransform }),
          ...frameCollisions,
        });
        process.step(renderer, history.trailFrames(sections), { ...push, clear: frame === 0 });
      }, invocations);
      if (signal.aborted) return null;
    }
    const words = await process.readAsync(renderer);
    if (signal.aborted) return null;
    return poseOfElements(particlesOfWords(words, particles.particleLayout), {
      phase: clock.phase,
      simulationTransform: emitter.localCoords ? identityTransform3D() : emissionTransform,
      layout: trail && { sections, depth: trailDepth(emitter, trail), frameDelta: f(frameTime) },
    });
  } finally {
    process.dispose();
  }
}
