import type * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { GpuEmitter } from '../../nodes/shared/gpuparticles/emitter';
import type { ParticleEmissions } from '../../shaders/particles/particleEmissions';
import type { ParticlePush } from '../../shaders/particles/particleProcess';
import type { TranspiledParticles } from '../../shaders/particles/transpileParticles';
import { ShaderParticles, type ShaderSettleInput } from './shaderSettle';

/** Written by the fake process: each step's push and each taken batch, cleared per test by `run`. */
const recorded = { pushes: [] as ParticlePush[], taken: [] as ParticleEmissions[] };

vi.mock('../../shaders/particles/particleProcess', async (actual) => ({
  ...(await actual<typeof import('../../shaders/particles/particleProcess')>()),
  ParticleProcess: class {
    compile = async () => {};
    // A copy: a run writes one push for every step.
    step = (_renderer: unknown, _frames: unknown, push: ParticlePush) => recorded.pushes.push({ ...push });
    takeEmissions = (emissions: ParticleEmissions) => recorded.taken.push(emissions);
    readAsync = async () => new Uint32Array(0);
    dispose = () => {};
  },
}));

const RENDERER = {} as THREE.WebGLRenderer;
const PARTICLES = {
  element: { texels: 7 },
  readsEmitResult: false,
  frameWords: (_frame: unknown, into = new Uint32Array(1)) => into,
  particleLayout: {
    stride: 1,
    offsets: new Map(['xform', 'velocity', 'flags', 'color', 'custom'].map((member) => [member, 0])),
  },
} as unknown as TranspiledParticles;
const EMITTER: GpuEmitter = {
  emitting: true,
  amount: 4,
  amountRatio: 1,
  lifetime: 1,
  oneShot: false,
  preprocess: 0,
  explosiveness: 0,
  randomness: 0,
  fixedFps: 30,
  fractDelta: true,
  localCoords: false,
  useFixedSeed: true,
  seed: 1,
  interpToEnd: 0,
  speedScale: 1,
  interpolate: true,
};
const TAKEN: ParticleEmissions = { words: new Uint32Array(1), count: 1 };

function input(emitter: GpuEmitter, takenEmissions: ParticleEmissions | null = null): ShaderSettleInput {
  return {
    parameters: {},
    emitter,
    emissionTransform: {
      basis_x: { x: 1, y: 0, z: 0 },
      basis_y: { x: 0, y: 1, z: 0 },
      basis_z: { x: 0, y: 0, z: 1 },
      origin: { x: 0, y: 0, z: 0 },
    },
    time: 0,
    trail: null,
    collisions: { textures3D: [], heightfield: null } as unknown as ShaderSettleInput['collisions'],
    subEmitterAmount: null,
    takenEmissions,
  };
}

/** A settled run, with the settle's pushes cleared. */
async function settled(emitter: GpuEmitter, takenEmissions: ParticleEmissions | null = null) {
  const run = new ShaderParticles(PARTICLES, input(emitter, takenEmissions));
  await run.settle(RENDERER, new AbortController().signal);
  recorded.pushes.length = 0;
  recorded.taken.length = 0;
  return run;
}

describe('ShaderParticles.advance', () => {
  it('runs the fixed steps a frame holds, none of them clearing', async () => {
    const run = await settled(EMITTER);
    await run.advance(RENDERER, [0.07], 1, null, new AbortController().signal);
    expect(recorded.pushes.map((push) => push.clear)).toEqual([false, false]);
  });

  it('keeps the part of a step the frame passed as the pose remainder', async () => {
    const run = await settled(EMITTER);
    const settle = await run.advance(RENDERER, [0.05], 1, null, new AbortController().signal);
    expect(settle!.pose.frameRemainder).toBeCloseTo(0.05 - 1 / 30, 6);
  });

  it('draws no remainder with interpolate off', async () => {
    const run = await settled({ ...EMITTER, interpolate: false });
    const settle = await run.advance(RENDERER, [0.05], 1, null, new AbortController().signal);
    expect(settle!.pose.frameRemainder).toBe(0);
  });

  it('moves the last pose on by a frame shorter than a fixed step, with no step', async () => {
    const run = await settled(EMITTER);
    const settle = await run.advance(RENDERER, [0.01], 1, null, new AbortController().signal);
    expect([recorded.pushes.length, settle!.pose.frameRemainder]).toEqual([0, 0.01]);
  });

  it('gives no pose for a frame shorter than a fixed step with interpolate off (edge case)', async () => {
    const run = await settled({ ...EMITTER, interpolate: false });
    expect(await run.advance(RENDERER, [0.01], 1, null, new AbortController().signal)).toBeNull();
  });

  it('clamps each frame of an advance on its own', async () => {
    const run = await settled({ ...EMITTER, fixedFps: 20 });
    await run.advance(RENDERER, [0.12, 0.12], 1, null, new AbortController().signal);
    expect(recorded.pushes.length).toBe(4);
  });

  it("takes the parent's emissions in sub-emitter mode on the first step only", async () => {
    const run = await settled(EMITTER, TAKEN);
    await run.advance(RENDERER, [0.07], 1, TAKEN, new AbortController().signal);
    expect([recorded.taken, recorded.pushes.map((push) => push.sub_emitter_mode)]).toEqual([
      [TAKEN],
      [true, false],
    ]);
  });

  it('gives no pose once the signal aborts (error case)', async () => {
    const run = await settled(EMITTER);
    const controller = new AbortController();
    controller.abort();
    expect(await run.advance(RENDERER, [0.07], 1, null, controller.signal)).toBeNull();
  });
});
