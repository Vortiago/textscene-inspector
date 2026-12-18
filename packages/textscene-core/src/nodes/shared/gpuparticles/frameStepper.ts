import type * as THREE from 'three';
import type { ShaderParticles, ShaderSettle } from '../../../r3f/particlesShader/shaderSettle';
import type { ParticleEmissions } from '../../../shaders/particles/particleEmissions';

/** What the stepper reads of a settled run. */
export type SteppedRun = Pick<ShaderParticles, 'advance' | 'dispose' | 'amount'>;

export interface StepperListener {
  readonly onPose: (settle: ShaderSettle) => void;
  readonly onFailure: (failure: unknown) => void;
}

/** Frames that pass while an advance reads its pose back add up into the next advance. */
export class FrameStepper {
  /** The deltas of the frames that no advance has taken yet, kept apart as each frame clamps its own. */
  private pending: number[] = [];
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
    this.pending.push(delta);
    if (this.inFlight || signal.aborted) return;
    const deltas = this.pending;
    this.pending = [];
    this.inFlight = this.run
      .advance(renderer, deltas, time, take(this.run.amount), signal)
      .then(
        (settle) => {
          if (settle && !signal.aborted) this.listener.onPose(settle);
        },
        (failure: unknown) => {
          if (!signal.aborted) this.listener.onFailure(failure);
        }
      )
      .finally(() => {
        this.inFlight = null;
      });
  }

  /** Stops the advances; the run's targets go once the advance in flight has finished with them. */
  dispose(): void {
    this.controller.abort();
    if (this.inFlight) void this.inFlight.then(() => this.run.dispose());
    else this.run.dispose();
  }
}
