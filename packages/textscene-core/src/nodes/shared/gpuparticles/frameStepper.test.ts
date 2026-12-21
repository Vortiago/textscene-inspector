import { describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import { NO_EMISSIONS, type ParticleEmissions } from '../../../shaders/particles/particleEmissions';
import { FrameStepper, type SteppedRun } from './frameStepper';
import type { ShaderSettle } from '../../../r3f/particlesShader/shaderSettle';

const RENDERER = {} as THREE.WebGLRenderer;
const SETTLE = { pose: {}, emissions: null } as unknown as ShaderSettle;

/** A run whose advances resolve only when the test says, recording a copy of each one's deltas. */
function heldRun(inactive = false) {
  const resolvers: ((settle: ShaderSettle | null) => void)[] = [];
  const deltas: number[][] = [];
  const run = {
    advance: vi.fn<SteppedRun['advance']>((_renderer, frameDeltas) => {
      // A copy: the stepper reuses its arrays once an advance has read them.
      deltas.push([...frameDeltas]);
      return new Promise<ShaderSettle | null>((resolve) => resolvers.push(resolve));
    }),
    dispose: vi.fn(),
    amount: 16,
    inactive,
  } satisfies SteppedRun;
  return { run, deltas, finish: (settle: ShaderSettle | null = SETTLE) => resolvers.shift()!(settle) };
}

const noFrames = () => null;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('FrameStepper', () => {
  it('advances the run by a frame delta at TIME', () => {
    const { run } = heldRun();
    new FrameStepper(run, { onPose: vi.fn(), onFailure: vi.fn() }).frame(RENDERER, 0.016, 3, noFrames);
    expect(run.advance).toHaveBeenCalledWith(RENDERER, [0.016], 3, null, expect.any(AbortSignal));
  });

  it('hands the pose of each advance on', async () => {
    const { run, finish } = heldRun();
    const onPose = vi.fn();
    new FrameStepper(run, { onPose, onFailure: vi.fn() }).frame(RENDERER, 0.016, 0, noFrames);
    finish();
    await flush();
    expect(onPose).toHaveBeenCalledWith(SETTLE);
  });

  it('runs one advance at a time, and hands it each frame passed since the last', async () => {
    const { run, deltas, finish } = heldRun();
    const stepper = new FrameStepper(run, { onPose: vi.fn(), onFailure: vi.fn() });
    stepper.frame(RENDERER, 0.25, 0, noFrames);
    stepper.frame(RENDERER, 0.125, 0, noFrames);
    stepper.frame(RENDERER, 0.125, 0, noFrames);
    finish();
    await flush();
    stepper.frame(RENDERER, 0.5, 0, noFrames);
    expect(deltas).toEqual([[0.25], [0.125, 0.125, 0.5]]);
  });

  it("takes the parent's frames only when an advance starts", () => {
    const { run } = heldRun();
    const frames: ParticleEmissions = { words: new Uint32Array(1), count: 1 };
    const take = vi.fn(() => frames);
    const stepper = new FrameStepper(run, { onPose: vi.fn(), onFailure: vi.fn() });
    stepper.frame(RENDERER, 0.1, 0, take);
    stepper.frame(RENDERER, 0.1, 0, take);
    expect([take.mock.calls, run.advance.mock.calls[0]![3]]).toEqual([[[16]], frames]);
  });

  it('disposes the run only once its advance in flight has finished (edge case)', async () => {
    const { run, finish } = heldRun();
    const onPose = vi.fn();
    const stepper = new FrameStepper(run, { onPose, onFailure: vi.fn() });
    stepper.frame(RENDERER, 0.1, 0, noFrames);
    stepper.dispose();
    expect(run.dispose).not.toHaveBeenCalled();
    finish();
    await flush();
    expect([run.dispose.mock.calls.length, onPose.mock.calls.length]).toEqual([1, 0]);
  });

  it('hands on the failure of an advance (error case)', async () => {
    const failure = new Error('lost context');
    const run = {
      advance: vi.fn().mockRejectedValue(failure),
      dispose: vi.fn(),
      amount: 16,
      inactive: false,
    };
    const onFailure = vi.fn();
    new FrameStepper(run, { onPose: vi.fn(), onFailure }).frame(RENDERER, 0.1, 0, () => NO_EMISSIONS);
    await flush();
    expect(onFailure).toHaveBeenCalledWith(failure);
  });

  it('discards sleeping time and wakes for a parent even when it emitted nothing', () => {
    const { run, deltas } = heldRun(true);
    const stepper = new FrameStepper(run, { onPose: vi.fn(), onFailure: vi.fn() });
    stepper.frame(RENDERER, 5, 5, noFrames);
    expect(run.advance).not.toHaveBeenCalled();
    stepper.frame(RENDERER, 0.1, 5.1, () => NO_EMISSIONS);
    expect(deltas).toEqual([[0.1]]);
  });
});
