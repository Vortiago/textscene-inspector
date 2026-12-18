import { describe, expect, it } from 'vitest';
import type { Transform3D } from '../../godot/math/transform3d';
import type { GpuEmitter } from '../../nodes/shared/gpuparticles/emitter';
import type { ParticleLayout } from '../../shaders/particles/transpileParticles';
import { particleFrame, particlesOfWords } from './particleWords';

const EMITTER: GpuEmitter = {
  emitting: true,
  amount: 2,
  amountRatio: 0.5,
  lifetime: 2,
  oneShot: false,
  preprocess: 0,
  explosiveness: 0.25,
  randomness: 0.75,
  fixedFps: 30,
  fractDelta: true,
  localCoords: false,
  useFixedSeed: true,
  seed: 7,
  interpToEnd: 0.5,
  speedScale: 1,
  interpolate: true,
};

const CLOCK_FRAME = { emitting: true, systemPhase: 0.5, previousPhase: 0.25, delta: 1 / 30, cycle: 3 };

const MOVED: Transform3D = {
  basis_x: { x: 1, y: 2, z: 3 },
  basis_y: { x: 4, y: 5, z: 6 },
  basis_z: { x: 7, y: 8, z: 9 },
  origin: { x: 10, y: 11, z: 12 },
};

describe('particleFrame', () => {
  it('stores the emission transform column by column', () => {
    const frame = particleFrame(CLOCK_FRAME, EMITTER, { frame: 0, time: 0, emissionTransform: MOVED });
    expect(frame.emission_transform).toEqual([1, 4, 7, 0, 2, 5, 8, 0, 3, 6, 9, 0, 10, 11, 12, 1]);
  });

  it('stores the identity for local coordinates', () => {
    const local = { ...EMITTER, localCoords: true };
    const frame = particleFrame(CLOCK_FRAME, local, { frame: 0, time: 0, emissionTransform: MOVED });
    expect(frame.emission_transform).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });

  it('carries the clock, the emitter and the step', () => {
    const frame = particleFrame(CLOCK_FRAME, EMITTER, { frame: 4, time: 1.5, emissionTransform: MOVED });
    expect(frame).toMatchObject({
      emitting: true,
      system_phase: 0.5,
      prev_system_phase: 0.25,
      cycle: 3,
      delta: 1 / 30,
      frame: 4,
      time: 1.5,
      explosiveness: 0.25,
      randomness: 0.75,
      amount_ratio: 0.5,
      random_seed: 7,
      interp_to_end: 0.5,
    });
  });

  it('takes the preview seed when the seed is not fixed', () => {
    const unfixed = { ...EMITTER, useFixedSeed: false };
    const frame = particleFrame(CLOCK_FRAME, unfixed, { frame: 0, time: 0, emissionTransform: MOVED });
    expect(frame.random_seed).toBe(0);
  });
});

describe('particlesOfWords', () => {
  const LAYOUT: ParticleLayout = {
    stride: 28,
    offsets: new Map([
      ['xform', 0],
      ['velocity', 16],
      ['flags', 19],
      ['color', 20],
      ['custom', 24],
    ]),
  };

  function wordsOf(flags: number): Uint32Array {
    const words = new Uint32Array(LAYOUT.stride);
    const floats = new Float32Array(words.buffer);
    floats.set([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0, 10, 11, 12, 1], 0);
    floats.set([0.5, 1.5, 2.5], 16);
    words[19] = flags;
    floats.set([0.1, 0.2, 0.3, 0.4], 20);
    floats.set([5, 6, 7, 8], 24);
    return words;
  }

  it('reads the columns, the origin and the attributes of a particle', () => {
    const particle = particlesOfWords(wordsOf(1), LAYOUT).at(0);
    expect(particle).toMatchObject({
      active: true,
      columns: [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ],
      origin: [10, 11, 12],
      velocity: [0.5, 1.5, 2.5],
      custom: [5, 6, 7, 8],
    });
    expect(particle.color.map((lane) => Math.fround(lane))).toEqual([0.1, 0.2, 0.3, 0.4].map(Math.fround));
  });

  it('reads the cycle above the frame shift and an inactive particle by its flag', () => {
    const particle = particlesOfWords(wordsOf((3 << 16) | 2), LAYOUT).at(0);
    expect(particle).toMatchObject({ active: false, cycle: 3 });
  });

  it('reads a trail section that waits for its particle by its flag', () => {
    const particle = particlesOfWords(wordsOf(4), LAYOUT).at(0);
    expect(particle).toMatchObject({ active: false, isTrailed: true });
  });

  it('reads one particle for each stride of words', () => {
    const words = new Uint32Array(LAYOUT.stride * 2);
    words.set(wordsOf(1), LAYOUT.stride);
    const particles = particlesOfWords(words, LAYOUT);
    expect(particles.length).toBe(2);
    expect([particles.at(0).active, particles.at(1).active]).toEqual([false, true]);
  });

  it('refills one particle in place for each index', () => {
    const words = new Uint32Array(LAYOUT.stride * 2);
    words.set(wordsOf(1), LAYOUT.stride);
    const particles = particlesOfWords(words, LAYOUT);
    expect(particles.at(1)).toBe(particles.at(0));
  });
});
