import type * as THREE from 'three';
import { storedReal as f } from '../../godot/math/real';
import { identityTransform3D, type Transform3D } from '../../godot/math/transform3d';
import type { GpuEmitter } from '../../nodes/shared/gpuparticles/emitter';
import { advanceClock, startClock } from '../../nodes/shared/gpuparticles/frames';
import {
  gpuFrameTime,
  gpuSettleSeconds,
  pose,
  type SettledGpuParticles,
} from '../../nodes/shared/gpuparticles/settle';
import { settleStepCount } from '../../nodes/shared/gpuparticles/settleLoop';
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
  /** A trail steps at its own rate, though the previewer draws no trail of a particles shader. */
  readonly isTrailed: boolean;
}

/** Whether the row texture of the emitter's particles fits the largest texture of `renderer`. */
export function fitsRenderer(
  renderer: THREE.WebGLRenderer,
  particles: TranspiledParticles,
  amount: number
): boolean {
  return particleRows(particles.element, amount) <= renderer.capabilities.maxTextureSize;
}

/** The particles after the first frame (`particles_storage.cpp:1542`), stepped across frames, or null. */
export async function settleShaderParticles(
  renderer: THREE.WebGLRenderer,
  particles: TranspiledParticles,
  { emitter, emissionTransform, time, isTrailed }: ShaderSettleInput,
  signal: AbortSignal
): Promise<SettledGpuParticles | null> {
  const process = new ParticleProcess(particles, emitter.amount);
  try {
    const frameTime = gpuFrameTime(emitter, isTrailed);
    const invocations = emitter.amount * particles.element.texels;
    const steps = settleStepCount(gpuSettleSeconds(emitter), frameTime);
    const clock = startClock(emitter);
    const push = {
      lifetime: f(emitter.lifetime),
      total_particles: emitter.amount,
      use_fractional_delta: emitter.fractDelta,
    };
    for (let frame = 0; frame < steps; frame++) {
      await inFrameTurn(() => {
        if (signal.aborted) return;
        const params = advanceClock(clock, emitter, frameTime);
        const step = particleFrame(params, emitter, { frame, time, emissionTransform });
        process.step(renderer, step, { ...push, clear: frame === 0 });
      }, invocations);
      if (signal.aborted) return null;
    }
    const words = await process.readAsync(renderer);
    if (signal.aborted) return null;
    return pose(particlesOfWords(words, particles.particleLayout), {
      stride: 1,
      phase: clock.phase,
      simulationTransform: emitter.localCoords ? identityTransform3D() : emissionTransform,
      layout: null,
      history: null,
    });
  } finally {
    process.dispose();
  }
}
