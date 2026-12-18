import { ParticlesFixedFrameDelta } from '../../../godot/rendering/particlesFrameParams';

/** The steps of one frame, each of `seconds`, and the remainder a fixed-rate emitter keeps for the next. */
export interface FrameSteps {
  count: number;
  seconds: number;
  remainder: number;
}

/**
 * No step yet: a kept target for the step functions to write.
 *
 * @canonical the kept frame-step target of a particle emitter
 */
export function noFrameSteps(): FrameSteps {
  return { count: 0, seconds: 0, remainder: 0 };
}

/**
 * The frame delta a `fixed_fps` emitter fills its steps from, for CPU and GPU emitters alike.
 *
 * @canonical the clamped frame delta of a fixed-rate particle emitter
 * @perFrame
 */
export function fixedFrameSeconds(delta: number): number {
  if (delta > ParticlesFixedFrameDelta.MAX) return ParticlesFixedFrameDelta.MAX;
  return delta <= 0 ? ParticlesFixedFrameDelta.MIN : delta;
}

/**
 * Writes the `frameTime` steps in `todo` seconds, each scaled by `stepScale`, and the rest into `into`.
 *
 * @canonical the fixed-rate steps of one particle frame
 * @perFrame
 */
export function fixedSteps(todo: number, frameTime: number, stepScale: number, into: FrameSteps): FrameSteps {
  let count = 0;
  let left = todo;
  for (; left >= frameTime; left -= frameTime) count++;
  into.count = count;
  into.seconds = frameTime * stepScale;
  into.remainder = left;
  return into;
}

/**
 * Writes one step of `seconds` into `into`, with `remainder` kept.
 *
 * @canonical the single step of a particle frame without fixed_fps
 * @perFrame
 */
export function oneStep(seconds: number, remainder: number, into: FrameSteps): FrameSteps {
  into.count = 1;
  into.seconds = seconds;
  into.remainder = remainder;
  return into;
}
