import { truncate } from '@textscene/utils/truncate';
import type * as THREE from 'three';
import type { ShaderParticles, ShaderSettle } from '../../../r3f/particlesShader/shaderSettle';
import type { ParticleEmissions } from '../../../shaders/particles/particleEmissions';

/** What the stepper reads of a settled run. `advance` reads its deltas before it returns. */
export type SteppedRun = Pick<ShaderParticles, 'advance' | 'dispose' | 'amount' | 'inactive'>;

export interface StepperListener {
  readonly onPose: (settle: ShaderSettle) => void;
  readonly onFailure: (failure: unknown) => void;
}

/** Frames that pass while an advance reads its pose back add up into the next advance. */
export class FrameStepper {
  /** The deltas of the frames that no advance has taken yet, kept apart as each frame clamps its own. */
  private pending: number[] = [];
  /** The deltas the advance in flight took, emptied when it settles and then swapped with `pending`. */
  private taken: number[] = [];
  /** Set by `frame`, cleared when that advance settles. */
  private inFlight: Promise<void> | null = null;
  private readonly controller = new AbortController();

  constructor(
    private readonly run: SteppedRun,
    private readonly listener: StepperListener
  ) {}

  /** A frame of `delta` seconds at `time`; `take` gives up to its argument of a parent's emissions. */
  frame(
    renderer: THREE.WebGLRenderer,
    delta: number,
    time: number,
    take: (max: number) => ParticleEmissions | null
  ): void {
    const { signal } = this.controller;
    if (signal.aborted) return;
    if (this.inFlight) {
      if (!this.run.inactive) this.pending.push(delta);
      return;
    }
    const taken = take(this.run.amount);
    if (this.run.inactive && !taken) {
      truncate(this.pending, 0);
      return;
    }
    this.pending.push(delta);
    const deltas = this.pending;
    this.pending = this.taken;
    this.taken = deltas;
    this.inFlight = this.run
      .advance(renderer, deltas, time, taken, signal)
      .then(this.settled, this.failed)
      .finally(this.finished);
  }

  /** Stops the advances; the run's targets go once the advance in flight has finished with them. */
  dispose(): void {
    this.controller.abort();
    if (this.inFlight) void this.inFlight.then(() => this.run.dispose());
    else this.run.dispose();
  }

  // Kept handlers, not closures in `frame`: no function a frame.
  private readonly settled = (settle: ShaderSettle | null): void => {
    if (settle && !this.controller.signal.aborted) this.listener.onPose(settle);
  };

  private readonly failed = (failure: unknown): void => {
    if (!this.controller.signal.aborted) this.listener.onFailure(failure);
  };

  private readonly finished = (): void => {
    truncate(this.taken, 0);
    this.inFlight = null;
  };
}
