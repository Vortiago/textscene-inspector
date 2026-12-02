import type * as THREE from 'three';
import { storedReal as f } from '../../godot/math/real';
import { identityTransform3D, type Transform3D } from '../../godot/math/transform3d';
import { settleFrameTime } from '../../nodes/shared/cpuparticles/process';
import type { GpuEmitter } from '../../nodes/shared/gpuparticles/emitter';
import { advanceClock, startClock } from '../../nodes/shared/gpuparticles/frames';
import { gpuSettleSeconds, pose, type SettledGpuParticles } from '../../nodes/shared/gpuparticles/settle';
import { settleStepCount } from '../../nodes/shared/gpuparticles/settleLoop';
import { ParticleProcess, particleRows } from '../../shaders/particles/particleProcess';
import type { TranspiledParticles } from '../../shaders/particles/transpileParticles';
import { particleFrame, particlesOfWords } from './particleWords';

export interface ShaderSettleInput {
  readonly emitter: GpuEmitter;
  /** The node's global transform: where a world-space particle starts. */
  readonly emissionTransform: Transform3D;
  /** `TIME`, which the server holds still through one frame's steps. */
  readonly time: number;
}

/** The particles after the first frame (`particles_storage.cpp:1542`), null past the largest texture. */
export function settleShaderParticles(
  renderer: THREE.WebGLRenderer,
  particles: TranspiledParticles,
  { emitter, emissionTransform, time }: ShaderSettleInput
): SettledGpuParticles | null {
  if (particleRows(particles.element, emitter.amount) > renderer.capabilities.maxTextureSize) return null;
  const process = new ParticleProcess(particles, emitter.amount);
  try {
    const frameTime = settleFrameTime(emitter);
    const steps = settleStepCount(gpuSettleSeconds(emitter), frameTime);
    const clock = startClock(emitter);
    const push = {
      lifetime: f(emitter.lifetime),
      total_particles: emitter.amount,
      use_fractional_delta: emitter.fractDelta,
    };
    for (let frame = 0; frame < steps; frame++) {
      const params = advanceClock(clock, emitter, frameTime);
      const step = particleFrame(params, emitter, { frame, time, emissionTransform });
      process.step(renderer, step, { ...push, clear: frame === 0 });
    }
    return pose(particlesOfWords(process.read(renderer), particles.particleLayout), {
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
