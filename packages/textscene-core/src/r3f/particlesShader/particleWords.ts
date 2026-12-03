import type { Transform3D } from '../../godot/math/transform3d';
import {
  PARTICLE_FLAG_ACTIVE,
  PARTICLE_FLAG_TRAILED,
  PARTICLE_FRAME_SHIFT,
} from '../../godot/rendering/particleFlags';
import { DEFAULT_PREVIEW_SEED } from '../../nodes/shared/cpuparticles/process';
import type { GpuEmitter } from '../../nodes/shared/gpuparticles/emitter';
import type { FrameParams } from '../../nodes/shared/gpuparticles/frames';
import type { Float3 } from '../../nodes/shared/gpuparticles/float3';
import type { GpuParticle } from '../../nodes/shared/gpuparticles/particle';
import type { ParticleFrame } from '../../shaders/particles/particleProcess';
import type { ParticleLayout } from '../../shaders/particles/transpileParticles';

/** What one step adds to the clock: the frame counter, `TIME` and the node's transform. */
export interface StepInputs {
  readonly frame: number;
  readonly time: number;
  readonly emissionTransform: Transform3D;
}

/** The `FrameParams` of one step (`particles_storage.cpp:822-870`). */
export function particleFrame(clock: FrameParams, emitter: GpuEmitter, step: StepInputs): ParticleFrame {
  return {
    emitting: clock.emitting,
    system_phase: clock.systemPhase,
    prev_system_phase: clock.previousPhase,
    cycle: clock.cycle,
    explosiveness: emitter.explosiveness,
    randomness: emitter.randomness,
    time: step.time,
    delta: clock.delta,
    frame: step.frame,
    amount_ratio: emitter.amountRatio,
    random_seed: emitter.useFixedSeed ? emitter.seed : DEFAULT_PREVIEW_SEED,
    emission_transform: emitter.localCoords ? IDENTITY_COLUMNS : storedTransform(step.emissionTransform),
    // The node has not moved before its first frame.
    emitter_velocity: [0, 0, 0],
    interp_to_end: emitter.interpToEnd,
  };
}

const IDENTITY_COLUMNS = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** `MaterialStorage::store_transform`: column by column. */
function storedTransform({ basis_x: x, basis_y: y, basis_z: z, origin }: Transform3D): number[] {
  return [x.x, y.x, z.x, 0, x.y, y.y, z.y, 0, x.z, y.z, z.z, 0, origin.x, origin.y, origin.z, 1];
}

/** Each element of `words`, the buffer `particles.data` holds. */
export function particlesOfWords(words: Uint32Array, { stride, offsets }: ParticleLayout): GpuParticle[] {
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length);
  const at = (member: string) => {
    const offset = offsets.get(member);
    if (offset === undefined) throw new Error(`expected the member ${member} in ParticleData, found none`);
    return offset;
  };
  const [xform, velocity, flags, color, custom] = ['xform', 'velocity', 'flags', 'color', 'custom'].map(at);
  return Array.from({ length: Math.floor(words.length / stride) }, (_, index) => {
    const start = index * stride;
    const float3 = (offset: number): Float3 => {
      const at = start + offset;
      return [floats[at]!, floats[at + 1]!, floats[at + 2]!];
    };
    const float4 = (offset: number): [number, number, number, number] => {
      const at = start + offset;
      return [floats[at]!, floats[at + 1]!, floats[at + 2]!, floats[at + 3]!];
    };
    const column = (lane: number) => float3(xform! + lane * 4);
    const flagWord = words[start + flags!]!;
    return {
      active: (flagWord & PARTICLE_FLAG_ACTIVE) !== 0,
      isTrailed: (flagWord & PARTICLE_FLAG_TRAILED) !== 0,
      cycle: flagWord >>> PARTICLE_FRAME_SHIFT,
      columns: [column(0), column(1), column(2)],
      origin: column(3),
      velocity: float3(velocity!),
      color: float4(color!),
      custom: float4(custom!),
    };
  });
}
