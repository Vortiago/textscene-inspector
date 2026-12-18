import { truncate } from '@textscene/utils/truncate';
import type { ParticleFrame } from './particleProcess';
import type { StructWords } from './structWords';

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

/** `frame_history`: the words of the last `depth` steps' frames, which a trail's sections replay. */
export class FrameHistory {
  /** A ring of words: each push writes over the oldest frame's. */
  private readonly frames: Uint32Array[];
  private newest = 0;
  /** Written by `trailWords` on each call. */
  private readonly trail: Uint32Array[] = [];

  constructor(
    depth: number,
    private readonly encode: StructWords
  ) {
    this.frames = Array.from({ length: depth }, () => encode(UNSET_FRAME));
  }

  /**
   * `particles_storage.cpp:826-830`.
   * @perFrame
   */
  push(frame: ParticleFrame): void {
    this.newest = (this.newest + this.frames.length - 1) % this.frames.length;
    this.encode(frame, this.frames[this.newest]);
  }

  /**
   * `trail_params`, a frame's words a section (`particles_storage.cpp:1164-1176`), valid until the next call.
   * @perFrame
   */
  trailWords(sections: number): readonly Uint32Array[] {
    const depth = this.frames.length;
    const { trail } = this;
    for (let section = 0; section < sections; section++)
      trail[section] = this.frames[(this.newest + Math.trunc((section * depth) / sections)) % depth]!;
    truncate(trail, sections);
    return trail;
  }
}
