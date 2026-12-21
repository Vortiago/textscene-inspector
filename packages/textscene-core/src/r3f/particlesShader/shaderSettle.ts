import { truncate } from '@textscene/utils/truncate';
import type * as THREE from 'three';
import { storedReal as f } from '../../godot/math/real';
import type { Transform3D } from '../../godot/math/transform3d';
import type { GpuEmitter } from '../../nodes/shared/gpuparticles/emitter';
import {
  advanceClock,
  isParticleFrameActive,
  startClock,
  type FrameParams,
  type SystemClock,
} from '../../nodes/shared/gpuparticles/frames';
import { gpuFrameSteps } from '../../nodes/shared/gpuparticles/frameSteps';
import { noFrameSteps } from '../../nodes/shared/particleSteps/fixedSteps';
import { poseOfElements, type ElementPose } from '../../nodes/shared/gpuparticles/pose';
import {
  gpuFrameTime,
  gpuSettleSeconds,
  trailDepth,
  type SettledGpuParticles,
  type TrailRequest,
} from '../../nodes/shared/gpuparticles/settle';
import { settleStepCount } from '../../nodes/shared/gpuparticles/settleLoop';
import { FrameHistory } from '../../shaders/particles/frameHistory';
import type { ParticleCollisions } from '../../shaders/particles/particleCollisions';
import {
  appendedEmissions,
  emissionLimits,
  NO_EMISSIONS,
  type ParticleEmissions,
} from '../../shaders/particles/particleEmissions';
import {
  ParticleProcess,
  particleRows,
  stepFlags,
  type FrameCollisions,
  type ParticlePush,
} from '../../shaders/particles/particleProcess';
import type { TranspiledParticles } from '../../shaders/particles/transpileParticles';
import type { ParameterValue } from '../../shaders/uniforms/transpiledUniform';
import { countParticleWork, withFrameStep } from '../frameProfile/frameProfile';
import { inFrameTurn } from './frameBudget';
import { particleFrame, particlesOfWords, type WordParticles } from './particleWords';

export interface ShaderSettleInput {
  /** The material's uniform values, set at every step, as emitters of one shader share its uniforms. */
  readonly parameters: Readonly<Record<string, ParameterValue>>;
  readonly emitter: GpuEmitter;
  /** The node's global transform: where a world-space particle starts. */
  readonly emissionTransform: Transform3D;
  /** `TIME`, which the server holds still through one frame's steps. */
  readonly time: number;
  /** Null without a trail. */
  readonly trail: TrailRequest | null;
  /** The attractors and colliders paired with the emitter, the same at every step of a still scene. */
  readonly collisions: ParticleCollisions<THREE.Texture | null>;
  /** The amount of the sub-emitter the emitter emits into, or null for none. */
  readonly subEmitterAmount: number | null;
  /** The parent's emissions, for a sub-emitter; else null. */
  readonly takenEmissions: ParticleEmissions | null;
}

/** The particles after a frame's steps, and what the last step appended for the sub-emitter. */
export interface ShaderSettle {
  readonly pose: SettledGpuParticles;
  /** Null without a sub-emitter. */
  readonly emissions: ParticleEmissions | null;
}

/** The settled pose, and the run that steps on from it, which the caller disposes. */
export interface SettledRun extends ShaderSettle {
  readonly run: ShaderParticles;
}

/** Whether the row texture of the emitter's particles fits the largest texture of `renderer`. */
export function fitsRenderer(
  renderer: THREE.WebGLRenderer,
  particles: TranspiledParticles,
  elements: number
): boolean {
  return particleRows(particles.element, elements) <= renderer.capabilities.maxTextureSize;
}

/** A sub-emitter steps after its parent, with its own emitting off (`particles_storage.cpp:1135-1151`). */
export async function settleShaderParticles(
  renderer: THREE.WebGLRenderer,
  particles: TranspiledParticles,
  input: ShaderSettleInput,
  signal: AbortSignal
): Promise<SettledRun | null> {
  const run = new ShaderParticles(particles, input);
  try {
    const settle = await run.settle(renderer, signal);
    if (!settle) {
      run.dispose();
      return null;
    }
    return { ...settle, run };
  } catch (failure) {
    run.dispose();
    throw failure;
  }
}

/** One emitter's particles on the GPU, stepped by the settle and then by each frame. */
export class ShaderParticles {
  private readonly emitter: GpuEmitter;
  private readonly sections: number;
  private readonly process: ParticleProcess;
  private readonly clock: SystemClock;
  private readonly history: FrameHistory;
  private readonly frameCollisions: FrameCollisions;
  /** The push of each step, whose `clear` and `sub_emitter_mode` each step writes. */
  private readonly stepPush: { -readonly [K in keyof ParticlePush]: ParticlePush[K] };
  private readonly invocations: number;
  /** Counts every step, the settle's included, as `frame_params.frame`. */
  private frame = 0;
  /** `frame_remainder`: the seconds a fixed-rate emitter has not stepped yet. */
  private remainder = 0;
  private readonly steps: FrameParams[] = [];
  private sleeping = false;
  /** The flags of each advance step, whose `sub_emitter_mode` each step writes. */
  private readonly advanceFlags = { clear: false, sub_emitter_mode: false };
  /** Written only by `settledAt`, null before the first read. */
  private result: { -readonly [K in keyof ShaderSettle]: ShaderSettle[K] } | null = null;
  /** Written by `frameSteps` for each frame it reads. */
  private readonly frameTally = noFrameSteps();
  /** Written only by `read` and `movedOn`: the pose drawn last, which `interpolate` moves on. */
  private lastPose: SettledGpuParticles | null = null;
  /** The pose facts of each read, whose phase and remainder each read writes. */
  private readonly elementPose: { -readonly [K in keyof ElementPose]: ElementPose[K] };
  /** Written only by `particlesOf`, for the words the process reads back into. */
  private wordParticles: WordParticles | null = null;

  constructor(
    private readonly particles: TranspiledParticles,
    private readonly input: ShaderSettleInput
  ) {
    const { trail, collisions, takenEmissions } = input;
    this.emitter = takenEmissions ? { ...input.emitter, emitting: false } : input.emitter;
    this.sections = trail?.sections ?? 1;
    const { textures3D, heightfield, ...frameCollisions } = collisions;
    this.frameCollisions = frameCollisions;
    this.process = new ParticleProcess(particles, this.emitter.amount, this.sections, {
      collisionTextures: { textures3D, heightfield },
      sourceEmissions: takenEmissions ?? NO_EMISSIONS,
      parameters: input.parameters,
    });
    this.clock = startClock(this.emitter);
    this.sleeping = !this.emitter.emitting && !takenEmissions;
    this.history = new FrameHistory(trail ? trailDepth(this.emitter, trail) : 1, particles.frameWords);
    this.stepPush = {
      clear: false,
      sub_emitter_mode: false,
      lifetime: f(this.emitter.lifetime),
      total_particles: this.emitter.amount,
      use_fractional_delta: this.emitter.fractDelta,
      can_emit: input.subEmitterAmount !== null,
    };
    this.invocations = this.emitter.amount * this.sections * particles.element.texels;
    this.elementPose = {
      phase: 0,
      layout: trail && {
        sections: this.sections,
        depth: trailDepth(this.emitter, trail),
        frameDelta: f(gpuFrameTime(this.emitter, true)),
      },
      frameRemainder: 0,
    };
  }

  /** The pose of the first frame's settle (`particles_storage.cpp:1542-1563`). */
  async settle(renderer: THREE.WebGLRenderer, signal: AbortSignal): Promise<ShaderSettle | null> {
    if (this.sleeping) return null;
    await this.process.compile(renderer);
    if (signal.aborted) return null;
    const frameTime = gpuFrameTime(this.emitter, this.isTrailed);
    const steps = settleStepCount(gpuSettleSeconds(this.emitter), frameTime);
    const isSubEmitter = this.input.takenEmissions !== null;
    let emissions: ParticleEmissions | null = null;
    for (let step = 0; step < steps; step++) {
      const flags = stepFlags(this.frame, isSubEmitter);
      const stepped = await this.step(
        renderer,
        advanceClock(this.clock, this.emitter, frameTime),
        this.input.time,
        flags,
        step === steps - 1,
        signal
      );
      if (stepped === undefined) return null;
      emissions = stepped;
    }
    return this.read(renderer, signal, emissions);
  }

  /** The frames of `particles_storage.cpp:1565-1584`; `taken` is null when a sub-emitter's parent held. */
  async advance(
    renderer: THREE.WebGLRenderer,
    deltas: readonly number[],
    time: number,
    taken: ParticleEmissions | null,
    signal: AbortSignal
  ): Promise<ShaderSettle | null> {
    if (taken) {
      // Even an empty parent process resets the sub-emitter (particles_storage.cpp:1148-1151).
      this.sleeping = false;
      this.clock.inactiveTime = 0;
    }
    if (this.sleeping) return null;
    const steps = this.frameSteps(deltas);
    if (steps.length === 0) return this.sleeping ? null : this.movedOn();
    if (taken) this.process.takeEmissions(taken);
    let emissions: ParticleEmissions | null = null;
    const flags = this.advanceFlags;
    for (let index = 0; index < steps.length; index++) {
      // `force_sub_emit` holds for the first step after the parent's (`particles_storage.cpp:1130-1132`).
      flags.sub_emitter_mode = index === 0 && taken !== null;
      const stepped = await this.step(
        renderer,
        steps[index]!,
        time,
        flags,
        index === steps.length - 1,
        signal
      );
      if (stepped === undefined) return null;
      emissions = stepped;
    }
    if (this.sleeping) return emissions && this.lastPose ? this.settledAt(this.lastPose, emissions) : null;
    return this.read(renderer, signal, emissions);
  }

  get inactive(): boolean {
    return this.sleeping;
  }

  setEmitting(emitting: boolean): void {
    this.clock.emitting = emitting;
  }

  /** The most emissions a sub-emitter takes in one frame. */
  get amount(): number {
    return this.emitter.amount;
  }

  dispose(): void {
    this.process.dispose();
  }

  private get isTrailed(): boolean {
    return this.input.trail !== null;
  }

  /** The steps of each frame in turn: each frame clamps its own delta (`particles_storage.cpp:1565-1584`). */
  private frameSteps(deltas: readonly number[]): readonly FrameParams[] {
    const { steps } = this;
    truncate(steps, 0);
    for (let index = 0; index < deltas.length; index++) {
      if (!isParticleFrameActive(this.clock, this.emitter, deltas[index]!)) {
        this.sleeping = true;
        break;
      }
      const frame = gpuFrameSteps(
        this.emitter,
        this.isTrailed,
        this.remainder,
        deltas[index]!,
        this.frameTally
      );
      for (let step = 0; step < frame.count; step++)
        steps.push(advanceClock(this.clock, this.emitter, frame.seconds));
      this.remainder = frame.remainder;
    }
    return steps;
  }

  /** The last pose at the remainder a frame grew without a step, or null when `interpolate` is off. */
  private movedOn(): ShaderSettle | null {
    if (!this.emitter.interpolate || !this.lastPose) return null;
    this.lastPose.frameRemainder = this.remainder;
    return this.settledAt(this.lastPose, null);
  }

  /** One `_particles_process`; undefined once `signal` aborts, else the emissions of a last step. */
  private async step(
    renderer: THREE.WebGLRenderer,
    params: FrameParams,
    time: number,
    flags: Pick<ParticlePush, 'clear' | 'sub_emitter_mode'>,
    isLast: boolean,
    signal: AbortSignal
  ): Promise<ParticleEmissions | null | undefined> {
    const { emitter, input, particles, process } = this;
    const frame = particleFrame(params, emitter, {
      frame: this.frame,
      time,
      emissionTransform: input.emissionTransform,
    });
    this.history.push(Object.assign(frame, this.frameCollisions));
    const frames = this.history.trailWords(this.sections);
    const stepPush = this.stepPush;
    stepPush.clear = flags.clear;
    stepPush.sub_emitter_mode = flags.sub_emitter_mode;
    this.frame++;
    let emissions: ParticleEmissions | null = null;
    const { subEmitterAmount } = input;
    // Each step resets the sub-emitter's buffer, so only the last step's emissions reach it.
    if (subEmitterAmount !== null && (isLast || particles.readsEmitResult)) {
      const rounds = await process.captureRounds(renderer, frames, stepPush, subEmitterAmount, signal);
      if (signal.aborted) return undefined;
      if (particles.readsEmitResult)
        process.setEmissionLimits(emissionLimits(rounds, emitter.amount, subEmitterAmount));
      if (isLast) emissions = appendedEmissions(rounds, subEmitterAmount);
    }
    await inFrameTurn(
      () =>
        signal.aborted ||
        withFrameStep(renderer, 'Particles', () => {
          countParticleWork(renderer, 'particleSteps');
          process.step(renderer, frames, stepPush);
        }),
      this.invocations
    );
    return signal.aborted ? undefined : emissions;
  }

  /** A reader of `words`, kept while the process reads back into the same words. */
  private particlesOf(words: Uint32Array): WordParticles {
    if (this.wordParticles?.words !== words)
      this.wordParticles = particlesOfWords(words, this.particles.particleLayout);
    return this.wordParticles;
  }

  private async read(
    renderer: THREE.WebGLRenderer,
    signal: AbortSignal,
    emissions: ParticleEmissions | null
  ): Promise<ShaderSettle | null> {
    countParticleWork(renderer, 'particleReadbacks');
    const words = await this.process.readAsync(renderer);
    if (signal.aborted) return null;
    const { elementPose } = this;
    elementPose.phase = this.clock.phase;
    elementPose.frameRemainder = this.emitter.interpolate ? this.remainder : 0;
    const pose = poseOfElements(this.particlesOf(words), elementPose, this.lastPose);
    this.lastPose = pose;
    return this.settledAt(pose, emissions);
  }

  /** The kept result of a read, which the caller takes before the next. */
  private settledAt(pose: SettledGpuParticles, emissions: ParticleEmissions | null): ShaderSettle {
    if (!this.result) return (this.result = { pose, emissions });
    this.result.pose = pose;
    this.result.emissions = emissions;
    return this.result;
  }
}
