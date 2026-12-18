import { ParticlesFixedFrameDelta } from '../../../godot/rendering/particlesFrameParams';

/** The steps of one frame and the remainder a fixed-rate emitter keeps for the next. */
export interface FrameSteps {
  steps: number[];
  remainder: number;
}

/**
 * The frame delta a `fixed_fps` emitter fills its steps from, for CPU and GPU emitters alike.
 *
 * @canonical the clamped frame delta of a fixed-rate particle emitter
 */
export function fixedFrameSeconds(delta: number): number {
  if (delta > ParticlesFixedFrameDelta.MAX) return ParticlesFixedFrameDelta.MAX;
  return delta <= 0 ? ParticlesFixedFrameDelta.MIN : delta;
}

/**
 * The `frameTime` steps that `todo` seconds hold, each scaled by `stepScale`, and the seconds left.
 *
 * @canonical the fixed-rate steps of one particle frame
 */
export function fixedSteps(todo: number, frameTime: number, stepScale: number): FrameSteps {
  const steps: number[] = [];
  let left = todo;
  for (; left >= frameTime; left -= frameTime) steps.push(frameTime * stepScale);
  return { steps, remainder: left };
}
