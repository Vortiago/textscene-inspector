import { VOLUMETRIC_FOG_TEMPORAL_JITTERS } from '../../godot/rendering/environment/volumetricFog.js';

/** The frames that fill the history of a playing view's volumetric fog: a step, then one for each jitter. */
const MAX_RESTARTS = 1 + VOLUMETRIC_FOG_TEMPORAL_JITTERS.length;

/** Whether a view still converges on its final picture. A playing view never ends, so it counts restarts. */
export class Convergence {
  /** The frames that brought the end no nearer. Written by `frameDrawn`, and cleared by `startOver`. */
  private restarts = 0;

  /** `framesLeft`: the frames a still view draws from here until its final picture. */
  constructor(private framesLeft = 0) {}

  /** @perFrame */
  frameDrawn(framesLeft: number): void {
    if (framesLeft > 0 && framesLeft >= this.framesLeft) this.restarts++;
    this.framesLeft = framesLeft;
  }

  /** A change from outside the view, such as a camera the user moves, is no sign of a playing one. */
  startOver(): void {
    this.restarts = 0;
  }

  get isConverging(): boolean {
    return this.framesLeft > 0 && this.restarts < MAX_RESTARTS;
  }
}
