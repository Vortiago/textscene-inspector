import { truncate } from '@textscene/utils/truncate';
import type { ParticleFrame } from './particleProcess';

/** A zeroed `ParticlesFrameParams` whose frame no step reaches (`particles_storage.cpp:1490-1495`). */
const UNSET_FRAME: ParticleFrame = {
  emitting: false,
  system_phase: 0,
  prev_system_phase: 0,
  cycle: 0,
  explosiveness: 0,
  randomness: 0,
  time: 0,
  delta: 0,
  frame: 0xffffffff,
  amount_ratio: 0,
  random_seed: 0,
  emission_transform: new Array<number>(16).fill(0),
  emitter_velocity: [0, 0, 0],
  interp_to_end: 0,
};

/** `frame_history`: the frames of the last `depth` steps, newest first, which a trail's sections replay. */
export class FrameHistory {
  private readonly frames: ParticleFrame[];
  /** Written by `trailFrames` on each call. */
  private readonly trail: ParticleFrame[] = [];

  constructor(depth: number) {
    this.frames = new Array<ParticleFrame>(depth).fill(UNSET_FRAME);
  }

  /** `particles_storage.cpp:826-830`. */
  push(frame: ParticleFrame): void {
    this.frames.pop();
    this.frames.unshift(frame);
  }

  /** `trail_params`, a frame a section (`particles_storage.cpp:1164-1176`), valid until the next call. */
  trailFrames(sections: number): readonly ParticleFrame[] {
    const depth = this.frames.length;
    const { trail } = this;
    for (let section = 0; section < sections; section++)
      trail[section] = this.frames[Math.trunc((section * depth) / sections)]!;
    truncate(trail, sections);
    return trail;
  }
}
