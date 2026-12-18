import type { Transform3D } from '../../godot/math/transform3d';
import {
  PARTICLE_FLAG_ACTIVE,
  PARTICLE_FLAG_TRAILED,
  PARTICLE_FRAME_SHIFT,
} from '../../godot/rendering/particleFlags';
import { DEFAULT_PREVIEW_SEED } from '../../nodes/shared/cpuparticles/process';
import type { GpuEmitter } from '../../nodes/shared/gpuparticles/emitter';
import type { FrameParams } from '../../nodes/shared/gpuparticles/frames';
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

/** The elements of `words`, the buffer `particles.data` holds. */
export function particlesOfWords(words: Uint32Array, layout: ParticleLayout): WordParticles {
  return new WordParticleReader(words, layout);
}

/** `at` refills one particle in place, so a playing view decodes every frame without a particle each. */
export interface WordParticles {
  /** The words it reads, which a later read may rewrite in place. */
  readonly words: Uint32Array;
  readonly length: number;
  /** The particle at `index`, valid until the next call. */
  at(index: number): GpuParticle;
}

class WordParticleReader implements WordParticles {
  readonly length: number;
  private readonly floats: Float32Array;
  private readonly xform: number;
  private readonly velocity: number;
  private readonly flags: number;
  private readonly color: number;
  private readonly custom: number;
  private readonly particle: GpuParticle = {
    active: false,
    isTrailed: false,
    cycle: 0,
    columns: [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    origin: [0, 0, 0],
    velocity: [0, 0, 0],
    color: [0, 0, 0, 0],
    custom: [0, 0, 0, 0],
  };

  constructor(
    readonly words: Uint32Array,
    private readonly layout: ParticleLayout
  ) {
    this.floats = new Float32Array(words.buffer, words.byteOffset, words.length);
    const offsetOf = (member: string) => {
      const offset = layout.offsets.get(member);
      if (offset === undefined) throw new Error(`expected the member ${member} in ParticleData, found none`);
      return offset;
    };
    this.xform = offsetOf('xform');
    this.velocity = offsetOf('velocity');
    this.flags = offsetOf('flags');
    this.color = offsetOf('color');
    this.custom = offsetOf('custom');
    this.length = Math.floor(words.length / layout.stride);
  }

  at(index: number): GpuParticle {
    const start = index * this.layout.stride;
    const { particle } = this;
    const flagWord = this.words[start + this.flags]!;
    particle.active = (flagWord & PARTICLE_FLAG_ACTIVE) !== 0;
    particle.isTrailed = (flagWord & PARTICLE_FLAG_TRAILED) !== 0;
    particle.cycle = flagWord >>> PARTICLE_FRAME_SHIFT;
    for (let lane = 0; lane < 3; lane++) this.copy(particle.columns[lane]!, start + this.xform + lane * 4);
    this.copy(particle.origin, start + this.xform + 12);
    this.copy(particle.velocity, start + this.velocity);
    this.copy(particle.color, start + this.color);
    this.copy(particle.custom, start + this.custom);
    return particle;
  }

  private copy(lanes: number[], from: number): void {
    for (let lane = 0; lane < lanes.length; lane++) lanes[lane] = this.floats[from + lane]!;
  }
}
